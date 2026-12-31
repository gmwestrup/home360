#!/usr/bin/env python3
"""Smoke test for Home360. Plain asserts, no pytest needed:

    pip install flask
    python tests/test_smoke.py
"""
import base64
import pathlib
import py_compile
import re
import sys
import tempfile
from datetime import date, timedelta

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import app as home360  # noqa: E402
from app import VERSION, add_months, advance, create_app, monthly_equivalent  # noqa: E402


def make_client(tmp, **config):
    cfg = {"TESTING": True, "DATABASE": str(pathlib.Path(tmp) / "test.db"),
           "LOGIN_PASSWORD": ""}
    cfg.update(config)
    return create_app(cfg).test_client()


def test_month_arithmetic():
    assert add_months(date(2026, 1, 31), 1) == date(2026, 2, 28)
    assert advance(date(2028, 2, 29), "yearly") == date(2029, 2, 28)
    assert advance(date(2026, 12, 30), "weekly") == date(2027, 1, 6)
    assert advance(date(2026, 11, 30), "quarterly") == date(2027, 2, 28)


def test_monthly_equivalent():
    assert monthly_equivalent(12, "monthly") == 12
    assert monthly_equivalent(120, "yearly") == 10
    assert monthly_equivalent(30, "quarterly") == 10
    assert round(monthly_equivalent(10, "weekly"), 2) == 43.33


def test_input_cleaning():
    assert home360.clean_money("$1,299.50") == 1299.5
    assert home360.clean_date("2026-02-28") == "2026-02-28"
    for bad, fn in (("2026-02-30", home360.clean_date), ("-5", home360.clean_money),
                    ("abc", home360.clean_money)):
        try:
            fn(bad)
        except ValueError:
            pass
        else:
            raise AssertionError(f"{bad!r} must be rejected")
    try:
        home360.clean_int("0", "Interval")
    except ValueError:
        pass
    else:
        raise AssertionError("an interval of 0 days must be rejected")


def test_task_states():
    today = date(2026, 6, 1)
    def state(last_done, interval=30):
        row = {"last_done": last_done, "interval_days": interval}
        return home360.enrich_task(row, today)["state"]
    assert state(None) == "never"
    assert state("2026-04-01") == "overdue"          # due 2026-05-01
    assert state("2026-05-05") == "soon"             # due 2026-06-04
    assert state("2026-05-30") == "ok"               # due 2026-06-29


def test_healthz():
    with tempfile.TemporaryDirectory() as tmp:
        body = make_client(tmp).get("/healthz").get_json()
    assert body == {"status": "ok", "version": VERSION}


def test_item_maintenance_warranty_and_renewal_flow():
    today = date.today()
    with tempfile.TemporaryDirectory() as tmp:
        c = make_client(tmp)
        r = c.post("/items/new", data={"name": "Dishwasher", "category": "Appliance",
                                       "purchase_price": "$899.50"})
        assert r.status_code == 302
        assert b"Dishwasher" in c.get("/items/1").data

        c.post("/items/1/warranties", data={
            "provider": "Acme Care", "expires_on": (today + timedelta(days=30)).isoformat()})
        assert b"Acme Care" in c.get("/items/1").data

        c.post("/items/1/tasks", data={
            "title": "Clean filter", "interval_days": "30",
            "last_done": (today - timedelta(days=40)).isoformat()})
        dash = c.get("/").data
        assert b"overdue" in dash and b"Clean filter" in dash

        c.post("/tasks/1/done", data={"back": "dashboard", "done_on": today.isoformat()})
        api = c.get("/api/due").get_json()
        assert api["maintenance"] == []
        assert len(api["warranties"]) == 1

        c.post("/recurring", data={"name": "Streaming", "amount": "15.99",
                                   "frequency": "monthly",
                                   "next_due": (today - timedelta(days=1)).isoformat()})
        assert b"$15.99" in c.get("/recurring").data
        c.post("/recurring/1/renewed", data={})
        renewals = c.get("/api/due").get_json()["renewals"]
        assert all(x["name"] != "Streaming" or x["days_left"] > 0 for x in renewals)

        c.post("/items/1/delete")
        assert c.get("/items/1").status_code == 404


def test_validation_errors_are_shown():
    with tempfile.TemporaryDirectory() as tmp:
        c = make_client(tmp)
        r = c.post("/items/new", data={"name": ""})
        assert r.status_code == 400 and b"Name is required" in r.data
        c.post("/items/new", data={"name": "Fridge"})
        r = c.post("/items/1/tasks", data={"title": "Defrost", "interval_days": "0"},
                   follow_redirects=True)
        assert b"at least 1" in r.data


def test_future_completion_is_rejected():
    with tempfile.TemporaryDirectory() as tmp:
        c = make_client(tmp)
        c.post("/items/new", data={"name": "Mower"})
        c.post("/items/1/tasks", data={"title": "Oil", "interval_days": "90"})
        future = (date.today() + timedelta(days=3)).isoformat()
        r = c.post("/tasks/1/done", data={"done_on": future}, follow_redirects=True)
        assert b"cannot be in the future" in r.data


def test_login_required_when_password_set():
    with tempfile.TemporaryDirectory() as tmp:
        c = make_client(tmp, LOGIN_USER="admin", LOGIN_PASSWORD="s3cret")
        assert c.get("/").status_code == 401
        assert c.get("/healthz").status_code == 200
        good = base64.b64encode(b"admin:s3cret").decode()
        assert c.get("/", headers={"Authorization": f"Basic {good}"}).status_code == 200
        bad = base64.b64encode(b"admin:nope").decode()
        assert c.get("/", headers={"Authorization": f"Basic {bad}"}).status_code == 401


def test_site_colour_changer():
    with tempfile.TemporaryDirectory() as tmp:
        c = make_client(tmp)
        assert b"--accent: #5b3fd1" in c.get("/").data
        c.post("/settings", data={"accent": "#0F766E"})
        assert b"--accent: #0f766e" in c.get("/").data
        # must NOT accept anything that is not a plain #rrggbb colour (CSS injection)
        r = c.post("/settings", data={"accent": "red; background:url(x)"}, follow_redirects=True)
        assert b"Pick a valid colour" in r.data
        assert b"--accent: #0f766e" in c.get("/").data
        c.post("/settings", data={"accent": "reset"})
        assert b"--accent: #5b3fd1" in c.get("/").data


def test_every_page_renders():
    with tempfile.TemporaryDirectory() as tmp:
        c = make_client(tmp)
        c.post("/items/new", data={"name": "Water heater"})
        for path in ("/", "/items", "/items/new", "/items/1", "/items/1/edit",
                     "/recurring", "/settings", "/api/due"):
            assert c.get(path).status_code == 200, path


def test_byte_compile():
    for rel in ("app.py", "tools/bump_version.py", "tools/changelog_section.py"):
        py_compile.compile(str(ROOT / rel), doraise=True, cfile=str(pathlib.Path(tempfile.gettempdir()) / "h360.pyc"))


def test_version_consistency():
    assert re.fullmatch(r"\d+\.\d+\.\d+", VERSION), VERSION
    changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    assert re.search(rf"^## \[{re.escape(VERSION)}\]", changelog, re.M), \
        f"CHANGELOG.md has no section for {VERSION}"
    assert re.search(r"^## \[Unreleased\]", changelog, re.M)


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print("ok ", name)
    print("all smoke tests passed")
