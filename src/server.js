// Zero-dependency HTTP server: static UI + JSON API.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { CoinGecko } from "./coingecko.js";
import { Solana, isSolanaAddress } from "./solana.js";
import { analyzeToken, analyzeWallet, buildMemo, evaluateWatch } from "./agent.js";

const clients = { coingecko: new CoinGecko(), solana: new Solana() };
const port = Number(process.env.PORT || 8787);

const json = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const html = await readFile(new URL("../public/index.html", import.meta.url));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(html);
    }
    if (url.pathname === "/api/health")
      return json(res, 200, { ok: true, coingeckoConfigured: clients.coingecko.configured });
    if (url.pathname === "/api/sample") {
      const f = JSON.parse(await readFile(new URL("../fixtures/sample-token.json", import.meta.url)));
      const memo = buildMemo({ token: f.token, mint: f.mint, sample: true, sources: [{ label: "Synthetic fixture (offline demo)", url: "fixtures/sample-token.json" }] });
      return json(res, 200, { memo, alerts: evaluateWatch(memo) });
    }
    if (url.pathname === "/api/token") {
      const mint = url.searchParams.get("mint");
      if (!isSolanaAddress(mint)) return json(res, 400, { error: "Pass ?mint=<solana mint address>" });
      const memo = await analyzeToken(mint, clients);
      return json(res, 200, { memo, alerts: evaluateWatch(memo) });
    }
    if (url.pathname === "/api/wallet") {
      const owner = url.searchParams.get("owner");
      if (!isSolanaAddress(owner)) return json(res, 400, { error: "Pass ?owner=<solana wallet address>" });
      return json(res, 200, await analyzeWallet(owner, clients));
    }
    return json(res, 404, { error: "not found" });
  } catch (err) {
    return json(res, 502, { error: String(err.message || err) });
  }
}).listen(port, () => console.log(`TailGuard on http://localhost:${port} (CoinGecko key ${clients.coingecko.configured ? "configured" : "NOT set — sample mode only"})`));
