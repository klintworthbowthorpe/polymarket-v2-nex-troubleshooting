# Polymarket V2 & NEX Migration Troubleshooting Guide (2026)

A concise, live-verified engineering reference for Polymarket CLOB V2, Data API v2, and December 29, 2026 NEX migration errors affecting trading bots, data collectors, and custom API integrations.

> **Scope note:** Informational engineering reference only. Always verify contract addresses, allowance limits, and fee schedules against the official Polymarket documentation (`https://docs.polymarket.com`) and live order UI before signing transactions.

---

## 1. Exact Error & Symptom Lookup

| Exact Error / Symptom | Likely Cause | Fix |
|---|---|---|
| `HTTP 410` `{"error":"CLOB price history has been retired","migration":"https://data-api.polymarket.com/v2/prices-history",...}` on `GET /prices-history` or `POST /batch-prices-history` | Legacy CLOB price-history endpoints permanently retired | Migrate to `GET https://data-api.polymarket.com/v2/prices-history` (see Section 2) |
| `HTTP 400` `{"error":"'market' is not a query param on this API...","code":"invalid_request"}` | Passed legacy `market=<condition_id>` to Data API v2 | Pass `tokenId` or `token_id` (the CLOB outcome token ID) instead |
| `HTTP 400` `{"error":"required query param 'token_id' not provided","code":"invalid_request","parameter":"token_id"}` | Missing `token_id` / `tokenId` query param | Include `tokenId=<clob_outcome_token_id>` |
| `HTTP 400` `{"error":"provide a time component: 'start' (with optional 'end'), 'interval', or 'as_of'","code":"invalid_request"}` | Passed legacy `startTs` / `endTs` params | Replace with `start` / `end` (Unix seconds), `interval`, or `as_of` |
| `HTTP 404` `{"error":"fee rate not found for market"}` on `GET /fee-rate?token_id=...` | Placeholder, invalid, or non-CLOB ID passed instead of a CLOB outcome token ID | Fetch live `clobTokenIds` from Gamma API first, then query `GET https://clob.polymarket.com/fee-rate?token_id=<token_id>` |
| `UNKNOWN_CLOB_AUTH_FAILURE` / `ExchangeV3 operator approval is false` / `collateral allowance is 0` | Legacy approval scripts approved V1 contracts or raw `USDC.e` instead of `ExchangeV3` & `pUSD` | Wrap `USDC.e` → `pUSD` (`0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB`) and check `ExchangeV3` (`0xe3333700cA9d93003F00f0F71f8515005F6c00Aa`) approvals directly |
| `POLY_1271` rejection / `"maker address not allowed"` / `sign-typed-data` returns `APPROVED` with `signature: null` | Deposit Wallet accounts (`signatureType: 3`) require ERC-1271 / ERC-7739 `TypedDataSign` wrapping where the deposit wallet is both `maker` and `signer` | Deploy the deposit wallet on-chain if counterfactual, and sign via V2 SDK (`@polymarket/clob-client-v2` / `py-clob-client-v2`) using `signatureType: 3` |
| `order_version_mismatch` | Legacy V1 SDK (`py-clob-client < 0.35.x`) or hand-built V1 order struct / EIP-712 domain v1 | Drop `nonce`, `feeRateBps`, `taker`; switch to V2 SDK (`order_to_json_v2`, EIP-712 domain v2, `timestamp` in ms, `metadata`, `builder`) |
| Order book desync / `msg.hash === ""` *(Dec 29, 2026 NEX)* | NEX removes live hash computation and clears the `hash` field on order book messages | Track monotonic `epoch` and `seq` in `book` and `price_changes[]`; resync from REST snapshot on `epoch` change or `seq` gap |
| Order rejected for insufficient allowance despite partial allowance *(Dec 29, 2026 NEX)* | NEX enforces mandatory **maximum** `pUSD` token approval | Set max `pUSD` allowance **only on an isolated bot float wallet** holding limited capital (never a main treasury wallet) |

---

## 2. Live-Verified Migration: `prices-history` (`HTTP 410` → Data API v2)

Probed against live endpoints on **2026-12-26 UTC**:

### Deprecated (both return `HTTP/2 410`)
```text
GET  https://clob.polymarket.com/prices-history?market=<id>&startTs=<unix>&endTs=<unix>
POST https://clob.polymarket.com/batch-prices-history
```
Exact live response body:
```json
{"error":"CLOB price history has been retired","migration":"https://data-api.polymarket.com/v2/prices-history","docs":"https://docs.polymarket.com/market-data/prices-order-books"}
```

### Current Replacement
```text
GET https://data-api.polymarket.com/v2/prices-history?tokenId=<clob_token_id>&start=<unix>&end=<unix>
```

**Accepted query parameters** (verbatim from live `HTTP 400` validation response):
- `tokenId` / `token_id` *(required)*
- `start`, `end` (Unix timestamps)
- `interval`
- `bucketSeconds` / `bucket_seconds`
- `asOf` / `as_of`
- `limit`, `cursor`

**Response envelope (cursor-paginated):**
```json
{"data":[],"pagination":{"limit":10000,"offset":0,"has_more":false,"next_cursor":null}}
```

**Quick migration checklist:**
1. Switch host from `clob.polymarket.com` to `data-api.polymarket.com`.
2. Replace `market` with `tokenId` (or `token_id`).
3. Replace `startTs` / `endTs` with `start` / `end` (or `interval` / `as_of`).
4. Read points from `resp["data"]` and follow `resp["pagination"]["next_cursor"]` when `has_more` is `true`.

---

## 3. December 29, 2026 NEX Hard-Switch Checklist (~15:00–16:00 UTC)

Two breaking behaviors scheduled to take effect for NEX infrastructure:

1. **Order book `hash` cleared (`""`)**
   - Any WebSocket listener doing `if (msg.hash !== localHash) resync()` will either reconnect-loop or silently drift.
   - Switch to monotonic validation on **`epoch`** and **`seq`** across `book` and `price_changes[]`. Trigger a REST order book snapshot resync whenever `epoch` changes or `seq` skips.
2. **Mandatory maximum `pUSD` approval**
   - Partial allowances are rejected even when `allowance >= order_cost`.
   - Security hygiene: never set unlimited approval on a cold/main wallet. Keep only the active trading float in a dedicated bot wallet.

---

## 4. Contract Addresses, Order Schema & Dynamic Fees (Polygon Mainnet)

Always double-check against official Polymarket docs before sending any on-chain transaction:

| Component | Polygon Address |
|---|---|
| `pUSD` (Polymarket USD collateral, 1:1 USDC) | `0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB` |
| `ExchangeV3` (Protocol V2 order book settlement) | `0xe3333700cA9d93003F00f0F71f8515005F6c00Aa` |

**EIP-712 / Order Struct Changes (V2):**
- **Removed from signed hash:** `nonce`, `feeRateBps`, `taker`
- **Added / updated:** `timestamp` (milliseconds, e.g. `int(time.time() * 1000)`), `metadata`, `builder`
- **Signature Type 3 (`POLY_1271`):** Used by Deposit Wallets created post-May 2026 (ERC-7739 `TypedDataSign` wrapping, validated via `isValidSignature`).

**Dynamic Taker Fees (makers pay `0`):**
```text
Fee = C × feeRate × p × (1 - p)
```
Where `C` = share count, `p` = share price in `(0, 1)`, and `feeRate` = category/market coefficient. Fee peaks at `p = 0.50` (`p(1-p) = 0.25`) and approaches `0` near `0¢` and `100¢`.

Query live base fee per outcome token:
```bash
curl -s "https://clob.polymarket.com/fee-rate?token_id=<clob_token_id>"
# Example live response (2026-12-26 UTC): {"base_fee":1000}
```

---

## 5. One-Line Diagnostic Probes (Read-Only, Zero Keys)

```bash
# 1. Confirm clock & TLS latency to CLOB
curl -w "dns:%{time_namelookup} tcp:%{time_connect} tls:%{time_appconnect} ttfb:%{time_starttransfer}\n" \
  -o /dev/null -s https://clob.polymarket.com/time

# 2. Verify legacy 410 vs Data API v2 reachability
curl -s -o /dev/null -w "legacy_410=%{http_code}\n" \
  "https://clob.polymarket.com/prices-history?market=test&startTs=1700000000&endTs=1700003600"
curl -s -o /dev/null -w "v2_validation=%{http_code}\n" \
  "https://data-api.polymarket.com/v2/prices-history?tokenId=<clob_token_id>&start=1700000000&end=1700003600"

# 3. Check live fee-rate endpoint
curl -s "https://clob.polymarket.com/fee-rate?token_id=<clob_token_id>"
```

---

## 6. Sources & Verification Notes

- Live HTTP responses captured directly from `clob.polymarket.com` and `data-api.polymarket.com` on **2026-12-26 UTC** (`docs.polymarket.com/market-data/prices-order-books`).
- Ecosystem contract & migration cross-checks: `pUSD` (`0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB`), `ExchangeV3` (`0xe3333700cA9d93003F00f0F71f8515005F6c00Aa`), `signatureType: 3` (`POLY_1271` / ERC-7739).
- Field issue references: `aleks-drozy/polymarket-favourite-bias#1` (`HTTP 410`), `BullpenFi/bullpen-cli-releases#30` (`UNKNOWN_CLOB_AUTH_FAILURE` / `ExchangeV3`), `MetaMask/metamask-docs#3094` (`POLY_1271`).
