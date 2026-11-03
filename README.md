# Omnix Storefront (`omnix-storefront`)

**Standalone Web Showcase & Marketplace Gateway for Numismatics, Philately, and Historical Collectibles**

Built to implement [OMNIX_STOREFRONT_PROPOSAL.md](file:///home/robert/IdeaProjects/omnix-storefront/OMNIX_STOREFRONT_PROPOSAL.md) and integrate seamlessly with [OMNIX_STOREFRONT_INTEGRATION.md](file:///home/robert/IdeaProjects/omnix-storefront/OMNIX_STOREFRONT_INTEGRATION.md).

---

## Architectural Highlights

- **Mandatory Omnix Storefront Hub & Co-Branding:** Public showcase with customisable seller identity and permanent non-removable `Omnix Storefront` co-branding badges.
- **24/7 Cloud Sentinel & Event Queue:** Catches marketplace webhooks (e.g. eBay `ITEM.SOLD`) or direct buyer inquiries, marks items sold immediately, and queues monotonic events (`sync_events`) for desktop clients (like Omnix Desktop) to pull.
- **Standard Store Adapter Engine with Capabilities Discovery:** Pluggable adapter interfaces for **eBay**, **Colnect**, and **Direct Showcase Inquiry** with dynamic capabilities exposed via `GET /api/v1/adapters/capabilities`.
- **Content-Addressed Image Store (SHA-256):** Binary deduplication via `/api/v1/images/check` and `/api/v1/images`.
- **Svelte 5 Runes & Tailored UI:** High-resolution interactive two-sided specimen viewer (`CoinViewer.svelte`) with Obverse $\leftrightarrow$ Reverse flip toggle and deep zoom, category-aware faceted filtering (`FacetedFilter.svelte`), custom Terms & Conditions (`/terms`), and Contact/Inquiry modal (`/contact`).
- **£0/Month Edge Hosting:** Built with SvelteKit, Drizzle ORM (SQLite / Cloudflare D1), and Tailwind CSS.

---

## API Endpoints Overview

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Healthcheck, service version, listing count & adapter statuses |
| `GET` / `PUT` | `/api/v1/storefront` | Fetch or update seller branding, Terms (`/terms`), and Contact (`/contact`) |
| `GET` | `/api/v1/adapters/capabilities` | Return adapter capabilities, limits, listing formats, and specifics |
| `POST` | `/api/v1/images/check` | Content-addressed SHA-256 image deduplication check |
| `POST` | `/api/v1/images` | Upload image binary (keyed by SHA-256 hash) |
| `GET` | `/api/v1/images/[hash]` | Serve stored specimen image by SHA-256 hash |
| `GET` / `POST` | `/api/v1/listings` | List all active listings or publish a new listing to target channel |
| `GET` / `PUT` / `DELETE`| `/api/v1/listings/[id]` | Inspect, update price/details, or withdraw listing |
| `GET` | `/api/v1/sync/updates` | Monotonic cursor-based event pull (`since=evt_...`) |
| `POST` | `/api/v1/sync/ack` | Acknowledge processed event cursor |
| `POST` | `/api/webhooks/ebay` | 24/7 eBay notifications webhook receiver with signature validation |
| `POST` | `/api/inquiries` | Public collector inquiry submission with optional T&C acknowledgement |

---

## Development & Testing

```bash
# Install dependencies
npm install

# Run Vitest test suite
npm test

# Run SvelteKit type & component checks
npm run check

# Build production bundle
npm run build

# Start local dev server
npm run dev
```
