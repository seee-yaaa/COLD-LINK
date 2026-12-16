# ColdLink API Parity Report (`API_PARITY_REPORT.md`)

**Report Date:** 2026-12-16  
**Comparison:** Original Python + SQLite backend (`server.py`, `backend/handlers.py`) vs. New Express + Mongoose + MongoDB Atlas backend (`server/src/`) after Phases 1–9.

---

## 1. Endpoint-by-Endpoint Parity Matrix

| Original Endpoint (`backend/handlers.py`) | New Express Endpoint (`server/src/`) | Method | Original Auth / Role | New Auth / Role | Status | Differences / Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/health` | `/api/health` | `GET` | Public | Public | **Implemented (Enhanced)** | Returns `{ ok, backend: "node-express-mongodb", env, dbStatus, dbConnected }`. |
| `/api/public/overview` | `/api/public/overview` | `GET` | Public | Public | **Implemented (Hardened)** | Returns landing-page summary `stats` plus sanitized `facilities`, `availability`, and `trucks`. Excludes phone numbers, `owner`/`owner_id`, `transporter`/`transporter_id`, `reserved_booking_id`, `_id`, and internal DB fields. |
| `/api/demo/reset` | — *(CLI `npm run seed:import`)* | `POST` | Public | — | **Intentionally Omitted** | Public unauthenticated DB reset was flagged as a security risk in `BACKEND_AUDIT.md`. Replaced by non-production CLI importer (`server/src/seed/importSqlite.js`). |
| `/api/auth/login` | `/api/auth/login` | `POST` | Public | Public (Rate-limited) | **Implemented (Enhanced)** | Uses `bcryptjs` + JWT (`jti`) + `express-rate-limit`. Hardcoded `DEMO_OTP = "1234"` removed; OTP checked only if `DEMO_OTP` env var is set. |
| `/api/auth/register` | `/api/auth/register` | `POST` | Public | Public (Rate-limited) | **Implemented (Enhanced)** | Enforces 8+ char password, 10–15 digit phone, role enum, duplicate `user_id`/`phone` `409`, rate limiting, and `bcryptjs`. |
| `/api/auth/me` | `/api/auth/me` | `GET` | Bearer (Any) | JWT `requireAuth` | **Implemented (Enhanced)** | Verifies JWT signature, expiry, `jti` revocation blocklist, and loads authoritative role from DB. |
| — *(Not in Python)* | `/api/auth/logout` | `POST` | — | JWT `requireAuth` | **New Security Feature** | Revokes current token `jti` via `tokenBlacklist`. |
| `/api/facilities` | `/api/facilities` | `GET` | Public | Public (`optionalAuth`) | **Implemented (Sanitized Public)** | Supports `?location=&crop=&maxPrice=`. Public responses omit `_id`/`owner`/`owner_id`; filtering by `?owner_id=` requires JWT (`401`). |
| — *(Not in Python)* | `/api/facilities/:id` | `GET` | — | Public (`optionalAuth`) | **New Endpoint** | Fetch single facility by `facility_id` or ObjectId (sanitized when unauthenticated). |
| — *(Not in Python)* | `/api/facilities/:id/availability` | `GET` | — | Public (`optionalAuth`) | **New Endpoint** | List availability slots for a specific facility (sanitized when unauthenticated). |
| `/api/facilities` | `/api/facilities` | `POST` | Bearer (`Owner`) | JWT + `Owner` | **Implemented (Hardened)** | Requires valid coordinates (`[-90,90]`/`[-180,180]`) and non-empty `supported_crops`; derives `owner` strictly from JWT user. |
| `/api/facilities/:id` | `/api/facilities/:id` | `PUT` | Bearer (`Owner`) | JWT + `Owner` (Owning) | **Implemented (Hardened)** | Blocks reducing `capacity_tonnes` below existing availability slot capacity (`409`). |
| `/api/facilities/:id` | `/api/facilities/:id` | `DELETE` | Bearer (`Owner`) | JWT + `Owner` (Owning) | **Implemented (Hardened)** | Runs in transaction; blocks if `Requested`/`Confirmed` bookings exist (`409`); detaches ObjectId refs on historical bookings while preserving snapshots. |
| `/api/availability` | `/api/availability` | `GET` | Public | Public (`optionalAuth`) | **Implemented (Sanitized Public)** | Supports `?facility_id=&from_date=&to_date=&minCapacity=`. Public responses omit `_id`/`facility`; `?facility=` ObjectId filter requires JWT (`401`). |
| — *(Not in Python)* | `/api/availability/:id` | `GET` | — | Public (`optionalAuth`) | **New Endpoint** | Fetch single availability slot by `availability_id` or ObjectId (sanitized when unauthenticated). |
| `/api/availability` | `/api/availability` | `POST` | Bearer (`Owner`) | JWT + `Owner` (Owning) | **Implemented (Hardened)** | Validates calendar dates, `free_capacity_tonnes <= facility.capacity_tonnes`, and blocks overlapping date ranges (`409`). |
| — *(Not in Python)* | `/api/availability/:id` | `PUT`, `PATCH` | — | JWT + `Owner` (Owning) | **New Endpoint** | Updates dates/capacity while checking overlaps, facility total capacity, and active booking date bounds. |
| `/api/availability/:id` | `/api/availability/:id` | `DELETE` | Bearer (`Owner`) | JWT + `Owner` (Owning) | **Implemented (Hardened)** | Blocks if `Requested`/`Confirmed` bookings exist (`409`); detaches `availability: null` on historical bookings. |
| `/api/trucks` | `/api/trucks` | `GET` | Public | Public (`optionalAuth`) | **Implemented (Sanitized Public)** | Supports `?from=&to=&minCap=&availableOnly=true`; unauthenticated responses omit `contact_number`, `transporter_id`, reservation IDs, and `_id`; `?transporter_id=` requires JWT (`401`). |
| — *(Not in Python)* | `/api/trucks/:id` | `GET` | — | JWT `requireAuth` | **New Endpoint** | Fetch single truck details by `truck_id` or ObjectId. |
| `/api/transporter/trucks` | `/api/transporter/trucks` | `GET` | Bearer (`Transporter`) | JWT + `Transporter` | **Implemented** | Lists fleet belonging to authenticated Transporter. |
| `/api/trucks` | `/api/trucks` | `POST` | Bearer (`Transporter`) | JWT + `Transporter` | **Implemented (Hardened)** | Requires distinct `route_from`/`route_to` and 10–15 digit `contact_number`. |
| `/api/trucks/:id` | `/api/trucks/:id` | `PUT` | Bearer (`Transporter`) | JWT + `Transporter` (Owning) | **Implemented (Hardened)** | Blocked (`409`) if truck is reserved by an active (`Requested`/`Confirmed`) booking. |
| `/api/trucks/:id/availability` | `/api/trucks/:id/availability` | `PATCH` | Bearer (`Transporter`) | JWT + `Transporter` (Owning) | **Implemented (Hardened)** | Blocked (`409`) if truck is reserved by an active booking. |
| `/api/trucks/:id` | `/api/trucks/:id` | `DELETE` | Bearer (`Transporter`) | JWT + `Transporter` (Owning) | **Implemented (Hardened)** | Blocked (`409`) if reserved by an active booking; detaches `truck: null` on historical bookings while preserving `truck_snapshot`. |
| `/api/bookings/my` | `/api/bookings/my` | `GET` | Bearer (`Farmer`) | JWT + `Farmer` | **Implemented** | Returns enriched bookings with snapshots, `payment_status`, `payment_id`, and `truck_info`. |
| — *(Not in Python)* | `/api/bookings/owner` | `GET` | — | JWT + `Owner` | **New Endpoint** | Lists bookings across all facilities owned by the authenticated Owner. |
| `/api/owner/dashboard` | `/api/owner/dashboard` | `GET` | Bearer (`Owner`) | JWT + `Owner` | **Implemented** | Returns `{ facilities, availability, bookings }` scoped to authenticated Owner. |
| — *(Not in Python)* | `/api/bookings/:id` | `GET` | — | JWT (`Farmer`/`Owner`/`Transporter`) | **New Endpoint** | Scoped to owning Farmer, facility Owner, or assigned Transporter. |
| `/api/bookings` | `/api/bookings` | `POST` | Bearer (`Farmer`) | JWT + `Farmer` | **Implemented (Behavioral Upgrade)** | Atomically deducts `free_capacity_tonnes` and reserves truck at creation (prevents concurrent over-allocation), validates facility `supported_crops`, and stores facility/truck snapshots. |
| `/api/bookings/:id/confirm` | `/api/bookings/:id/confirm` | `POST` | Bearer (`Owner`) | JWT + `Owner` (Owning) | **Implemented (Behavioral Upgrade)** | Atomically transitions `Requested -> Confirmed` without double-deducting capacity (`capacity_deducted` guard). |
| `/api/bookings/:id/decline` | `/api/bookings/:id/decline` | `POST` | Bearer (`Owner`) | JWT + `Owner` (Owning) | **Implemented (Behavioral Upgrade)** | Atomically transitions `Requested -> Declined` and restores deducted capacity + releases truck reservation once. |
| `/api/bookings/:id/complete` | `/api/bookings/:id/complete` | `POST` | Bearer (`Owner`) | JWT + `Owner` (Owning) | **Implemented (Hardened)** | Atomically transitions `Confirmed -> Completed`, releases truck reservation, and creates one `Pending` Payment using historical `booking.price_per_tonne`. |
| `/api/payments/my` | `/api/payments/my` | `GET` | Bearer (`Farmer`) | JWT + `Farmer` | **Implemented** | Lists Farmer's bills with `qty`, `days`, historical `rate`, and `amount`. |
| — *(Not in Python)* | `/api/payments/owner` | `GET` | — | JWT + `Owner` | **New Endpoint** | Lists facility-scoped bills for the authenticated Owner (`farmer_name` joined, no sensitive info). |
| — *(Not in Python)* | `/api/payments/:id` | `GET` | — | JWT (`Farmer`/`Owner`) | **New Endpoint** | View single payment scoped to owning Farmer or facility Owner. |
| `/api/payments/:id/pay` | `/api/payments/:id/pay` | `POST` | Bearer (`Farmer`) | JWT + `Farmer` (Owning) | **Implemented (Hardened)** | Requires both `payment_method` (`UPI`\|`Card`\|`Cash`) and exact bill `amount`, verifies `booking.status === 'Completed'`, and prevents concurrent duplicate payment (`409`). |

---

## 2. Summary of Missing / Intentional Differences Before Frontend Migration

1. **Public Unauthenticated Read Endpoints (`GET /api/public/overview` & Sanitized Catalog `GET`s)**:
   * **Resolved**: `GET /api/public/overview`, `GET /api/facilities`, `GET /api/facilities/:id`, `GET /api/facilities/:id/availability`, `GET /api/availability`, `GET /api/availability/:id`, and `GET /api/trucks` are now publicly accessible. Unauthenticated responses strictly strip phone numbers, internal owner/transporter IDs, reservation IDs, and `_id`/`__v` metadata.
2. **`POST /api/demo/reset`**:
   * Intentionally omitted as an unauthenticated HTTP route for production security; replaced by the gated CLI script `npm run seed:import`.
3. **Behavioral Change on `POST /api/bookings` Capacity Timing**:
   * Python deducted slot capacity at `confirm`; Express deducts atomically at `createBooking` and restores atomically at `decline` (with `capacity_deducted` guarding legacy records) to prevent concurrent `Requested` bookings from over-allocating remaining capacity.
4. **Live MongoDB Atlas Verification (Phase 11 Status)**:
   * `resolveMongoUri()` (`server/src/config/env.js`) and `connectDB()` (`server/src/config/db.js`) enforce separate development (`MONGODB_URI`) and test (`TEST_MONGODB_URI`) connections, and `server/tests/integration.mongo.test.js` loads `server/.env` automatically.
   * Currently neither `server/.env` nor `MONGODB_URI` / `TEST_MONGODB_URI` is configured on this machine (and no local `mongod` is installed), so `tests/integration.mongo.test.js` was **skipped**. All 61 unit/API/parity tests ran against in-memory Mongoose-compatible test doubles; live Atlas verification remains pending until real credentials are configured in `server/.env`.
