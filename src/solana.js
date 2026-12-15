// Solana mainnet reads over JSON-RPC: mint authorities/supply and wallet
// token balances. Read-only; TailGuard never asks for keys or signatures.
export class Solana {
  constructor({ rpcUrl = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com", fetchImpl = fetch } = {}) {
    this.rpcUrl = rpcUrl;
    this.fetch = fetchImpl;
    this.id = 0;
  }

  async call(method, params) {
    const res = await this.fetch(this.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++this.id, method, params }),
    });
    if (!res.ok) throw new Error(`Solana RPC ${method} -> HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(`Solana RPC ${method}: ${json.error.message}`);
    return json.result;
  }

  // Mint account: supply, decimals, mint/freeze authority (null = renounced).
  async mintInfo(mint) {
    const r = await this.call("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
    const info = r?.value?.data?.parsed?.info;
    if (!info) return null;
    return {
      supply: info.supply,
      decimals: info.decimals,
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      isInitialized: info.isInitialized ?? null,
    };
  }

  // SPL token balances owned by a wallet (both token programs).
  async walletTokens(owner) {
    const programs = [
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    ];
    const out = [];
    for (const programId of programs) {
      const r = await this.call("getTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed" }]);
      for (const acc of r?.value ?? []) {
        const info = acc.account?.data?.parsed?.info;
        const amount = info?.tokenAmount?.uiAmount;
        if (info?.mint && amount > 0) out.push({ mint: info.mint, amount, decimals: info.tokenAmount.decimals });
      }
    }
    return out;
  }

  async solBalance(owner) {
    const r = await this.call("getBalance", [owner]);
    return (r?.value ?? 0) / 1e9;
  }
}

export const isSolanaAddress = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(s || "").trim());
