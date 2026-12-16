# ColdLink Express + MongoDB Backend (`server/`)

Node.js + Express + Mongoose + MongoDB Atlas REST API backend for **ColdLink**.

---

## 1. Prerequisites & Setup

- **Node.js**: v20+ (verified on Node `v26.15.0` / npm `11.21.3`)
- **MongoDB**: MongoDB Atlas cluster (recommended, supports multi-document replica-set transactions) or standalone MongoDB

### Installation

```bash
cd server
npm.cmd install
```

*(On Windows PowerShell where `npm.ps1` is restricted by execution policy, use `npm.cmd`.)*

---

## 2. Environment Variables & MongoDB Configuration

Copy `.env.example` to `.env` inside `server/` (never commit `.env` to Git):

| Variable | Description | Default / Requirement |
| :--- | :--- | :--- |
| `PORT` | Express HTTP port | `5000` |
| `NODE_ENV` | `development` \| `test` \| `production` | `development` |
| `MONGODB_URI` | Development/Production MongoDB Atlas URI (e.g. `.../coldlink_dev`) | **Required** at runtime (`mongodb+srv://...`) |
| `TEST_MONGODB_URI` | Dedicated test MongoDB Atlas URI (e.g. `.../coldlink_test`) | Required for live `integration.mongo.test.js`; must differ from `MONGODB_URI` |
| `DB_CONNECT_TIMEOUT_MS` | Server selection timeout (ms) | `5000` |
| `DB_MAX_RETRIES` | Initial connection retry attempts | `3` |
| `JWT_SECRET` | HMAC secret for signing JWTs | Required in production (`>= 32` chars); ephemeral random in dev/test |
| `JWT_EXPIRES_IN` | JWT expiration duration | `7d` |
| `CORS_ORIGIN` | Comma-separated allowed browser origins | `http://localhost:5173,http://localhost:8000` |
| `ALLOW_DEMO_RESET` | Controls demo reset feature flag | `true` in dev, `false` in prod |
| `DEMO_OTP` | Optional dev-only OTP requirement for auth | Empty (disabled) by default |
| `SEED_RESET_PASSWORD` | Optional password applied when running `seed:import` | Empty -> generates random per-user bcrypt secrets |

---

## 3. Running the Server

```bash
npm.cmd run dev     # Development with file watch
npm.cmd start       # Standard startup
```

Health check: `GET http://localhost:5000/api/health`

---

## 4. Seed / SQLite Import Instructions

The idempotent importer [src/seed/importSqlite.js](src/seed/importSqlite.js) reads the legacy `coldlink.db` in **read-only mode** (never modifying SQLite), re-hashes all users with `bcryptjs` (never importing plaintext passwords), preserves historical booking/payment snapshots and active truck reservations, and skips existing records on reruns.

- **Safety guard**: Refuses to run when `NODE_ENV=production` unless `ALLOW_PROD_IMPORT=true` is explicitly set.
- **Usage** (requires `MONGODB_URI` in `server/.env`):

```bash
# Development import with custom test password for imported demo accounts:
$env:SEED_RESET_PASSWORD="ChangeMe!2026"
npm.cmd run seed:import
```

If `SEED_RESET_PASSWORD` is omitted, each imported user receives a unique cryptographically random password hash (requiring a password reset before login).

---

## 5. Complete API Endpoint Reference

### Health, Public Catalog & Authentication
| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server & live Mongoose DB connection status |
| `GET` | `/api/public/overview` | Public | Sanitized landing-page stats (`facilities_count`, `available_facilities_count`, `total_free_capacity_tonnes`, `active_trucks_count`) & public catalog (no PII/internal IDs) |
| `POST` | `/api/auth/register` | Public (Rate-limited) | Register `Farmer`, `Owner`, or `Transporter` (8+ char password, bcrypt, returns JWT) |
| `POST` | `/api/auth/login` | Public (Rate-limited) | Sign in with `identifier` (`user_id` or `phone`) & `password` |
| `GET` | `/api/auth/me` | Bearer JWT | Return authenticated user profile |
| `POST` | `/api/auth/logout` | Bearer JWT | Revoke current JWT (`jti`) |

### Facilities & Availability
| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/facilities` | Public (`optionalAuth`) | Filter facilities (`?location=&crop=&maxPrice=`; `owner_id` filter requires JWT; unauthenticated responses exclude PII/internal IDs) |
| `GET` | `/api/facilities/:id` | Public (`optionalAuth`) | View facility by `facility_id` or ObjectId (sanitized when unauthenticated) |
| `GET` | `/api/facilities/:id/availability` | Public (`optionalAuth`) | List availability slots for a facility (sanitized when unauthenticated) |
| `POST` | `/api/facilities` | Bearer + `Owner` | Create facility (coordinates, capacity, rate, crops) |
| `PUT` | `/api/facilities/:id` | Bearer + `Owner` | Update own facility (blocks capacity reduction below active slots) |
| `DELETE` | `/api/facilities/:id` | Bearer + `Owner` | Safe delete own facility + slots (blocks active bookings, preserves snapshots) |
| `GET` | `/api/availability` | Public (`optionalAuth`) | Filter availability slots (`?facility_id=&from_date=&to_date=&minCapacity=`; internal `facility` ObjectId filter requires JWT) |
| `GET` | `/api/availability/:id` | Public (`optionalAuth`) | View single availability slot (sanitized when unauthenticated) |
| `POST` | `/api/availability` | Bearer + `Owner` | Publish slot (`free_capacity_tonnes <= facility.capacity_tonnes`, no overlaps) |
| `PUT`/`PATCH` | `/api/availability/:id` | Bearer + `Owner` | Update own slot dates/capacity |
| `DELETE` | `/api/availability/:id` | Bearer + `Owner` | Safe delete own slot (blocks active bookings) |

### Trucks & Transporter Fleet
| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/trucks` | Public (`optionalAuth`) | Filter trucks (`?from=&to=&minCap=&availableOnly=true`; `transporter_id` filter requires JWT; unauthenticated responses exclude `contact_number` & internal IDs) |
| `GET` | `/api/trucks/:id` | Bearer JWT | View full truck details |
| `GET` | `/api/transporter/trucks` | Bearer + `Transporter` | List authenticated Transporter's fleet |
| `POST` | `/api/trucks` | Bearer + `Transporter` | Add refrigerated truck |
| `PUT` | `/api/trucks/:id` | Bearer + `Transporter` | Update own unreserved truck |
| `PATCH` | `/api/trucks/:id/availability` | Bearer + `Transporter` | Toggle own unreserved truck availability |
| `DELETE` | `/api/trucks/:id` | Bearer + `Transporter` | Safe delete unreserved truck (preserves snapshots) |

### Bookings & Owner Dashboard
| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/bookings` | Bearer + `Farmer` | Create booking (atomic capacity deduction & optional truck reservation) |
| `GET` | `/api/bookings/my` | Bearer + `Farmer` | List Farmer's bookings with snapshots & payment status |
| `GET` | `/api/bookings/owner` | Bearer + `Owner` | List bookings across Owner's facilities |
| `GET` | `/api/owner/dashboard` | Bearer + `Owner` | Owner facilities, availability slots, and bookings |
| `GET` | `/api/bookings/:id` | Bearer JWT | View booking (scoped to owning Farmer, facility Owner, or assigned Transporter) |
| `POST` | `/api/bookings/:id/confirm` | Bearer + `Owner` | Confirm `Requested` booking |
| `POST` | `/api/bookings/:id/decline` | Bearer + `Owner` | Decline `Requested` booking (restores capacity & releases truck once) |
| `POST` | `/api/bookings/:id/complete` | Bearer + `Owner` | Complete `Confirmed` booking (releases truck, generates `Pending` bill) |

### Billing & Payments
| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/payments/my` | Bearer + `Farmer` | List Farmer's bills |
| `GET` | `/api/payments/owner` | Bearer + `Owner` | List bills for Owner's facilities |
| `GET` | `/api/payments/:id` | Bearer JWT | View single payment (owning Farmer or facility Owner) |
| `POST` | `/api/payments/:id/pay` | Bearer + `Farmer` | Record payment (`UPI` \| `Card` \| `Cash`) matching exact bill `amount` |

---

## 6. Authentication & Workflow Examples

```bash
# Register
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"user_id":"FARM10","name":"Kiran Patil","phone":"9845123010","district":"Hubli","role":"Farmer","password":"Password123!"}'

# Login
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"identifier":"FARM10","password":"Password123!"}'

# Current User Profile & Logout
curl http://localhost:5000/api/auth/me -H "Authorization: Bearer <JWT>"
curl -X POST http://localhost:5000/api/auth/logout -H "Authorization: Bearer <JWT>"
```

---

## 7. Testing Commands

```bash
cd server
npm.cmd test      # Run all unit/API/parity tests (skips live MongoDB test unless TEST_MONGODB_URI is set)
npm.cmd audit     # Check dependency vulnerabilities
```

To run the live MongoDB Atlas integration suite against a dedicated test database (`TEST_MONGODB_URI` in `server/.env` or PowerShell):

```powershell
# Either configure TEST_MONGODB_URI in server/.env, or set in your shell:
$env:TEST_MONGODB_URI="mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/coldlink_test?retryWrites=true&w=majority"
npm.cmd test
```

> **Note:** When `TEST_MONGODB_URI` is not set, `integration.mongo.test.js` is skipped cleanly so no false live-DB verification is reported. Never point `TEST_MONGODB_URI` at your development or production database.

---

## 8. Known Limitations

1. **In-memory JWT revocation (`tokenBlacklist`)**: Logged-out token `jti`s are stored in memory per Node process; horizontal multi-instance deployments should move revocation to a MongoDB TTL collection or Redis.
2. **Standalone MongoDB vs. Atlas**: Multi-document Mongoose `ClientSession` transactions require a MongoDB replica set (such as MongoDB Atlas). On standalone local `mongod`, `runInTransaction` falls back to single-document atomic operators + compensation rollback.
3. **Simulated Payments**: No real payment gateway or banking credential storage is implemented.
