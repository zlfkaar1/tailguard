// CoinGecko API client. Data shown by TailGuard comes from these endpoints;
// every figure in a memo is traceable to one of them (see memo.sources).
const BASES = {
  demo: "https://api.coingecko.com/api/v3",
  pro: "https://pro-api.coingecko.com/api/v3",
};

export class CoinGecko {
  constructor({ apiKey = process.env.COINGECKO_API_KEY, plan = process.env.COINGECKO_PLAN || "demo", fetchImpl = fetch } = {}) {
    this.apiKey = apiKey || null;
    this.plan = plan === "pro" ? "pro" : "demo";
    this.base = BASES[this.plan];
    this.fetch = fetchImpl;
  }

  get configured() { return Boolean(this.apiKey); }

  async get(path, params = {}) {
    if (!this.apiKey) throw new Error("COINGECKO_API_KEY is not set (see .env.example)");
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
    const header = this.plan === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key";
    const res = await this.fetch(url, { headers: { [header]: this.apiKey, accept: "application/json" } });
    if (!res.ok) throw new Error(`CoinGecko ${path} -> HTTP ${res.status}`);
    return { data: await res.json(), url: url.toString() };
  }

  // Onchain token info on Solana: price, FDV, market cap, volume, pools.
  tokenOnSolana(mint) {
    return this.get(`/onchain/networks/solana/tokens/${mint}`, { include: "top_pools" });
  }

  // Top pools for a Solana token (liquidity depth per venue).
  tokenPools(mint) {
    return this.get(`/onchain/networks/solana/tokens/${mint}/pools`, { page: 1 });
  }

  // Batch USD prices for wallet holdings (contract addresses on Solana).
  tokenPrices(mints) {
    return this.get(`/simple/token_price/solana`, {
      contract_addresses: mints.join(","),
      vs_currencies: "usd",
      include_24hr_change: "true",
      include_market_cap: "true",
    });
  }
}

// Normalize the onchain token payload into the flat shape the agent reasons over.
export function normalizeToken(payload) {
  const a = payload?.data?.attributes ?? {};
  const pools = (payload?.included ?? [])
    .filter((i) => i.type === "pool")
    .map((p) => ({
      name: p.attributes?.name ?? "pool",
      dex: p.relationships?.dex?.data?.id ?? null,
      reserveUsd: num(p.attributes?.reserve_in_usd),
      volume24hUsd: num(p.attributes?.volume_usd?.h24),
      priceChange24h: num(p.attributes?.price_change_percentage?.h24),
    }))
    .sort((x, y) => (y.reserveUsd ?? 0) - (x.reserveUsd ?? 0));
  return {
    name: a.name ?? null,
    symbol: a.symbol ?? null,
    address: a.address ?? null,
    priceUsd: num(a.price_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    priceChange24h: num(a.price_change_percentage?.h24),
    totalReserveUsd: num(a.total_reserve_in_usd),
    pools,
  };
}

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
