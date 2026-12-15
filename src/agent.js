// TailGuard agent core: transparent, rule-based due diligence. Every score
// component names the data behind it; nothing is invented. Scores and labels
// are TailGuard's own computation, not CoinGecko fields.
import { normalizeToken } from "./coingecko.js";

const fmtUsd = (v) =>
  v === null || v === undefined ? "n/a" :
  v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` :
  v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` :
  v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${v.toFixed(2)}`;

// Each check: {id, label, points (earned), max, evidence}
export function scoreToken(token, mint) {
  const checks = [];
  const add = (id, label, points, max, evidence) => checks.push({ id, label, points, max, evidence });

  const liq = token.totalReserveUsd ?? token.pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0);
  add("liquidity", "Pool liquidity depth", liq >= 500_000 ? 25 : liq >= 100_000 ? 18 : liq >= 25_000 ? 10 : liq > 0 ? 4 : 0, 25,
    `Total reserve ${fmtUsd(liq)} across ${token.pools.length} top pool(s)`);

  const vol = token.volume24hUsd;
  const turnover = vol !== null && liq > 0 ? vol / liq : null;
  add("activity", "Trading activity vs liquidity", turnover === null ? 0 : turnover >= 0.5 ? 15 : turnover >= 0.1 ? 10 : turnover >= 0.02 ? 5 : 2, 15,
    `24h volume ${fmtUsd(vol)}${turnover !== null ? ` (${turnover.toFixed(2)}x liquidity)` : ""}`);

  const fdv = token.fdvUsd, mcap = token.marketCapUsd;
  const floatRatio = fdv && mcap ? mcap / fdv : null;
  add("float", "Circulating float (mcap / FDV)", floatRatio === null ? 5 : floatRatio >= 0.8 ? 15 : floatRatio >= 0.5 ? 10 : floatRatio >= 0.25 ? 5 : 2, 15,
    `Market cap ${fmtUsd(mcap)}, FDV ${fmtUsd(fdv)}${floatRatio !== null ? `, float ${(floatRatio * 100).toFixed(0)}%` : " (mcap not reported)"}`);

  add("venues", "Venue diversification", token.pools.length >= 3 ? 10 : token.pools.length === 2 ? 7 : token.pools.length === 1 ? 4 : 0, 10,
    token.pools.length ? `Top venues: ${token.pools.slice(0, 3).map((p) => p.name).join("; ")}` : "No pools returned");

  if (mint) {
    add("mint-authority", "Mint authority renounced", mint.mintAuthority === null ? 15 : 0, 15,
      mint.mintAuthority === null ? "Mint authority is null on-chain (supply cannot be inflated)" : `Mint authority still live: ${mint.mintAuthority}`);
    add("freeze-authority", "Freeze authority renounced", mint.freezeAuthority === null ? 10 : 0, 10,
      mint.freezeAuthority === null ? "Freeze authority is null on-chain (balances cannot be frozen)" : `Freeze authority still live: ${mint.freezeAuthority}`);
  } else {
    add("mint-authority", "Mint authority renounced", 0, 15, "Mint account not read (RPC unavailable)");
    add("freeze-authority", "Freeze authority renounced", 0, 10, "Mint account not read (RPC unavailable)");
  }

  const chg = token.priceChange24h;
  add("stability", "24h price stability", chg === null ? 3 : Math.abs(chg) <= 10 ? 10 : Math.abs(chg) <= 30 ? 6 : Math.abs(chg) <= 60 ? 3 : 0, 10,
    chg === null ? "24h change not reported" : `24h change ${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%`);

  const score = checks.reduce((s, c) => s + c.points, 0);
  const max = checks.reduce((s, c) => s + c.max, 0);
  const grade = score >= 75 ? "A" : score >= 60 ? "B" : score >= 45 ? "C" : score >= 30 ? "D" : "F";
  const verdict =
    score >= 75 ? "Deep liquidity, renounced authorities, broad venues — the long-tail risks TailGuard checks are largely absent." :
    score >= 60 ? "Mostly sound structure; review the flagged checks before sizing a position." :
    score >= 45 ? "Mixed picture — meaningful structural risks. Small size only, with alerts on." :
    score >= 30 ? "Thin or concentrated structure. Treat as speculative; expect slippage and sharp moves." :
    "Multiple red flags (liquidity, authorities, or float). Avoid until the structure changes.";
  return { score, max, grade, verdict, checks };
}

export function buildMemo({ token, mint, sources, sample = false }) {
  const { score, max, grade, verdict, checks } = scoreToken(token, mint);
  return {
    title: `${token.name ?? "Unknown token"} (${token.symbol ?? "?"}) — TailGuard memo`,
    address: token.address,
    sample,
    priceUsd: token.priceUsd,
    priceChange24h: token.priceChange24h,
    marketCapUsd: token.marketCapUsd,
    fdvUsd: token.fdvUsd,
    volume24hUsd: token.volume24hUsd,
    totalReserveUsd: token.totalReserveUsd,
    pools: token.pools,
    mint,
    score, max, grade, verdict, checks,
    sources,
    attribution: "Market data by CoinGecko API. Scores and labels are TailGuard's own computation, not CoinGecko fields. Not financial advice.",
    generatedAt: new Date().toISOString(),
  };
}

export async function analyzeToken(mintAddress, { coingecko, solana }) {
  const [{ data, url }, mint] = await Promise.all([
    coingecko.tokenOnSolana(mintAddress),
    solana.mintInfo(mintAddress).catch(() => null),
  ]);
  const token = normalizeToken(data);
  token.address = token.address ?? mintAddress;
  return buildMemo({
    token, mint,
    sources: [
      { label: "CoinGecko onchain token (Solana)", url },
      { label: "Solana RPC getAccountInfo (mint)", url: solana.rpcUrl },
    ],
  });
}

// Wallet exposure: balances from Solana RPC, prices from CoinGecko, then a
// concentration report. Unpriced mints are listed, never silently dropped.
export async function analyzeWallet(owner, { coingecko, solana }) {
  const [tokens, sol] = await Promise.all([solana.walletTokens(owner), solana.solBalance(owner)]);
  const mints = tokens.map((t) => t.mint);
  let prices = {}, priceUrl = null;
  if (mints.length) {
    const r = await coingecko.tokenPrices(mints.slice(0, 100));
    prices = r.data; priceUrl = r.url;
  }
  const holdings = tokens.map((t) => {
    const p = prices[t.mint.toLowerCase()] ?? prices[t.mint];
    const priceUsd = p?.usd ?? null;
    return { ...t, priceUsd, valueUsd: priceUsd === null ? null : priceUsd * t.amount, change24h: p?.usd_24h_change ?? null };
  }).sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1));
  const priced = holdings.filter((h) => h.valueUsd !== null);
  const totalUsd = priced.reduce((s, h) => s + h.valueUsd, 0);
  for (const h of priced) h.share = totalUsd > 0 ? h.valueUsd / totalUsd : 0;
  const topShare = priced[0]?.share ?? 0;
  const flags = [];
  if (topShare >= 0.6) flags.push(`Single-token concentration: top holding is ${(topShare * 100).toFixed(0)}% of priced value.`);
  const unpriced = holdings.length - priced.length;
  if (unpriced) flags.push(`${unpriced} holding(s) have no CoinGecko price — long-tail or illiquid; value unknown, not zero.`);
  if (sol < 0.01) flags.push("SOL balance below 0.01 — may not cover transaction fees to exit positions.");
  return {
    owner, solBalance: sol, holdings, totalUsd, flags,
    sources: [
      { label: "Solana RPC getTokenAccountsByOwner + getBalance", url: solana.rpcUrl },
      ...(priceUrl ? [{ label: "CoinGecko simple/token_price (Solana)", url: priceUrl }] : []),
    ],
    attribution: "Market data by CoinGecko API. Not financial advice.",
    generatedAt: new Date().toISOString(),
  };
}

// Watch rules the agent evaluates on each run (alerts are data, delivery is
// left to the caller's channel: CLI prints, server returns JSON).
export function evaluateWatch(memo, rules = {}) {
  const alerts = [];
  const { minLiquidityUsd = 25_000, maxDrop24h = -30, minScore = 45 } = rules;
  if ((memo.totalReserveUsd ?? 0) < minLiquidityUsd)
    alerts.push({ level: "warn", message: `Liquidity ${fmtUsd(memo.totalReserveUsd)} below your ${fmtUsd(minLiquidityUsd)} floor.` });
  if (memo.priceChange24h !== null && memo.priceChange24h <= maxDrop24h)
    alerts.push({ level: "alert", message: `Down ${memo.priceChange24h.toFixed(1)}% in 24h (threshold ${maxDrop24h}%).` });
  if (memo.score < minScore)
    alerts.push({ level: "warn", message: `TailGuard score ${memo.score}/${memo.max} below your ${minScore} minimum.` });
  if (memo.mint?.mintAuthority) alerts.push({ level: "alert", message: "Mint authority is live — supply can be inflated." });
  if (memo.mint?.freezeAuthority) alerts.push({ level: "alert", message: "Freeze authority is live — balances can be frozen." });
  return alerts;
}
