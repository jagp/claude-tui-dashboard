#!/usr/bin/env node
/* BUILD THE PUBLIC WEBAPP (a maintainer's release step; users open the site)
   Purpose: turn webapp/index.html, which reads the contract from the plugin
   folder beside it, into one folder that works on any static host (or opened
   from disk) with nothing else around it.

   Run: node webapp/build.js [--out <folder>] [--url https://...]
     --out  where to write; default webapp/dist (ignored by git)
     --url  the address the page will live at, when it is known. It goes into
            the page's canonical link and link-preview tags. The page works
            the same without it.

   What is written:
     index.html             the page, with three lines changed (below)
     statusline-contract.js an exact copy of the plugin's
     fonts/                 the two typefaces and their licenses

   What changes in index.html, each at exactly one place (anything else stops
   the build, so a page that would load nothing is never written). Its line
   endings become LF, which is how a browser reads them for the hashes in 4.
     1. the contract's <script src>: beside the page, plus a ?v=<hash of the
        file> so a browser never pairs a new page with a cached old contract
     2. the version beside the title: "source copy" -> v<plugin.json version>
     3. with --url, the address tags
     4. a Content-Security-Policy (securityPolicy below): the browser runs the
        page's own scripts and nothing else, and connects to nothing

   It copies files and nothing more: no network, no dependencies, and no
   deleting. Files already in the output folder that it does not write stay. */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const WEBAPP = __dirname;
const PLUGIN = path.join(WEBAPP, "..", "plugins", "claude-tui-dashboard");
const SOURCES = {
  "index.html": path.join(WEBAPP, "index.html"),
  "statusline-contract.js": path.join(PLUGIN, "statusline", "statusline-contract.js")
};
const PLUGIN_JSON = path.join(PLUGIN, ".claude-plugin", "plugin.json");
const FONTS = path.join(WEBAPP, "fonts");

function stop(message) {
  console.error("build stopped: " + message);
  process.exit(1);
}

/* --name value pairs; anything else is a mistake worth stopping for */
function readArguments(list) {
  const options = { out: path.join(WEBAPP, "dist"), url: "" };
  for (let index = 0; index < list.length; index += 2) {
    const name = list[index].replace(/^--/, ""), value = list[index + 1];
    if (list[index].slice(0, 2) !== "--" || !["out", "url"].includes(name)) stop("unknown argument " + list[index] + "\nusage: node webapp/build.js [--out <folder>] [--url https://...]");
    if (!value || value.startsWith("--")) stop("--" + name + " needs a value");
    options[name] = value;
  }
  options.out = path.resolve(options.out);
  if (options.url) {
    let parsed = null;
    try { parsed = new URL(options.url); } catch (error) { /* refused below */ }
    if (!parsed || parsed.protocol !== "https:") stop("--url must be the page's full https:// address");
    options.url = parsed.href;
  }
  return options;
}

const escapeHtml = text => text.replace(/[&<>"]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[character]));

/* replace the one place `pattern` matches, or stop */
function replaceOnce(html, pattern, what, replacement) {
  const found = html.match(new RegExp(pattern.source, "g")) || [];
  if (found.length !== 1) stop("index.html should have exactly one " + what + ", found " + found.length);
  return html.replace(pattern, () => replacement);
}

/* securityPolicy(html) -> the policy for this very page. All is refused except:
     scripts  the inline ones in the page now, each by the hash of its text,
              and files beside the page ('self': the contract)
     styles   the inline sheet, by hash
     fonts    files beside the page
     images   data: (the tab icon is written into the page)
   connect-src and object-src are named although default-src covers them, and
   base-uri and form-action because it does not. A page made of markup alone
   can't say who may frame it (frame-ancestors): that needs a host's header. */
function securityPolicy(html) {
  const hashesOf = tag => {
    const opened = (html.match(new RegExp("<" + tag + "[\\s>]", "g")) || []).length - (html.match(new RegExp("<" + tag + " src=", "g")) || []).length;
    const inline = [...html.matchAll(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "g"))].map(match => match[1]);
    if (!inline.length || inline.length !== opened) stop("found " + opened + " inline <" + tag + "> tags in index.html but could read " + inline.length);
    return inline.map(text => "'sha256-" + crypto.createHash("sha256").update(text, "utf8").digest("base64") + "'").join(" ");
  };
  return ["default-src 'none'", "script-src 'self' " + hashesOf("script"), "style-src " + hashesOf("style"), "font-src 'self'", "img-src data:",
    "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"].join("; ");
}

/* which file on disk a path is, however it is spelled (links, letter case); "" when there is none yet */
function identity(file) {
  try { const found = fs.statSync(file, { bigint: true }); return found.dev + ":" + found.ino; } catch (error) { return ""; }
}

function build(options) {
  const contract = fs.readFileSync(SOURCES["statusline-contract.js"]);
  const version = JSON.parse(fs.readFileSync(PLUGIN_JSON, "utf8")).version;
  if (!/^\d+\.\d+\.\d+[\w.+-]*$/.test(version)) stop("plugin.json has no usable version: " + version);
  const hash = crypto.createHash("sha256").update(contract).digest("hex").slice(0, 10);

  let html = fs.readFileSync(SOURCES["index.html"], "utf8").replace(/\r\n/g, "\n");
  html = replaceOnce(html, /<script src="[^"]*statusline-contract\.js">/, "contract script tag", '<script src="statusline-contract.js?v=' + hash + '">');
  html = replaceOnce(html, /<!--build:version-->[^<]*<!--\/build:version-->/, "version mark", "v" + escapeHtml(version));
  html = replaceOnce(html, /<!-- build:address [^>]*-->/, "address mark", !options.url ? "" :
    '<link rel="canonical" href="' + escapeHtml(options.url) + '">\n<meta property="og:url" content="' + escapeHtml(options.url) + '">');
  /* last: the hashes are of the page as it will be served */
  html = replaceOnce(html, /<!-- build:security [^>]*-->/, "security mark", '<meta http-equiv="Content-Security-Policy" content="' + securityPolicy(html) + '">');

  const files = [["index.html", Buffer.from(html)], ["statusline-contract.js", contract]]
    .concat(fs.readdirSync(FONTS).sort().map(name => ["fonts/" + name, fs.readFileSync(path.join(FONTS, name))]));

  /* --out webapp (or the plugin's folder) would overwrite the source itself */
  const sources = Object.values(SOURCES).concat(fs.readdirSync(FONTS).map(name => path.join(FONTS, name))).map(identity);
  const targets = files.map(([name]) => path.join(options.out, name));
  if (targets.some(target => sources.includes(identity(target)))) stop("--out " + options.out + " holds the source files; choose another folder");

  files.forEach(([, content], index) => {
    fs.mkdirSync(path.dirname(targets[index]), { recursive: true });
    fs.writeFileSync(targets[index], content);
  });
  console.log("built v" + version + " into " + options.out);
  files.forEach(([name, content]) => console.log("  " + name + "  " + Math.ceil(content.length / 1024) + " KB"));
  console.log("to host it, upload everything in that folder.");
}

build(readArguments(process.argv.slice(2)));
