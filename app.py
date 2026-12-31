"""Home360: household items, warranties, maintenance schedules,
subscriptions and recurring bills, in one small self-hosted app."""

import calendar
import hmac
import re
import os
import secrets
import sqlite3
from datetime import date, timedelta

from flask import (Flask, Response, abort, flash, g, jsonify, redirect,
                   render_template, request, url_for)

VERSION = "1.1.0"
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CATEGORIES = ["Appliance", "Electronics", "HVAC", "Plumbing", "Vehicle",
              "Tool", "Furniture", "Outdoor", "Other"]
FREQUENCIES = ["weekly", "monthly", "quarterly", "yearly"]
DUE_SOON_DAYS = 7          # maintenance counts as "soon" inside this window
WARRANTY_WINDOW_DAYS = 90  # warranties expiring inside this window are listed
RENEWAL_WINDOW_DAYS = 30   # recurring bills renewing inside this window are listed
DEFAULT_ACCENT = "#5b3fd1"
PRESETS = [("Violet", "#5b3fd1"), ("Teal", "#0f766e"), ("Forest", "#15803d"),
           ("Amber", "#b45309"), ("Rose", "#be123c"), ("Slate", "#334155")]

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Other',
    brand TEXT,
    model TEXT,
    serial TEXT,
    location TEXT,
    purchase_date TEXT,
    purchase_price REAL,
    notes TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS warranties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    provider TEXT,
    start_date TEXT,
    expires_on TEXT NOT NULL,
    contact TEXT,
    notes TEXT
);
CREATE TABLE IF NOT EXISTS maintenance_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    interval_days INTEGER NOT NULL CHECK (interval_days > 0),
    last_done TEXT,
    notes TEXT
);
CREATE TABLE IF NOT EXISTS maintenance_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES maintenance_tasks(id) ON DELETE CASCADE,
    done_on TEXT NOT NULL,
    notes TEXT
);
CREATE TABLE IF NOT EXISTS recurring (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Subscription',
    amount REAL NOT NULL,
    frequency TEXT NOT NULL CHECK (frequency IN ('weekly','monthly','quarterly','yearly')),
    next_due TEXT NOT NULL,
    item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
    active INTEGER NOT NULL DEFAULT 1,
    notes TEXT
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


# ---------- pure helpers (no Flask needed) ----------

def add_months(d, months):
    index = d.month - 1 + months
    year = d.year + index // 12
    month = index % 12 + 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def advance(d, frequency):
    if frequency == "weekly":
        return d + timedelta(days=7)
    return add_months(d, {"monthly": 1, "quarterly": 3, "yearly": 12}[frequency])


def monthly_equivalent(amount, frequency):
    return {"weekly": amount * 52 / 12, "monthly": amount,
            "quarterly": amount / 3, "yearly": amount / 12}[frequency]


def clean_text(value):
    value = (value or "").strip()
    return value or None


def required(value, field):
    value = clean_text(value)
    if not value:
        raise ValueError(f"{field} is required.")
    return value


def clean_date(value):
    value = (value or "").strip()
    if not value:
        return None
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        raise ValueError(f"'{value}' is not a valid date.")


def clean_money(value):
    value = (value or "").replace("$", "").replace(",", "").strip()
    if not value:
        return None
    try:
        amount = round(float(value), 2)
    except ValueError:
        raise ValueError(f"'{value}' is not a valid amount.")
    if amount < 0:
        raise ValueError("Amounts cannot be negative.")
    return amount


def clean_int(value, field, minimum=1):
    try:
        number = int((value or "").strip())
    except ValueError:
        raise ValueError(f"{field} must be a whole number.")
    if number < minimum:
        raise ValueError(f"{field} must be at least {minimum}.")
    return number


def enrich_task(row, today):
    task = dict(row)
    if task["last_done"]:
        due = date.fromisoformat(task["last_done"]) + timedelta(days=task["interval_days"])
    else:
        due = today
    task["next_due"] = due
    task["days_left"] = (due - today).days
    if not task["last_done"]:
        task["state"] = "never"
    elif task["days_left"] < 0:
        task["state"] = "overdue"
    elif task["days_left"] <= DUE_SOON_DAYS:
        task["state"] = "soon"
    else:
        task["state"] = "ok"
    return task


def _same(given, expected):
    return hmac.compare_digest((given or "").encode(), expected.encode())


# ---------- app factory ----------

def create_app(config=None):
    app = Flask(__name__)
    app.config.update(
        DATABASE=os.environ.get("HOME360_DB", os.path.join(BASE_DIR, "data", "home360.db")),
        SECRET_KEY=os.environ.get("HOME360_SECRET") or secrets.token_hex(32),
        LOGIN_USER=os.environ.get("HOME360_USER", ""),
        LOGIN_PASSWORD=os.environ.get("HOME360_PASSWORD", ""),
    )
    if config:
        app.config.update(config)

    os.makedirs(os.path.dirname(app.config["DATABASE"]) or ".", exist_ok=True)
    conn = sqlite3.connect(app.config["DATABASE"])
    try:
        conn.executescript(SCHEMA)
        conn.commit()
    finally:
        conn.close()

    # --- database access ---

    def db():
        if "db" not in g:
            g.db = sqlite3.connect(app.config["DATABASE"])
            g.db.row_factory = sqlite3.Row
            g.db.execute("PRAGMA foreign_keys = ON")
        return g.db

    @app.teardown_appcontext
    def close_db(_exc):
        conn = g.pop("db", None)
        if conn is not None:
            conn.close()

    def insert_row(table, data):
        columns = ", ".join(data)
        placeholders = ", ".join("?" for _ in data)
        cur = db().execute(
            f"INSERT INTO {table} ({columns}) VALUES ({placeholders})",
            list(data.values()))
        db().commit()
        return cur.lastrowid

    def fetch_item(item_id):
        row = db().execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
        if row is None:
            abort(404)
        return dict(row)

    def owning_item(table, row_id):
        row = db().execute(f"SELECT item_id FROM {table} WHERE id = ?", (row_id,)).fetchone()
        if row is None:
            abort(404)
        return row["item_id"]

    def go_back(default="recurring_index", **values):
        """Return to the page the form was submitted from, if it said so."""
        target = request.form.get("back")
        if target == "dashboard":
            return redirect(url_for("dashboard"))
        if target == "recurring":
            return redirect(url_for("recurring_index"))
        return redirect(url_for(default, **values))

    def load_recurring(today):
        rows = []
        for r in db().execute(
                "SELECT r.*, i.name AS item_name FROM recurring r "
                "LEFT JOIN items i ON i.id = r.item_id ORDER BY r.next_due"):
            rec = dict(r)
            rec["days_left"] = (date.fromisoformat(rec["next_due"]) - today).days
            rec["monthly"] = monthly_equivalent(rec["amount"], rec["frequency"])
            rows.append(rec)
        return rows

    def build_alerts(today):
        conn = db()
        tasks = [enrich_task(r, today) for r in conn.execute(
            "SELECT t.*, i.name AS item_name FROM maintenance_tasks t "
            "JOIN items i ON i.id = t.item_id")]
        tasks = sorted((t for t in tasks if t["state"] != "ok"),
                       key=lambda t: t["days_left"])

        horizon = (today + timedelta(days=WARRANTY_WINDOW_DAYS)).isoformat()
        warranties = []
        for r in conn.execute(
                "SELECT w.*, i.name AS item_name FROM warranties w "
                "JOIN items i ON i.id = w.item_id "
                "WHERE w.expires_on <= ? ORDER BY w.expires_on", (horizon,)):
            w = dict(r)
            w["days_left"] = (date.fromisoformat(w["expires_on"]) - today).days
            warranties.append(w)

        renewals = [r for r in load_recurring(today)
                    if r["active"] and r["days_left"] <= RENEWAL_WINDOW_DAYS]
        return tasks, warranties, renewals

    # --- login (optional HTTP basic auth, for when the app is reachable beyond your LAN) ---

    @app.before_request
    def check_login():
        if not app.config["LOGIN_PASSWORD"] or request.path == "/healthz":
            return None
        auth = request.authorization
        if auth and _same(auth.username, app.config["LOGIN_USER"]) \
                and _same(auth.password, app.config["LOGIN_PASSWORD"]):
            return None
        return Response("Login required.", 401,
                        {"WWW-Authenticate": 'Basic realm="Home360"'})

    # --- dashboard ---

    @app.get("/")
    def dashboard():
        today = date.today()
        tasks, warranties, renewals = build_alerts(today)
        recurring = load_recurring(today)
        monthly_total = sum(r["monthly"] for r in recurring if r["active"])
        item_count = db().execute("SELECT COUNT(*) FROM items").fetchone()[0]
        return render_template("dashboard.html", today=today, due_tasks=tasks,
                               warranties=warranties, renewals=renewals,
                               monthly_total=monthly_total, item_count=item_count)

    # --- items ---

    @app.get("/items")
    def items_index():
        q = request.args.get("q", "").strip()
        category = request.args.get("category", "")
        sql = "SELECT * FROM items WHERE 1=1"
        params = []
        if q:
            sql += " AND (name LIKE ? OR brand LIKE ? OR model LIKE ? OR location LIKE ?)"
            params += [f"%{q}%"] * 4
        if category in CATEGORIES:
            sql += " AND category = ?"
            params.append(category)
        sql += " ORDER BY name COLLATE NOCASE"
        rows = [dict(r) for r in db().execute(sql, params)]
        total_value = sum(r["purchase_price"] or 0 for r in rows)
        return render_template("items.html", items=rows, q=q, category=category,
                               categories=CATEGORIES, total_value=total_value)

    def parse_item(form):
        category = form.get("category", "Other")
        if category not in CATEGORIES:
            category = "Other"
        return {
            "name": required(form.get("name"), "Name"),
            "category": category,
            "brand": clean_text(form.get("brand")),
            "model": clean_text(form.get("model")),
            "serial": clean_text(form.get("serial")),
            "location": clean_text(form.get("location")),
            "purchase_date": clean_date(form.get("purchase_date")),
            "purchase_price": clean_money(form.get("purchase_price")),
            "notes": clean_text(form.get("notes")),
        }

    @app.route("/items/new", methods=["GET", "POST"])
    def item_new():
        if request.method == "POST":
            try:
                data = parse_item(request.form)
            except ValueError as exc:
                flash(str(exc), "error")
                return render_template("item_form.html", item=request.form,
                                       categories=CATEGORIES, title="Add item"), 400
            item_id = insert_row("items", data)
            flash("Item added.", "ok")
            return redirect(url_for("item_detail", item_id=item_id))
        return render_template("item_form.html", item={"category": "Other"},
                               categories=CATEGORIES, title="Add item")

    @app.route("/items/<int:item_id>/edit", methods=["GET", "POST"])
    def item_edit(item_id):
        item = fetch_item(item_id)
        if request.method == "POST":
            try:
                data = parse_item(request.form)
            except ValueError as exc:
                flash(str(exc), "error")
                return render_template("item_form.html", item=request.form,
                                       categories=CATEGORIES, title="Edit item",
                                       item_id=item_id), 400
            assignments = ", ".join(f"{col} = ?" for col in data)
            db().execute(f"UPDATE items SET {assignments} WHERE id = ?",
                         [*data.values(), item_id])
            db().commit()
            flash("Item updated.", "ok")
            return redirect(url_for("item_detail", item_id=item_id))
        return render_template("item_form.html", item=item, categories=CATEGORIES,
                               title="Edit item", item_id=item_id)

    @app.get("/items/<int:item_id>")
    def item_detail(item_id):
        item = fetch_item(item_id)
        today = date.today()
        conn = db()
        tasks = [enrich_task(r, today) for r in conn.execute(
            "SELECT * FROM maintenance_tasks WHERE item_id = ? ORDER BY title",
            (item_id,))]
        warranties = []
        for r in conn.execute(
                "SELECT * FROM warranties WHERE item_id = ? ORDER BY expires_on DESC",
                (item_id,)):
            w = dict(r)
            w["days_left"] = (date.fromisoformat(w["expires_on"]) - today).days
            warranties.append(w)
        history = [dict(r) for r in conn.execute(
            "SELECT l.done_on, l.notes, t.title FROM maintenance_log l "
            "JOIN maintenance_tasks t ON t.id = l.task_id "
            "WHERE t.item_id = ? ORDER BY l.done_on DESC LIMIT 25", (item_id,))]
        return render_template("item_detail.html", item=item, tasks=tasks,
                               warranties=warranties, history=history, today=today)

    @app.post("/items/<int:item_id>/delete")
    def item_delete(item_id):
        fetch_item(item_id)
        db().execute("DELETE FROM items WHERE id = ?", (item_id,))
        db().commit()
        flash("Item deleted.", "ok")
        return redirect(url_for("items_index"))

    # --- warranties ---

    @app.post("/items/<int:item_id>/warranties")
    def warranty_add(item_id):
        fetch_item(item_id)
        try:
            data = {
                "item_id": item_id,
                "provider": clean_text(request.form.get("provider")),
                "start_date": clean_date(request.form.get("start_date")),
                "expires_on": required(clean_date(request.form.get("expires_on")), "Expiry date"),
                "contact": clean_text(request.form.get("contact")),
                "notes": clean_text(request.form.get("notes")),
            }
        except ValueError as exc:
            flash(str(exc), "error")
        else:
            insert_row("warranties", data)
            flash("Warranty saved.", "ok")
        return redirect(url_for("item_detail", item_id=item_id))

    @app.post("/warranties/<int:warranty_id>/delete")
    def warranty_delete(warranty_id):
        item_id = owning_item("warranties", warranty_id)
        db().execute("DELETE FROM warranties WHERE id = ?", (warranty_id,))
        db().commit()
        flash("Warranty removed.", "ok")
        return go_back("item_detail", item_id=item_id)

    # --- maintenance ---

    @app.post("/items/<int:item_id>/tasks")
    def task_add(item_id):
        fetch_item(item_id)
        try:
            data = {
                "item_id": item_id,
                "title": required(request.form.get("title"), "Task"),
                "interval_days": clean_int(request.form.get("interval_days"), "Interval (days)"),
                "last_done": clean_date(request.form.get("last_done")),
                "notes": clean_text(request.form.get("notes")),
            }
        except ValueError as exc:
            flash(str(exc), "error")
        else:
            insert_row("maintenance_tasks", data)
            flash("Maintenance task added.", "ok")
        return redirect(url_for("item_detail", item_id=item_id))

    @app.post("/tasks/<int:task_id>/done")
    def task_done(task_id):
        item_id = owning_item("maintenance_tasks", task_id)
        try:
            done_on = clean_date(request.form.get("done_on")) or date.today().isoformat()
            if date.fromisoformat(done_on) > date.today():
                raise ValueError("Completion date cannot be in the future.")
        except ValueError as exc:
            flash(str(exc), "error")
            return go_back("item_detail", item_id=item_id)
        conn = db()
        conn.execute(
            "INSERT INTO maintenance_log (task_id, done_on, notes) VALUES (?, ?, ?)",
            (task_id, done_on, clean_text(request.form.get("notes"))))
        # Never move last_done backwards if an older date is logged later.
        conn.execute(
            "UPDATE maintenance_tasks SET last_done = CASE "
            "WHEN last_done IS NULL OR last_done < ? THEN ? ELSE last_done END "
            "WHERE id = ?", (done_on, done_on, task_id))
        conn.commit()
        flash("Marked done.", "ok")
        return go_back("item_detail", item_id=item_id)

    @app.post("/tasks/<int:task_id>/delete")
    def task_delete(task_id):
        item_id = owning_item("maintenance_tasks", task_id)
        db().execute("DELETE FROM maintenance_tasks WHERE id = ?", (task_id,))
        db().commit()
        flash("Maintenance task removed.", "ok")
        return redirect(url_for("item_detail", item_id=item_id))

    # --- subscriptions & recurring bills ---

    @app.get("/recurring")
    def recurring_index():
        today = date.today()
        rows = load_recurring(today)
        monthly = sum(r["monthly"] for r in rows if r["active"])
        choices = [dict(r) for r in db().execute(
            "SELECT id, name FROM items ORDER BY name COLLATE NOCASE")]
        return render_template("recurring.html", rows=rows, monthly=monthly,
                               yearly=monthly * 12, frequencies=FREQUENCIES,
                               items=choices, today=today)

    @app.post("/recurring")
    def recurring_add():
        try:
            frequency = request.form.get("frequency", "monthly")
            if frequency not in FREQUENCIES:
                raise ValueError("Pick a valid frequency.")
            amount = clean_money(request.form.get("amount"))
            if amount is None:
                raise ValueError("Amount is required.")
            item_raw = (request.form.get("item_id") or "").strip()
            data = {
                "name": required(request.form.get("name"), "Name"),
                "category": clean_text(request.form.get("category")) or "Subscription",
                "amount": amount,
                "frequency": frequency,
                "next_due": required(clean_date(request.form.get("next_due")), "Next due date"),
                "item_id": int(item_raw) if item_raw else None,
                "notes": clean_text(request.form.get("notes")),
            }
        except ValueError as exc:
            flash(str(exc), "error")
        else:
            insert_row("recurring", data)
            flash("Recurring bill added.", "ok")
        return redirect(url_for("recurring_index"))

    @app.post("/recurring/<int:rec_id>/renewed")
    def recurring_renewed(rec_id):
        row = db().execute("SELECT next_due, frequency FROM recurring WHERE id = ?",
                           (rec_id,)).fetchone()
        if row is None:
            abort(404)
        today = date.today()
        new_due = advance(date.fromisoformat(row["next_due"]), row["frequency"])
        while new_due <= today:  # catch up if it was left unmarked for a while
            new_due = advance(new_due, row["frequency"])
        db().execute("UPDATE recurring SET next_due = ? WHERE id = ?",
                     (new_due.isoformat(), rec_id))
        db().commit()
        flash(f"Next renewal set to {new_due:%b %d, %Y}.", "ok")
        return go_back()

    @app.post("/recurring/<int:rec_id>/toggle")
    def recurring_toggle(rec_id):
        cur = db().execute("UPDATE recurring SET active = 1 - active WHERE id = ?",
                           (rec_id,))
        if cur.rowcount == 0:
            abort(404)
        db().commit()
        return go_back()

    @app.post("/recurring/<int:rec_id>/delete")
    def recurring_delete(rec_id):
        cur = db().execute("DELETE FROM recurring WHERE id = ?", (rec_id,))
        if cur.rowcount == 0:
            abort(404)
        db().commit()
        flash("Removed.", "ok")
        return go_back()

    # --- site settings (colour changer) ---

    def get_setting(key, default=None):
        row = db().execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else default

    @app.context_processor
    def inject_globals():
        return {"accent": get_setting("accent", DEFAULT_ACCENT), "presets": PRESETS}

    @app.route("/settings", methods=["GET", "POST"])
    def settings():
        if request.method == "POST":
            choice = (request.form.get("accent") or "").strip()
            conn = db()
            if choice == "reset":
                conn.execute("DELETE FROM settings WHERE key = 'accent'")
                flash("Colour reset to default.", "ok")
            elif re.fullmatch(r"#[0-9a-fA-F]{6}", choice):
                conn.execute(
                    "INSERT INTO settings (key, value) VALUES ('accent', ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (choice.lower(),))
                flash("Colour saved.", "ok")
            else:
                flash("Pick a valid colour.", "error")
                return redirect(url_for("settings"))
            conn.commit()
            return redirect(url_for("settings"))
        return render_template("settings.html", default=DEFAULT_ACCENT)

    # --- JSON + health, for notifications or a home dashboard tile ---

    @app.get("/api/due")
    def api_due():
        today = date.today()
        tasks, warranties, renewals = build_alerts(today)
        return jsonify({
            "date": today.isoformat(),
            "maintenance": [{"item": t["item_name"], "task": t["title"],
                             "state": t["state"], "due": t["next_due"].isoformat(),
                             "days_left": t["days_left"]} for t in tasks],
            "warranties": [{"item": w["item_name"], "provider": w["provider"],
                            "expires_on": w["expires_on"], "days_left": w["days_left"]}
                           for w in warranties],
            "renewals": [{"name": r["name"], "amount": r["amount"],
                          "next_due": r["next_due"], "days_left": r["days_left"]}
                         for r in renewals],
        })

    @app.get("/healthz")
    def healthz():
        return {"status": "ok", "version": VERSION}

    return app
