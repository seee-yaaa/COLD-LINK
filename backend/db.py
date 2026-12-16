"""SQLite persistence, seed data, password hashing, and HMAC token utilities."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

ROOT_DIR = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.environ.get("COLDLINK_DB_PATH", str(ROOT_DIR / "coldlink.db")))
SECRET_FILE = ROOT_DIR / ".coldlink_secret"

TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days
DEMO_OTP = "1234"


def _load_secret() -> bytes:
    env_secret = os.environ.get("COLDLINK_SECRET")
    if env_secret:
        return env_secret.encode("utf-8")
    if SECRET_FILE.exists():
        return SECRET_FILE.read_text(encoding="utf-8").strip().encode("utf-8")
    secret = secrets.token_hex(32)
    SECRET_FILE.write_text(secret, encoding="utf-8")
    return secret.encode("utf-8")


APP_SECRET = _load_secret()


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return f"{salt}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, expected_hex = stored_hash.split("$", 1)
    except ValueError:
        return False
    candidate = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000).hex()
    return hmac.compare_digest(candidate, expected_hex)


def create_token(user_id: str, role: str) -> str:
    payload = {
        "uid": user_id,
        "role": role,
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(APP_SECRET, b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def verify_token(token: str) -> dict[str, Any] | None:
    try:
        b64, sig = token.split(".", 1)
    except ValueError:
        return None
    expected_sig = hmac.new(APP_SECRET, b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None
    padded = b64 + "=" * (-len(b64) % 4)
    try:
        payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except Exception:
        return None
    if int(payload.get("exp", 0)) < int(time.time()):
        return None
    return payload


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
    finally:
        conn.close()


def generate_id(prefix: str) -> str:
    ts = str(int(time.time() * 1000))[-4:]
    rand = secrets.randbelow(900) + 100
    return f"{prefix}-{ts}{rand}"


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('Farmer', 'Owner', 'Transporter')),
    district TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS facilities (
    facility_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    location TEXT NOT NULL,
    latitude TEXT NOT NULL,
    longitude TEXT NOT NULL,
    capacity_tonnes REAL NOT NULL,
    temperature_range TEXT NOT NULL,
    price_per_tonne REAL NOT NULL,
    supported_crops TEXT NOT NULL DEFAULT '[]',
    owner_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS availability (
    availability_id TEXT PRIMARY KEY,
    facility_id TEXT NOT NULL REFERENCES facilities(facility_id) ON DELETE CASCADE,
    from_date TEXT NOT NULL,
    to_date TEXT NOT NULL,
    free_capacity_tonnes REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS trucks (
    truck_id TEXT PRIMARY KEY,
    transporter_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    capacity_tonnes REAL NOT NULL,
    route_from TEXT NOT NULL,
    route_to TEXT NOT NULL,
    contact_number TEXT NOT NULL,
    is_available INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS bookings (
    booking_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    availability_id TEXT NOT NULL,
    truck_id TEXT,
    crop TEXT NOT NULL,
    quantity_tonnes REAL NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('Requested', 'Confirmed', 'Declined', 'Completed')),
    facility_name TEXT,
    facility_location TEXT,
    price_per_tonne REAL
);

CREATE TABLE IF NOT EXISTS payments (
    payment_id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(booking_id) ON DELETE CASCADE,
    bill_date TEXT NOT NULL,
    amount REAL NOT NULL,
    payment_method TEXT NOT NULL DEFAULT '',
    payment_status TEXT NOT NULL CHECK (payment_status IN ('Pending', 'Paid')),
    payment_date TEXT
);
"""


SEED_USERS = [
    ("FARM01", "Ramesh Kulkarni", "9845123001", "Farmer", "Hubli"),
    ("FARM02", "Basavaraj Patil", "9845123002", "Farmer", "Dharwad"),
    ("FARM03", "Lakshmi Devi FPO", "9845123003", "Farmer", "Belgaum"),
    ("FARM04", "Suresh Gowda", "9845123004", "Farmer", "Gadag"),
    ("FARM05", "Manjunath Desai", "9845123005", "Farmer", "Bagalkot"),
    ("OWN01", "Anand Shetty", "9900112201", "Owner", "Hubli"),
    ("OWN02", "Prakash Angadi", "9900112202", "Owner", "Belgaum"),
    ("OWN03", "Kavita Rao", "9900112203", "Owner", "Bengaluru"),
    ("TRN01", "VRL Reefer Logistics", "9740011001", "Transporter", "Hubli"),
    ("TRN02", "Kaveri Cold Haul", "9740011002", "Transporter", "Belgaum"),
    ("TRN03", "Nandi Agro Express", "9740011003", "Transporter", "Bengaluru"),
]

SEED_FACILITIES = [
    ("FAC-201", "Sahyadri Agro Cold Hub", "Hubli", "15.3647", "75.1240", 1200, "0°C to 4°C", 140, ["Onion", "Potato", "Tomato", "Grapes"], "OWN01"),
    ("FAC-202", "Dharwad FreshVault Storage", "Dharwad", "15.4589", "75.0078", 850, "2°C to 8°C", 125, ["Mango", "Onion", "Tomato"], "OWN01"),
    ("FAC-203", "Belgaum GreenFreeze Logistics", "Belgaum", "15.8497", "74.4977", 1500, "-2°C to 4°C", 150, ["Grapes", "Potato", "Onion", "Mango"], "OWN02"),
    ("FAC-204", "Gadag Kisan Cold Chain", "Gadag", "15.4315", "75.6355", 600, "4°C to 10°C", 110, ["Onion", "Tomato", "Mango"], "OWN02"),
    ("FAC-205", "Bagalkot Grape & Agro Coolers", "Bagalkot", "16.1691", "75.6615", 950, "-1°C to 3°C", 135, ["Grapes", "Onion", "Potato"], "OWN03"),
    ("FAC-206", "Bengaluru Metro Cold Terminal", "Bengaluru", "12.9716", "77.5946", 2200, "-4°C to 6°C", 175, ["Mango", "Onion", "Tomato", "Potato", "Grapes"], "OWN03"),
]

SEED_AVAILABILITY = [
    ("AVL-301", "FAC-201", "2026-12-01", "2027-03-31", 340),
    ("AVL-302", "FAC-202", "2026-12-01", "2027-02-28", 210),
    ("AVL-303", "FAC-203", "2026-12-05", "2027-04-15", 480),
    ("AVL-304", "FAC-204", "2026-12-01", "2027-03-15", 190),
    ("AVL-305", "FAC-205", "2026-12-01", "2027-03-31", 260),
    ("AVL-306", "FAC-206", "2026-12-01", "2027-05-30", 620),
]

SEED_TRUCKS = [
    ("KA-25-TR-4410", "TRN01", 12, "Hubli", "Bengaluru", "9740011001", 1),
    ("KA-25-TR-4418", "TRN01", 8, "Dharwad", "Hubli", "9740011001", 1),
    ("KA-22-TR-8821", "TRN02", 16, "Belgaum", "Bengaluru", "9740011002", 1),
    ("KA-26-TR-1934", "TRN02", 10, "Gadag", "Hubli", "9740011002", 1),
    ("KA-01-TR-7740", "TRN03", 20, "Bagalkot", "Bengaluru", "9740011003", 1),
]

SEED_BOOKINGS = [
    ("BKG-401", "FARM01", "AVL-301", "KA-25-TR-4410", "Onion", 15, "2026-12-05", "2026-12-15", "Confirmed", "Sahyadri Agro Cold Hub", "Hubli", 140),
    ("BKG-402", "FARM01", "AVL-302", None, "Mango", 10, "2026-11-15", "2026-11-25", "Completed", "Dharwad FreshVault Storage", "Dharwad", 125),
    ("BKG-403", "FARM02", "AVL-301", "KA-25-TR-4418", "Potato", 20, "2026-12-10", "2026-12-22", "Requested", "Sahyadri Agro Cold Hub", "Hubli", 140),
    ("BKG-404", "FARM03", "AVL-303", "KA-22-TR-8821", "Grapes", 12, "2026-11-10", "2026-11-18", "Completed", "Belgaum GreenFreeze Logistics", "Belgaum", 150),
]

SEED_PAYMENTS = [
    ("PAY-501", "BKG-402", "2026-11-25", 12500, "", "Pending", None),
    ("PAY-502", "BKG-404", "2026-11-18", 14400, "UPI", "Paid", "2026-11-19"),
]


def seed_database(conn: sqlite3.Connection, reset: bool = False) -> None:
    if reset:
        for table in ("payments", "bookings", "trucks", "availability", "facilities", "users"):
            conn.execute(f"DELETE FROM {table}")

    count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if count > 0 and not reset:
        return

    default_pw_hash = hash_password("password123")
    conn.executemany(
        "INSERT INTO users (user_id, name, phone, role, district, password_hash) VALUES (?, ?, ?, ?, ?, ?)",
        [(uid, name, phone, role, district, default_pw_hash) for uid, name, phone, role, district in SEED_USERS],
    )
    conn.executemany(
        """
        INSERT INTO facilities
            (facility_id, name, location, latitude, longitude, capacity_tonnes, temperature_range, price_per_tonne, supported_crops, owner_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (fid, name, loc, lat, lng, cap, temp, price, json.dumps(crops), owner)
            for fid, name, loc, lat, lng, cap, temp, price, crops, owner in SEED_FACILITIES
        ],
    )
    conn.executemany(
        "INSERT INTO availability (availability_id, facility_id, from_date, to_date, free_capacity_tonnes) VALUES (?, ?, ?, ?, ?)",
        SEED_AVAILABILITY,
    )
    conn.executemany(
        "INSERT INTO trucks (truck_id, transporter_id, capacity_tonnes, route_from, route_to, contact_number, is_available) VALUES (?, ?, ?, ?, ?, ?, ?)",
        SEED_TRUCKS,
    )
    conn.executemany(
        """
        INSERT INTO bookings
            (booking_id, user_id, availability_id, truck_id, crop, quantity_tonnes, start_date, end_date, status, facility_name, facility_location, price_per_tonne)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        SEED_BOOKINGS,
    )
    conn.executemany(
        "INSERT INTO payments (payment_id, booking_id, bill_date, amount, payment_method, payment_status, payment_date) VALUES (?, ?, ?, ?, ?, ?, ?)",
        SEED_PAYMENTS,
    )
    conn.commit()


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(SCHEMA_SQL)
        seed_database(conn, reset=False)


def row_to_user(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "user_id": row["user_id"],
        "name": row["name"],
        "phone": row["phone"],
        "role": row["role"],
        "district": row["district"],
    }


def row_to_facility(row: sqlite3.Row) -> dict[str, Any]:
    try:
        crops = json.loads(row["supported_crops"])
    except Exception:
        crops = []
    return {
        "facility_id": row["facility_id"],
        "name": row["name"],
        "location": row["location"],
        "latitude": row["latitude"],
        "longitude": row["longitude"],
        "capacity_tonnes": row["capacity_tonnes"],
        "temperature_range": row["temperature_range"],
        "price_per_tonne": row["price_per_tonne"],
        "supported_crops": crops,
        "owner_id": row["owner_id"],
    }


def row_to_truck(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "truck_id": row["truck_id"],
        "transporter_id": row["transporter_id"],
        "capacity_tonnes": row["capacity_tonnes"],
        "route_from": row["route_from"],
        "route_to": row["route_to"],
        "contact_number": row["contact_number"],
        "is_available": bool(row["is_available"]),
    }
