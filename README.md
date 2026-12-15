# TailGuard

A grounded due-diligence agent for long-tail Solana tokens, built for the
**Long Tail** hackathon (CoinGecko API × Superteam), AI Agents track, during the
1–15 Dec 2026 build window.

Paste a Solana token mint or a wallet address. TailGuard reads live CoinGecko
market/onchain data plus Solana RPC state and writes a short memo where every
number names its source: pool liquidity depth, trading activity vs liquidity,
circulating float (market cap / FDV), venue diversification, 24h stability —
and whether mint and freeze authorities are actually renounced on-chain.
For wallets it reports priced exposure, single-token concentration, unpriced
long-tail holdings, and fee-balance risk. Watch rules turn each memo into
alerts (liquidity floor, 24h drop, score minimum, live authorities).

![TailGuard sample memo](screenshots/1-sample-memo.png)

> The screenshot shows the built-in **sample memo** (synthetic fixture, labeled
> SAMPLE DATA in the UI) so the product can be evaluated offline. Live mode
> uses your own CoinGecko API key; no sample numbers are ever presented as
> market data.

## Run it

Requires Node.js ≥ 20. No dependencies to install.

```bash
cp .env.example .env   # add your CoinGecko API key (free Demo plan works)
export $(grep -v '^#' .env | xargs)
npm start              # http://localhost:8787
```

Or use the agent from the CLI:

```bash
node src/cli.js token <solana-mint-address>
node src/cli.js wallet <solana-wallet-address>
node src/cli.js sample          # offline sample memo, no key needed
npm test                        # unit tests (scoring, normalization, wallet flags)
```

## How CoinGecko API is used

CoinGecko data is the core of every memo:

- `GET /onchain/networks/solana/tokens/{mint}?include=top_pools` — price, FDV,
  market cap, 24h volume/change, total reserve, and top pools per venue.
- `GET /simple/token_price/solana` — batch USD prices + 24h change for wallet
  holdings.
- Demo and Pro/Analyst plans are both supported (`COINGECKO_PLAN=demo|pro`);
  the key is read from the environment and never committed.

Market data by [CoinGecko API](https://www.coingecko.com/en/api), attributed in
the UI, CLI output, and every memo. Scores, grades, and labels are TailGuard's
own transparent rule-based computation, not CoinGecko fields.

## How Solana is used

- **Onchain state via Solana JSON-RPC** (`getAccountInfo`): mint supply,
  decimals, and mint/freeze authority — the two checks market data alone
  cannot answer.
- **Wallet reads** (`getTokenAccountsByOwner` for both SPL token programs +
  `getBalance`): real holdings priced with CoinGecko data.
- Read-only by design: TailGuard never asks for keys, signatures, or funds.

## Architecture

```
src/coingecko.js  CoinGecko client + payload normalization
src/solana.js     Solana RPC reads (mint info, wallet tokens, SOL balance)
src/agent.js      scoring checks, memo builder, wallet exposure, watch rules
src/server.js     zero-dependency HTTP server (UI + /api/token /api/wallet /api/sample)
src/cli.js        CLI agent (token / wallet / sample)
public/index.html single-page UI
fixtures/         labeled synthetic sample for offline demo + tests
test/             node:test unit tests
```

## Honest limitations

- Holder concentration and token-security flags need higher-tier CoinGecko
  endpoints; the scoring model is built to add them as checks when available.
- Wallet pricing covers the first 100 mints per request (API batch limit).
- Scores are a structural-risk heuristic, not a price prediction and not
  financial advice.

## License

MIT — see [LICENSE](LICENSE).
