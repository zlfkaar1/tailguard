import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scoreToken, buildMemo, evaluateWatch, analyzeWallet } from "../src/agent.js";
import { normalizeToken } from "../src/coingecko.js";
import { isSolanaAddress } from "../src/solana.js";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/sample-token.json", import.meta.url)));

test("sample token scores in the A band with renounced authorities", () => {
  const { score, grade, checks } = scoreToken(fixture.token, fixture.mint);
  assert.equal(grade, "A");
  assert.ok(score >= 75, `score ${score}`);
  assert.equal(checks.find((c) => c.id === "mint-authority").points, 15);
});

test("live mint authority and thin liquidity collapse the score", () => {
  const bad = { ...fixture.token, totalReserveUsd: 3000, volume24hUsd: 100, pools: [], priceChange24h: -80 };
  const mint = { ...fixture.mint, mintAuthority: "SomeAuthority111", freezeAuthority: "SomeAuthority111" };
  const { score, grade } = scoreToken(bad, mint);
  assert.ok(score < 30, `score ${score}`);
  assert.equal(grade, "F");
  const alerts = evaluateWatch(buildMemo({ token: bad, mint, sources: [] }));
  assert.ok(alerts.some((a) => a.message.includes("Mint authority")));
  assert.ok(alerts.some((a) => a.message.includes("Liquidity")));
});

test("normalizeToken reads the CoinGecko onchain payload shape", () => {
  const t = normalizeToken({
    data: { attributes: { name: "X", symbol: "X", address: "Mint111", price_usd: "1.5", fdv_usd: "1000", market_cap_usd: "900", volume_usd: { h24: "50" }, price_change_percentage: { h24: "2.5" }, total_reserve_in_usd: "700" } },
    included: [{ type: "pool", attributes: { name: "X / SOL", reserve_in_usd: "700", volume_usd: { h24: "50" } }, relationships: { dex: { data: { id: "raydium" } } } }],
  });
  assert.equal(t.priceUsd, 1.5);
  assert.equal(t.pools[0].dex, "raydium");
  assert.equal(t.totalReserveUsd, 700);
});

test("wallet analysis prices holdings and flags concentration + unpriced", async () => {
  const solana = {
    rpcUrl: "test-rpc",
    walletTokens: async () => [
      { mint: "MintA1111111111111111111111111111111111111", amount: 100, decimals: 6 },
      { mint: "MintB1111111111111111111111111111111111111", amount: 5, decimals: 6 },
    ],
    solBalance: async () => 0.001,
  };
  const coingecko = { tokenPrices: async () => ({ data: { minta1111111111111111111111111111111111111: { usd: 2, usd_24h_change: 1 } }, url: "test-url" }) };
  const w = await analyzeWallet("Owner111", { coingecko, solana });
  assert.equal(w.totalUsd, 200);
  assert.ok(w.flags.some((f) => f.includes("concentration")));
  assert.ok(w.flags.some((f) => f.includes("no CoinGecko price")));
  assert.ok(w.flags.some((f) => f.includes("SOL balance")));
});

test("address validation", () => {
  assert.ok(isSolanaAddress("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"));
  assert.ok(!isSolanaAddress("not an address!"));
  assert.ok(!isSolanaAddress(""));
});
