# Polymarket V2 & NEX Migration Troubleshooting Guide (2026)

A concise, source-backed quick reference for common Polymarket CLOB V2 and December 29, 2026 NEX migration errors affecting trading bots, data scripts, and custom API integrations.

> **Scope note:** Informational engineering reference only. Always verify contract addresses, allowance limits, and fee coefficients against the official Polymarket documentation and live order UI before signing transactions.

---

## 1. Quick Error Lookup

| Error / Symptom | Likely Cause | Fix |
|---|---|---|
| `HTTP 410 Gone` on `GET https://clob.polymarket.com/prices-history` | Legacy CLOB price-history route was permanently retired | Migrate to `GET https://data-api.polymarket.com/v2/prices-history` (see Section 2) |
| `HTTP 400` on `/v2/prices-history` when passing `startTs` / `endTs` | Legacy query parameter names rejected on v2 endpoint | Use `tokenId` (or `token_id`), `start`, and `end` (Unix timestamps), plus optional `interval` / `bucket_seconds` |
| `UNKNOWN_CLOB_AUTH_FAILURE` / `ExchangeV3 operator approval is false` / `collateral allowance is 0` | Legacy approval scripts (e.g. `approve --yes`) only approved V1 contracts or raw `USDC.e`, not V2/V3 Exchange & `pUSD` | Wrap `USDC.e` (`0x2791...`) → `pUSD` (`0xC011...`) and verify ExchangeV3 operator approval & `pUSD` allowance directly |
| `POLY_1271` rejection / `sign-typed-data` returns `APPROVED` with `signature: null` | EIP-712 domain / smart-wallet (ERC-1271) mismatch between legacy signer config and V2/V3 exchange domain | Update EIP-712 domain & order struct to match V2/V3 (`@polymarket/clob-client-v2` / `py-clob-client-v2`) or update agent-wallet signer integration |
| `order_version_mismatch` | Signing orders with deprecated V1 SDK or V1 order struct | Remove `nonce`, `feeRateBps`, and `taker` from the signed order hash; upgrade to V2 SDK (`timestamp` ms, `metadata`, `builder`) |
| Order book desync / `hash` is empty string `""` *(Dec 29, 2026)* | NEX deprecates the `hash` field on order book messages | Track message ordering and trigger resyncs using `epoch` and `seq` in `book` and `price_changes[]` |
| Order rejected for insufficient allowance despite enough partial allowance *(Dec 29, 2026)* | NEX enforces mandatory **maximum** `pUSD` token approval | Update `pUSD` allowance on the exchange contract to max **only on a dedicated float wallet** holding limited trading capital |

---

## 2. `clob.polymarket.com/prices-history` → `HTTP 410 Gone`

Retrying the old CLOB URL or refreshing API credentials will not resolve an HTTP `410`.

```text
Deprecated: GET https://clob.polymarket.com/prices-history?market=<id>&startTs=<unix>&endTs=<unix>
Current:    GET https://data-api.polymarket.com/v2/prices-history?tokenId=<token_id>&start=<unix>&end=<unix>
```

**Migration checklist:**
1. Switch base host from `clob.polymarket.com` to `data-api.polymarket.com`.
2. Replace `startTs` / `endTs` with `start` / `end` (Unix seconds) to avoid `HTTP 400`.
3. Update response parsing — v2 wraps returned records inside a root `data` field.
4. Do not assume deep legacy history from this endpoint; high-fidelity minute-level lookback is capped (plan local snapshotting if you need longer windows).

---

## 3. December 29, 2026 NEX Hard-Switch Checklist (~15:00–16:00 UTC)

Two breaking changes are scheduled to take effect for NEX infrastructure:

1. **Order book `hash` cleared (`""`)**
   - Any WebSocket listener checking `msg.hash !== localHash` will either spam reconnects or silently go stale.
   - Switch to monotonic validation on **`epoch`** and **`seq`** across `book` and `price_changes[]` events. Resync via REST snapshot whenever `epoch` changes or a `seq` gap appears.
2. **Mandatory Max `pUSD` Approval**
   - Partial allowances are rejected even when `allowance >= order_cost`.
   - Security hygiene: never grant unlimited approval on a main cold/treasury wallet. Isolate only the active trading float inside a dedicated bot wallet.

---

## 4. EIP-712 Order Struct & Dynamic Taker Fees

Under V2:
- **Dropped from the signed order hash:** `nonce`, `feeRateBps`, `taker`.
- **Added / updated:** `timestamp` (milliseconds), `metadata`, `builder`.
- **Dynamic taker fee formula** (protocol-calculated at match time, makers pay `0` and receive rebates where applicable):

```text
Fee = C × feeRate × p × (1 - p)
```

Where `C` is share count, `p` is share price in `(0, 1)`, and `feeRate` is the market/category fee coefficient. Fee peaks at `p = 0.50` (`p(1-p) = 0.25`) and approaches `0` near `0¢` and `100¢`.

---

## 5. Sources & Verification Notes

- Field reports tracked from public GitHub issues including `aleks-drozy/polymarket-favourite-bias#1` (`HTTP 410` & `start`/`end`), `BullpenFi/bullpen-cli-releases#30` (`UNKNOWN_CLOB_AUTH_FAILURE` / `ExchangeV3 operator approval is false`), and `MetaMask/metamask-docs#3094` (`POLY_1271`).
- V2 / NEX contract and December 29, 2026 change notices compiled from public Polymarket ecosystem migration documentation (Dec 2026).

---

## Non-Custodial Migration Help (Optional)

If your bot or read-only monitor broke on V2 / NEX (REST `410`, WebSocket `epoch`/`seq` resync, or SDK upgrade), I handle **non-custodial, asynchronous fixes only** — you strip private keys and strategy logic, and receive a minimal Git diff (or a monitor deployed to your own GitHub Actions / Cloudflare Workers).

- Settlement: Polygon `USDC` / `USDC.e`
- Contact: `hello@klintworthbowthorpe.cv`
- GitHub: `https://github.com/klintworthbowthorpe`
