# Proposal: Omnix Pulse — Standalone Mobile Application (Android & iOS)

## 1. Executive Summary
**Omnix Pulse** is a lightweight, standalone mobile application for **iPhone (iOS)** and **Android** designed specifically for dealers on the move (e.g., at coin/stamp fairs, away from the desk, or checking shop activity after hours).

While the main **Omnix BackOffice** desktop application manages full catalog administration and the **Omnix Companion** application targets tablets for catalog browsing/identification, **Omnix Pulse** provides an instant, pocket-sized live telemetry monitor for the dealer's online storefront.

---

## 2. Core Principles & Security Model

### Zero Additional Attack Surface on the Storefront
A key architectural requirement is keeping `omnix-storefront` strictly buyer-facing with **no web-based admin login pages, session cookies, or browser-facing management portals**.

1. **Direct Native API Polling**:
   - The mobile app communicates directly with the existing `GET /api/v1/health` endpoint over HTTPS using an `Authorization: Bearer <token>` header.
   - No new web routes, HTML views, or cookie/session middleware are added to the storefront.
2. **QR Code Pairing from BackOffice**:
   - Dealers never type URLs or long secret keys on their phone.
   - In **Omnix BackOffice** (`Settings & Audit -> Storefront Configuration`), a **"Pair Omnix Pulse App"** button displays a QR code encoding:
     ```json
     {
       "v": 1,
       "name": "My Numismatic Store",
       "url": "https://store.example.com",
       "token": "<PULSE_READONLY_OR_ADMIN_TOKEN>"
     }
     ```
   - Scanning the QR code stores the credentials in the phone's hardware-backed secure storage (**iOS Keychain** on iPhone, **EncryptedSharedPreferences / Android Keystore** on Android).
3. **Optional Least-Privilege Scoped Token (`PULSE_API_KEY`)**:
   - To ensure a lost or compromised phone cannot modify catalog items or orders, `omnix-storefront` can optionally accept a dedicated read-only `PULSE_API_KEY` solely on `GET /api/v1/health` (in addition to `ADMIN_API_KEY`), while all write/sync endpoints continue to require `ADMIN_API_KEY`.

---

## 3. Target Platforms & Technology Stack

Because dealers use a mix of **iPhone** and **Android**, **Kotlin Multiplatform (KMP)** with **Compose Multiplatform** provides a single shared codebase that compiles to native Android and iOS applications:

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Shared UI** | Compose Multiplatform (`commonMain`) | 100% shared Material 3 dark/light dealer dashboard across Android and iOS |
| **Networking** | Ktor Client (`io.ktor:ktor-client-*`) | Asynchronous HTTPS polling of `/api/v1/health` with `kotlinx.serialization` |
| **Data Models** | Shared `StorefrontModels.kt` DTOs | Reuses `HealthResponse`, `StorefrontHealthMetricsDto`, `ActionQueueMetricsDto`, `ShopFloorMetricsDto`, `CatalogPulseMetricsDto`, and `SystemIntegrityMetricsDto` |
| **Secure Storage** | `multiplatform-settings` (Keychain / Keystore) | Persists paired storefront URL(s) and Bearer token(s) securely on device |
| **QR Scanner** | CameraX + MLKit (Android) / `AVCaptureSession` (iOS) | Zero-typing onboarding via BackOffice QR code |

---

## 4. User Experience & Screen Architecture

### Screen 1: Onboarding & QR Pairing
- Minimal welcome screen with a single **"Scan BackOffice QR Code"** primary action and an optional manual entry fallback.
- Instant connection verification against `GET /api/v1/health` upon scan.

### Screen 2: Live Pulse Dashboard (Single-Screen Phone Layout)
Designed for one-handed phone use with pull-to-refresh and automatic foreground polling (every 10–15 seconds while the app is open):

1. **Header Bar**:
   - Storefront name, online/degraded status badge, last updated timestamp, and storefront switcher (for dealers operating multiple storefronts).
2. **Tier 1 — Action Queue (Hero Cards)**:
   - High-visibility cards highlighting items requiring dealer attention:
     - **Awaiting Dispatch** (`PAID` orders ready to ship)
     - **Unread Enquiries** (`OPEN` buyer enquiries)
     - **Invoice Requests** (`INVOICE_REQUESTED` orders awaiting total/shipping confirmation)
     - **Pending Payment** (`AWAITING_PAYMENT` orders)
     - **Failed Emails (24h)** (alert banner if > 0)
3. **Tier 2 — Live Shop Floor & Catalog Pulse**:
   - **Live Shop Floor**:
     - `In Buyer Checkout` (live count of buyers actively in `/checkout` or holding a checkout lock)
     - `Active Shoppers (30m)`
     - `Orders (24h / 7d)` & `Revenue (24h / 7d)`
   - **Catalog Pulse**:
     - `Available Stock` & `Available Value`
     - `Sold (7d)`
     - `Zero-Result Searches` (recent buyer search terms that returned 0 items—ideal for spotting demand while buying at a fair)
4. **Tier 3 — System Integrity (Collapsible Footer)**:
   - Catalog cache status & age, disk/image storage usage, email delivery rate, active payment gateways, and uptime.

### Local Change Notifications & Critical Event Alerts
A major advantage of a native phone app over a desktop dashboard is alerting the dealer while the phone is in their pocket.

#### Critical Events Worthy of Notification
| Category | Event Trigger | Default Priority | Example Notification |
| :--- | :--- | :--- | :--- |
| **Immediate Action** | **New Sale (`PAID`)** (`awaitingDispatch` increased) | High (Sound + Banner) | *"💰 New Sale (£385.00) — 2 orders now awaiting dispatch"* |
| **Immediate Action** | **Invoice Requested** (`invoiceRequested` increased) | High (Sound + Banner) | *"🧾 Invoice Requested — A buyer is waiting for shipping & payment details"* |
| **Immediate Action** | **New Buyer Enquiry** (`unreadEnquiries` increased) | High (Banner) | *"✉️ New Buyer Enquiry — 1 unread question on your storefront"* |
| **System Critical** | **Storefront Unreachable / Offline** | Critical Alert | *"🚨 Storefront Offline — Health check failed 3 times in a row"* |
| **System Critical** | **Email Delivery Failure** (`email.failed24h` increased) | High (Banner) | *"⚠️ Email Delivery Failed — Order confirmation or enquiry email bounced"* |
| **System Critical** | **Degraded Integrity** (`status == "degraded"` / low disk) | Warning | *"⚠️ Storefront Degraded — Catalog cache stale or disk space low"* |
| **Live Activity (Opt-in)** | **Buyer Entered Checkout** (`activeCheckoutLocks` 0 $\rightarrow$ 1) | Silent / Subtle | *"🔒 A buyer is currently in checkout"* |

#### Delivery Modes (Android vs. iPhone)
1. **Mode 1 — On-Device Background Diffing (Zero External Infrastructure)**
   - The app stores the last known [`HealthResponse`](file:///home/robert/IdeaProjects/omnix-backoffice/shared/src/commonMain/kotlin/org/edranor/omnix/backoffice/storefront/domain/StorefrontModels.kt#L688-L699) snapshot locally.
   - Background tasks (`WorkManager` / optional persistent foreground service on Android; `BGAppRefreshTask` on iOS) poll `GET /api/v1/health`, compare counters against the previous snapshot, and trigger native local notifications when critical counters rise or health degrades.
   - *Note on iPhone*: iOS schedules background refresh intervals dynamically (typically 15–45 minutes), whereas Android allows tighter background polling or an optional "Fair Mode" persistent notification service.
2. **Mode 2 — Instant Push via Outbound Storefront Webhook (APNs / FCM)**
   - For sub-second alerts on a locked iPhone or Android phone, [`omnix-storefront`](file:///home/robert/IdeaProjects/omnix-storefront/src/lib/server/backofficeSync.ts) already has an outbound event hook ([`notifyBackofficeSync`](file:///home/robert/IdeaProjects/omnix-storefront/src/lib/server/backofficeSync.ts#L19-L55)).
   - Extending this outbound-only pattern to push a lightweight encrypted payload (e.g. `ORDER_PAID`, `INVOICE_REQUESTED`, `ENQUIRY_CREATED`, `EMAIL_FAILED`) to Firebase Cloud Messaging (FCM) / Apple Push Notification service (APNs) delivers instant lock-screen notifications **without opening any inbound port or admin surface on the storefront**.

---

## 5. Storefront & BackOffice Touchpoints

1. **`omnix-storefront` (Minimal Change)**:
   - [`src/routes/api/v1/health/+server.ts`](file:///home/robert/IdeaProjects/omnix-storefront/src/routes/api/v1/health/+server.ts): Support an optional read-only `PULSE_API_KEY` environment variable alongside `ADMIN_API_KEY` for authenticating `GET /api/v1/health`.
2. **`omnix-backoffice` (QR Pairing Modal)**:
   - Add a **"Pair Mobile Pulse"** button in `Settings & Audit -> Storefront Configuration` that renders a QR code containing the storefront URL and token using ZXing (`com.google.zxing:core`).
3. **`omnix-pulse` (Standalone KMP Project)**:
   - Standalone KMP repository (`shared`, `androidApp`, `iosApp`) sharing the `HealthResponse` serialization models from BackOffice.

---

## 6. Implementation Roadmap

- **Phase 1 — Read-Only Token & BackOffice QR Generator**:
  - Add optional `PULSE_API_KEY` support to `GET /api/v1/health` in `omnix-storefront`.
  - Add QR code generation modal in `omnix-backoffice` Settings.
- **Phase 2 — Core KMP App (`androidApp` + `iosApp`)**:
  - Scaffold KMP project with Compose Multiplatform, Ktor, and `HealthResponse` DTOs.
  - Build the Phone Live Pulse Dashboard UI and manual/QR pairing flow.
- **Phase 3 — Native Camera QR Scanning & Secure Keystore**:
  - Wire native camera scanning for Android and iOS and hardware-backed token storage.
- **Phase 4 — Background Polling & Local Notifications**:
  - Add background task scheduling to alert the dealer of new orders, enquiries, or invoice requests.
