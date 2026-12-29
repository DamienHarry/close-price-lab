"""Optional offline browser smoke tests. One in-memory document per context."""

import json
import os
from datetime import date, timedelta
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from verify_bounds import verify

ROOT = Path(__file__).resolve().parent
SOURCE = (ROOT / "index.html").read_bytes()
URL = "https://close.test/"


def example(name):
    return (ROOT / "examples" / name).read_text(encoding="utf8")


def run(browser, engine, locale):
    errors = []
    context = browser.new_context(
        locale=locale,
        viewport={"width": 1280, "height": 940},
        color_scheme="dark" if locale == "zh-CN" else "light",
        offline=engine == "chromium",
        accept_downloads=True,
    )

    def serve(r):
        if r.request.url.split("#")[0] == URL:
            r.fulfill(content_type="text/html;charset=utf-8", body=SOURCE)
        elif r.request.url.startswith("blob:" + URL):
            # WebKit routes same-document object URLs through the handler.
            r.continue_()
        else:
            errors.append(r.request.url[:90])
            r.abort()

    context.route("**/*", serve)
    page = context.new_page()
    page.set_default_timeout(10000)
    page.on("pageerror", lambda e: errors.append(str(e)[:120]))
    page.on(
        "console", lambda m: errors.append(m.text[:150]) if m.type == "error" else None
    )
    zh = locale == "zh-CN"
    page.goto(URL + ("#zh" if zh else ""))

    def g(name):
        return page.locator("#" + name)

    def click(name):
        g(name).click()

    def fill(name, value):
        g(name).fill(value)

    def download(name, filename):
        with page.expect_download() as pending:
            click(name)
        data = pending.value
        assert data.suggested_filename == filename
        return json.loads(data.path().read_bytes())

    def send(name, value):
        g(name).set_input_files(
            {"name": "example.csv", "buffer": value, "mimeType": "text/csv"}
        )

    def layout(width):
        page.set_viewport_size({"width": width, "height": 910})
        page.evaluate(
            "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))"
        )
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), (
            engine,
            width,
        )

    expect(page.locator("html")).to_have_attribute("lang", "zh-CN" if zh else "en")
    expect(g("possible")).to_have_text("25.06%")
    expect(g("measured")).to_have_text("0.00%")
    expect(g("eligible")).to_have_text("2 / 5")
    expect(g("entries")).to_contain_text("77.94")
    for width in (320, 375, 720, 821, 1024, 1280):
        layout(width)
    assert download("counts", "close-summary.json") == json.loads(
        example("counts.json")
    )
    proof = download("proof", "close-proof.json")
    assert proof == json.loads(example("proof.json"))
    verify(proof)
    expect(g("lookupDay")).to_have_value("2026-12-24")
    expect(g("decision")).to_have_attribute("data-result", "observed")
    fill("found", "78.01")
    expect(g("decision")).to_have_attribute("data-result", "ruled-out")
    fill("found", "141.34")
    expect(g("decision")).to_have_attribute("data-result", "observed")
    assert download("saveBands", "close-ranges.json") == json.loads(
        example("inspection.json")
    )
    click("below")
    expect(g("possible")).to_have_text("24.9959%")
    expect(g("verdict")).to_have_attribute("data-result", "ruled-out")
    expect(g("pairResult")).to_contain_text("−24.9959%")
    click("first")
    expect(g("possible")).to_have_text("25.0014%")
    expect(g("verdict")).to_have_attribute("data-result", "possible")
    click("restore")
    expect(g("verdict")).to_have_attribute("data-result", "observed")
    expect(g("measured")).to_have_text("25.00%")
    expect(g("eligible")).to_have_text("5 / 5")
    expect(g("entries").locator("tr")).to_have_count(7)
    expect(g("lookup")).to_be_hidden()
    click("middle")
    expect(g("bands").locator("li")).to_have_count(5)
    expect(g("lookupDay")).to_have_value("2026-01-07")
    for i, status in enumerate(
        ["observed", "ruled-out", "possible", "ruled-out", "observed"]
    ):
        g("trials").locator("button").nth(i).click()
        expect(g("decision")).to_have_attribute("data-result", status)
    click("backGap")
    expect(g("lookupDay")).to_have_value("2026-01-06")
    expect(g("found")).to_have_value("")
    click("forwardGap")
    fill("found", "999")
    expect(g("decision")).to_have_attribute("data-result", "inconsistent")
    fill("lookupDay", "2026-01-05")
    expect(g("saveBands")).to_be_disabled()
    layout(320)
    click("forwardGap")
    layout(1280)
    click("twins")
    expect(g("possible")).to_have_text("20.00%")
    expect(g("pairResult")).to_have_text("−20.00% → +20.00%")
    expect(g("pairWhy")).to_contain_text("−30.56%")
    fill("toDay", "2026-12-21")
    expect(g("pairResult")).to_have_class("invalid")
    click("useWorst")
    expect(g("pairResult")).to_contain_text("−20.00%")
    click("holiday")
    fill("cap", "1")
    expect(g("proof")).to_be_disabled()
    expect(g("verdict")).to_have_attribute("data-result", "inconsistent")
    click("fit")
    expect(g("cap")).to_have_value("2")
    g("slider").press("ArrowRight")
    expect(g("cap")).to_have_value("2.01")
    fill("target", "100")
    expect(g("first")).to_be_hidden()
    click("uncapped")
    expect(g("possible")).to_have_text("< 100%")
    expect(g("proof")).to_be_disabled()
    expect(g("verdict")).to_have_attribute("data-result", "ruled-out")
    fill("target", "0.001")
    expect(g("counts")).to_be_disabled()
    expect(g("capError")).to_be_visible()
    fill("target", "25")
    click("openInputs")
    click("example")
    expect(g("window")).to_be_disabled()
    fill("prices", example("complete.csv"))
    click("apply")
    expect(g("inputError")).to_contain_text("计划" if zh else "plan")
    layout(320)
    assert page.evaluate("inputs.scrollWidth<=inputs.clientWidth+2")
    page.keyboard.press("Escape")
    expect(g("inputs")).to_be_hidden()
    expect(g("possible")).to_have_text("< 100%")
    layout(1024)
    click("openInputs")
    send("priceFile", b"\xff")
    expect(g("inputError")).to_contain_text("UTF-8")
    send("priceFile", example("missing-early-close.csv").encode())
    send("scheduleFile", example("dates.csv").encode())
    expect(g("prices")).to_have_value(example("missing-early-close.csv"))
    expect(g("schedule")).to_have_value(example("dates.csv"))
    fill("window", "3")
    click("apply")
    expect(g("uncapped")).to_be_checked()
    expect(g("proof")).to_be_disabled()
    click("first")
    expect(g("possible")).to_have_text("25.0014%")
    result = download("proof", "close-proof.json")
    assert result["summary"]["folds"]["window"] == 3
    verify(result)
    click("language")
    expect(page.locator("html")).to_have_attribute("lang", "en" if zh else "zh-CN")
    expect(g("possible")).to_have_text("25.0014%")
    click("openInputs")
    # More than 400 sessions use the cancellable worker for threshold search.
    sessions = [(date(2022, 1, 1) + timedelta(days=i)).isoformat() for i in range(860)]
    fill("schedule", "date\n" + "\n".join(sessions))
    fill(
        "prices",
        "date,close\n" + "\n".join(d + ",100" for i, d in enumerate(sessions) if i % 7),
    )
    click("apply")
    fill("target", "52")
    fill("target", "10")
    # First close can be 100/(1-c), a later gap 100/(1+c).
    # (1-c)/(1+c) <= .90 iff c >= 1/19, which rounds upward to 5.27%.
    expect(g("first")).to_have_text("±5.27%")
    click("first")
    assert download("counts", "close-summary.json")["targetBps"] == 1000
    expect(g("entries").locator("tr")).to_have_count(8)
    click("next")
    expect(g("range")).to_contain_text("9–16")
    click("zoom")
    layout(320)
    click("previous")
    click("forget")
    expect(g("mine")).to_be_hidden()
    expect(g("possible")).to_have_text("25.06%")
    click("openInputs")
    expect(g("prices")).to_have_value("")
    click("cancel")
    click("history")
    expect(g("plot")).to_be_visible()
    layout(320)
    fill("source", "Date,Close\n2026-01-01,100\n2026-01-03,85\n2026-01-10,104")
    fill("horizon", "1")
    click("analyze")
    data = download("save", "price-report.json")
    assert data["episode"]["recovered"] == "2026-01-10"
    fill("source", "Date,Close\n2026-02-30,0xff")
    click("analyze")
    expect(g("save")).to_be_disabled()
    send("file", example("complete.csv").encode())
    expect(g("stats")).to_contain_text("-25.00%")
    click("sample")
    expect(g("horizon")).to_have_value("5")
    page.goto(URL + "#wednesday-zh")
    expect(g("target")).to_have_value("6")
    expect(g("bands").locator("li")).to_have_count(5)
    page.goto(URL + "#history-zh")
    page.reload()
    expect(page.locator("html")).to_have_attribute("lang", "zh-CN")
    expect(g("stats")).to_be_visible()
    assert page.evaluate("localStorage.length+sessionStorage.length") == 0
    assert not errors, errors
    context.close()
    print(
        engine,
        locale,
        "OK · paths, keyboard, CSV, thresholds, imports, worker and exports",
        flush=True,
    )


if __name__ == "__main__":
    name = os.getenv("ENGINE", "chromium")
    with sync_playwright() as pw:
        browser = getattr(pw, name).launch(
            executable_path=os.getenv(name.upper() + "_PATH") or None
        )
        for lang in ("en-US", "zh-CN"):
            run(browser, name, lang)
        browser.close()
