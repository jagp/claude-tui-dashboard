#!/usr/bin/env node
/* WEBAPP BROWSER TESTS
   Purpose: use the page the way a person does, in a real browser. What
   contract.tests.js cannot see (it runs the page's scripts in node, with no
   layout and no events) is checked here:
     - the page loads clean, and asks no other site for anything
     - start from default, edit, undo, redo, import (paste, file, drop), export
     - the bar stays in view while editing; no control is too small to press
     - a copy without its contract file says so instead of going blank
     - a bar too big to draw is refused by every way in, and a saved one does
       not stop the page
     - the built page's security policy blocks foreign scripts and nothing else

   Every flow runs on both forms of the page:
     source  webapp/index.html, served from the repository root
     built   the folder webapp/build.js makes, served alone from a subfolder
   and at both ends of its range: a phone (390 px, touch) and a laptop
   (1366 px, mouse). Sizes are measured on a tablet (768 px) too.

   Needs Playwright and its browser, which this repository does not depend on:
     npm install --no-save --no-package-lock playwright
     npx playwright install --with-deps chromium
   Without Playwright it prints SKIPPED and passes, except on CI (the CI
   environment variable is set), where that is a failure.
   MOODLINE_BROWSER=chromium|firefox|webkit picks the browser; default chromium,
   the only one this suite has been run with so far.

   Run: node tests/webapp/browser.tests.js */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const assert = require("assert");
const { execFileSync } = require("child_process");
const { pathToFileURL } = require("url");

const ROOT = path.join(__dirname, "..", "..");
const PLUGIN = path.join(ROOT, "plugins", "claude-tui-dashboard");
const DEFAULT_TEXT = fs.readFileSync(path.join(PLUGIN, "statusline", "dashboard.default.json"), "utf8");
const VERSION = JSON.parse(fs.readFileSync(path.join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8")).version;

let playwright = null;
try { playwright = require("playwright"); }
catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
  if (process.env.CI) { console.error("FAIL Playwright is not installed, and on CI this suite may not be skipped"); process.exit(1); }
  console.log("SKIPPED: Playwright is not installed (see the top of this file)");
  process.exit(0);
}

let pass = 0, fail = 0;
async function check(name, fn) {
  try { await fn(); pass++; }
  catch (e) { fail++; console.error("FAIL " + name + "\n  " + String(e.message).split("\n").slice(0, 25).join("\n  ")); }
}

/* a static host: the files of `folder` under `mount`. `fallback` answers a
   missing file with a page and status 200, as hosts set up for one-page apps do. */
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".woff2": "font/woff2" };
function serve(folder, mount, fallback) {
  const server = http.createServer((request, response) => {
    let name = decodeURIComponent(new URL(request.url, "http://host").pathname);
    const file = name.startsWith(mount) ? path.join(folder, name.slice(mount.length).replace(/^$|\/$/, "$&index.html")) : "";
    const inside = file && !path.relative(folder, file).startsWith("..") && fs.existsSync(file) && fs.statSync(file).isFile();
    if (!inside && !fallback) { response.writeHead(404); response.end("not found"); return; }
    response.writeHead(200, { "content-type": inside ? TYPES[path.extname(file)] || "application/octet-stream" : TYPES[".html"] });
    response.end(inside ? fs.readFileSync(file) : "<!DOCTYPE html><title>home</title>");
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve({ server, origin: "http://127.0.0.1:" + server.address().port })));
}

const SCREENS = {
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true },
  tablet: { viewport: { width: 768, height: 1024 }, hasTouch: true },
  laptop: { viewport: { width: 1366, height: 768 } }
};

(async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "moodline-browser-"));
  const built = path.join(work, "site"), alone = path.join(work, "alone");
  execFileSync(process.execPath, [path.join(ROOT, "webapp", "build.js"), "--out", built], { stdio: "pipe" });
  fs.mkdirSync(alone);
  fs.copyFileSync(path.join(ROOT, "webapp", "index.html"), path.join(alone, "index.html"));
  const hosts = [await serve(ROOT, "/", false), await serve(built, "/some/folder/", false), await serve(alone, "/", false), await serve(alone, "/", true)];
  const PAGES = { source: hosts[0].origin + "/webapp/index.html", built: hosts[1].origin + "/some/folder/" };

  const engineName = process.env.MOODLINE_BROWSER || "chromium";
  const browser = await playwright[engineName].launch();

  /* a first visit: a fresh profile, with everything that goes wrong written down */
  async function visit(address, screen, storage) {
    const options = Object.assign({ acceptDownloads: true }, SCREENS[screen]);
    if (options.hasTouch && engineName !== "firefox") options.isMobile = true;       /* Firefox has no such switch */
    const context = await browser.newContext(options);
    const page = await context.newPage(), trouble = [];
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => trouble.push("error: " + error.message));
    page.on("console", message => { if (message.type() === "error") trouble.push("console: " + message.text()); });
    page.on("response", response => { if (response.status() >= 400) trouble.push(response.status() + " " + response.url()); });
    page.on("request", request => { if (!/^(data|blob|file):/.test(request.url()) && new URL(request.url()).origin !== new URL(address).origin) trouble.push("outside request: " + request.url()); });
    page.on("dialog", dialog => dialog.accept());
    /* runs before the page's own scripts: every refusal of the security policy is trouble */
    await page.addInitScript(saved => {
      document.addEventListener("securitypolicyviolation", event => console.error("blocked by policy: " + event.violatedDirective + " " + event.blockedURI));
      if (saved && !sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); Object.keys(saved).forEach(name => localStorage.setItem(name, saved[name])); }
    }, storage || null);
    await page.goto(address);
    return { page, context, trouble };
  }
  const rowsOf = page => page.locator(".bar__line").evaluateAll(lines => lines.map(line => line.getAttribute("aria-label")));
  const exported = page => page.locator("#export-json").inputValue();
  const startDefault = async page => {
    await page.click("#bar-empty button");
    await page.waitForSelector(".bar__line");
  };
  const select = async (page, id) => {
    await page.locator('.chip__name[data-id="' + id + '"]').click();
    await page.waitForFunction(wanted => (document.querySelector('[data-k="widget-id"]') || {}).value === wanted, id);
  };
  /* true once the condition holds; the page redraws a moment after each change */
  const until = (page, condition, argument) => page.waitForFunction(condition, argument);
  /* hand the page a file as a drag from the desktop would */
  const drop = async (page, name, text) => {
    const data = await page.evaluateHandle(([fileName, content]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([content], fileName, { type: "application/json" }));
      return transfer;
    }, [name, text]);
    await page.dispatchEvent(".strip", "dragover", { dataTransfer: data });
    const hint = await page.locator("#drop-hint").textContent();
    assert.ok(await page.locator("#drop-hint").isVisible(), "no hint while the file is over the page");
    await page.dispatchEvent(".strip", "drop", { dataTransfer: data });
    assert.ok(!(await page.locator("#drop-hint").isVisible()), "the hint stays after the drop");
    return hint;
  };
  const SMALL = JSON.stringify({ version: 2, rows: [{ budget: 20, items: [{ id: "one", atoms: [{ label: "hello", color: "red", width: 6 }] }] }] });

  /* a bar no browser can draw in reasonable time: a missing check hangs the page, and the test times out */
  const wide = JSON.stringify({ version: 2, rows: [{ budget: 10, items: [{ id: "wide", atoms: [{ label: "x", width: 1000000 }] }] }] });

  for (const form of Object.keys(PAGES)) {
    for (const screen of ["phone", "laptop"]) {
      const where = form + ", " + screen + ": ";

      await check(where + "loads clean, offers the default bar, and starts from it", async () => {
        const { page, context, trouble } = await visit(PAGES[form], screen);
        assert.deepStrictEqual(await rowsOf(page), []);
        assert.ok(await page.locator("#bar-empty").isVisible(), "no offer on an empty bar");
        assert.strictEqual(await page.locator("#version").textContent(), form === "built" ? "v" + VERSION : "source copy");
        await startDefault(page);
        assert.ok(!(await page.locator("#bar-empty").isVisible()));
        assert.deepStrictEqual(JSON.parse(await exported(page)), JSON.parse(DEFAULT_TEXT));
        const rows = await rowsOf(page);
        assert.strictEqual(rows.length, 2);
        assert.match(rows[0], /5h 77% 14:40 7d 39%/);              /* each window its own number */
        await page.evaluate(() => document.fonts.ready);
        const fonts = await page.evaluate(() => Array.from(document.fonts).filter(font => font.status === "loaded").map(font => font.family.replace(/"/g, "")));
        assert.ok(fonts.includes("Space Grotesk") && fonts.includes("JetBrains Mono"), "typefaces loaded: " + fonts);
        assert.deepStrictEqual(trouble, []);
        await context.close();
      });

      await check(where + "the bar is in the terminal's colors, and columns are whole cells", async () => {
        const { page, context, trouble } = await visit(PAGES[form], screen);
        await startDefault(page);
        const seen = await page.evaluate(() => {
          const look = (text, color) => {
            const cell = Array.from(document.querySelectorAll('.cell[data-color="' + color + '"]')).find(el => el.textContent === text);
            return cell ? getComputedStyle(cell).color : "no such cell";
          };
          const line = document.querySelector(".bar__line"), oneCell = line.querySelector('[data-w="1"]').getBoundingClientRect().width;
          const cells = Array.from(line.querySelectorAll(".cell")).reduce((sum, cell) => sum + Number(cell.dataset.w), 0);
          return { green: look("7", "green"), yellow: look("3", "yellow"), red: look("-", "red"), name: look("d", "256:143"),
            plain: getComputedStyle(line).color, link: getComputedStyle(document.querySelector('.cell[data-link][data-color="cyan"]')).textDecorationLine,
            cells, width: line.getBoundingClientRect().width / oneCell };
        });
        assert.strictEqual(new Set([seen.green, seen.yellow, seen.red, seen.name, seen.plain]).size, 5, JSON.stringify(seen));
        assert.strictEqual(seen.name, "rgb(175, 175, 95)");         /* xterm 143 */
        assert.strictEqual(seen.link, "underline");
        assert.strictEqual(seen.cells, 150);
        assert.ok(Math.abs(seen.width - seen.cells) < 0.5, "the row is " + seen.width + " cells wide on screen");
        assert.deepStrictEqual(trouble, []);
        await context.close();
      });

      await check(where + "edits with the bar in view; undo and redo by button and by key", async () => {
        const { page, context, trouble } = await visit(PAGES[form], screen);
        await startDefault(page);
        const before = await exported(page);
        await select(page, "tokens");
        const label = page.locator('[data-input="atom-label"]').first();
        await label.click();
        await label.fill("");
        await label.pressSequentially("tok ");
        await until(page, () => document.querySelector(".bar__line").getAttribute("aria-label").includes("tok 96310"));
        const place = await page.evaluate(() => {
          const box = selector => document.querySelector(selector).getBoundingClientRect();
          const bar = box("#bar"), widget = box('.bar__widget[data-selected="true"]'), field = document.activeElement.getBoundingClientRect();
          return { barTop: bar.top, barBottom: bar.bottom, high: innerHeight, inBar: widget.left >= bar.left - 1 && widget.right <= bar.right + 1, fieldTop: field.top, fieldBottom: field.bottom };
        });
        assert.ok(place.barTop >= 0 && place.barBottom <= place.high, "the bar is off screen while editing: " + JSON.stringify(place));
        assert.ok(place.fieldTop >= place.barBottom && place.fieldBottom <= place.high, "the field is under the bar or off screen: " + JSON.stringify(place));
        assert.ok(place.inBar, "the edited widget is scrolled out of the bar");
        /* the typing was one burst: one undo takes it all back, keyboard in the field */
        const after = await exported(page);
        assert.notStrictEqual(after, before);
        await page.keyboard.press("ControlOrMeta+z");
        await until(page, text => document.querySelector("#export-json").value === text, before);
        await page.keyboard.press("ControlOrMeta+Shift+z");
        await until(page, text => document.querySelector("#export-json").value === text, after);
        await page.click("#undo");
        await until(page, text => document.querySelector("#export-json").value === text, before);
        assert.strictEqual(await page.locator('[data-k="widget-id"]').inputValue(), "tokens", "undo lost the widget being edited");
        /* and once more: back to the empty bar, where the offer returns */
        await page.click("#undo");
        await page.waitForSelector("#bar-empty", { state: "visible" });
        assert.strictEqual(await page.locator("#undo").getAttribute("aria-disabled"), "true");
        /* a new change ends redo */
        await page.click("#redo");
        await page.waitForSelector(".bar__line");
        await page.click('[data-act="row-add"]');
        await until(page, () => document.querySelector("#redo").getAttribute("aria-disabled") === "true");
        assert.deepStrictEqual(trouble, []);
        await context.close();
      });

      await check(where + "text the bar does not hold yet keeps the browser's own undo", async () => {
        const { page, context, trouble } = await visit(PAGES[form], screen);
        await startDefault(page);
        const before = await exported(page);
        await page.locator("#label-text").click();
        await page.keyboard.type("draft");
        await page.keyboard.press("ControlOrMeta+z");
        await page.waitForTimeout(100);
        assert.strictEqual(await exported(page), before, "undo in a draft label changed the bar");
        assert.deepStrictEqual(trouble, []);
        await context.close();
      });

      await check(where + "imports by paste, by file and by drop; refuses a bad file with the reason", async () => {
        const { page, context, trouble } = await visit(PAGES[form], screen);
        await page.fill("#import-input", DEFAULT_TEXT);
        await page.click('[data-act="import-apply"]');
        await until(page, () => document.querySelectorAll(".bar__line").length === 2);
        assert.deepStrictEqual(JSON.parse(await exported(page)), JSON.parse(DEFAULT_TEXT), "an empty bar becomes the file, settings and all");
        /* the button opens the browser's file chooser; "add" puts its rows below */
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click('[data-act="import-pick"]')]);
        const file = name => ({ name, mimeType: "application/json", buffer: Buffer.from(SMALL) });
        await chooser.setFiles(file("small.json"));
        await until(page, () => document.querySelectorAll(".bar__line").length === 3);
        assert.strictEqual((await rowsOf(page))[2], "hello ");
        assert.match(await page.locator("#status").textContent(), /small\.json: imported 1 widget/);
        /* the same file again is a second import, not nothing */
        await page.setInputFiles("#import-file", file("small.json"));
        await until(page, () => document.querySelectorAll(".bar__line").length === 4);
        await page.check('input[name="import-mode"][value="replace"]');
        assert.match(await drop(page, "dropped.json", SMALL), /becomes your bar/);
        await until(page, () => document.querySelectorAll(".bar__line").length === 1);
        const bar = await exported(page);
        await drop(page, "bad.json", '{"version":1}');
        await until(page, () => /version must be 2/.test(document.querySelector("#status").textContent));
        assert.match(await page.locator("#import-errors").textContent(), /version must be 2/);
        assert.strictEqual(await exported(page), bar);
        await page.click("#undo");
        await until(page, () => document.querySelectorAll(".bar__line").length === 4);
        assert.strictEqual(page.url(), PAGES[form], "a dropped file took the browser away from the page");
        assert.deepStrictEqual(trouble, []);
        await context.close();
      });

      await check(where + "exports the file it shows, and a reload keeps the bar", async () => {
        const { page, context, trouble } = await visit(PAGES[form], screen);
        await startDefault(page);
        const [download] = await Promise.all([page.waitForEvent("download"), page.click("#export-download")]);
        assert.strictEqual(download.suggestedFilename(), "dashboard.json");
        assert.deepStrictEqual(JSON.parse(fs.readFileSync(await download.path(), "utf8")), JSON.parse(DEFAULT_TEXT));
        await page.selectOption("#platform", "other");
        await page.reload();
        assert.deepStrictEqual(JSON.parse(await exported(page)), JSON.parse(DEFAULT_TEXT));
        assert.strictEqual(await page.locator("#platform").inputValue(), "other");
        assert.deepStrictEqual(trouble, []);
        await context.close();
      });

      await check(where + "the link address follows the platform", async () => {
        const { page, context, trouble } = await visit(PAGES[form], screen);
        await startDefault(page);
        const address = async (platform, id) => {
          await page.selectOption("#platform", platform);
          if (id) await select(page, id);
          await page.waitForTimeout(50);
          return page.locator("#editor-uri").textContent();
        };
        assert.match(await address("windows", "cwd"), /^claudectl:\/\/open\/C:\/Users\/you\/Projects\/my-repo /);
        assert.match(await address("unix"), /^claudectl:\/\/open\/home\/you\/Projects\/my-repo /);
        assert.match(await address("other"), /^file:\/\/\/home\/you\/Projects\/my-repo /);
        assert.match(await address("unix", "session"), /^claudectl:\/\/tip\/session\+.*\/do\/claudectl%3A%2F%2Fcopy%2F/);
        assert.match(await address("other"), /^claudectl:\/\/tip\/session\+[\w-]+ /);
        assert.match(await page.locator("#editor-uri-note").textContent(), /only the click handler can run it/);
        assert.deepStrictEqual(trouble, []);
        await context.close();
      });
    }

    await check(form + ": a bar a million cells wide is refused by paste, file and drop", async () => {
      const { page, context, trouble } = await visit(PAGES[form], "laptop");
      await startDefault(page);
      const bar = await exported(page);
      const refused = async () => {
        await until(page, () => /^import rejected:/.test(document.querySelector("#import-errors").textContent));
        assert.match(await page.locator("#import-errors").textContent(), /wide/);
        assert.strictEqual(await exported(page), bar);
        await page.evaluate(() => { document.querySelector("#import-errors").textContent = ""; });
      };
      for (const mode of ["add", "replace"]) {
        await page.check('input[name="import-mode"][value="' + mode + '"]');
        await page.fill("#import-input", wide);
        await page.click('[data-act="import-apply"]');
        await refused();
        await page.setInputFiles("#import-file", { name: "wide.json", mimeType: "application/json", buffer: Buffer.from(wide) });
        await refused();
        await drop(page, "wide.json", wide);
        await refused();
      }
      assert.deepStrictEqual(trouble, []);
      await context.close();
    });
    await check(form + ": a huge width, separator or tooltip typed in the editor is refused, and leaving the field puts the old one back", async () => {
      const { page, context, trouble } = await visit(PAGES[form], "laptop");
      await startDefault(page);
      await select(page, "cost");
      const bar = await exported(page);
      const fields = { '[data-input="atom-width"]': "1000000", '[data-k="sep-text:pipe"]': "|".repeat(5000), '[data-k="widget-tooltip"]': "x".repeat(200000) };
      for (const selector of Object.keys(fields)) {
        const field = page.locator(selector).first(), old = await field.inputValue();
        await field.fill(fields[selector]);
        assert.match(await page.locator("#status").textContent(), /^not changed: /, selector);
        assert.strictEqual(await field.getAttribute("aria-invalid"), "true", selector);
        assert.strictEqual(await exported(page), bar, selector);
        await field.press("Tab");
        await until(page, ([where, value]) => document.querySelector(where).value === value, [selector, old]);
        assert.notStrictEqual(await field.getAttribute("aria-invalid"), "true", selector);
      }
      /* a good value afterwards is taken */
      await page.locator('[data-input="atom-width"]').first().fill("7");
      await until(page, text => document.querySelector("#export-json").value !== text, bar);
      assert.deepStrictEqual(trouble, []);
      await context.close();
    });
    await check(form + ": a saved bar over the limits does not freeze the page, and can be repaired", async () => {
      const saved = { "actionmoji.v2": JSON.stringify({ schemaVersion: 3, manifest: JSON.parse(wide), log: [], selectedId: null, targetRow: 0 }) };
      const { page, context, trouble } = await visit(PAGES[form], "phone", saved);
      await page.waitForSelector("#rescue", { state: "visible" });
      assert.match(await page.locator("#rescue-text").textContent(), /could not be opened: .*wide/);
      assert.ok(await page.locator("#bar-empty").isVisible());
      await page.reload();                                          /* and not on the next visit either */
      await page.waitForSelector("#rescue", { state: "visible" });
      const [download] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="rescue-download"]')]);
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(await download.path(), "utf8")), JSON.parse(wide));
      await page.click('[data-act="rescue-edit"]');
      const text = await page.locator("#import-input").inputValue();
      assert.deepStrictEqual(JSON.parse(text), JSON.parse(wide));
      await page.fill("#import-input", text.replace("1000000", "4"));
      await page.click('[data-act="import-apply"]');
      await until(page, () => (document.querySelector(".bar__line") || { getAttribute() {} }).getAttribute("aria-label") === "x   ");
      await page.click('[data-act="rescue-discard"]');
      await page.waitForSelector("#rescue", { state: "hidden" });
      await page.reload();
      assert.deepStrictEqual(await rowsOf(page), ["x   "]);
      assert.ok(!(await page.locator("#rescue").isVisible()));
      assert.deepStrictEqual(trouble, []);
      await context.close();
    });

    for (const screen of Object.keys(SCREENS)) {
      await check(form + ", " + screen + ": every control is big enough, and the page never scrolls sideways", async () => {
        const { page, context, trouble } = await visit(PAGES[form], screen);
        await startDefault(page);
        await select(page, "git");
        await page.evaluate(() => document.querySelectorAll("details").forEach(group => { group.open = true; }));
        /* a checkbox or radio is pressed by its label, so its label is what a finger needs;
           the box itself still counts against the 24 px floor */
        const found = await page.evaluate(() => {
          const size = el => { const box = el.getBoundingClientRect(); return [box.width, box.height]; };
          const small = (el, least) => Math.min(...size(el)) < least - 0.01;
          const say = el => (el.id || el.dataset.act || el.dataset.k || el.className || el.tagName) + " " + size(el).map(Math.round).join("x");
          const controls = Array.from(document.querySelectorAll("button, select, input, a, summary, textarea")).filter(el => size(el)[0] > 0);
          const pressed = controls.map(el => (/^(checkbox|radio)$/.test(el.type) ? el.closest("label") : el));
          return { count: controls.length, under24: controls.filter(el => small(el, 24)).map(say), under40: pressed.filter(el => small(el, 40)).map(say),
            wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        });
        assert.ok(found.count > 300, "only " + found.count + " controls measured");
        assert.deepStrictEqual(found.under24, []);
        if (screen !== "laptop") assert.deepStrictEqual(found.under40, []);
        assert.strictEqual(found.wide, 0, "the page is wider than the screen by " + found.wide);
        assert.deepStrictEqual(trouble, []);
        await context.close();
      });
    }
  }

  /* the same attack on both forms: the source page has no policy, so there it
     works, which shows the attack is real and the policy is what stops it */
  for (const form of ["built", "source"]) {
    await check(form + ": an injected script " + (form === "built" ? "is blocked, and so is any connection" : "runs (the control for the built page's check)"), async () => {
      const { page, context, trouble } = await visit(PAGES[form], "laptop");
      await startDefault(page);
      assert.deepStrictEqual(trouble, []);
      const got = await page.evaluate(async () => {
        window.ran = [];
        const script = document.createElement("script");
        script.textContent = "window.ran.push('inline script')";
        document.body.append(script);
        const holder = document.createElement("div");
        document.body.append(holder);
        holder.innerHTML = '<img src="data:,x" onerror="window.ran.push(\'event attribute\')">';
        const outside = document.createElement("script");
        outside.src = "data:text/javascript,window.ran.push('outside script')";
        document.body.append(outside);
        await new Promise(resolve => setTimeout(resolve, 300));
        const connected = await fetch(location.href).then(() => true, () => false);
        await new Promise(resolve => setTimeout(resolve, 100));      /* the reports come a moment after the refusals */
        return { ran: window.ran.sort(), connected };
      });
      assert.deepStrictEqual(got, form === "built" ? { ran: [], connected: false } : { ran: ["event attribute", "inline script", "outside script"], connected: true });
      if (form === "built") assert.ok(trouble.filter(line => /blocked by policy: script-src/.test(line)).length >= 3 && trouble.some(line => /blocked by policy: connect-src/.test(line)), trouble.join("\n"));
      await context.close();
    });
  }

  /* a page that lost its contract file: said in words, nothing else on screen */
  const missing = {
    "a host that answers 404": hosts[2].origin + "/index.html",
    "a host that answers every address with a page": hosts[3].origin + "/index.html",
    "opened from disk": pathToFileURL(path.join(alone, "index.html")).href
  };
  for (const name of Object.keys(missing)) {
    await check("without its contract file, " + name + ": says what is missing", async () => {
      const { page, context } = await visit(missing[name], "phone");
      const shown = page.locator("#stopped-missing");
      assert.ok(await shown.isVisible(), "no message");
      assert.match(await shown.textContent(), /statusline-contract\.js/);
      assert.match(await page.locator("#stopped-where").textContent(), /plugins\/claude-tui-dashboard\/statusline\/statusline-contract\.js$/);
      assert.ok(!(await page.locator(".workbench").isVisible()) && !(await page.locator(".dock").isVisible()), "dead controls are still on screen");
      await context.close();
    });
  }
  /* and both forms work straight from disk, with no server at all */
  for (const [form, file] of [["source", path.join(ROOT, "webapp", "index.html")], ["built", path.join(built, "index.html")]]) {
    await check(form + ", opened from disk: starts from the default bar", async () => {
      const { page, context, trouble } = await visit(pathToFileURL(file).href, "laptop");
      await startDefault(page);
      assert.strictEqual((await rowsOf(page)).length, 2);
      assert.deepStrictEqual(trouble, []);
      await context.close();
    });
  }

  await browser.close();
  hosts.forEach(host => host.server.close());
  fs.rmSync(work, { recursive: true, force: true });
  console.log(pass + " passed, " + fail + " failed (" + engineName + ")");
  process.exit(fail ? 1 : 0);
})().catch(error => { console.error("FAIL the suite itself stopped: " + (error && error.stack || error)); process.exit(1); });
