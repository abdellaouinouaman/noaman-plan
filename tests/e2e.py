"""Browser tests against a fake Firebase. Run: python3 tests/e2e.py (needs playwright + Chrome)."""
import functools, json, pathlib, sys, threading, datetime as dt
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path("/tmp/shots"); SHOTS.mkdir(exist_ok=True)

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "public")))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{server.server_port}"

def step(m): print("step:", m, flush=True)

def route(r):
    url = r.request.url
    if url.startswith(BASE): return r.continue_()
    if "firebasejs" in url:
        return r.fulfill(content_type="text/javascript", headers={"Access-Control-Allow-Origin": "*"},
                         body=(ROOT / "tests/fake" / url.rsplit("/", 1)[1]).read_text())
    return r.abort()

today = dt.date.today()
iso = lambda d: (today + dt.timedelta(d)).isoformat()
errors = []

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block", accept_downloads=True)
    ctx.route("**/*", route)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and "ERR_FAILED" not in m.text and "invalid-credential" not in m.text and "bad" not in m.text and errors.append(m.text))

    step("start"); page.goto(f"{BASE}/planner.html"); page.wait_for_url("**/index.html")          # signed-out guard
    page.screenshot(path=SHOTS / "login.png")
    page.fill("#authEmail", "a@example.com"); page.fill("#authPassword", "wrong12"); page.click("#submitAuthBtn")
    expect(page.locator("#authFeedbackMsg")).to_have_text("Invalid email or password.")
    page.click("#tabRegister"); page.fill("#displayNameInput", "Noamane")
    page.fill("#authPassword", "secret1"); page.click("#submitAuthBtn")
    page.wait_for_url("**/planner.html")
    expect(page.locator("#userBadge")).to_have_text("Noamane")                     # name survives sign-up
    expect(page.locator("#syncStatusLabel")).to_have_text("SYNCED")

    step("auth ok")
    def add(title, date="", time="", repeat="none", priority="normal"):
        page.fill("#taskTitleInput", title); page.fill("#taskDateInput", date); page.fill("#taskTimeInput", time)
        page.select_option("#taskRepeatInput", repeat); page.select_option("#taskPriorityInput", priority)
        page.click("#taskForm button[type=submit]")
    rows = page.locator("#tasksList .task")
    add("Pull-up sets", time="07:00", repeat="daily", priority="high")
    add("Code review", date=iso(-2))
    add("Meal prep", date=iso(3))
    add("<img src=x onerror=alert(1)>")
    expect(rows).to_have_count(3)                                                   # today + overdue
    expect(page.locator("#overdueCount")).to_have_text("1")
    expect(page.locator("#tasksList img")).to_have_count(0)

    step("add ok"); pull = rows.filter(has_text="Pull-up")
    pull.locator("input[type=checkbox]").check()
    page.click("[data-view=upcoming]")
    expect(rows.filter(has_text="Pull-up")).to_have_count(1)                        # next occurrence
    page.click("[data-view=today]")
    pull.locator("input[type=checkbox]").uncheck(); pull.locator("input[type=checkbox]").check()
    page.click("[data-view=all]")
    expect(rows.filter(has_text="Pull-up")).to_have_count(2)                        # not duplicated

    review = rows.filter(has_text="Code review")
    review.get_by_role("button", name="Delete").click()
    expect(review).to_have_count(0)
    page.click(".toast-action"); expect(review).to_have_count(1)                    # undo

    review.get_by_role("button", name="Edit").click()
    page.fill(".edit input[name=title]", "Code review PR 42")
    page.evaluate("window.dispatchEvent(new Event('online'))")
    page.click(".edit button[type=submit]")
    expect(rows.filter(has_text="PR 42")).to_have_count(1)

    review.get_by_role("button", name="Edit").click()
    page.fill(".edit input[name=title]", "Half typed")
    page.fill("#searchInput", "review"); page.fill("#searchInput", "")
    expect(page.locator(".edit input[name=title]")).to_have_value("Half typed")      # draft survives renders
    page.click(".edit .ghost")

    page.fill("#searchInput", "meal"); expect(rows).to_have_count(1); page.fill("#searchInput", "")

    step("tasks ok")
    for name in ["Read 20 pages", "Cold shower"]:
        page.fill("#habitNameInput", name); page.click("#habitForm button")
    habit = page.locator(".habit").filter(has_text="Read")
    habit.locator(".check").click(); expect(habit).to_contain_text("1d streak")
    habit.locator(".check").click(); expect(habit).to_contain_text("0d streak")
    habit.locator(".check").click(); expect(page.locator("#habitCountLabel")).to_have_text("1/2")

    step("habits ok"); ctx.set_offline(True)
    expect(page.locator("#syncStatusLabel")).to_have_text("OFFLINE")
    add("Offline mission")
    expect(page.locator("#taskTitleInput")).to_have_value("")                       # no duplicate trap
    expect(rows.filter(has_text="Offline mission")).to_have_count(1)
    ctx.set_offline(False)

    page.click("summary")
    with page.expect_download() as d: page.click("#backupBtn")
    backup = json.loads(pathlib.Path(d.value.path()).read_text())
    with page.expect_download() as d: page.click("#icsBtn")
    assert "BEGIN:VEVENT" in pathlib.Path(d.value.path()).read_text()
    count = len(backup["tasks"])
    review.get_by_role("button", name="Delete").click() if review.count() else None
    page.set_input_files("#restoreInput", files=[{"name": "b.json", "mimeType": "application/json", "buffer": json.dumps(backup).encode()}])
    expect(rows).to_have_count(count)
    page.click("summary")

    step("backup ok"); page.click("[data-view=today]"); page.wait_for_timeout(6500)
    page.screenshot(path=SHOTS / "planner.png", full_page=True)
    page.emulate_media(media="print"); page.evaluate("dispatchEvent(new Event('beforeprint'))")
    page.screenshot(path=SHOTS / "print.png"); page.emulate_media(media="screen")
    for width in (320, 390, 768):
        page.set_viewport_size({"width": width, "height": 844})
        over = page.evaluate("document.documentElement.scrollWidth - innerWidth")
        assert over <= 0, f"horizontal overflow at {width}px: {over}"
        page.screenshot(path=SHOTS / f"w{width}.png", full_page=True)

    page.click("#logoutBtn"); page.wait_for_url("**/index.html")
    assert page.evaluate("localStorage.getItem('fake_cleared')") == "1"

    # Service worker: both pages must still open with the server gone.
    step("sw"); sw = browser.new_context(); sw.route("**/*", route)
    s = sw.new_page(); s.goto(f"{BASE}/index.html")
    s.evaluate("navigator.serviceWorker.ready.then(() => true)"); step("sw ready")
    cached = s.evaluate("caches.open('noaman-plan-v3').then(c => c.keys()).then(k => k.map(r => r.url))")
    assert any(u.endswith("planner.js") for u in cached), cached
    server.shutdown(); server.server_close(); step("server stopped")
    s.reload(); expect(s.locator("h1")).to_contain_text("NOAMAN")
    browser.close()

if errors: sys.exit("Page errors:\n" + "\n".join(errors))
print("All browser tests passed")
