# Omnix Storefront (`omnix-storefront`)

**Self-Hosted Web Showcase, Collector Portal, and Direct E-Commerce Gateway for Numismatics, Philately, and Historical Collectibles**

`omnix-storefront` serves as the 24/7 public **Shop Floor** in the four-application **Omnix Commerce Ecosystem**:

1. **Omnix Desktop (`omnix`):** Local offline-first SQLite warehouse and master catalog (reference catalog, physical copies, grading, lots, sets, EZEntry intake, and Companion mobile sync).
2. **Omnix BackOffice (`omnix-backoffice`):** Desktop/daemon commercial desk owning immutable SKUs (`COIN-10001`, ...), inquiry replies, fulfillment & PDF labels/packing slips/invoices, Margin VAT reports, CMS authoring, API key rotation, and real-time sync.
3. **Omnix Storefront (`omnix-storefront`):** Public SvelteKit showcase, authenticated collector basket/checkout, image server, and monotonic ULID event queue.
4. **Omnix Pulse (`omnix-pulse`):** Read-only Android/iOS mobile monitor polling `GET /api/v1/pulse/health` for order alerts, zero-result search demand, and BackOffice sync parity.

---

## Key Capabilities

- **2-Column Numismatic Catalog (`/` & `/item/[id]`):**
  - Default **Country & Territory Index** landing view paired with **New Arrivals**, alphabetical country sidebar (`CatalogSidebar`), hierarchical monarch/era and specialty sections (`compareNumismaticSections`), category facets, and price-band filtering.
  - Empty-state filter recovery (`catalogFilters.ts`): clearing filters after switching departments (e.g., `Coins` + `Ireland` -> `Stamps`) retains the selected non-empty department (`Show All Stamps`) alongside a secondary `Clear All Filters` option.
  - Sticky `CatalogToolbar`, `HeaderSearchBar` (searching titles, SKUs, catalog codes such as `KM#`/`Spink`/`Pick`, years, and attributes), `AdvancedSearchModal`, gallery/list layout toggle, sorting, pagination, and `schema.org/Product` JSON-LD on `/item/[id]`.
- **Interactive Specimen Inspection (`CoinViewer` & `CoinLightboxModal`):**
  - Multi-image switcher (`Obverse` / `Reverse` / `Slab` / `Additional`) with interactive 2.5× pan/zoom and dynamic SVG fallback when un-illustrated.
- **Collector Accounts, Basket & Reservation Checkout:**
  - Verified collector registration and login (`/login`, `scrypt` password hashing, `HttpOnly` `SameSite=Lax` `omnix_session` cookies, 6-digit email verification/reset codes, and claiming pre-imported OCF customer profiles).
  - Persistent shopping basket (`/basket`, `StickyBasketBar`, `minimumBundleValue` enforcement) and `/checkout` with atomic 20-minute `CHECKOUT_LOCK` reservations (3 abandoned locks in 24h trigger a 24h cooldown).
  - Supported payment & ordering flows:
    - **Direct Inquiry / Reservation Hold (`InquiryModal`):** Ask item questions (`QUESTION`) or place direct holds (`PURCHASE`, max 3 active holds per buyer) with optional Terms & Conditions acknowledgement, honeypot protection, and rate limiting.
    - **PayPal Orders v2** (`/api/checkout/paypal/create` + `/api/checkout/confirm` server-side capture verification).
    - Approved **Pay by Invoice** (7-day `AWAITING_PAYMENT` window + automatic printable HTML Commercial Invoice at `/account/orders/[orderNumber]/invoice` and email delivery).
- **Pluggable Adapters, Shipping & Tax Plugins:**
  - Channel adapters (`AdapterRegistry`): `showcase` (`direct` alias) and `colnect` (`cln_<externalId>` catalog-anchored listings; disable via `COLNECT_ADAPTER_DISABLED=true`).
  - Calculation plugins (`PluginRegistry` / `plugin_config`): `shipping:flat-rate`, `tax:noop`, and `tax:fixed-rate`.
- **Content-Addressed SHA-256 Image Store (`ImageStore`):**
  - Deduplicated disk storage (`./data/images/ab/<sha256>.bin`) with `/api/v1/images/check`, `/api/v1/images`, and immutable cached `GET /api/v1/images/[hash]`.
- **Customizable CMS & Co-Branded Storefront Identity:**
  - 8 theme presets (`OMNIX_CLASSIC`, `DARK_VELVET`, `ROYAL_GOLD`, `HERITAGE_GOLD`, `ROYAL_NAVY`, `PHILATELIC_CRIMSON`, `SLATE_MODERN`, `MODERN_SLATE`) + custom accent hex override, customizable branding/logo, Markdown `/about`, `/terms` (with live shipping table), `/contact` pages, and persistent `OmnixBadge` attribution.
- **Real-Time BackOffice Synchronization & OCF Legacy Import:**
  - Monotonic ULID `sync_events` queue, Server-Sent Events stream (`GET /api/v1/sync/stream` with 20s heartbeat pings), Single-Source-of-Truth parity heartbeat (`POST /api/v1/sync/heartbeat`), and `POST /api/v1/migration/ocf` for bulk `omnix_common_v1` / `omnix_catalog_v1` restore/migration.

---

## Architecture & Security

- **Stack:** SvelteKit (`@sveltejs/adapter-node`), Svelte 5 Runes, Tailwind CSS v4, Drizzle ORM + `better-sqlite3` (WAL mode), `nodemailer`, Vitest.
- **Self-Hosted Deployment:** Multi-stage Node 22 Alpine `Dockerfile` and `docker-compose.yml` binding `127.0.0.1:${PORT:-3000}:3000` with `./data:/app/data` persistent volume (`./data/omnix-storefront.db` and `./data/images/`).
- **Privilege-Separated Bearer Authentication (`src/lib/server/auth/apiAuth.ts`):**
  - `OMNIX_API_KEY` (`omnix_sk_...`) grants administrative access to `/api/v1/*` endpoints (uses `crypto.timingSafeEqual`).
  - `PULSE_API_KEY` (`omnix_pk_...`) grants strictly read-only telemetry access **only** to `GET /api/v1/pulse/health`. Admin `omnix_sk_...` keys are rejected in Omnix Pulse, and `omnix_pk_...` keys cannot mutate listings, orders, customers, or configuration.
- **At-Rest Secret Encryption (`src/lib/server/security/encryption.ts`):** Encrypts `payment_methods_json`, `smtp_config_json`, `storefront_api_key_encrypted`, and `pulse_api_key_encrypted` with AES-256-GCM (`enc:v1:...`).

---

## SQLite Database Schema (`src/lib/server/db/schema.ts`)

| Table | Purpose |
| :--- | :--- |
| `storefront_config` | Singleton (`id = 1`) branding, theme, Markdown pages, shipping/price bands, encrypted SMTP/payment/API keys, sync telemetry |
| `listings` | Active, reserved, queued, sold, and ended listings with `pricing_json` and `item_json` |
| `images` | SHA-256 keyed binary metadata (`mime_type`, `size_bytes`, `storage_key`) |
| `sync_events` | Monotonic ULID event queue for BackOffice SSE/pull synchronization and acknowledgements |
| `adapter_credentials` | Encrypted credentials and status for registered channel adapters |
| `customers` | Collector accounts (`scrypt` password hash, verification status, Pay-by-Invoice flags, lock strike counters) |
| `customer_addresses` | Saved postal shipping addresses linked to `customers` |
| `customer_sessions` | `HttpOnly` session tokens stored as SHA-256 digests |
| `email_verification_codes` | Single-use 6-digit email verification & password-reset codes (15-min TTL, max 5 attempts) |
| `orders` | Checkout locks (`CHECKOUT_LOCK`), awaiting-payment invoices, paid/dispatched orders, tracking numbers |
| `order_items` | Line items linking `orders` to `inventory_item_id`, `listing_id`, `sku`, and primary image hash |
| `plugin_config` | Enabled state and JSON configuration for shipping and tax calculation plugins |

---

## Routes & API Endpoints

### Public & Collector Web Routes (`src/routes/`)
| Route | Description |
| :--- | :--- |
| `/` | 2-column faceted catalog, Country & Territory Index, New Arrivals, gallery/list views |
| `/item/[id]` | Item detail page (resolves by `slug`, `id`, or `inventoryItemId`) with `CoinViewer` & JSON-LD |
| `/about`, `/terms`, `/privacy`, `/contact` | Markdown CMS pages (`/terms` includes live configured shipping rates) and storefront Privacy Policy |
| `/robots.txt`, `/sitemap.xml` | Dynamic crawler rules and XML sitemap for public pages and active listings |
| `/basket` | Collector shopping basket with minimum order/bundle check |
| `/checkout` | Address selection, Shipping/Tax calculation, 20-minute lock checkout, PayPal/Invoice |
| `/login` | Collector sign-in, registration, 6-digit email verification, password reset |
| `/account` | Collector order history, saved addresses, password change, and Pay-by-Invoice approval request |
| `/account/orders/[orderNumber]/invoice` | Printable HTML Commercial Invoice (`INV-...`) with BACS/IBAN remittance details |

### BackOffice & Mobile Telemetry API (`/api/v1/*`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Full 3-tier health, sales metrics, zero-result searches, and BackOffice sync telemetry (`?refresh=true` bypasses 30s cache) |
| `GET` | `/api/v1/pulse/health` | Scoped read-only telemetry endpoint for Omnix Pulse (`PULSE_API_KEY` / `omnix_pk_...` only) |
| `GET`, `POST` | `/api/v1/auth/keys` | Key status / provisioning (`?ensurePulseKey=true`) and `storefront` or `pulse` Bearer key rotation |
| `GET`, `PUT` | `/api/v1/storefront` | Read or update Storefront CMS branding, themes, Markdown pages, payment gateways, SMTP, and email templates |
| `GET` | `/api/v1/adapters/capabilities` | Registered channel adapters (`showcase`/`direct`, `colnect`) and capabilities |
| `GET`, `PUT` | `/api/v1/plugins` | List and configure shipping/tax plugins (`shipping:flat-rate`, `tax:noop`, `tax:fixed-rate`) |
| `POST` | `/api/v1/system/test-email` | Send diagnostic test email through configured SMTP relay or webhook |
| `POST` | `/api/v1/images/check` | Check missing SHA-256 hashes before uploading images |
| `POST` | `/api/v1/images` | Upload image binary (base64 JSON, multipart, or raw binary with `X-Image-Sha256`) |
| `GET` | `/api/v1/images/[hash]` | Serve stored specimen image by SHA-256 hash |
| `GET`, `POST`, `DELETE` | `/api/v1/listings` | List (`?status=`), publish/upsert single listing, or purge listings/orders/customers (`?purge=true`) |
| `POST` | `/api/v1/listings/batch` | Atomic SQLite batch listing publish/update |
| `GET`, `PUT`, `DELETE` | `/api/v1/listings/[id]` | Inspect, update price/metadata, or withdraw/purge (`?purge=true`) a listing |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/v1/customers` | List collectors & addresses, bulk restore (`POST`), approve invoice / block / reset password (`PATCH`), or purge (`DELETE ?purge=true`) |
| `GET`, `POST`, `PATCH`, `DELETE` | `/api/v1/orders` | List orders & items, bulk restore (`POST`), update payment/dispatch/tracking or send invoice (`PATCH`), or purge (`DELETE ?purge=true`) |
| `GET`, `POST` | `/api/v1/sync/updates`, `/api/v1/sync/ack` | Monotonic ULID event feed (`since=evt_...`) and acknowledgement |
| `GET` | `/api/v1/sync/stream` | Real-time Server-Sent Events (`event: sync`) with 20s `PING` keepalive |
| `POST` | `/api/v1/sync/heartbeat` | Receive BackOffice parity metrics and master DB backup age telemetry |
| `PUT`, `GET` | `/api/v1/backup/vault`, `/api/v1/backup/vault/status`, `/api/v1/backup/vault/latest` | Encrypted BackOffice backup vault upload (up to 64 MB), status check, and latest snapshot download |
| `POST` | `/api/v1/migration/ocf` | Import `omnix_common_v1` / `omnix_catalog_v1` items, images, CMS pages, customers, addresses, and orders |

### Collector & Public Web API (`/api/*`)
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/inquiries` | Submit item inquiry (`QUESTION`) or direct reservation hold (`PURCHASE`, max 3 active holds) |
| `POST`, `DELETE` | `/api/auth/{register,login,logout,verify-email,resend-code,forgot-password,reset-password,presence}` | Collector authentication, email verification codes, password resets, and active session presence |
| `GET`, `PATCH`, `POST`, `DELETE` | `/api/account`, `/api/account/addresses` | Profile edits, invoice approval requests, and saved postal address management |
| `POST` | `/api/checkout`, `/api/checkout/paypal/create`, `/api/checkout/confirm`, `/api/checkout/presence` | Acquire 20-minute `CHECKOUT_LOCK`, create/verify PayPal Orders v2, finalize `PAID` or `AWAITING_PAYMENT` (`INVOICE`) orders |
| `POST` | `/api/webhooks/paypal` | Signature-verified PayPal webhook safety net (`CHECKOUT.ORDER.APPROVED` and `PAYMENT.CAPTURE.COMPLETED`) for reconciling abandoned-tab captures |

---

## Environment Variables

| Variable | Description / Default |
| :--- | :--- |
| `PORT` / `HOST` | HTTP listen port (`3000`) and bind address (`0.0.0.0`) |
| `NODE_ENV` | `development`, `production`, or `test` |
| `PUBLIC_STOREFRONT_URL` | Canonical public URL used in links, JSON-LD, and emails |
| `DATABASE_URL` | Path to SQLite DB (default `./data/omnix-storefront.db`) |
| `IMAGE_STORAGE_DIR` | Content-addressed image folder (default `./data/images`) |
| `BODY_SIZE_LIMIT` | Maximum HTTP request payload size (e.g. `10M` in container) |
| `OMNIX_API_KEY` | Bootstrap BackOffice Bearer key (`omnix_sk_...`; overridden if rotated in DB) |
| `PULSE_API_KEY` | Bootstrap Omnix Pulse read-only Bearer key (`omnix_pk_...`) |
| `STOREFRONT_SECRET_KEY` | Master secret for AES-256-GCM DB column encryption (defaults to `OMNIX_API_KEY` if unset) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Fallback SMTP relay configuration (when not configured via BackOffice CMS) |
| `SMTP_WEBHOOK_URL`, `SMTP_WEBHOOK_SECRET` | Optional HTTP email relay webhook and HMAC-SHA256 secret (`X-Omnix-Signature`) |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, `PAYPAL_ENVIRONMENT` | Fallback PayPal Orders v2 & webhook verification credentials (`sandbox` or `production`) |
| `ALLOW_UNVERIFIED_PRODUCTION_PAYMENTS` | Dev/staging escape hatch (`true`); keep unset/`false` in production |
| `COLNECT_API_KEY`, `COLNECT_ADAPTER_DISABLED` | Optional Colnect adapter credentials / disable switch |

---

## Emergency API Key Recovery (Clearing DB-Stored Keys)

Once an API key is rotated via Omnix BackOffice (`POST /api/v1/auth/keys`), the AES-256-GCM encrypted key stored in `storefront_config` takes precedence over `OMNIX_API_KEY` (and `PULSE_API_KEY`) in `.env`.

If you lose access to the rotated Storefront admin key (for example, after restoring an older BackOffice backup or resetting your local workstation), clear the stored key columns in SQLite so Storefront falls back to the bootstrap `OMNIX_API_KEY` from `.env`:

### Option 1: Using `sqlite3` on the Host
```bash
sqlite3 ./data/omnix-storefront.db "UPDATE storefront_config SET storefront_api_key_encrypted = NULL, storefront_api_key_rotated_at = NULL, storefront_api_key_previous_encrypted = NULL, storefront_api_key_grace_until = NULL WHERE id = 1;"
```

### Option 2: Inside the Docker Container (no host `sqlite3` required)
The production image does not bundle the `sqlite3` CLI, so run the update with Node and `better-sqlite3`:

```bash
docker exec omnix-storefront node -e "const Database = require('better-sqlite3'); const db = new Database(process.env.DATABASE_URL || '/app/data/omnix-storefront.db'); db.prepare('UPDATE storefront_config SET storefront_api_key_encrypted = NULL, storefront_api_key_rotated_at = NULL, storefront_api_key_previous_encrypted = NULL, storefront_api_key_grace_until = NULL WHERE id = 1').run(); db.close();"
```

### Option 3: Remote Helper Script (Linux)
From a Linux workstation with SSH access to the host, use `scripts/clear-api-keys.sh` (requires an explicit `--storefront`, `--pulse`, or `--all` flag):

```bash
./scripts/clear-api-keys.sh --storefront deploy@shop.example.com
./scripts/clear-api-keys.sh --all omnix-prod
./scripts/clear-api-keys.sh --pulse --no-restart --dry-run deploy@shop.example.com
```

### Clearing the Omnix Pulse Key *(Optional)*
To also clear the DB-stored read-only Pulse key (`omnix_pk_...`) and revert to `PULSE_API_KEY` in `.env` (or let BackOffice provision a fresh one):

```bash
sqlite3 ./data/omnix-storefront.db "UPDATE storefront_config SET pulse_api_key_encrypted = NULL WHERE id = 1;"
```

### After Clearing
1. **Immediate fallback:** Storefront reads the key from SQLite on each request, so the `.env` `OMNIX_API_KEY` works immediately without a restart. If repeated failed attempts triggered the 15-minute `429 Too Many Requests` rate limit, restart the container (`docker compose restart storefront`) to clear it.
2. **Reconnect & re-rotate:** Paste the `.env` `OMNIX_API_KEY` into Omnix BackOffice (**Settings → Connectivity → Storefront & Pulse**), click **Save Connectivity**, and rotate the key again to store a fresh encrypted key in SQLite.
3. **Keep `STOREFRONT_SECRET_KEY` unchanged:** Do not change `STOREFRONT_SECRET_KEY` during recovery, as it also encrypts stored SMTP, PayPal, and Stripe configuration.

---

## Development, Type Checking & Testing

```bash
# Install dependencies
npm install

# Run Vitest unit & API integration tests
npm test

# Run SvelteKit sync + svelte-check diagnostics
npm run check

# Push Drizzle schema changes to SQLite
npm run db:push

# Build production Node bundle & start locally
npm run build
npm run dev
```

---

## License

Copyright (C) 2026 Robert Scott.

This project is licensed under the **GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`)** — see [LICENSE](LICENSE) for details.
