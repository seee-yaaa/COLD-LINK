"""REST API route handlers for ColdLink."""

from __future__ import annotations

import json
import sqlite3
from datetime import date, datetime
from typing import Any
from urllib.parse import unquote

from .db import (
    DEMO_OTP,
    create_token,
    generate_id,
    get_connection,
    hash_password,
    row_to_facility,
    row_to_truck,
    row_to_user,
    seed_database,
    verify_password,
    verify_token,
)

DEFAULT_CROPS = ["Onion", "Mango", "Tomato", "Potato", "Grapes"]
VALID_ROLES = {"Farmer", "Owner", "Transporter"}
VALID_PAYMENT_METHODS = {"UPI", "Card", "Cash"}


class ApiError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def days_between(start_str: str, end_str: str) -> int:
    try:
        start = datetime.strptime(start_str, "%Y-%m-%d").date()
        end = datetime.strptime(end_str, "%Y-%m-%d").date()
    except ValueError:
        return 1
    diff = (end - start).days
    return diff if diff > 0 else 1


def require_auth(headers: Any, allowed_roles: set[str] | None = None) -> dict[str, Any]:
    auth_header = headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise ApiError(401, "Authentication required.")
    token = auth_header[7:].strip()
    payload = verify_token(token)
    if not payload:
        raise ApiError(401, "Invalid or expired session token.")

    with get_connection() as conn:
        row = conn.execute("SELECT * FROM users WHERE user_id = ?", (payload["uid"],)).fetchone()
        if not row:
            raise ApiError(401, "User account no longer exists.")
        user = row_to_user(row)

    if allowed_roles and user["role"] not in allowed_roles:
        raise ApiError(403, "You do not have permission for this action.")
    return user


def _require_nonempty_str(body: dict[str, Any], key: str, label: str | None = None) -> str:
    val = str(body.get(key, "")).strip()
    if not val:
        raise ApiError(400, f"{label or key} is required.")
    return val


def _require_positive_num(body: dict[str, Any], key: str, label: str | None = None) -> float:
    try:
        num = float(body.get(key))
    except (TypeError, ValueError):
        raise ApiError(400, f"{label or key} must be a valid number.")
    if num <= 0:
        raise ApiError(400, f"{label or key} must be greater than 0.")
    return num


def handle_api_request(
    method: str,
    path: str,
    query: dict[str, list[str]],
    headers: Any,
    body: dict[str, Any],
) -> tuple[int, dict[str, Any]]:
    parts = [unquote(p) for p in path.strip("/").split("/") if p]
    # parts[0] == "api"
    route = parts[1:]

    if method == "GET" and route == ["health"]:
        return 200, {"ok": True, "backend": "python-sqlite"}

    if method == "POST" and route == ["demo", "reset"]:
        with get_connection() as conn:
            seed_database(conn, reset=True)
        return 200, {"ok": True, "message": "Demo database reset to initial state."}

    # ------------------------------------------------------------------
    # Public read endpoints
    # ------------------------------------------------------------------
    if method == "GET" and route == ["public", "overview"]:
        with get_connection() as conn:
            facilities = [row_to_facility(r) for r in conn.execute("SELECT * FROM facilities").fetchall()]
            availability = [dict(r) for r in conn.execute("SELECT * FROM availability").fetchall()]
            trucks = [row_to_truck(r) for r in conn.execute("SELECT * FROM trucks").fetchall()]
            transporters = {
                r["user_id"]: {"user_id": r["user_id"], "name": r["name"], "district": r["district"]}
                for r in conn.execute("SELECT user_id, name, district FROM users WHERE role = 'Transporter'").fetchall()
            }
        return 200, {
            "facilities": facilities,
            "availability": availability,
            "trucks": trucks,
            "transporters": transporters,
        }

    if method == "GET" and route == ["facilities"]:
        loc = (query.get("location", [""])[0]).strip().lower()
        crop = (query.get("crop", [""])[0]).strip()
        max_price_raw = (query.get("maxPrice", [""])[0]).strip()
        max_price = float(max_price_raw) if max_price_raw else None

        with get_connection() as conn:
            facilities = [row_to_facility(r) for r in conn.execute("SELECT * FROM facilities").fetchall()]
        filtered = [
            f
            for f in facilities
            if (not loc or loc in f["location"].lower())
            and (not crop or not f["supported_crops"] or crop in f["supported_crops"])
            and (max_price is None or float(f["price_per_tonne"]) <= max_price)
        ]
        return 200, {"facilities": filtered}

    if method == "GET" and route == ["availability"]:
        with get_connection() as conn:
            availability = [dict(r) for r in conn.execute("SELECT * FROM availability").fetchall()]
        return 200, {"availability": availability}

    if method == "GET" and route == ["trucks"]:
        from_q = (query.get("from", [""])[0]).strip().lower()
        to_q = (query.get("to", [""])[0]).strip().lower()
        min_cap_raw = (query.get("minCap", [""])[0]).strip()
        min_cap = float(min_cap_raw) if min_cap_raw else 0.0
        avail_only = (query.get("availableOnly", [""])[0]).lower() == "true"

        with get_connection() as conn:
            trucks = [row_to_truck(r) for r in conn.execute("SELECT * FROM trucks").fetchall()]
            users = {
                r["user_id"]: r["name"]
                for r in conn.execute("SELECT user_id, name FROM users WHERE role = 'Transporter'").fetchall()
            }
        filtered = []
        for t in trucks:
            if from_q and from_q not in t["route_from"].lower():
                continue
            if to_q and to_q not in t["route_to"].lower():
                continue
            if min_cap and float(t["capacity_tonnes"]) < min_cap:
                continue
            if avail_only and not t["is_available"]:
                continue
            filtered.append({**t, "transporter_name": users.get(t["transporter_id"], "Verified Transporter")})
        return 200, {"trucks": filtered}

    # ------------------------------------------------------------------
    # Authentication
    # ------------------------------------------------------------------
    if method == "POST" and route == ["auth", "login"]:
        identifier = _require_nonempty_str(body, "identifier", "User ID or Phone")
        password = str(body.get("password", ""))
        otp = str(body.get("otp", "")).strip()

        if otp != DEMO_OTP:
            raise ApiError(400, f"Invalid OTP. Please enter demo OTP: {DEMO_OTP}")
        if not password:
            raise ApiError(400, "Password is required.")

        with get_connection() as conn:
            row = conn.execute(
                "SELECT * FROM users WHERE UPPER(user_id) = UPPER(?) OR phone = ?",
                (identifier, identifier),
            ).fetchone()

        if not row or not verify_password(password, row["password_hash"]):
            raise ApiError(401, "Invalid User ID / Phone or Password.")

        user = row_to_user(row)
        token = create_token(user["user_id"], user["role"])
        return 200, {"user": user, "token": token}

    if method == "POST" and route == ["auth", "register"]:
        user_id = _require_nonempty_str(body, "user_id", "User ID").upper()
        name = _require_nonempty_str(body, "name", "Full Name")
        phone = _require_nonempty_str(body, "phone", "Phone Number")
        district = _require_nonempty_str(body, "district", "District")
        role = _require_nonempty_str(body, "role", "Role")
        password = str(body.get("password", ""))
        otp = str(body.get("otp", "")).strip()

        if role not in VALID_ROLES:
            raise ApiError(400, "Invalid role selected.")
        if not password:
            raise ApiError(400, "Password is required.")
        if otp != DEMO_OTP:
            raise ApiError(400, f"Invalid OTP. Use Demo OTP: {DEMO_OTP}")

        pw_hash = hash_password(password)
        with get_connection() as conn:
            if conn.execute("SELECT 1 FROM users WHERE UPPER(user_id) = ?", (user_id,)).fetchone():
                raise ApiError(409, f'User ID "{user_id}" is already registered.')
            if conn.execute("SELECT 1 FROM users WHERE phone = ?", (phone,)).fetchone():
                raise ApiError(409, f'Phone number "{phone}" is already registered.')
            conn.execute(
                "INSERT INTO users (user_id, name, phone, role, district, password_hash) VALUES (?, ?, ?, ?, ?, ?)",
                (user_id, name, phone, role, district, pw_hash),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM users WHERE user_id = ?", (user_id,)).fetchone()

        user = row_to_user(row)
        token = create_token(user["user_id"], user["role"])
        return 201, {"user": user, "token": token}

    if method == "GET" and route == ["auth", "me"]:
        user = require_auth(headers)
        return 200, {"user": user}

    # ------------------------------------------------------------------
    # Farmer endpoints
    # ------------------------------------------------------------------
    if method == "GET" and route == ["bookings", "my"]:
        user = require_auth(headers, {"Farmer"})
        with get_connection() as conn:
            rows = conn.execute(
                """
                SELECT b.*,
                       COALESCE(f.name, b.facility_name, 'Unknown Facility') AS resolved_facility_name,
                       COALESCE(f.location, b.facility_location, '') AS resolved_facility_location,
                       COALESCE(f.price_per_tonne, b.price_per_tonne, 0) AS resolved_price_per_tonne,
                       p.payment_id,
                       COALESCE(p.payment_status, '—') AS payment_status,
                       t.route_from AS truck_from,
                       t.route_to AS truck_to
                FROM bookings b
                LEFT JOIN availability a ON a.availability_id = b.availability_id
                LEFT JOIN facilities f ON f.facility_id = a.facility_id
                LEFT JOIN payments p ON p.booking_id = b.booking_id
                LEFT JOIN trucks t ON t.truck_id = b.truck_id
                WHERE b.user_id = ?
                ORDER BY b.rowid DESC
                """,
                (user["user_id"],),
            ).fetchall()

        bookings = []
        for r in rows:
            truck_info = (
                f"{r['truck_id']} ({r['truck_from']} → {r['truck_to']})"
                if r["truck_id"] and r["truck_from"]
                else (r["truck_id"] or "Self / None")
            )
            bookings.append(
                {
                    "booking_id": r["booking_id"],
                    "user_id": r["user_id"],
                    "availability_id": r["availability_id"],
                    "truck_id": r["truck_id"],
                    "crop": r["crop"],
                    "quantity_tonnes": r["quantity_tonnes"],
                    "start_date": r["start_date"],
                    "end_date": r["end_date"],
                    "status": r["status"],
                    "facility_name": r["resolved_facility_name"],
                    "facility_location": r["resolved_facility_location"],
                    "price_per_tonne": r["resolved_price_per_tonne"],
                    "payment_status": r["payment_status"],
                    "payment_id": r["payment_id"],
                    "truck_info": truck_info,
                }
            )
        return 200, {"bookings": bookings}

    if method == "POST" and route == ["bookings"]:
        user = require_auth(headers, {"Farmer"})
        availability_id = _require_nonempty_str(body, "availability_id", "Availability slot")
        crop = _require_nonempty_str(body, "crop", "Crop")
        qty = _require_positive_num(body, "quantity_tonnes", "Quantity (Tonnes)")
        start_date = _require_nonempty_str(body, "start_date", "Start Date")
        end_date = _require_nonempty_str(body, "end_date", "End Date")
        truck_id = str(body.get("truck_id") or "").strip() or None

        if end_date < start_date:
            raise ApiError(400, "End date must be on or after start date.")

        with get_connection() as conn:
            slot = conn.execute("SELECT * FROM availability WHERE availability_id = ?", (availability_id,)).fetchone()
            if not slot:
                raise ApiError(404, "Selected availability slot not found.")
            if start_date < slot["from_date"]:
                raise ApiError(400, f"Start date must be on or after {slot['from_date']}.")
            if end_date > slot["to_date"]:
                raise ApiError(400, f"End date must be on or before {slot['to_date']}.")
            if float(slot["free_capacity_tonnes"]) < qty:
                raise ApiError(400, f"Only {slot['free_capacity_tonnes']} MT free in this slot.")

            if truck_id:
                truck = conn.execute("SELECT * FROM trucks WHERE truck_id = ?", (truck_id,)).fetchone()
                if not truck or not truck["is_available"]:
                    raise ApiError(400, "Selected truck is no longer available.")
                if float(truck["capacity_tonnes"]) < qty:
                    raise ApiError(400, f"Selected truck ({truck['capacity_tonnes']} MT) cannot carry {qty} MT.")

            fac = conn.execute("SELECT * FROM facilities WHERE facility_id = ?", (slot["facility_id"],)).fetchone()
            booking_id = generate_id("BKG")
            conn.execute(
                """
                INSERT INTO bookings
                    (booking_id, user_id, availability_id, truck_id, crop, quantity_tonnes, start_date, end_date, status, facility_name, facility_location, price_per_tonne)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Requested', ?, ?, ?)
                """,
                (
                    booking_id,
                    user["user_id"],
                    availability_id,
                    truck_id,
                    crop,
                    qty,
                    start_date,
                    end_date,
                    fac["name"] if fac else None,
                    fac["location"] if fac else None,
                    fac["price_per_tonne"] if fac else None,
                ),
            )
            conn.commit()
            created = dict(conn.execute("SELECT * FROM bookings WHERE booking_id = ?", (booking_id,)).fetchone())
        return 201, {"booking": created}

    if method == "GET" and route == ["payments", "my"]:
        user = require_auth(headers, {"Farmer"})
        with get_connection() as conn:
            rows = conn.execute(
                """
                SELECT p.*, b.quantity_tonnes, b.start_date, b.end_date,
                       COALESCE(f.name, b.facility_name, 'Cold Storage') AS facility_name,
                       COALESCE(f.price_per_tonne, b.price_per_tonne, 0) AS rate
                FROM payments p
                JOIN bookings b ON b.booking_id = p.booking_id
                LEFT JOIN availability a ON a.availability_id = b.availability_id
                LEFT JOIN facilities f ON f.facility_id = a.facility_id
                WHERE b.user_id = ?
                ORDER BY p.rowid DESC
                """,
                (user["user_id"],),
            ).fetchall()

        bills = []
        for r in rows:
            days = days_between(r["start_date"], r["end_date"])
            rate = float(r["rate"] or 0)
            qty = float(r["quantity_tonnes"] or 0)
            amount = r["amount"] if r["amount"] is not None else (qty * days * rate)
            bills.append(
                {
                    "payment_id": r["payment_id"],
                    "booking_id": r["booking_id"],
                    "bill_date": r["bill_date"],
                    "amount": amount,
                    "payment_method": r["payment_method"],
                    "payment_status": r["payment_status"],
                    "payment_date": r["payment_date"],
                    "facility_name": r["facility_name"],
                    "qty": qty,
                    "days": days,
                    "rate": rate,
                }
            )
        return 200, {"bills": bills}

    if method == "POST" and len(route) == 3 and route[0] == "payments" and route[2] == "pay":
        user = require_auth(headers, {"Farmer"})
        payment_id = route[1]
        method_val = _require_nonempty_str(body, "payment_method", "Payment method")
        if method_val not in VALID_PAYMENT_METHODS:
            raise ApiError(400, "Unsupported payment method.")

        with get_connection() as conn:
            row = conn.execute(
                """
                SELECT p.*, b.user_id AS booking_user_id
                FROM payments p
                JOIN bookings b ON b.booking_id = p.booking_id
                WHERE p.payment_id = ?
                """,
                (payment_id,),
            ).fetchone()
            if not row:
                raise ApiError(404, "Payment bill not found.")
            if row["booking_user_id"] != user["user_id"]:
                raise ApiError(403, "You can only pay your own bills.")
            if row["payment_status"] == "Paid":
                raise ApiError(400, "This bill is already paid.")

            today = date.today().isoformat()
            conn.execute(
                "UPDATE payments SET payment_method = ?, payment_status = 'Paid', payment_date = ? WHERE payment_id = ?",
                (method_val, today, payment_id),
            )
            conn.commit()
            updated = dict(conn.execute("SELECT * FROM payments WHERE payment_id = ?", (payment_id,)).fetchone())
        return 200, {"payment": updated}

    # ------------------------------------------------------------------
    # Owner endpoints
    # ------------------------------------------------------------------
    if method == "GET" and route == ["owner", "dashboard"]:
        user = require_auth(headers, {"Owner"})
        with get_connection() as conn:
            fac_rows = conn.execute(
                "SELECT * FROM facilities WHERE owner_id = ? ORDER BY rowid DESC",
                (user["user_id"],),
            ).fetchall()
            facilities = [row_to_facility(r) for r in fac_rows]
            fac_ids = [f["facility_id"] for f in facilities]

            slots: list[dict[str, Any]] = []
            bookings: list[dict[str, Any]] = []
            if fac_ids:
                placeholders = ",".join("?" for _ in fac_ids)
                slots = [
                    dict(r)
                    for r in conn.execute(
                        f"SELECT * FROM availability WHERE facility_id IN ({placeholders}) ORDER BY rowid DESC",
                        fac_ids,
                    ).fetchall()
                ]
                slot_ids = [s["availability_id"] for s in slots]
                if slot_ids:
                    s_ph = ",".join("?" for _ in slot_ids)
                    b_rows = conn.execute(
                        f"""
                        SELECT b.*, u.name AS farmer_name, u.phone AS farmer_phone
                        FROM bookings b
                        LEFT JOIN users u ON u.user_id = b.user_id
                        WHERE b.availability_id IN ({s_ph})
                        ORDER BY b.rowid DESC
                        """,
                        slot_ids,
                    ).fetchall()
                    bookings = [dict(r) for r in b_rows]

        return 200, {"facilities": facilities, "availability": slots, "bookings": bookings}

    if method == "POST" and route == ["facilities"]:
        user = require_auth(headers, {"Owner"})
        name = _require_nonempty_str(body, "name", "Facility Name")
        location = _require_nonempty_str(body, "location", "Location")
        latitude = str(body.get("latitude", "")).strip() or "15.3647"
        longitude = str(body.get("longitude", "")).strip() or "75.1240"
        capacity = _require_positive_num(body, "capacity_tonnes", "Total Capacity")
        temp = _require_nonempty_str(body, "temperature_range", "Temperature Range")
        price = _require_positive_num(body, "price_per_tonne", "Price per Tonne")
        crops = body.get("supported_crops")
        if not isinstance(crops, list) or not crops:
            crops = list(DEFAULT_CROPS)

        facility_id = generate_id("FAC")
        with get_connection() as conn:
            conn.execute(
                """
                INSERT INTO facilities
                    (facility_id, name, location, latitude, longitude, capacity_tonnes, temperature_range, price_per_tonne, supported_crops, owner_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (facility_id, name, location, latitude, longitude, capacity, temp, price, json.dumps(crops), user["user_id"]),
            )
            conn.commit()
            created = row_to_facility(conn.execute("SELECT * FROM facilities WHERE facility_id = ?", (facility_id,)).fetchone())
        return 201, {"facility": created}

    if method == "PUT" and len(route) == 2 and route[0] == "facilities":
        user = require_auth(headers, {"Owner"})
        facility_id = route[1]
        name = _require_nonempty_str(body, "name", "Facility Name")
        location = _require_nonempty_str(body, "location", "Location")
        latitude = str(body.get("latitude", "")).strip() or "15.3647"
        longitude = str(body.get("longitude", "")).strip() or "75.1240"
        capacity = _require_positive_num(body, "capacity_tonnes", "Total Capacity")
        temp = _require_nonempty_str(body, "temperature_range", "Temperature Range")
        price = _require_positive_num(body, "price_per_tonne", "Price per Tonne")
        crops = body.get("supported_crops")
        if not isinstance(crops, list) or not crops:
            crops = list(DEFAULT_CROPS)

        with get_connection() as conn:
            existing = conn.execute("SELECT * FROM facilities WHERE facility_id = ?", (facility_id,)).fetchone()
            if not existing:
                raise ApiError(404, "Facility not found.")
            if existing["owner_id"] != user["user_id"]:
                raise ApiError(403, "You can only edit your own facilities.")
            conn.execute(
                """
                UPDATE facilities
                SET name = ?, location = ?, latitude = ?, longitude = ?, capacity_tonnes = ?, temperature_range = ?, price_per_tonne = ?, supported_crops = ?
                WHERE facility_id = ?
                """,
                (name, location, latitude, longitude, capacity, temp, price, json.dumps(crops), facility_id),
            )
            conn.commit()
            updated = row_to_facility(conn.execute("SELECT * FROM facilities WHERE facility_id = ?", (facility_id,)).fetchone())
        return 200, {"facility": updated}

    if method == "DELETE" and len(route) == 2 and route[0] == "facilities":
        user = require_auth(headers, {"Owner"})
        facility_id = route[1]
        with get_connection() as conn:
            existing = conn.execute("SELECT * FROM facilities WHERE facility_id = ?", (facility_id,)).fetchone()
            if not existing:
                raise ApiError(404, "Facility not found.")
            if existing["owner_id"] != user["user_id"]:
                raise ApiError(403, "You can only delete your own facilities.")
            active_booking = conn.execute(
                """
                SELECT 1 FROM bookings b
                JOIN availability a ON a.availability_id = b.availability_id
                WHERE a.facility_id = ? AND b.status IN ('Requested', 'Confirmed')
                LIMIT 1
                """,
                (facility_id,),
            ).fetchone()
            if active_booking:
                raise ApiError(409, "Cannot delete facility while it has Requested or Confirmed bookings.")
            conn.execute("DELETE FROM facilities WHERE facility_id = ?", (facility_id,))
            conn.commit()
        return 200, {"ok": True}

    if method == "POST" and route == ["availability"]:
        user = require_auth(headers, {"Owner"})
        facility_id = _require_nonempty_str(body, "facility_id", "Facility")
        from_date = _require_nonempty_str(body, "from_date", "From Date")
        to_date = _require_nonempty_str(body, "to_date", "To Date")
        free_cap = _require_positive_num(body, "free_capacity_tonnes", "Free Capacity")

        if to_date < from_date:
            raise ApiError(400, "To Date must be on or after From Date.")

        with get_connection() as conn:
            fac = conn.execute("SELECT * FROM facilities WHERE facility_id = ?", (facility_id,)).fetchone()
            if not fac:
                raise ApiError(404, "Facility not found.")
            if fac["owner_id"] != user["user_id"]:
                raise ApiError(403, "You can only publish slots for your own facilities.")
            slot_id = generate_id("AVL")
            conn.execute(
                "INSERT INTO availability (availability_id, facility_id, from_date, to_date, free_capacity_tonnes) VALUES (?, ?, ?, ?, ?)",
                (slot_id, facility_id, from_date, to_date, free_cap),
            )
            conn.commit()
            created = dict(conn.execute("SELECT * FROM availability WHERE availability_id = ?", (slot_id,)).fetchone())
        return 201, {"slot": created}

    if method == "DELETE" and len(route) == 2 and route[0] == "availability":
        user = require_auth(headers, {"Owner"})
        slot_id = route[1]
        with get_connection() as conn:
            slot = conn.execute(
                """
                SELECT a.*, f.owner_id FROM availability a
                JOIN facilities f ON f.facility_id = a.facility_id
                WHERE a.availability_id = ?
                """,
                (slot_id,),
            ).fetchone()
            if not slot:
                raise ApiError(404, "Availability slot not found.")
            if slot["owner_id"] != user["user_id"]:
                raise ApiError(403, "You can only remove slots from your own facilities.")
            active_booking = conn.execute(
                "SELECT 1 FROM bookings WHERE availability_id = ? AND status IN ('Requested', 'Confirmed') LIMIT 1",
                (slot_id,),
            ).fetchone()
            if active_booking:
                raise ApiError(409, "Cannot remove slot while it has Requested or Confirmed bookings.")
            conn.execute("DELETE FROM availability WHERE availability_id = ?", (slot_id,))
            conn.commit()
        return 200, {"ok": True}

    if method == "POST" and len(route) == 3 and route[0] == "bookings" and route[2] in {"confirm", "decline", "complete"}:
        user = require_auth(headers, {"Owner"})
        booking_id = route[1]
        action = route[2]

        with get_connection() as conn:
            conn.isolation_level = None
            conn.execute("BEGIN IMMEDIATE")
            try:
                booking = conn.execute(
                    """
                    SELECT b.*, f.owner_id, f.price_per_tonne AS current_price
                    FROM bookings b
                    JOIN availability a ON a.availability_id = b.availability_id
                    JOIN facilities f ON f.facility_id = a.facility_id
                    WHERE b.booking_id = ?
                    """,
                    (booking_id,),
                ).fetchone()
                if not booking:
                    raise ApiError(404, "Booking not found.")
                if booking["owner_id"] != user["user_id"]:
                    raise ApiError(403, "You can only manage bookings for your own facilities.")

                if action == "confirm":
                    if booking["status"] != "Requested":
                        raise ApiError(400, f"Cannot confirm a booking in '{booking['status']}' state.")
                    slot = conn.execute(
                        "SELECT free_capacity_tonnes FROM availability WHERE availability_id = ?",
                        (booking["availability_id"],),
                    ).fetchone()
                    if not slot or float(slot["free_capacity_tonnes"]) < float(booking["quantity_tonnes"]):
                        left = slot["free_capacity_tonnes"] if slot else 0
                        raise ApiError(409, f"Insufficient free capacity ({left} MT left) to confirm this booking.")
                    new_cap = float(slot["free_capacity_tonnes"]) - float(booking["quantity_tonnes"])
                    conn.execute(
                        "UPDATE availability SET free_capacity_tonnes = ? WHERE availability_id = ?",
                        (new_cap, booking["availability_id"]),
                    )
                    conn.execute("UPDATE bookings SET status = 'Confirmed' WHERE booking_id = ?", (booking_id,))
                    conn.commit()
                    return 200, {"ok": True, "status": "Confirmed"}

                if action == "decline":
                    if booking["status"] != "Requested":
                        raise ApiError(400, f"Cannot decline a booking in '{booking['status']}' state.")
                    conn.execute("UPDATE bookings SET status = 'Declined' WHERE booking_id = ?", (booking_id,))
                    conn.commit()
                    return 200, {"ok": True, "status": "Declined"}

                # action == "complete"
                if booking["status"] != "Confirmed":
                    raise ApiError(400, "Only Confirmed bookings can be marked Completed.")
                conn.execute("UPDATE bookings SET status = 'Completed' WHERE booking_id = ?", (booking_id,))
                existing_pay = conn.execute(
                    "SELECT * FROM payments WHERE booking_id = ?", (booking_id,)
                ).fetchone()
                if not existing_pay:
                    days = days_between(booking["start_date"], booking["end_date"])
                    rate = float(booking["current_price"] or booking["price_per_tonne"] or 120)
                    amount = round(float(booking["quantity_tonnes"]) * days * rate, 2)
                    payment_id = generate_id("PAY")
                    conn.execute(
                        """
                        INSERT INTO payments (payment_id, booking_id, bill_date, amount, payment_method, payment_status, payment_date)
                        VALUES (?, ?, ?, ?, '', 'Pending', NULL)
                        """,
                        (payment_id, booking_id, date.today().isoformat(), amount),
                    )
                    conn.commit()
                    return 200, {"ok": True, "status": "Completed", "payment_id": payment_id, "amount": amount}
                conn.commit()
                return 200, {"ok": True, "status": "Completed"}
            except Exception:
                conn.rollback()
                raise

    # ------------------------------------------------------------------
    # Transporter endpoints
    # ------------------------------------------------------------------
    if method == "GET" and route == ["transporter", "trucks"]:
        user = require_auth(headers, {"Transporter"})
        with get_connection() as conn:
            trucks = [
                row_to_truck(r)
                for r in conn.execute(
                    "SELECT * FROM trucks WHERE transporter_id = ? ORDER BY rowid DESC",
                    (user["user_id"],),
                ).fetchall()
            ]
        return 200, {"trucks": trucks}

    if method == "POST" and route == ["trucks"]:
        user = require_auth(headers, {"Transporter"})
        truck_id = _require_nonempty_str(body, "truck_id", "Truck ID").upper()
        capacity = _require_positive_num(body, "capacity_tonnes", "Capacity")
        route_from = _require_nonempty_str(body, "route_from", "Route From")
        route_to = _require_nonempty_str(body, "route_to", "Route To")
        contact_number = _require_nonempty_str(body, "contact_number", "Contact Number")

        with get_connection() as conn:
            if conn.execute("SELECT 1 FROM trucks WHERE UPPER(truck_id) = ?", (truck_id,)).fetchone():
                raise ApiError(409, f'Truck ID "{truck_id}" already exists.')
            conn.execute(
                """
                INSERT INTO trucks (truck_id, transporter_id, capacity_tonnes, route_from, route_to, contact_number, is_available)
                VALUES (?, ?, ?, ?, ?, ?, 1)
                """,
                (truck_id, user["user_id"], capacity, route_from, route_to, contact_number),
            )
            conn.commit()
            created = row_to_truck(conn.execute("SELECT * FROM trucks WHERE truck_id = ?", (truck_id,)).fetchone())
        return 201, {"truck": created}

    if method == "PUT" and len(route) == 2 and route[0] == "trucks":
        user = require_auth(headers, {"Transporter"})
        truck_id = route[1]
        capacity = _require_positive_num(body, "capacity_tonnes", "Capacity")
        route_from = _require_nonempty_str(body, "route_from", "Route From")
        route_to = _require_nonempty_str(body, "route_to", "Route To")
        contact_number = _require_nonempty_str(body, "contact_number", "Contact Number")

        with get_connection() as conn:
            existing = conn.execute("SELECT * FROM trucks WHERE truck_id = ?", (truck_id,)).fetchone()
            if not existing:
                raise ApiError(404, "Truck not found.")
            if existing["transporter_id"] != user["user_id"]:
                raise ApiError(403, "You can only edit your own trucks.")
            conn.execute(
                "UPDATE trucks SET capacity_tonnes = ?, route_from = ?, route_to = ?, contact_number = ? WHERE truck_id = ?",
                (capacity, route_from, route_to, contact_number, truck_id),
            )
            conn.commit()
            updated = row_to_truck(conn.execute("SELECT * FROM trucks WHERE truck_id = ?", (truck_id,)).fetchone())
        return 200, {"truck": updated}

    if method == "PATCH" and len(route) == 3 and route[0] == "trucks" and route[2] == "availability":
        user = require_auth(headers, {"Transporter"})
        truck_id = route[1]
        with get_connection() as conn:
            existing = conn.execute("SELECT * FROM trucks WHERE truck_id = ?", (truck_id,)).fetchone()
            if not existing:
                raise ApiError(404, "Truck not found.")
            if existing["transporter_id"] != user["user_id"]:
                raise ApiError(403, "You can only update your own trucks.")
            new_state = 0 if existing["is_available"] else 1
            conn.execute("UPDATE trucks SET is_available = ? WHERE truck_id = ?", (new_state, truck_id))
            conn.commit()
            updated = row_to_truck(conn.execute("SELECT * FROM trucks WHERE truck_id = ?", (truck_id,)).fetchone())
        return 200, {"truck": updated}

    if method == "DELETE" and len(route) == 2 and route[0] == "trucks":
        user = require_auth(headers, {"Transporter"})
        truck_id = route[1]
        with get_connection() as conn:
            existing = conn.execute("SELECT * FROM trucks WHERE truck_id = ?", (truck_id,)).fetchone()
            if not existing:
                raise ApiError(404, "Truck not found.")
            if existing["transporter_id"] != user["user_id"]:
                raise ApiError(403, "You can only delete your own trucks.")
            conn.execute("DELETE FROM trucks WHERE truck_id = ?", (truck_id,))
            conn.commit()
        return 200, {"ok": True}

    raise ApiError(404, "API endpoint not found.")
