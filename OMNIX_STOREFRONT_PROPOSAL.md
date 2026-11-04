# Omnix Storefront (`omnix-storefront`): Standalone Web Showcase & Marketplace Gateway Specification

**Status:** Adopted Specification (Ready for Repository Initialization)  
**Date:** October 2026  
**Target Stack:** SvelteKit (Svelte 5 + TypeScript), Drizzle ORM (SQLite / Cloudflare D1), Tailwind CSS  
**Companion Documents:**  
- [`OMNIX_STOREFRONT_INTEGRATION.md`](../omnix/OMNIX_STOREFRONT_INTEGRATION.md) (Omnix Desktop Client Integration)  
- [`BACKOFFICE_IMPLEMENTATION_PLAN.md`](../omnix-backoffice/BACKOFFICE_IMPLEMENTATION_PLAN.md) (`omnix-backoffice` Background Service, SKU Authority & Commerce Desk Specification)

---

## 1. Executive Summary & Target Audience

**Omnix Storefront** (`omnix-storefront`) is an open-source, zero-maintenance web showcase and marketplace bridge built specifically for **hobby sellers and collectors** (numismatics, philately, and historical collectibles).

### Why Hobby Sellers Need a Dedicated Solution
Unlike commercial retail warehouses selling thousands of identical SKUs, **hobbyist collectors** sell intermittently—clearing out duplicate coins, downsizing a stamp album, or trading up for a higher grade:

1. **Zero Monthly Overhead is Mandatory:** A hobbyist might list five coins in January, nothing in February, and two in March. Paying £20–£50/month for Shopify, WooCommerce hosting, or Vercel Pro wipes out hobby margins and makes keeping a site online untenable during quiet months.
2. **Zero Payment, Tax, or Fraud Liability:** Hobbyists do not want to register merchant accounts, manage PCI compliance, fight credit card chargebacks, or calculate international VAT/sales tax. Offloading checkout to **eBay** (or peer-to-peer via **Colnect**) provides trusted escrow and buyer protection with zero legal headache.
3. **Open, Client-Agnostic REST API:** While designed alongside Omnix Desktop, `omnix-storefront` exposes a clean, standard JSON REST API. Any desktop catalog, CLI script, or inventory application can publish listings and pull sales events without lock-in.

### Core Architectural Pillars
1. **Mandatory Omnix Storefront Hub & Footer Attribution:** `omnix-storefront` is the mandatory gateway and public showcase for all published items—clients never bypass it to talk directly to external marketplaces, and every listed item is always published to the Storefront showcase (with external channels like eBay or Colnect acting as optional transactional checkout syndication on top). While sellers have full customization over their store branding, logo, Contact page, and Terms & Conditions without cluttering the header, **Omnix Storefront attribution** (*"Powered by Omnix Storefront"*) is permanently anchored in the site footer chrome.
2. **24/7 Cloud Sentinel & Pull Queue:** Desktop catalog apps run behind home NATs/firewalls and are frequently powered off. `omnix-storefront` stays online 24/7 on the edge to serve the public showcase, catch incoming marketplace webhooks (e.g. eBay `ITEM.SOLD`), immediately mark items sold on the website, and queue events until the desktop client connects to pull them.
3. **Pluggable Store Adapter Engine with Capabilities Discovery:** Exposes a unified `StoreAdapter` interface—starting with **eBay**, **Colnect**, and **Direct Showcase Inquiry**. Adapters declare their features and constraints via a **Capabilities / Provides API** (`GET /api/v1/adapters/capabilities`), allowing client apps to dynamically adapt their UI and pre-validate listings.
4. **Single Active Transaction Channel Principle & Item-Level Channel Routing:** To prevent double-selling race conditions on unique 1-of-1 collectibles, a single item is never listed simultaneously on multiple external transactional marketplaces. However, **each item can be assigned to an alternate store/channel on an item-by-item basis**. For example, items prohibited by eBay’s automated sanctions/keyword filters (such as coins from Iran, Qajar/Pahlavi Persian numismatics, or antique materials) can bypass eBay entirely and route to an alternate channel (e.g., Colnect, Delcampe, or the **Direct Showcase Store** with mail-order / PayPal invoice options). Because each unique specimen lives in exactly one active sales channel at any moment, there are zero inventory conflicts, zero sync lag races, and zero double-selling risks.
5. **£0/Month Commercial-Ready Edge Hosting:** Built with SvelteKit, deployable for **£0/month** on Cloudflare Pages + D1 + R2 (which explicitly permits commercial/selling activity on its free tier) or self-hosted via Docker.

```mermaid
flowchart TD
    subgraph Client ["Any Catalog Client (e.g. Omnix Desktop)"]
        PushAPI["Outbound Push (POST /api/v1/listings)"]
        PullAPI["Outbound Pull (GET /api/v1/sync/updates)"]
        CapCheck["Fetch Capabilities (GET /api/v1/adapters/capabilities)"]
    end

    subgraph StorefrontHub ["omnix-storefront (SvelteKit Full-Stack Service)"]
        direction TB
        API["SvelteKit API Routes (+server.ts)"]
        DB[(Drizzle ORM: SQLite / Cloudflare D1)]
        ImageStore[(R2 / Local Image Store by SHA-256)]
        WebUI["Svelte 5 Public Web Showcase"]
        AdapterEngine["Store Adapter Engine & Capabilities Registry"]
        
        API --- DB
        API --- ImageStore
        API --- AdapterEngine
        WebUI --- DB
        WebUI --- ImageStore
    end

    subgraph Adapters ["Channel Adapters"]
        EbayAdapter["eBay Adapter<br/>(OAuth2, Inventory API, EPS, Webhooks)"]
        ColnectAdapter["Colnect Adapter<br/>(Catalog Link, Wishlist Alert, 0% Fee P2P)"]
        ShowcaseAdapter["Showcase Inquiry Adapter<br/>(Direct Collector Contact)"]
        AdapterEngine --> EbayAdapter
        AdapterEngine --> ColnectAdapter
        AdapterEngine --> ShowcaseAdapter
    end

    subgraph Marketplaces ["External Marketplaces"]
        EBayService["eBay REST APIs"]
        EBayWebhooks["eBay Notifications / Webhooks"]
        ColnectService["Colnect Marketplace"]
    end

    PushAPI --> API
    PullAPI --> API
    CapCheck --> API

    EbayAdapter -->|Publish / Delist| EBayService
    EBayWebhooks -->|24/7 Webhook (Item Sold)| API
    ColnectAdapter -->|Catalog Listing & Poll| ColnectService
    API -->|Queue Sync Event| DB
```

---

## 2. Open REST API & Wire Protocol

### Endpoints Overview

| Endpoint | Method | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/v1/health` | `GET` | Bearer | Verify server health, API key validity, and adapter OAuth token status. |
| `/api/v1/storefront` | `GET` / `PUT` | Bearer | Fetch or update custom store branding, About page (`/about`), Terms & Conditions (`/terms`), and Contact page (`/contact`) configuration. |
| `/api/v1/adapters/capabilities` | `GET` | Bearer | Return capabilities, limits, and required fields for all configured adapters. |
| `/api/v1/images/check` | `POST` | Bearer | Send array of SHA-256 image hashes; returns which hashes are not yet stored on the server. |
| `/api/v1/images` | `POST` | Bearer | Upload new high-res image binary (keyed by SHA-256 hash) to R2/storage. |
| `/api/v1/listings` | `POST` | Bearer | Create or update a listing and publish via the selected marketplace adapter. |
| `/api/v1/listings/{id}` | `PUT` | Bearer | Update price, status, or details of an existing listing. |
| `/api/v1/listings/{id}` | `DELETE` | Bearer | Withdraw/end listing on the Storefront and active external marketplace. |
| `/api/v1/sync/updates` | `GET` | Bearer | Pull ordered stream of events (`ITEM_SOLD`, `INQUIRY_RECEIVED`, `LISTING_ERROR`) since cursor. |
| `/api/v1/sync/ack` | `POST` | Bearer | Acknowledge processed event cursor so the server can archive old events. |
| `/api/webhooks/ebay` | `POST` | Signature | Public 24/7 webhook receiver for eBay order and sale notifications. |

### Concrete JSON Payloads

#### 1. Publishing a Listing (`POST /api/v1/listings`)
```json
{
  "inventoryItemId": "inv_8f92a1c0-4b3d-4e1a-9c2b-112233445566",
  "targetChannel": "ebay",
  "pricing": {
    "askingPrice": 485.00,
    "currency": "GBP",
    "listingFormat": "FIXED_PRICE",
    "bestOffer": {
      "enabled": true,
      "autoAcceptPrice": 465.00,
      "minimumOfferPrice": 440.00
    }
  },
  "item": {
    "title": "1902 Great Britain Edward VII Gold Sovereign - Matte Proof",
    "categoryCode": "COINS",
    "countryCode": "GB",
    "countryName": "Great Britain",
    "section": "Milled Gold (Edward VII)",
    "set": "1902 Coronation Proof Set",
    "theme": "Coronations & Monarchs",
    "issueYear": 1902,
    "faceValue": "1 Sovereign",
    "conditionCode": "PF62",
    "conditionName": "Proof 62",
    "certification": {
      "service": "PCGS",
      "certNumber": "45891203",
      "grade": "PR62",
      "verificationUrl": "https://www.pcgs.com/cert/45891203"
    },
    "catalogReferences": [
      { "publisher": "KM", "code": "805" },
      { "publisher": "Spink", "code": "3969" }
    ],
    "dataSource": {
      "provider": "COLNECT",
      "externalId": "149823"
    },
    "attributes": {
      "metal": "Gold (.917)",
      "weightGrams": 7.988,
      "diameterMm": 22.05,
      "monarch": "Edward VII",
      "mint": "Royal Mint (London)"
    },
    "sellerNotes": "Attractive matte surfaces with crisp edge milling. Slab is scratch-free.",
    "imageHashes": [
      { "hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "role": "PRIMARY_OBVERSE", "caption": "Obverse" },
      { "hash": "8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4", "role": "REVERSE", "caption": "Reverse" }
    ]
  }
}
```

**Response (`201 Created`):**
```json
{
  "storefrontListingId": "lst_01J9A88B2C",
  "inventoryItemId": "inv_8f92a1c0-4b3d-4e1a-9c2b-112233445566",
  "status": "ACTIVE",
  "showcaseUrl": "https://coins.example.co.uk/item/lst_01J9A88B2C",
  "channelResult": {
    "channel": "ebay",
    "externalListingId": "123456789012",
    "externalUrl": "https://www.ebay.co.uk/itm/123456789012"
  }
}
```

#### 2. Pulling Updates (`GET /api/v1/sync/updates?since=evt_01J90001`)
```json
{
  "cursor": "evt_01J90045",
  "hasMore": false,
  "events": [
    {
      "eventId": "evt_01J90042",
      "timestamp": "2026-10-30T14:22:10Z",
      "type": "ITEM_SOLD",
      "inventoryItemId": "inv_8f92a1c0-4b3d-4e1a-9c2b-112233445566",
      "channel": "ebay",
      "externalListingId": "123456789012",
      "saleDetails": {
        "soldPrice": 470.00,
        "currency": "GBP",
        "buyerHandle": "numis_collector_uk",
        "externalOrderId": "22-98765-43210",
        "notes": "Sold via Best Offer"
      }
    },
    {
      "eventId": "evt_01J90045",
      "timestamp": "2026-10-30T15:05:00Z",
      "type": "INQUIRY_RECEIVED",
      "inventoryItemId": "inv_3c44b2a1-9012-4d3e-8f11-998877665544",
      "channel": "showcase",
      "inquiryDetails": {
        "senderName": "Arthur Pendelton",
        "senderEmail": "arthur@example.co.uk",
        "message": "Would you accept £110 via bank transfer at the London Coin Fair next Saturday?"
      }
    }
  ]
}
```

#### 3. Content-Addressed Image Deduplication (`/api/v1/images/check`)
Images are stored and referenced by their **SHA-256 hash**:
* Client sends `POST /api/v1/images/check` with `{"hashes": ["e3b0c4...", "8f4343..."]}`.
* Server replies `{"missing": ["8f4343..."]}`.
* Client only uploads the missing binary via `POST /api/v1/images`, making subsequent updates or re-listings instantaneous.

#### 4. Storefront Branding, About, Terms & Conditions, and Contact Configuration (`PUT /api/v1/storefront`)
Sellers can customise their storefront branding, About page (`/about`), Terms & Conditions page (`/terms`), and Contact page (`/contact`) directly from Omnix Desktop (or any API client). Any logo or hero banner images use the same content-addressed `/api/v1/images` store:
```json
{
  "branding": {
    "storeName": "Albion Numismatics & Philately",
    "tagline": "Curated British & Commonwealth Sovereign Duplicates",
    "logoImageHash": "a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0",
    "heroBannerImageHash": null,
    "themePreset": "OMNIX_CLASSIC",
    "accentColorHex": "#1976D2"
  },
  "aboutPage": {
    "headline": "About Albion Numismatics & Philately",
    "bodyMarkdown": "Established by passionate collectors, Albion Numismatics & Philately is dedicated to the study, preservation, and curation of historical British and Commonwealth coinage, banknotes, and classic philately.\n\n### Our Collecting Philosophy\nAll items are personally authenticated and guaranteed genuine for life.\n\n### Trade Memberships\nMember of the British Numismatic Trade Association (BNTA) and Royal Numismatic Society (RNS)."
  },
  "contactPage": {
    "headline": "Contact & Bourse Schedule",
    "bodyMarkdown": "Member of the British Numismatic Trade Association (BNTA). Available by appointment at the London Coin Fair (Novotel West) and Midland Coin Fair.",
    "publicEmail": "enquiries@albioncoins.example.co.uk",
    "locationSummary": "Surrey, United Kingdom",
    "enableGeneralInquiryForm": true
  },
  "termsPage": {
    "headline": "Terms & Conditions of Sale",
    "termsMarkdown": "### Authenticity Guarantee\nAll coins and stamps are guaranteed genuine for life...\n\n### Grading Standards\nBritish coins are graded to traditional UK standards alongside Sheldon equivalents...",
    "shippingAndReturnsMarkdown": "### Insured Dispatch & Returns\nUK orders over £100 ship via **Royal Mail Special Delivery Guaranteed by 1pm**. 14-day no-quibble return privilege on all raw and slabbed items in original holders.",
    "requireTermsAcknowledgementOnInquiry": true
  }
}
```
> [!IMPORTANT]
> **Omnix Brand Identity, Logo Mark & Palette Harmonization:**  
> The storefront defaults to **Omnix Classic**, precisely matching the Omnix desktop application's Material 3 palette and top bar gradient. The top navigation bar adopts a gentle, balanced horizontal gradient (`linear-gradient(to right, #D8E6FD, #EBF2FD)`) with an ultra-soft bottom border (`rgba(4, 30, 73, 0.08)`), paired with bold dark navy titles (`#041E49`), soft slate-navy subtext (`#415F85`), no top-bar logo (clean store typography), and elevated white pill buttons for active navigation and Contact. Department filter tabs match Omnix's `secondaryContainer` token with active tabs highlighted in soft mint/teal (`#CCE8E4` bg / `#003730` text). The official Omnix ancient coin emblem (`OmnixLogo.svelte`) is reserved exclusively for the site favicon and persistent footer attribution (*"Powered by Omnix Storefront"*). Semantic badges across the storefront adopt desktop Omnix's tokens: Major Blue (`#E8F2FF` / `#003355`), Minor Green / Catalog Teal (`#CCE8E4` / `#003730` and `#EAF8F0` / `#1B402D`), and Overprint Amber Gold (`#FDF7EB` / `#5A4A29`). Omnix attribution remains mandatory and non-removable.

---

## 3. Security & Authentication Model

1. **Client <-> Storefront Authentication:**
   * Protected via a static **256-bit Bearer API Token** (`Authorization: Bearer omnix_sk_...`) configured in the Storefront's environment secrets.
   * All `/api/v1/*` endpoints reject unauthenticated requests with `401 Unauthorized`.
2. **Marketplace Credentials Isolation:**
   * External marketplace credentials (eBay Client ID/Secret/Refresh Token, Colnect API credentials) reside **exclusively on the Storefront server** in environment secrets or encrypted server tables.
   * Public site visitors only access read-only catalog views and public listing links.
3. **Webhook Signature Verification:**
   * Inbound webhooks (`/api/webhooks/ebay`) verify the cryptographic signature header (`X-EBAY-SIGNATURE`) against eBay's public key before mutating state.

---

## 4. Standard Store API & Adapter Engine

The Storefront service provides an internal abstraction layer (`StoreAdapter`) so clients speak a single normalized protocol while the Storefront translates schemas for each external marketplace.

```
+-----------------------------------------------------------------------+
|                           Storefront Core                             |
+-----------------------------------------------------------------------+
                                    |
                      +-------------+-------------+
                      |   StoreAdapter Interface  |
                      +---------------------------+
                      | + provides(): Capabilities|
                      | + publishListing()        |
                      | + updateListing()         |
                      | + endListing()            |
                      | + handleWebhook()         |
                      | + pollOrders()            |
                      +-------------+-------------+
                                    |
        +---------------------------+---------------------------+
        |                           |                           |
+--------------------+     +--------------------+     +--------------------+
|    EbayAdapter     |     |   ColnectAdapter   |     |  ShowcaseAdapter   |
+--------------------+     +--------------------+     +--------------------+
| - eBay REST OAuth2 |     | - Catalog ID link  |     | - Public showcase  |
| - Inventory API v1 |     | - Wishlist alert   |     | - Direct inquiry   |
| - EPS Image Proxy  |     | - 0% fee P2P sync  |     | - Reservation hold |
| - 24/7 Webhooks    |     +--------------------+     +--------------------+
+--------------------+
```

### The Capabilities / Provides Contract (`StoreAdapter.ts`)

```typescript
export interface AttributeRequirement {
  key: string;
  label: string;
  categoryCodes: string[]; // e.g. ["COINS", "BANKNOTES"]
  required: boolean;
}

export interface StoreCapabilities {
  adapterId: string;                 // e.g. "ebay", "colnect", "showcase"
  displayName: string;               // e.g. "eBay UK / US"
  isConfigured: boolean;             // Whether seller credentials/tokens are valid
  listingFormats: ('FIXED_PRICE' | 'BEST_OFFER' | 'AUCTION')[];
  imagePolicy: {
    maxPhotos: number;               // e.g. 24 for eBay, 5 for Colnect, 99 for Showcase
    maxFileSizeBytes: number;
    allowedMimeTypes: string[];
  };
  descriptionFormat: 'PLAIN_TEXT' | 'HTML' | 'MARKDOWN';
  supportedCurrencies: string[];     // ["GBP", "USD", "EUR"]
  features: (
    | 'AUTO_DELIST_ON_SOLD'
    | 'OFFERS_ENABLED'
    | 'BUYER_INQUIRY'
    | 'CATALOG_TIED_LISTING'
    | 'SWAP_ENABLED'
  )[];
  requiredDataSource?: string;       // e.g. "COLNECT" if channel requires a specific catalog ID
  requiredItemSpecifics: AttributeRequirement[];
}

export interface StoreAdapter {
  readonly adapterId: string;
  provides(): Promise<StoreCapabilities>;
  publishListing(payload: ListingPayload): Promise<ChannelListingResult>;
  updateListing(externalListingId: string, payload: ListingPayload): Promise<ChannelListingResult>;
  endListing(externalListingId: string, reason: 'SOLD' | 'WITHDRAWN'): Promise<void>;
  handleWebhook?(request: Request): Promise<SyncEvent[]>;
  pollUpdates?(): Promise<SyncEvent[]>;
}
```

---

## 5. Channel Adapters Specification

### A. eBay Adapter (`EbayAdapter.ts`)
1. **OAuth2 Flow & Refreshing:** Manages seller eBay OAuth2 refresh tokens automatically on the server.
2. **Category & Specifics Mapping:** Maps normalized collectible fields (Category, Country, Metal, Year, Grade, Certification) into eBay Category IDs and Item Specifics.
3. **Multi-Image Uploads:** Serves public content-addressed image URLs to eBay Picture Services (EPS).
4. **Instant Delist Synchronization:** Calls eBay's Inventory/Offer API to end listings immediately when withdrawn by the seller.
5. **Inbound Webhook Receiver:** Processes eBay Marketplace Account & Fulfillment notifications (`ORDER.CREATED`, `ITEM.SOLD`), immediately marking the item `SOLD` in the Storefront DB and appending an `ITEM_SOLD` event to the sync queue.

### B. Colnect Adapter (`ColnectAdapter.ts`)
1. **Catalog-Anchored Listing:** Uses `item.dataSource.externalId` (`provider: "COLNECT"`) to attach the seller's condition grade, quantity, and asking price directly to Colnect's master catalog entry—requiring zero manual description writing.
2. **Automated Wishlist Matching:** Triggers Colnect's want-list notification system to alert collectors worldwide seeking that exact item.
3. **0% Commission Model:** Supports hobbyist peer-to-peer sales without percentage transaction fees.
4. **Order/Inquiry Polling:** Periodically polls Colnect marketplace messages/orders and emits `INQUIRY_RECEIVED` or `ITEM_SOLD` sync events.

### C. Showcase Inquiry Adapter (`ShowcaseAdapter.ts`)
1. **Direct Showcase & Alternate Store Channel:** Serves as the transaction channel for items sold directly from the collector's site without third-party marketplace commissions, intermediary restrictions, or listing fees.
2. **Platform-Restricted Numismatics Solution:** Fully accommodates items rejected by eBay’s automated OFAC/sanctions keyword filters (such as Persian coins, Qajar and Pahlavi issues, and Iranian historical coinage). By routing these items to `targetChannel: "showcase"`, the seller showcases the specimen legally and safely without platform blocks or risk of account penalties.
3. **Traditional Offline & Non-Basket Ordering Workflows:**
   - Accommodates traditional numismatic buying practices without forcing buyers through a complex cart or account registration:
     > *"If for whatever reason you are not able or comfortable in using the basket system pop a list in the post with a cheque or postal order or ask for a paypal payment request i'm very happy to do it that way anything to make it easier to buy the coins of your choice and you wont be the only one to do it this way."*
   - Buyers can select their preferred payment method directly via the **Direct Order / Reserve Specimen** flow:
     - **PayPal Payment Request:** Buyer inputs their email; seller issues a direct PayPal payment request / invoice.
     - **Cheque or Postal Order by Post:** Generates a printable **Postal Order Slip** (specifying SKU, item title, agreed price, and seller postal address) to accompany the cheque in the mail.
     - **Bank Transfer (BACS):** Provides reference and IBAN/Faster Payments instructions upon submission.
4. **Specimen Reservation Lifecycle (`RESERVED` / `ON_HOLD`):**
   - When a collector posts a cheque or requests an invoice, the listing status updates from `ACTIVE` $\rightarrow$ `RESERVED` (emitting an `ITEM_RESERVED` sync event).
   - The public storefront disables the buy button and displays a **"Reserved — Pending Payment"** badge, preventing race conditions or double-commitments while the mail travels.
   - Upon payment clearance, the seller transitions the item to `SOLD`. If payment is not received within a set hold window (e.g. 7–10 days), the seller can release the reservation back to `ACTIVE` with one click in Omnix Desktop.

---

## 6. Public Web Showcase, Custom Branding & Policy Pages

Beyond acting as an API hub, `omnix-storefront` is the **mandatory public web showcase** under the collector's own domain. Every published listing is always live on the Omnix Storefront, regardless of whether external checkout is routed through eBay, Colnect, or handled via direct inquiry.

### A. Storefront Branding with Mandatory Omnix Storefront Co-Branding
* **Soft, Refined Numismatic Aesthetic:**
  * Uses a warm, soft neutral palette (soft warm stone, subtle parchment accents, and muted borders) rather than harsh high-contrast pitch blacks or jarring neons.
  * Specimen exhibition surfaces provide a gentle neutral background so coins, banknotes, and stamps display natural surface luster and contrast.
* **Seller-Customisable Identity:**
  * **Store Name & Tagline:** Displayed cleanly in the site header chrome, browser `<title>`, and OpenGraph social cards—keeping the catalog page compact and space-efficient without redundant hero cards pushing items down.
  * **Logo & Hero Banner:** Uploaded via the content-addressed image store (`/api/v1/images`) and referenced by SHA-256 hash in `storefront_config`.
  * **Theme Presets & Accent Colour:** Curated collector palettes (e.g. *Heritage Gold*, *Royal Navy*, *Philatelic Crimson*, *Modern Slate*) plus a custom primary accent hex colour applied via CSS custom properties.
* **Mandatory Omnix Storefront Footer Attribution:**
  * The **Omnix Storefront** attribution badge (*"Powered by Omnix Storefront"*) is **mandatory and locked** in the persistent site footer in `+layout.svelte`.
  * The header chrome remains completely uncluttered and dedicated exclusively to the seller's store logo, name, tagline, and customer service links.

### B. Customised About (`/about`), Terms & Conditions (`/terms`), and Contact (`/contact`) Pages
* **Dedicated About Page (`/about`):**
  * Renders the collector/dealer's biographical profile, collecting history, areas of numismatic or philatelic specialization, and professional code of ethics.
  * Highlights trade association memberships (e.g., BNTA, RNS, ANA, PTS) and permanent authenticity guarantees to establish vital collector credibility.
* **Dedicated Terms & Conditions Page (`/terms`):**
  * Renders seller-customised Markdown covering **Terms of Sale**, **Authenticity Guarantee**, **Grading Standards**, **Payment Methods**, and **Insured Shipping & Return Policies**.
  * Features clear notices for traditional and offline collector payment methods:
    > *"If for whatever reason you are not able or comfortable in using the basket system pop a list in the post with a cheque or postal order or ask for a paypal payment request i'm very happy to do it that way anything to make it easier to buy the coins of your choice and you wont be the only one to do it this way."*
  * Linked persistently in the site header/footer and directly beneath transaction CTAs on every item page.
  * When `requireTermsAcknowledgementOnInquiry` is enabled, buyers submitting a direct inquiry must tick *"I have read and agree to the seller's Terms & Conditions"* before sending.
* **Dedicated Contact & Collector Inquiry Page (`/contact`):**
  * Renders the seller's custom introduction, upcoming coin/stamp fair table schedule, and optional public contact details.
  * Embeds a general **Collector Contact / Want-List Inquiry Form** (protected by Cloudflare Turnstile / rate-limiting) that queues an `INQUIRY_RECEIVED` event (`inventoryItemId: null`) so general buyer messages flow straight into Omnix Desktop alongside item-specific inquiries.

### C. Catalog Showcase, Layout Modes & Numismatic Taxonomy Hierarchy
* **Focused Top Navigation Chrome:** The top header menu houses a clean, intuitive 4-link set: **`[Catalog]`**, **`[About]`**, **`[Terms & Conditions]`**, and **`[Contact]`**, ensuring buyers on inner pages can always navigate directly back to the active catalog with one click.
* **Dual Presentation Modes (Omnix Desktop Parity):**
  * **Catalog Gallery View (Default):** Compact portrait tiles (aspect ratio matching Omnix Desktop `0.72f`) featuring:
    * **Clean Pure White Specimen Surfaces:** Specimen photographs sit inside pure white containment frames (never harsh black or dark backgrounds) to accurately reflect true coin luster, medal toning, and philatelic margins.
    * **Soft Teal Category Chip:** Displaying the collection taxonomy code with an open catalog book icon (`#CCE8E4` background, `#003730` text).
    * **Refined Typography:** Clean medium-weight headings (`font-medium`) avoiding harsh bold text, paired with quiet country/year metadata.
    * **Clear Pricing & Buy Trigger:** Crisp asking price with a direct `Buy →` button.
  * **Card List View:** Horizontal rows mirroring Omnix Desktop Card View, displaying expanded catalog references, certification service & grade badges, condition codes, and pricing alongside the specimen thumbnail.
  * **Connected Segmented View Switcher:** Allows seamless toggling between Gallery Grid and Card List layouts right beside the total item count.
* **Collector Classification Architecture:**
  Filters directly reflect the genuine taxonomy of numismatics, philately, and Omnix Desktop:
  $$\text{Category} \longrightarrow \text{Country} \longrightarrow \text{Section} \longrightarrow \text{Set} \; (\pm \; \text{Theme})$$
  - **Category Tabs:** Fast top-level department switch (`[All Items]`, `[Coins]`, `[Banknotes]`, `[Stamps]`).
  - **Country Dropdown:** Lists active nations in stock.
  - **Section Dropdown:** Cascades dynamically based on the selected Category and Country (e.g. *Coins $\rightarrow$ Great Britain* reveals *Early Milled, Victorian, Edward VII*).
  - **Set / Series Dropdown:** Selects specific numismatic sets (e.g. *1902 Coronation Proof Set*, *Jubilee Head Series*).
  - **Theme Dropdown:** Cross-cutting thematic filter (e.g. *Royal Jubilees*, *Maritime & Ships*, *Persian Numismatics*).
  - **Quick Companion Search Bar:** Universal search indexing titles, years, catalog references (KM#, Spink#, Pick#, SG#), grades, notes, and sets, housed in a collapsible filter drawer with active filter badges.
* **High-Resolution Specimen Carousel & Balanced Layout:** Universal image carousel with arrow controls, keyboard navigation (Left/Right), index counter (`1 / N`), thumbnail jump strip, and interactive zoom on a pure white presentation stage—avoiding coin-specific terminology (obverse/reverse) so stamps, covers, banknotes, and medals share a unified viewer. Technical specifications are positioned beneath the carousel in the left column to eliminate vertical dead space against the right-hand transaction and collector notes column.
* **SEO & Structured Data:** Server-side rendered HTML with embedded `schema.org/Product` JSON-LD metadata so rare items rank in Google search results.
* **Clear Transaction CTAs & Dynamic Channel Actions:**
  * **If listed on eBay:** Prominent **"Buy Safely on eBay"** button linking directly to the active eBay listing, alongside a secondary **"Contact Seller / Make Direct Inquiry"** button.
  * **If listed on Colnect:** Direct **"View & Buy on Colnect (0% Fee P2P)"** button linking to the Colnect catalog entry.
  * **If listed on Direct Showcase (or alternate store for policy-restricted items like Persian/Iranian coins):** Prominent **"Reserve Specimen / Direct Order"** button opening the direct order modal with options for:
    * *PayPal Payment Request* (email invoice)
    * *Cheque or Postal Order in the post* (with printable postal order slip)
    * *Direct Bank Transfer (BACS)*
  * **If status is `RESERVED`:** Displays an amber **"RESERVED — Pending Payment"** badge, with the buy button disabled to prevent double-commitments while postal payments or invoices are processed.
  * **If status is `SOLD`:** Displays a red **"SOLD"** badge and permanently disables checkout buttons.

### D. Cart Architecture & Buyer Experience Strategy: Avoiding the "Basket Confusion" Trap
A traditional retail website features a persistent top-right "Shopping Cart / Basket" icon with an item badge. In a hybrid numismatic marketplace bridge like `omnix-storefront`, **a generic global cart is deliberately avoided** to eliminate buyer confusion and prevent broken checkout expectations:

1. **The "Split Cart" Dilemma:**
   - External platforms like eBay strictly prohibit third-party websites from modifying a user’s authenticated shopping basket via external URL parameters (due to CSRF and cookie isolation security).
   - If a buyer placed an eBay-syndicated coin and a direct-order Persian coin into a shared website cart, an automated checkout is technically impossible: the site cannot combine an external eBay checkout with an offline cheque or direct PayPal invoice.
2. **False Expectation of On-Site Card Processing:**
   - A shopping cart icon leads buyers to expect an immediate on-site credit card checkout. Revealing at the final step that items must be redirected externally or paid by invoice damages buyer trust.
3. **The Zero-Confusion Solution:**
   - **Showcase & Catalog First:** The storefront operates as a curated catalog and specimen inspection showcase, not a multi-merchant retail cart.
   - **Channel-Transparent Item CTAs:** Every item page features a single, explicit action button indicating exactly where and how it is purchased:
     - eBay items: **"Buy Safely on eBay ↗"** (seamlessly transitions the buyer to eBay where eBay's native cart, combined postage discounts, and buyer protection take over).
     - Colnect items: **"View & Buy on Colnect ↗"**.
     - Showcase items: **"Reserve Specimen / Direct Order"** (opens the direct reservation modal).
   - **Multi-Item Direct Orders via "Order Slip / Postal List":**
     - For collectors purchasing multiple direct-order items by cheque, postal order, or combined PayPal invoice, the interface frames the workflow as an **"Order Slip"** or **"Postal List"** rather than a shopping cart.
     - Collectors can specify additional item titles or SKUs in their inquiry, or generate a unified **Printable Postal Order Slip** calculating combined postage for mailing with a single cheque.

---

## 7. Technology Stack & Repository Structure

### Why SvelteKit:
* **Svelte 5 Runes (`$state`, `$derived`):** Clean, fine-grained reactivity for interactive galleries, image zoom, and faceted filtering without virtual DOM bloat.
* **Unified Full-Stack Runtime:** Built-in `+server.ts` routes keep the REST API, webhook handlers, Drizzle DB schema, and public UI in one cohesive TypeScript codebase.
* **Deployment Freedom:**
  * **Edge Serverless (Recommended £0 / month):** `@sveltejs/adapter-cloudflare` on **Cloudflare Pages / Workers** + **Cloudflare D1** (SQLite) + **R2** (image storage).
    > [!NOTE]
    > **Commercial Terms:** Unlike Vercel (whose free "Hobby" tier strictly forbids commercial/selling activity and requires a $20/user/month Pro plan), **Cloudflare explicitly permits commercial websites and stores on its Free Tier** (unlimited Pages bandwidth, 100k Worker requests/day, 5M D1 reads/day, and 10GB R2 storage).
  * **Self-Hosted Container (~£3 / month or Existing Hosting):** `@sveltejs/adapter-node` packaged as a standard Docker container for a tiny VPS (Hetzner, OVH, Linode) or cPanel Node host.

### Database Schema (`src/lib/server/db/schema.ts` - Drizzle SQLite/D1)
* `storefront_config`: Singleton row (`id = 1`) storing `store_name`, `tagline`, `logo_image_hash`, `hero_banner_image_hash`, `theme_preset`, `accent_color_hex`, `about_headline`, `about_markdown`, `contact_headline`, `contact_markdown`, `public_email`, `location_summary`, `enable_general_inquiry_form`, `terms_headline`, `terms_markdown`, `shipping_returns_markdown`, `require_terms_ack`, `updated_at`.
* `listings`: Stores `id`, `inventory_item_id`, `status` (`ACTIVE`, `RESERVED`, `SOLD`, `ENDED`), `target_channel` (`ebay`, `colnect`, `showcase`), `external_listing_id`, `external_url`, `asking_price`, `currency`, `pricing_json`, `item_json`, `created_at`, `updated_at`.
* `images`: Stores `sha256_hash` (PK), `mime_type`, `size_bytes`, `storage_key`, `created_at`.
* `sync_events`: Stores `event_id` (ULID PK, monotonically sortable), `timestamp`, `type` (`ITEM_SOLD`, `ITEM_RESERVED`, `INQUIRY_RECEIVED`, `LISTING_ERROR`), `inventory_item_id` (nullable for general `/contact` page inquiries), `payload_json`, `acknowledged_at`.
* `adapter_credentials`: Stores encrypted OAuth refresh tokens and adapter configuration state.

### Directory Layout
```
omnix-storefront/
├── src/
│   ├── lib/
│   │   ├── server/
│   │   │   ├── db/
│   │   │   │   ├── index.ts             # Drizzle connection (D1 or better-sqlite3)
│   │   │   │   └── schema.ts            # storefront_config, listings, images, sync_events, adapter_credentials
│   │   │   ├── storage/
│   │   │   │   └── ImageStore.ts        # R2 or local disk SHA-256 content-addressed store
│   │   │   ├── adapters/
│   │   │   │   ├── StoreAdapter.ts      # Normalized Interface & Capabilities types
│   │   │   │   ├── AdapterRegistry.ts   # Active adapters lookup
│   │   │   │   ├── EbayAdapter.ts       # eBay OAuth, Inventory API, EPS & Webhooks
│   │   │   │   ├── ColnectAdapter.ts    # Colnect Catalog Listing & Polling
│   │   │   │   └── ShowcaseAdapter.ts   # Local Showcase & Inquiry Handler
│   │   │   └── auth/
│   │   │       └── apiAuth.ts           # Bearer token & webhook signature validation
│   │   └── components/
│   │       ├── OmnixBadge.svelte        # Mandatory non-removable Omnix Storefront co-branding badge
│   │       ├── CoinViewer.svelte        # Obverse/Reverse deep-zoom viewer
│   │       ├── FacetedFilter.svelte     # Category-aware instant filtering
│   │       ├── InquiryModal.svelte      # Direct collector inquiry form (with T&C ack)
│   │       └── ListingCard.svelte       # Responsive item card
│   │
│   └── routes/
│       ├── +layout.svelte               # Custom store branding + mandatory Omnix Storefront chrome
│       ├── +page.svelte                 # Main catalog gallery & faceted search
│       ├── item/[id]/+page.svelte       # Individual item showcase page (SSR + JSON-LD)
│       ├── about/+page.svelte           # Customised About page (biography, affiliations, ethics)
│       ├── terms/+page.svelte           # Customised Terms & Conditions + Shipping/Returns page
│       ├── contact/+page.svelte         # Customised Contact page + general collector inquiry form
│       │
│       └── api/
│           ├── v1/
│           │   ├── health/+server.ts
│           │   ├── storefront/+server.ts # GET / PUT branding, Terms & Conditions, and Contact config
│           │   ├── images/
│           │   │   ├── +server.ts       # POST binary image upload
│           │   │   └── check/+server.ts # POST SHA-256 deduplication check
│           │   ├── listings/
│           │   │   ├── +server.ts       # POST create/update, GET list
│           │   │   └── [id]/+server.ts  # PUT update, DELETE withdraw
│           │   ├── sync/
│           │   │   ├── updates/+server.ts # GET events since ULID cursor
│           │   │   └── ack/+server.ts     # POST acknowledge cursor
│           │   └── adapters/
│           │       └── capabilities/+server.ts
│           └── webhooks/
│               └── ebay/+server.ts      # POST 24/7 eBay notifications
├── drizzle.config.ts
├── svelte.config.js
├── package.json
└── README.md
```

---

## 8. Implementation Roadmap (`omnix-storefront`)

### Milestone 1: Foundation, DB & Open API
- [ ] Initialize SvelteKit project with TypeScript, Tailwind CSS, and Drizzle ORM.
- [ ] Implement SQLite / Cloudflare D1 schema (`storefront_config`, `listings`, `images`, `sync_events`, `adapter_credentials`).
- [ ] Implement Bearer token middleware and `/api/v1/health`, `/api/v1/storefront`, `/api/v1/images`, `/api/v1/listings`, and `/api/v1/sync/*` endpoints.
- [ ] Implement `StoreAdapter` interface and `ShowcaseAdapter` (direct inquiry handling).

### Milestone 2: Public Web Showcase UI, Branding & Policy Pages (Svelte 5)
- [ ] Build `+layout.svelte` with seller-customisable branding (logo, title, tagline, theme preset) and **mandatory `OmnixBadge.svelte` co-branding**.
- [ ] Build responsive multi-category layout (`Coins`, `Banknotes`, `Stamps`) and `/terms` (Terms & Conditions) + `/contact` (Contact & General Inquiry) pages.
- [x] Build `FacetedFilter.svelte` with progressive disclosure (always-visible department pills + collapsible Omnix hierarchy drawer and active filter chips).
- [ ] Build `CoinViewer.svelte` with Obverse/Reverse toggle and high-res pan/zoom.
- [ ] Add `schema.org/Product` JSON-LD metadata and `InquiryModal.svelte` (with optional T&C acknowledgement checkbox).

### Milestone 3: eBay Adapter
- [ ] Implement eBay OAuth2 setup route and automatic token refresh.
- [ ] Implement eBay Inventory/Offer API mapping and EPS image proxy.
- [ ] Implement `/api/webhooks/ebay` with `X-EBAY-SIGNATURE` verification and automatic `ITEM_SOLD` event emission.

### Milestone 4: Colnect Adapter
- [ ] Implement Colnect authentication and catalog-tied listing publication via `dataSource.externalId`.
- [ ] Implement Colnect inquiry/order polling to emit `INQUIRY_RECEIVED` / `ITEM_SOLD` events.
