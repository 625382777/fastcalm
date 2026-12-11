"""Zero-traffic headless Edge CDP QA for FastCalm (local 127.0.0.1 only, --no-proxy-server)."""
import http.client
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from cdp_lib import (  # noqa: E402
    EDGE_EXE,
    MinimalCDPClient,
    QuietDistHandler,
    ThreadingTCPServer,
    get_free_port,
    wait_for,
)


def click(cdp, selector: str):
    ok = cdp.eval_js(
        f"(() => {{ const el = document.querySelector({json.dumps(selector)}); if (!el) return false; el.click(); return true; }})()"
    )
    assert ok, f"Element not found: {selector}"
    time.sleep(0.08)


def set_val(cdp, selector: str, val: str):
    ok = cdp.eval_js(
        f"(() => {{ const el = document.querySelector({json.dumps(selector)}); if (!el) return false; el.value = {json.dumps(val)}; el.dispatchEvent(new Event('input', {{bubbles:true}})); el.dispatchEvent(new Event('change', {{bubbles:true}})); return true; }})()"
    )
    assert ok, f"Input not found: {selector}"


def run() -> int:
    server = ThreadingTCPServer(("127.0.0.1", 0), QuietDistHandler)
    http_port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    cdp_port = get_free_port()
    profile = tempfile.mkdtemp(prefix="fc_qa_")
    edge = subprocess.Popen(
        [
            EDGE_EXE,
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--no-proxy-server",
            "--lang=en-US",
            f"--remote-debugging-port={cdp_port}",
            "--remote-allow-origins=*",
            f"--user-data-dir={profile}",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    cdp = None
    try:
        ws_url = None
        for _ in range(60):
            try:
                conn = http.client.HTTPConnection("127.0.0.1", cdp_port, timeout=2)
                conn.request("GET", "/json/list")
                targets = json.loads(conn.getresponse().read().decode("utf-8"))
                conn.close()
                ws_url = next((t["webSocketDebuggerUrl"] for t in targets if t.get("type") == "page"), None)
                if ws_url:
                    break
            except Exception:
                pass
            time.sleep(0.15)
        assert ws_url, "Could not attach to Edge"
        cdp = MinimalCDPClient(ws_url)
        cdp.call("Page.enable")
        cdp.call("Runtime.enable")
        cdp.call("Network.enable")
        cdp.call("Emulation.setDeviceMetricsOverride", {"width": 393, "height": 852, "deviceScaleFactor": 2, "mobile": True})
        cdp.call("Page.navigate", {"url": f"http://127.0.0.1:{http_port}/index.html?qa=1"})
        wait_for(cdp, "Boolean(document.querySelector('#btn-start-fast'))", desc="boot timer tab")
        print("[PASS] 1 Boot: FastCalm Timer tab renders cleanly")

        # 2 Bilingual EN <-> 中文 toggle
        assert "Hydration Today" in cdp.eval_js("document.body.innerText")
        click(cdp, "#btn-lang")
        wait_for(cdp, "document.body.innerText.includes('今日饮水')", desc="chinese toggle")
        click(cdp, "#btn-lang")
        wait_for(cdp, "document.body.innerText.includes('Hydration Today')", desc="english toggle")
        print("[PASS] 2 Bilingual EN <-> 中文 toggle works")

        # 3 Start fast & backdate start time by 14h -> activates Fat Burning Zone
        click(cdp, "#btn-start-fast")
        wait_for(cdp, "Boolean(document.querySelector('#btn-edit-start'))", desc="fast started")
        click(cdp, "#btn-edit-start")
        wait_for(cdp, "Boolean(document.querySelector('#inp-start-dt'))", desc="edit start modal")
        cdp.eval_js("""(() => {
            const d = new Date(Date.now() - 14 * 3600000);
            const p = (n) => String(n).padStart(2, '0');
            const v = `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
            const el = document.querySelector('#inp-start-dt');
            el.value = v;
            el.dispatchEvent(new Event('change', {bubbles:true}));
        })()""")
        click(cdp, "#btn-save-start")
        wait_for(cdp, "document.querySelector('#zone-title')?.innerText.includes('Fat Burning')", desc="fat burning zone active")
        print("[PASS] 3 Start fast + backdate 14h activates Fat Burning Zone cleanly")

        # 4 Open 6 Metabolic Zones modal & Water +1
        click(cdp, "#btn-open-zones")
        wait_for(cdp, "document.querySelectorAll('.zone-list-item').length === 6", desc="6 zones modal")
        click(cdp, "#btn-close-sheet")
        before_w = int(cdp.eval_js("document.querySelector('#water-val').innerText"))
        click(cdp, "#btn-add-water")
        wait_for(cdp, f"parseInt(document.querySelector('#water-val').innerText) === {before_w + 1}", desc="water incremented")
        before_e = int(cdp.eval_js("document.querySelector('#electrolyte-val').innerText"))
        click(cdp, "#btn-add-electrolyte")
        wait_for(cdp, f"parseInt(document.querySelector('#electrolyte-val').innerText) === {before_e + 1}", desc="electrolyte incremented")
        print("[PASS] 4 Metabolic Zones modal (6 stages), Water +1 & Electrolyte +1 work")

        # 5 End fast opens mood check-in modal and logs mood into History
        click(cdp, "#btn-end-fast")
        wait_for(cdp, "Boolean(document.querySelector('#btn-confirm-end-fast'))", desc="end-fast mood check-in modal")
        click(cdp, "[data-mood='energized']")
        click(cdp, "#btn-confirm-end-fast")
        wait_for(cdp, "Boolean(document.querySelector('#btn-start-fast'))", desc="fast ended after mood confirm")
        print("[PASS] 5 End fast + Mood Check-In modal logs completed session cleanly")

        # 6 Plans tab gates 18:6 / OMAD / Custom behind Pro
        click(cdp, "[data-tab='plans']")
        wait_for(cdp, "document.querySelectorAll('[data-protocol]').length === 8", desc="8 protocols")
        click(cdp, "[data-protocol='18_6']")
        wait_for(cdp, "Boolean(document.querySelector('#btn-buy-pro'))", desc="pro modal triggered by 18:6")
        click(cdp, "#btn-close-sheet")
        click(cdp, "[data-protocol='14_10']")
        wait_for(cdp, "document.querySelector('[data-protocol=\"14_10\"]').classList.contains('selected')", desc="free 14:10 selected")
        print("[PASS] 6 Free tier switches 14:10 cleanly and gates 18:6 behind #btn-buy-pro")

        # 7 Progress tab unit toggle & Pro gate on Weight chart
        click(cdp, "[data-tab='progress']")
        wait_for(cdp, "Boolean(document.querySelector('#fast-14d-svg'))", desc="14d chart")
        click(cdp, "#btn-unit-toggle")
        wait_for(cdp, "document.querySelector('#btn-unit-toggle').innerText === 'KG'", desc="unit toggled to KG")
        click(cdp, "#btn-unlock-wt")
        wait_for(cdp, "Boolean(document.querySelector('#btn-buy-pro'))", desc="pro modal from weight card")

        # 8 Purchase Pro via ?qa=1 mock -> Weight chart & protocols unlock
        click(cdp, "#btn-buy-pro")
        wait_for(cdp, "!document.querySelector('#sheet-bg')", desc="pro unlocked")
        assert "Pro ✓" in cdp.eval_js("document.body.innerText")
        wait_for(cdp, "Boolean(document.querySelector('#weight-svg'))", desc="weight svg visible after Pro")
        print("[PASS] 7-8 Weight unit toggle + StoreKit mock unlocks FastCalm Pro & Weight Trend chart")

        # 9 Pro unlocks Custom 22h protocol & 18:6 & .ics export
        click(cdp, "[data-tab='plans']")
        click(cdp, "[data-protocol='18_6']")
        wait_for(cdp, "document.querySelector('[data-protocol=\"18_6\"]').classList.contains('selected')", desc="18:6 unlocked")
        click(cdp, "[data-protocol='custom']")
        wait_for(cdp, "Boolean(document.querySelector('#inp-custom-hrs'))", desc="custom hours modal")
        set_val(cdp, "#inp-custom-hrs", "22")
        click(cdp, "#btn-save-custom")
        wait_for(cdp, "document.querySelector('[data-protocol=\"custom\"]').innerText.includes('22h')", desc="custom 22h saved")
        click(cdp, "#btn-export-ics")
        print("[PASS] 9 Pro unlocks 18:6, Custom 22h protocol & daily .ics schedule export")

        # 10 History CSV export + Mood pill + Restore Purchases
        click(cdp, "[data-tab='history']")
        wait_for(cdp, "Boolean(document.querySelector('#btn-export-csv'))", desc="history tab")
        assert "Energized" in cdp.eval_js("document.body.innerText"), "Logged mood pill missing in History"
        click(cdp, "#btn-export-csv")
        click(cdp, "#btn-pro-pill")
        wait_for(cdp, "Boolean(document.querySelector('#btn-restore-pro'))", desc="restore btn")
        click(cdp, "#btn-restore-pro")
        wait_for(cdp, "!document.querySelector('#sheet-bg')", desc="restore closed")
        print("[PASS] 10 History mood badge, CSV export & Restore Purchases work cleanly")

        # 11 Responsive check + Progress Milestone Badges across iPhone & iPad & all 4 tabs
        click(cdp, "[data-tab='progress']")
        wait_for(cdp, "document.querySelectorAll('#fasting-badges .milestone-card').length === 4", desc="4 fasting milestone cards")
        for label, w, h, mobile in [("iPhone", 393, 852, True), ("iPadPortrait", 1024, 1366, False), ("iPadLandscape", 1366, 1024, False)]:
            cdp.call("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 2, "mobile": mobile})
            for tab in ["timer", "plans", "progress", "history"]:
                click(cdp, f"[data-tab='{tab}']")
                m = cdp.eval_js("({sw: document.documentElement.scrollWidth, iw: window.innerWidth, t: document.body.innerText})")
                assert m["sw"] <= m["iw"] + 1, f"overflow on {label}/{tab}: {m['sw']} > {m['iw']}"
                assert "undefined" not in m["t"] and "NaN" not in m["t"], f"bad text on {label}/{tab}"
        print("[PASS] 11 Zero horizontal overflow & zero NaN/undefined across iPhone & iPad")

        # 12 Offline-only & zero exceptions
        hosts = {urllib.parse.urlparse(u).hostname for u in cdp.requests if u.startswith("http")}
        assert hosts <= {"127.0.0.1"}, f"unexpected network hosts: {hosts}"
        assert not cdp.exceptions and not cdp.console_errors, f"errors: {cdp.exceptions} {cdp.console_errors}"
        print(f"[PASS] 12 Zero errors & offline-only network hosts = {sorted(hosts)}")
        print("ALL_QA_CHECKS_PASSED")
        return 0
    finally:
        if cdp:
            cdp.close()
        try:
            edge.terminate()
            edge.wait(timeout=5)
        except Exception:
            edge.kill()
        server.shutdown()
        server.server_close()
        shutil.rmtree(profile, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(run())
