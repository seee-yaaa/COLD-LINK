# ColdLink Backend & Full-Stack Audit (`BACKEND_AUDIT.md`)

**Audit Date:** 2026-12-16  
**Scope:** Read-only audit of the existing ColdLink application (Python + SQLite backend & multi-page HTML/CSS/JS frontend) in preparation for migrating to the **MERN stack** (`MongoDB`, `Express.js`, `React.js`, `Node.js`, `Mongoose`, `Vite`, `React Router`, `JWT`).  
**Constraint Check:** No existing files were modified, deleted, or migrated during this audit.

---

## 1. Existing Project Structure

```text
COLD LINK/
├── server.py                      # ThreadingHTTPServer entrypoint (static + /api/* router)
├── backend/
│   ├── __init__.py                # Package marker
│   ├── db.py                      # SQLite schema, seed data, PBKDF2 hashing, HMAC tokens
│   └── handlers.py                # REST API route handlers, validations, transactions
├── coldlink.db                    # Local SQLite database file (gitignored)
├── .coldlink_secret               # Auto-generated 64-char hex HMAC secret (gitignored)
├── .gitignore
├── README.md
├── assets/images/logo.svg         # SVG brand logo / favicon
├── css/style.css                  # Shared Ag-Tech design system (1,122 lines)
├── js/
│   ├── data.js                    # ColdLinkDB (localStorage) + ColdLinkAPI (fetch + fallback)
│   ├── app.js                     # ColdLinkUI (sidebar, topbar, navbar, modals, toasts, auth guard)
│   ├── auth.js                    # Login & registration form handlers
│   ├── booking.js                 # Local booking helper & My Bookings table renderer
│   ├── farmer.js                  # Cold storage search, booking modal, Farmer KPIs
│   ├── owner.js                   # Owner facilities, slots, booking approve/decline/complete
│   ├── payment.js                 # Farmer bills KPIs, table, and payment simulation modal
│   └── transporter.js             # Transporter fleet CRUD & public trucks directory
└── *.html (10 pages)
    ├── index.html                 # Public landing page, hero stats, quick search, demo reset
    ├── login.html                 # Sign in + demo quick-fill (FARM01, OWN01, TRN01)
    ├── register.html              # Account registration (Farmer, Owner, Transporter)
    ├── search-storage.html        # Public/Farmer cold storage search + booking modal
    ├── trucks.html                # Public refrigerated trucks directory + contact modal
    ├── farmer-dashboard.html      # Farmer KPIs, search, booking modal, bookings preview
    ├── my-bookings.html           # Farmer full bookings table
    ├── payments.html              # Farmer billing summary & payment modal
    ├── owner-dashboard.html       # Owner KPIs, facilities CRUD, slots CRUD, booking workflow
    └── transporter-dashboard.html # Transporter KPIs, trucks CRUD, availability toggle
```

---

## 2. Existing Backend Architecture

* **Runtime & Server (`server.py`)**:
  * Uses Python standard library `http.server.ThreadingHTTPServer` + `BaseHTTPRequestHandler` (no third-party dependencies).
  * Defaults to `HOST=0.0.0.0`, `PORT=8000` (configurable via `HOST` and `PORT` env vars).
  * Calls `backend.db.init_db()` on startup, creating tables and seeding initial data if `users` is empty.
  * **Dual routing**:
    * Requests starting with `/api/` dispatch to `backend.handlers.handle_api_request(...)`.
    * Non-API `GET` requests serve static files from `ROOT_DIR`, with path-traversal protection (`ROOT_DIR in target.parents`) and a top-level blocklist (`BLOCKED_TOP_LEVEL = {"backend", "server.py", "coldlink.db", ".git", ".gitignore", ".coldlink_secret"}`, plus any dotfile/dotdir).
    * Non-`GET` requests outside `/api/` return `405 Method Not Allowed`.
  * **CORS**: Sends `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS`, `Access-Control-Allow-Headers: Content-Type, Authorization` on API responses and `OPTIONS` preflight (`204`).
  * **Error handling**: Catches `ApiError(status, message)` and returns `{ "error": message }`; unexpected exceptions log to stdout and return `500 {"error": "Internal server error."}`.

* **Database & Crypto Layer (`backend/db.py`)**:
  * Uses `sqlite3` with `PRAGMA foreign_keys = ON`, `timeout=15`, `sqlite3.Row` factory, and `@contextmanager def get_connection()` that closes connections on exit.
  * `DB_PATH` defaults to `coldlink.db` in project root (overridable via `COLDLINK_DB_PATH`).
  * `APP_SECRET` loaded from `COLDLINK_SECRET` env var, or read/persisted in `.coldlink_secret`.

* **Route Dispatcher (`backend/handlers.py`)**:
  * Manual path splitting (`path.strip("/").split("/")`) dispatching all 21 API endpoints inside `handle_api_request(...)`.

---

## 3. Complete API Endpoint Inventory

All API responses return `Content-Type: application/json; charset=utf-8` and `Cache-Control: no-store`.

### 3.1 System & Public Endpoints

| Method | Path | Auth / Role | Inputs (Query / Body) | Behavior & Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | — | Returns `200 {"ok": true, "backend": "python-sqlite"}`. |
| `POST` | `/api/demo/reset` | Public | `{}` | Clears all 6 tables and re-seeds initial demo data (`seed_database(conn, reset=True)`). Returns `200 {"ok": true, "message": "..."}`. |
| `GET` | `/api/public/overview` | Public | — | Returns `200 {"facilities": [...], "availability": [...], "trucks": [...], "transporters": {user_id: {user_id, name, district}}}`. |
| `GET` | `/api/facilities` | Public | Query: `location`, `crop`, `maxPrice` | Filters facilities in Python by substring `location`, `crop` membership in `supported_crops`, and `price_per_tonne <= maxPrice`. Returns `200 {"facilities": [...]}`. |
| `GET` | `/api/availability` | Public | — | Returns `200 {"availability": [...]}` (all slot rows). |
| `GET` | `/api/trucks` | Public | Query: `from`, `to`, `minCap`, `availableOnly` | Filters trucks by `route_from`, `route_to`, `capacity_tonnes >= minCap`, and `is_available` (`"true"`). Enriches each with `transporter_name`. Returns `200 {"trucks": [...]}`. |

### 3.2 Authentication Endpoints

| Method | Path | Auth / Role | Inputs (Body) | Behavior & Response |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | `{identifier, password, otp}` | Validates `otp === "1234"` (`400`), non-empty `identifier` & `password` (`400`). Matches `UPPER(user_id) = UPPER(identifier) OR phone = identifier`, verifies PBKDF2 hash (`401` on mismatch). Returns `200 {"user": {...}, "token": "..."}`. |
| `POST` | `/api/auth/register` | Public | `{user_id, name, phone, district, role, password, otp}` | Validates all required fields, `role` in `{Farmer, Owner, Transporter}`, `otp === "1234"` (`400`). Rejects duplicate `user_id` (case-insensitive) or `phone` (`409`). Uppercases `user_id`, hashes password, inserts user. Returns `201 {"user": {...}, "token": "..."}`. |
| `GET` | `/api/auth/me` | Bearer Token (Any role) | Header: `Authorization: Bearer <token>` | Validates HMAC token and user existence (`401`). Returns `200 {"user": {...}}`. |

### 3.3 Farmer Endpoints

| Method | Path | Auth / Role | Inputs (Body) | Behavior & Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/bookings/my` | Bearer (`Farmer`) | — | Joins `bookings` with `availability`, `facilities`, `payments`, `trucks` for `user.user_id` ordered newest first (`rowid DESC`). Resolves fallback snapshot fields if slot/facility was deleted. Returns `200 {"bookings": [...]}`. |
| `POST` | `/api/bookings` | Bearer (`Farmer`) | `{availability_id, crop, quantity_tonnes, start_date, end_date, truck_id?}` | Validates required fields, `quantity_tonnes > 0`, `end_date >= start_date`, slot existence (`404`), date range within `[slot.from_date, slot.to_date]`, `slot.free_capacity_tonnes >= qty`, and optional `truck_id` (exists, `is_available`, `capacity_tonnes >= qty`). Inserts booking with `status='Requested'` and facility snapshot (`facility_name`, `facility_location`, `price_per_tonne`). Returns `201 {"booking": {...}}`. |
| `GET` | `/api/payments/my` | Bearer (`Farmer`) | — | Joins `payments` + `bookings` + optional `availability`/`facilities` for `user.user_id`. Computes `days`, `rate`, `qty`, `amount`. Returns `200 {"bills": [...]}`. |
| `POST` | `/api/payments/:payment_id/pay` | Bearer (`Farmer`) | `{payment_method}` | Validates `payment_method` in `{UPI, Card, Cash}` (`400`), bill exists (`404`), belongs to farmer (`403`), not already `Paid` (`400`). Updates `payment_method`, `payment_status='Paid'`, `payment_date=today`. Returns `200 {"payment": {...}}`. |

### 3.4 Cold Storage Owner Endpoints

| Method | Path | Auth / Role | Inputs (Body) | Behavior & Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/owner/dashboard` | Bearer (`Owner`) | — | Fetches owner's `facilities`, their `availability` slots, and all `bookings` across those slots (joined with farmer `name` and `phone`). Returns `200 {"facilities": [...], "availability": [...], "bookings": [...]}`. |
| `POST` | `/api/facilities` | Bearer (`Owner`) | `{name, location, latitude?, longitude?, capacity_tonnes, temperature_range, price_per_tonne, supported_crops?}` | Validates required fields & positive `capacity_tonnes`/`price_per_tonne`. Defaults `lat/lng` to Hubli (`15.3647`/`75.1240`) and `supported_crops` to all 5 crops if empty. Generates `FAC-...` ID. Returns `201 {"facility": {...}}`. |
| `PUT` | `/api/facilities/:facility_id` | Bearer (`Owner`) | Same as `POST /api/facilities` | Verifies facility exists (`404`) and `owner_id === user.user_id` (`403`). Updates facility fields. Returns `200 {"facility": {...}}`. |
| `DELETE` | `/api/facilities/:facility_id` | Bearer (`Owner`) | — | Verifies ownership (`403`). Blocks with `409` if any `Requested` or `Confirmed` booking exists on its slots. Deletes facility (cascading to `availability`). Returns `200 {"ok": true}`. |
| `POST` | `/api/availability` | Bearer (`Owner`) | `{facility_id, from_date, to_date, free_capacity_tonnes}` | Verifies facility exists (`404`) & ownership (`403`), `free_capacity_tonnes > 0`, `to_date >= from_date`. Generates `AVL-...` ID. Returns `201 {"slot": {...}}`. |
| `DELETE` | `/api/availability/:availability_id` | Bearer (`Owner`) | — | Verifies slot exists (`404`) & facility ownership (`403`). Blocks with `409` if any `Requested` or `Confirmed` booking references it. Deletes slot. Returns `200 {"ok": true}`. |
| `POST` | `/api/bookings/:booking_id/confirm` | Bearer (`Owner`) | `{}` | Runs inside `BEGIN IMMEDIATE` transaction. Verifies booking exists (`404`), facility ownership (`403`), `status === 'Requested'` (`400`), and `free_capacity_tonnes >= quantity_tonnes` (`409`). Decrements `free_capacity_tonnes` and sets `status='Confirmed'`. Returns `200 {"ok": true, "status": "Confirmed"}`. |
| `POST` | `/api/bookings/:booking_id/decline` | Bearer (`Owner`) | `{}` | Runs inside `BEGIN IMMEDIATE`. Verifies ownership (`403`) and `status === 'Requested'` (`400`). Sets `status='Declined'`. Returns `200 {"ok": true, "status": "Declined"}`. |
| `POST` | `/api/bookings/:booking_id/complete` | Bearer (`Owner`) | `{}` | Runs inside `BEGIN IMMEDIATE`. Verifies ownership (`403`) and `status === 'Confirmed'` (`400`). Sets `status='Completed'`. If no payment row exists, computes `amount = round(qty * days_between * rate, 2)` and inserts `PAY-...` (`Pending`). Returns `200 {"ok": true, "status": "Completed", "payment_id"?, "amount"?}`. |

### 3.5 Transporter Endpoints

| Method | Path | Auth / Role | Inputs (Body) | Behavior & Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/transporter/trucks` | Bearer (`Transporter`) | — | Returns `200 {"trucks": [...]}` where `transporter_id === user.user_id`. |
| `POST` | `/api/trucks` | Bearer (`Transporter`) | `{truck_id, capacity_tonnes, route_from, route_to, contact_number}` | Uppercases `truck_id`, checks uniqueness (`409`), sets `is_available = 1`. Returns `201 {"truck": {...}}`. |
| `PUT` | `/api/trucks/:truck_id` | Bearer (`Transporter`) | `{capacity_tonnes, route_from, route_to, contact_number}` | Verifies truck exists (`404`) and `transporter_id === user.user_id` (`403`). Updates fields. Returns `200 {"truck": {...}}`. |
| `PATCH` | `/api/trucks/:truck_id/availability` | Bearer (`Transporter`) | `{}` | Verifies ownership (`403`), flips `is_available` (`0 <-> 1`). Returns `200 {"truck": {...}}`. |
| `DELETE` | `/api/trucks/:truck_id` | Bearer (`Transporter`) | — | Verifies ownership (`403`) and deletes truck. Returns `200 {"ok": true}`. |

---

## 4. SQLite Database Schema Inventory (`backend/db.py`)

Foreign keys are enabled per connection via `PRAGMA foreign_keys = ON`.

### 4.1 `users` (Seeded: 11 rows — 5 Farmers, 3 Owners, 3 Transporters)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `user_id` | `TEXT` | `PRIMARY KEY` | Uppercase custom ID (e.g., `FARM01`, `OWN01`, `TRN01`). |
| `name` | `TEXT` | `NOT NULL` | Full name or FPO/logistics company name. |
| `phone` | `TEXT` | `NOT NULL UNIQUE` | Login identifier & contact number. |
| `role` | `TEXT` | `NOT NULL CHECK (role IN ('Farmer', 'Owner', 'Transporter'))` | RBAC role. |
| `district` | `TEXT` | `NOT NULL` | Hubli, Dharwad, Belgaum, Gadag, Bagalkot, Bengaluru, etc. |
| `password_hash` | `TEXT` | `NOT NULL` | Format: `<32-char hex salt>$<64-char pbkdf2_hmac sha256 hex>`. |
| `created_at` | `TEXT` | `DEFAULT CURRENT_TIMESTAMP` | Creation timestamp. |

### 4.2 `facilities` (Seeded: 6 rows)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `facility_id` | `TEXT` | `PRIMARY KEY` | Format: `FAC-<ms4><rand3>` (seeded `FAC-201`..`FAC-206`). |
| `name` | `TEXT` | `NOT NULL` | Cold hub name. |
| `location` | `TEXT` | `NOT NULL` | District/city name. |
| `latitude` | `TEXT` | `NOT NULL` | Stored as string for Google Maps query URL. |
| `longitude` | `TEXT` | `NOT NULL` | Stored as string for Google Maps query URL. |
| `capacity_tonnes` | `REAL` | `NOT NULL` | Total facility capacity (MT). |
| `temperature_range` | `TEXT` | `NOT NULL` | Display string (e.g., `0°C to 4°C`). |
| `price_per_tonne` | `REAL` | `NOT NULL` | Daily tariff in INR per tonne per day. |
| `supported_crops` | `TEXT` | `NOT NULL DEFAULT '[]'` | JSON-serialized string array (`["Onion", ...]`). |
| `owner_id` | `TEXT` | `NOT NULL REFERENCES users(user_id) ON DELETE CASCADE` | Owning `Owner` user. |

### 4.3 `availability` (Seeded: 6 rows)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `availability_id` | `TEXT` | `PRIMARY KEY` | Format: `AVL-<ms4><rand3>` (seeded `AVL-301`..`AVL-306`). |
| `facility_id` | `TEXT` | `NOT NULL REFERENCES facilities(facility_id) ON DELETE CASCADE` | Parent facility. |
| `from_date` | `TEXT` | `NOT NULL` | ISO date `YYYY-MM-DD`. |
| `to_date` | `TEXT` | `NOT NULL` | ISO date `YYYY-MM-DD`. |
| `free_capacity_tonnes` | `REAL` | `NOT NULL` | Decremented when bookings are confirmed. |

### 4.4 `trucks` (Seeded: 5 rows)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `truck_id` | `TEXT` | `PRIMARY KEY` | Vehicle registration number (e.g., `KA-25-TR-4410`). |
| `transporter_id` | `TEXT` | `NOT NULL REFERENCES users(user_id) ON DELETE CASCADE` | Owning `Transporter` user. |
| `capacity_tonnes` | `REAL` | `NOT NULL` | Max payload in MT. |
| `route_from` | `TEXT` | `NOT NULL` | Origin district. |
| `route_to` | `TEXT` | `NOT NULL` | Destination district. |
| `contact_number` | `TEXT` | `NOT NULL` | Driver/dispatch phone. |
| `is_available` | `INTEGER` | `NOT NULL DEFAULT 1` | Boolean flag (`1` = Available, `0` = Busy). |

### 4.5 `bookings` (Seeded: 4 rows)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `booking_id` | `TEXT` | `PRIMARY KEY` | Format: `BKG-<ms4><rand3>` (seeded `BKG-401`..`BKG-404`). |
| `user_id` | `TEXT` | `NOT NULL REFERENCES users(user_id) ON DELETE CASCADE` | Booking `Farmer` user. |
| `availability_id` | `TEXT` | `NOT NULL` | **No DB FK constraint** (allows historical retention via snapshots). |
| `truck_id` | `TEXT` | Nullable | Optional truck ID; **no DB FK constraint**. |
| `crop` | `TEXT` | `NOT NULL` | Selected crop name. |
| `quantity_tonnes` | `REAL` | `NOT NULL` | Requested tonnage. |
| `start_date` | `TEXT` | `NOT NULL` | ISO date `YYYY-MM-DD`. |
| `end_date` | `TEXT` | `NOT NULL` | ISO date `YYYY-MM-DD`. |
| `status` | `TEXT` | `NOT NULL CHECK (status IN ('Requested', 'Confirmed', 'Declined', 'Completed'))` | State machine status. |
| `facility_name` | `TEXT` | Nullable | Snapshot of facility name at booking time. |
| `facility_location` | `TEXT` | Nullable | Snapshot of facility location. |
| `price_per_tonne` | `REAL` | Nullable | Snapshot of daily rate at booking time. |

### 4.6 `payments` (Seeded: 2 rows)
| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `payment_id` | `TEXT` | `PRIMARY KEY` | Format: `PAY-<ms4><rand3>` (seeded `PAY-501`, `PAY-502`). |
| `booking_id` | `TEXT` | `NOT NULL UNIQUE REFERENCES bookings(booking_id) ON DELETE CASCADE` | One-to-one with `bookings`. |
| `bill_date` | `TEXT` | `NOT NULL` | ISO date generated when booking completes. |
| `amount` | `REAL` | `NOT NULL` | Computed `quantity_tonnes * days * price_per_tonne`. |
| `payment_method` | `TEXT` | `NOT NULL DEFAULT ''` | `''`, `'UPI'`, `'Card'`, or `'Cash'`. |
| `payment_status` | `TEXT` | `NOT NULL CHECK (payment_status IN ('Pending', 'Paid'))` | Bill status. |
| `payment_date` | `TEXT` | Nullable | ISO date when marked paid (`NULL` while Pending). |

---

## 5. Authentication & Authorization Workflow

1. **Password Security**: `hash_password()` generates a random 16-byte hex salt and computes `PBKDF2-HMAC-SHA256` with `100,000` iterations (`salt$digest`). All 11 seed users share password `"password123"`. Verification uses `hmac.compare_digest`.
2. **OTP Verification**: Demo-only static check (`otp === "1234"`) on both `/api/auth/login` and `/api/auth/register`.
3. **Token Issuance (`create_token`)**:
   * Builds compact JSON `{ "uid": user_id, "role": role, "exp": now + 604800 }` (7-day expiry).
   * Encodes as URL-safe base64 (padding stripped) + `.` + `HMAC-SHA256` hex signature using `APP_SECRET`.
4. **Request Verification (`require_auth`)**:
   * Extracts `Authorization: Bearer <token>`, verifies signature & `exp`, re-queries `users` table by `uid` (ensuring user still exists and reads current `role`), and enforces `allowed_roles` (`403` on mismatch).
5. **Client Session State (`js/data.js`, `js/app.js`)**:
   * Stores `coldlink_current_user` (JSON) and `coldlink_auth_token` (string) in `localStorage`.
   * Page guards (`ColdLinkUI.requireAuth(allowedRoles)`) redirect unauthenticated users to `login.html` and wrong-role users to their own role dashboard.
   * On any `401` response from a non-auth `/api/*` call, `apiRequest()` clears `localStorage` session and redirects to `login.html`.

---

## 6. Business Logic & Workflows

### 6.1 Facility & Availability Slot Workflow (Owner)
* Owners create/edit facilities (`FAC-*`) with location, coordinates, total capacity, temperature range, daily rate, and supported crops.
* Owners publish availability slots (`AVL-*`) specifying `from_date`, `to_date` (`to_date >= from_date`), and `free_capacity_tonnes` (`> 0`).
* **Deletion Guard**: Deleting a facility or slot is rejected (`409`) if any linked booking is in `Requested` or `Confirmed` status. Completed/Declined bookings preserve historical display via snapshotted `facility_name`, `facility_location`, and `price_per_tonne` columns.

### 6.2 Search & Booking Creation Workflow (Farmer)
* `index.html`, `search-storage.html`, and `farmer-dashboard.html` filter availability slots client-side against `location`, `crop` (against `facility.supported_crops`), `qty` (`free_capacity_tonnes >= qty`), `maxPrice`, and date bounds (`slot.from_date <= startDate` and `slot.to_date >= endDate`).
* Submitting the booking modal checks:
  * `end_date >= start_date`, `start_date >= slot.from_date`, `end_date <= slot.to_date`.
  * `slot.free_capacity_tonnes >= quantity_tonnes`.
  * If `truck_id` is selected: truck exists, `is_available` is true, and `truck.capacity_tonnes >= quantity_tonnes`.
* Booking starts in **`Requested`** status (does **not** decrement slot capacity yet).

### 6.3 Booking Lifecycle & Auto-Billing (Owner -> Farmer)
```text
Requested ──[Owner Confirm]──> Confirmed ──[Owner Complete]──> Completed (+ Auto-Bill: Pending)
    │                                                                 │
    └──[Owner Decline]──> Declined                                    └──[Farmer Pay]──> Paid
```
* **Confirm**: Runs inside SQLite `BEGIN IMMEDIATE`. Re-checks `free_capacity_tonnes >= quantity_tonnes` (`409` if insufficient), deducts `quantity_tonnes` from `availability.free_capacity_tonnes`, and sets `status = 'Confirmed'`.
* **Decline**: Allowed only from `Requested`; sets `status = 'Declined'` (no capacity change).
* **Complete**: Allowed only from `Confirmed`; sets `status = 'Completed'` and creates a `Pending` payment if none exists for that `booking_id`.
* **Billing Formula (`days_between`)**:
  * `days = (end_date - start_date).days`, minimum `1` if `<= 0` (same-day booking = 1 day).
  * `amount = round(quantity_tonnes * days * rate, 2)` using current `facility.price_per_tonne` (falling back to booking snapshot or `120`).
* **Payment**: Farmer pays `Pending` bills via `UPI`, `Card`, or `Cash`; sets `payment_status = 'Paid'` and `payment_date = today`.

### 6.4 Transporter Fleet Workflow
* Transporters list trucks (`truck_id` as primary key, uppercased), edit payload/route/contact, toggle `is_available`, or delete trucks.
* `trucks.html` displays all trucks with filters for `route_from`, `route_to`, minimum capacity, and a **Contact Transporter** modal (`tel:` link).

---

## 7. Frontend / Backend Dependencies Matrix

`js/data.js` exposes `window.ColdLinkAPI`, which probes `GET /api/health` once per page load (skipping if `file:` protocol with no `coldlink_api_url` set) and falls back to `ColdLinkDB` (`localStorage`) when offline/static.

| Frontend File | `ColdLinkAPI` / Backend Endpoints Used | Role Guard |
| :--- | :--- | :--- |
| `index.html` | `getPublicOverview()` -> `GET /api/public/overview`; `resetDemoData()` -> `POST /api/demo/reset` | Public |
| `login.html` / `js/auth.js` | `login()` -> `POST /api/auth/login` | Public |
| `register.html` / `js/auth.js` | `register()` -> `POST /api/auth/register` | Public |
| `search-storage.html` / `js/farmer.js` | `getPublicOverview()` -> `GET /api/public/overview`; `createBooking()` -> `POST /api/bookings` | Public browse; `Farmer` to book |
| `farmer-dashboard.html` / `js/farmer.js` | `getPublicOverview()`, `getMyBookings()` -> `GET /api/bookings/my`, `getMyPayments()` -> `GET /api/payments/my`, `createBooking()` | `Farmer` |
| `my-bookings.html` / `js/booking.js` | `getMyBookings()` -> `GET /api/bookings/my` | `Farmer` |
| `payments.html` / `js/payment.js` | `getMyPayments()` -> `GET /api/payments/my`, `payBill()` -> `POST /api/payments/:id/pay` | `Farmer` |
| `owner-dashboard.html` / `js/owner.js` | `getOwnerDashboard()` -> `GET /api/owner/dashboard`, `saveFacility()` -> `POST/PUT /api/facilities`, `deleteFacility()` -> `DELETE /api/facilities/:id`, `addAvailability()` -> `POST /api/availability`, `deleteAvailability()` -> `DELETE /api/availability/:id`, `bookingAction()` -> `POST /api/bookings/:id/{confirm,decline,complete}` | `Owner` |
| `transporter-dashboard.html` / `js/transporter.js` | `getTransporterTrucks()` -> `GET /api/transporter/trucks`, `saveTruck()` -> `POST/PUT /api/trucks`, `toggleTruckAvailability()` -> `PATCH /api/trucks/:id/availability`, `deleteTruck()` -> `DELETE /api/trucks/:id` | `Transporter` |
| `trucks.html` / `js/transporter.js` | `getPublicOverview()` -> `GET /api/public/overview` | Public |

---

## 8. Migration Requirements (Python + SQLite -> MERN Stack)

To migrate cleanly without losing existing features:

1. **Backend (`server/` — Node.js + Express + Mongoose + JWT)**:
   * Replace `server.py` and `backend/*` with an Express app (`express`, `mongoose`, `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv`).
   * **MongoDB / Mongoose Schemas** (6 collections matching SQLite tables):
     * `User`, `Facility`, `Availability`, `Truck`, `Booking`, `Payment`.
     * Preserve existing business keys (`user_id`, `facility_id`, `availability_id`, `truck_id`, `booking_id`, `payment_id`) as unique indexed fields (in addition to MongoDB `_id`) OR keep them as primary API identifiers so all frontend routes and seeded IDs (`FARM01`, `FAC-201`, `AVL-301`, `BKG-401`, `PAY-501`) remain compatible.
     * Index `users.user_id` (unique), `users.phone` (unique), `trucks.truck_id` (unique), `payments.booking_id` (unique), `availability.facility_id`, `bookings.user_id`, `bookings.availability_id`.
   * **JWT Auth Middleware**:
     * Sign JWTs with `JWT_SECRET` (`expiresIn: '7d'`), carrying `{ uid: user.user_id, role: user.role }`.
     * `authenticate` + `authorize(...roles)` Express middleware returning `401` / `403` JSON errors matching `{ error: "..." }`.
   * **Atomic Capacity Deduction in MongoDB**:
     * In `POST /api/bookings/:id/confirm`, replace SQLite `BEGIN IMMEDIATE` with either a MongoDB conditional atomic update (`Availability.findOneAndUpdate({ availability_id, free_capacity_tonnes: { $gte: qty } }, { $inc: { free_capacity_tonnes: -qty } })`) or a Mongoose multi-document session/transaction (note: MongoDB transactions require a replica set like Atlas, whereas conditional `$inc` works on both standalone local MongoDB and Atlas!).
   * **Database Seeding**:
     * Port `SEED_USERS`, `SEED_FACILITIES`, `SEED_AVAILABILITY`, `SEED_TRUCKS`, `SEED_BOOKINGS`, `SEED_PAYMENTS` into a reusable idempotent seeder + `POST /api/demo/reset` endpoint.

2. **Frontend (`client/` — React + Vite + React Router)**:
   * Preserve the existing green/white/dark-green visual design system (`css/style.css`) and all 10 page views/routes:
     * `/` (Landing), `/login`, `/register`, `/search-storage`, `/trucks`
     * `/farmer/dashboard`, `/farmer/bookings`, `/farmer/payments` (or matching routes)
     * `/owner/dashboard`
     * `/transporter/dashboard`
   * Replace imperative DOM manipulation with React state, `AuthContext` (JWT + `/api/auth/me` verification on load), `ProtectedRoute` with role checks, reusable `DashboardLayout`, `FacilityCard`, `BookingModal`, `PaymentModal`, `Toast` provider, and an API client (`VITE_API_URL` / Vite dev proxy `/api` -> Express port).
   * Note: Fix the 3 minor tablet/split-screen CSS layout bugs observed in `css/style.css` during the React migration (`min-width: 0` on `.card`, collapse `.grid-2` / `.form-grid-3` cleanly at `<= 1024px`).

---

## 9. Missing Functionality, Bugs & Security Concerns

### 9.1 Security Concerns
1. **Hardcoded Demo OTP (`DEMO_OTP = "1234"`)**: Anyone can log in or register by entering `1234`; no real SMS/email OTP delivery or expiry exists (`backend/db.py`, `backend/handlers.py`).
2. **Wildcard CORS (`Access-Control-Allow-Origin: *`)**: `server.py` allows any origin; in Express, restrict `cors({ origin: process.env.CORS_ORIGIN || ... })` in production.
3. **No Request Body Size Limit / No Rate Limiting**: `server.py` reads `Content-Length` without an upper cap (potential memory exhaustion) and lacks rate limiting on `/api/auth/login`, `/api/auth/register`, and `/api/demo/reset`.
4. **Public Unauthenticated `/api/demo/reset`**: Anyone can wipe and reset the entire database without authentication or environment gating (`NODE_ENV !== 'production'`).
5. **Weak Password Policy**: Registration only checks that `password` is non-empty (a 1-character password is accepted).
6. **Token Invalidation**: Current HMAC tokens (and standard stateless JWTs) have no logout revocation/blocklist if a token is compromised.
7. **Token Stored in `localStorage`**: Vulnerable to XSS if any unsafe HTML were ever rendered (current frontend uses `escapeHtml`; React JSX escapes by default).

### 9.2 Bugs & Data Integrity Gaps
1. **No Validation Comparing `slot.free_capacity_tonnes` Against `facility.capacity_tonnes`**: Owners can publish an availability slot with `free_capacity_tonnes` greater than the facility's `capacity_tonnes`, or edit a facility's total capacity below active allocations.
2. **Missing DB Foreign Keys on `bookings.availability_id` and `bookings.truck_id`**:
   * `bookings` omits SQLite `REFERENCES` on `availability_id` and `truck_id` so snapshots survive slot deletion, which means orphaned references can exist if a transporter deletes a truck currently assigned to a `Requested`/`Confirmed` booking (`DELETE /api/trucks/:id` does not check for active bookings!).
3. **Truck Double-Booking & Availability**: Selecting a truck on `POST /api/bookings` checks `is_available` at request time, but neither booking creation nor owner confirmation marks the truck busy or prevents multiple overlapping bookings from selecting the same truck.
4. **No Booking Cancellation by Farmer**: Once a farmer submits a `Requested` booking, there is no endpoint or UI button for the farmer to cancel it.
5. **No Owner Access to Billing/Revenue Records**: `payments` endpoints only exist for `Farmer` (`GET /api/payments/my`); Owners can generate bills on completion (`POST /api/bookings/:id/complete`) but have no endpoint/UI view to see payment status (`Pending` vs `Paid`) for their facilities.
6. **Unused `backend/handlers.py` Query Filters in Frontend**: `GET /api/facilities` and `GET /api/trucks` support query parameters, but `js/farmer.js` and `js/transporter.js` fetch all data via `GET /api/public/overview` and filter client-side.
7. **Minor Frontend Dead Code & CSS Layout Issues**:
   * `getFarmerBills` in `js/payment.js` (lines 10–35) is now dead local code superseded by `ColdLinkAPI.getMyPayments`.
   * Tablet/split-screen (~862px width) layout overflow on `owner-dashboard.html` (`.card` missing `min-width: 0`) and squished filter numeric inputs in `.form-grid-3` (`css/style.css`).
   * `index.html` briefly flashes static placeholder stats (`6+`, `2,100+ MT`, `5+`) before `/api/public/overview` resolves.

### 9.3 Migration Risks & Recommendations
* **GitHub Pages Compatibility**: GitHub Pages (`seee-yaaa.github.io/COLD-LINK/`) only serves static built assets (`vite build` output in `dist/`), not a Node/Express server or MongoDB. Recommend deploying Express + MongoDB Atlas on Render/Railway/Fly.io and configuring React Router (`HashRouter` or GitHub Pages 404 SPA fallback) + `VITE_API_URL` if hosting the frontend on GitHub Pages, or serving the built `client/dist` directly from Express on a full-stack host.
* **MongoDB Transactions Requirement**: Avoid assuming multi-document MongoDB transactions work on a single-node local MongoDB (which throws `Transaction numbers are only allowed on a replica set member`). Use atomic single-document conditional updates (`$inc` with `$gte` capacity filter) for `confirmBooking` so it works identically on local standalone MongoDB and MongoDB Atlas.
* **Preserve Existing API Contract**: Keeping consistent JSON shapes and error format (`{ error: "..." }`) makes migration incremental and verifiable against existing workflows.
