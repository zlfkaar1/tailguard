#!/usr/bin/env node
// TailGuard CLI agent:  node src/cli.js token <mint> | wallet <owner> | sample
import { readFileSync } from "node:fs";
import { CoinGecko } from "./coingecko.js";
import { Solana, isSolanaAddress } from "./solana.js";
import { analyzeToken, analyzeWallet, buildMemo, evaluateWatch } from "./agent.js";

const [cmd, arg] = process.argv.slice(2);
const clients = { coingecko: new CoinGecko(), solana: new Solana() };

function printMemo(m) {
  console.log(`\n${m.title}${m.sample ? "  [SAMPLE DATA]" : ""}`);
  console.log(`Score ${m.score}/${m.max} (grade ${m.grade}) — ${m.verdict}`);
  for (const c of m.checks) console.log(`  [${c.points}/${c.max}] ${c.label}: ${c.evidence}`);
  for (const a of evaluateWatch(m)) console.log(`  ${a.level.toUpperCase()}: ${a.message}`);
  console.log(`Sources: ${m.sources.map((s) => s.label).join(" · ")}`);
  console.log(m.attribution);
}

if (cmd === "sample") {
  const f = JSON.parse(readFileSync(new URL("../fixtures/sample-token.json", import.meta.url)));
  printMemo(buildMemo({ token: f.token, mint: f.mint, sample: true, sources: [{ label: "Synthetic fixture (offline demo)", url: "fixtures/sample-token.json" }] }));
} else if (cmd === "token" && isSolanaAddress(arg)) {
  printMemo(await analyzeToken(arg, clients));
} else if (cmd === "wallet" && isSolanaAddress(arg)) {
  const w = await analyzeWallet(arg, clients);
  console.log(`\nWallet ${w.owner}\nSOL ${w.solBalance.toFixed(4)} · priced token value $${w.totalUsd.toFixed(2)}`);
  for (const h of w.holdings.slice(0, 15))
    console.log(`  ${h.mint.slice(0, 8)}… amount ${h.amount} value ${h.valueUsd === null ? "unpriced" : "$" + h.valueUsd.toFixed(2)}${h.share ? ` (${(h.share * 100).toFixed(1)}%)` : ""}`);
  for (const f of w.flags) console.log(`  FLAG: ${f}`);
  console.log(w.attribution);
} else {
  console.log("Usage: node src/cli.js token <solana-mint> | wallet <owner> | sample");
  process.exitCode = 1;
}
