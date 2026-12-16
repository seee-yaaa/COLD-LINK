# ColdLink – Smart Cold Storage & Reefer Transport Platform

ColdLink is a full-stack web application connecting **Farmers / FPOs**, **Cold Storage Owners**, and **Refrigerated Transporters** on a single transparent cold-chain platform.

## Architecture

- **Backend (`server.py`, `backend/db.py`, `backend/handlers.py`)**: Zero-dependency Python 3 HTTP + REST API server backed by **SQLite (`coldlink.db`)** with PBKDF2 password hashing, HMAC-signed Bearer session tokens, role-based access control, atomic capacity updates, and automatic billing generation.
- **Frontend (`*.html`, `css/`, `js/`, `assets/`)**: Responsive dashboard UI that automatically connects to `/api/*` when served by `server.py` (or configured via `localStorage.coldlink_api_url`), and gracefully falls back to `localStorage` when hosted statically (e.g., GitHub Pages).

## Running Full-Stack Locally (Python + SQLite)

Requires Python 3.10+ (no `pip install` needed — uses Python's standard library):

```bash
python server.py
```

Then open **http://localhost:8000** in your browser.

- Custom port: `PORT=8080 python server.py`
- Custom DB path: `COLDLINK_DB_PATH=/path/to/coldlink.db python server.py`

## API Endpoints

- `GET /api/health` — Backend health check
- `GET /api/public/overview` — Facilities, availability slots, trucks, and transporter directory
- `POST /api/auth/login` | `POST /api/auth/register` | `GET /api/auth/me` — Auth & session tokens
- `GET /api/bookings/my` | `POST /api/bookings` — Farmer booking creation & tracking
- `GET /api/payments/my` | `POST /api/payments/<id>/pay` — Farmer billing & payments
- `GET /api/owner/dashboard` | `POST/PUT/DELETE /api/facilities` | `POST/DELETE /api/availability`
- `POST /api/bookings/<id>/confirm` | `decline` | `complete` — Owner booking workflow & auto-billing
- `GET /api/transporter/trucks` | `POST/PUT/DELETE /api/trucks` | `PATCH /api/trucks/<id>/availability`
- `POST /api/demo/reset` — Reset SQLite database to initial seed data

## Demo Accounts

All demo accounts use password `password123` and OTP `1234` on `login.html`:

| Role | User ID | Phone |
| --- | --- | --- |
| Farmer / FPO | `FARM01` | `9845123001` |
| Cold Storage Owner | `OWN01` | `9900112201` |
| Transporter | `TRN01` | `9740011001` |

## Hosting on GitHub Pages (Frontend Static Mode)

1. Push this repository to GitHub (`main` branch).
2. Go to **Settings → Pages** → **Deploy from a branch** → `main` / `/ (root)` → **Save**.
3. For full backend persistence in production, deploy `server.py` on any Python host (e.g., Render, Railway, Fly.io).
