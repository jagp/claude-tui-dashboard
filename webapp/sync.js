#!/usr/bin/env node
/* BRING THE PAGE'S TWO DATA COPIES UP TO DATE
   Purpose: index.html carries a copy of two files, because a page opened from
   disk may not read the files beside it. tests/webapp/contract.tests.js fails
   when a copy differs; this rewrites both from their files.
     SAMPLE_READINGS  plugins/claude-tui-dashboard/contract/sensors.sample.json
     DEFAULT_BAR      plugins/claude-tui-dashboard/statusline/dashboard.default.json

   Run: node webapp/sync.js   (after changing either file) */
"use strict";
const fs = require("fs");
const path = require("path");

const PAGE = path.join(__dirname, "index.html");
const PLUGIN = path.join(__dirname, "..", "plugins", "claude-tui-dashboard");
const read = (...names) => JSON.parse(fs.readFileSync(path.join(PLUGIN, ...names), "utf8"));

/* the bar with one line per field and per row item: short enough to scroll
   past in the page, and a change to one widget is a one-line diff */
function barText(bar) {
  const rowText = row => {
    const fields = Object.keys(row).filter(key => key !== "items").map(key => JSON.stringify(key) + ": " + JSON.stringify(row[key]));
    return "    { " + fields.concat('"items": [').join(", ") + "\n" + row.items.map(item => "      " + JSON.stringify(item)).join(",\n") + "\n    ] }";
  };
  const fields = Object.keys(bar).map(key => "  " + JSON.stringify(key) + ": " +
    (key === "rows" ? "[\n" + bar.rows.map(rowText).join(",\n") + "\n  ]" : JSON.stringify(bar[key])));
  return "{\n" + fields.join(",\n") + "\n}";
}

const sample = read("contract", "sensors.sample.json");
delete sample.$comment;
const copies = { SAMPLE_READINGS: JSON.stringify(sample, null, 2), DEFAULT_BAR: barText(read("statusline", "dashboard.default.json")) };

const before = fs.readFileSync(PAGE, "utf8");
const newline = before.includes("\r\n") ? "\r\n" : "\n";           /* a Windows checkout keeps its line endings */
let page = before;
Object.keys(copies).forEach(name => {
  const pattern = new RegExp("const " + name + " = \\{[\\s\\S]*?\\n\\};");
  if (!pattern.test(page)) { console.error("const " + name + " = {...}; was not found in webapp/index.html"); process.exit(1); }
  page = page.replace(pattern, () => ("const " + name + " = " + copies[name] + ";").replace(/\n/g, newline));
});
if (page === before) console.log("webapp/index.html is already in step");
else { fs.writeFileSync(PAGE, page); console.log("webapp/index.html updated"); }
