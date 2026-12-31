#!/usr/bin/env node
/* THROWAWAY SPIKE: a status line command that says who ran it.

   Question it answers: when the status line shows up somewhere unexpected (in
   the Desktop app after a /rc hand-off, or after a session is resumed on
   another surface), WHICH PROGRAM ran the statusLine command, and with what
   input? Either the terminal's own Claude Code ran it and the other surface is
   only shown its text, or the other surface's Claude Code ran it itself.

   What it does on every run:
     1. prints two lines you can recognise on any surface:
          PROBE #<count> <time> by <parent program> (pid <n>) session <first 8>
          a small test card: colours, a link, emoji, a spinner frame
        The count goes up on every run, so a line that never changes is a
        copy of old text, and one that counts is being run live.
     2. appends one line of JSON to a log (default: ctd-statusline-probe.log in
        the system temp folder; $CTD_PROBE_LOG names another file) holding: the
        time, this process and its parent (id and program name), the names of
        every CLAUDE*, VSCODE*, TERM* and WT_* environment variable (values
        only for a short harmless list), and the KEY NAMES of the input Claude
        Code piped in (values only for session_id, version, model.id and
        output_style.name). No transcript text, no paths, no prompt.

   Use: point a statusLine setting at it for ONE scratch session, e.g.
     claude --settings <this folder>/probe-settings.json
   and follow README.md. Nothing here changes any setting by itself.
   Plain CommonJS, no dependencies. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");

const LOG = process.env.CTD_PROBE_LOG || path.join(os.tmpdir(), "ctd-statusline-probe.log");
/* values that may be recorded; of every other variable only the name is kept */
const SAFE_VALUES = ["TERM", "TERM_PROGRAM", "TERM_PROGRAM_VERSION", "COLORTERM", "CLAUDE_CODE_ENTRYPOINT", "CLAUDECODE",
  "CLAUDE_CODE_NO_FLICKER", "COLUMNS", "LINES", "WT_SESSION", "VSCODE_INJECTION", "TERM_SESSION_ID"];
const NAME_PATTERN = /^(CLAUDE|ANTHROPIC_BASE|VSCODE|TERM|WT_|COLORTERM$|COLUMNS$|LINES$|SSH_|TMUX|ZELLIJ|ELECTRON)/i;

/* The chain of programs above this one, nearest first: [{ pid, name, path }], four at most. The name alone
   cannot tell a terminal's Claude Code from one a desktop app carries inside it; the path can. "" where a
   system will not say. One lookup per system: /proc on Linux, ps on macOS, one PowerShell call on Windows. */
function ancestors() {
  const chain = [];
  try {
    if (process.platform === "linux") {
      let pid = process.ppid;
      for (let step = 0; step < 4 && pid > 1; step++) {
        const status = fs.readFileSync(`/proc/${pid}/status`, "utf8");
        let exe = "";
        try { exe = fs.readlinkSync(`/proc/${pid}/exe`); } catch (error) { /* not ours to read */ }
        chain.push({ pid, name: fs.readFileSync(`/proc/${pid}/comm`, "utf8").trim(), path: exe });
        pid = Number(/\nPPid:\s+(\d+)/.exec(status)[1]);
      }
    } else if (process.platform === "win32") {
      const script = "$p=" + process.ppid + ";1..4|%{$x=Get-CimInstance Win32_Process -Filter \"ProcessId=$p\";if(-not $x){break};" +
        "\"$($x.ProcessId)|$($x.Name)|$($x.ExecutablePath)\";$p=$x.ParentProcessId}";
      const out = cp.spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 15000, windowsHide: true }).stdout || "";
      for (const line of out.split(/\r?\n/)) {
        const parts = line.split("|");
        if (parts.length >= 2 && /^\d+$/.test(parts[0])) chain.push({ pid: Number(parts[0]), name: parts[1], path: parts.slice(2).join("|") });
      }
    } else {
      let pid = process.ppid;
      for (let step = 0; step < 4 && pid > 1; step++) {
        const out = (cp.spawnSync("ps", ["-o", "ppid=,comm=", "-p", String(pid)], { encoding: "utf8", timeout: 4000 }).stdout || "").trim();
        const found = /^(\d+)\s+(.*)$/.exec(out);
        if (!found) break;
        chain.push({ pid, name: path.basename(found[2]), path: found[2] });
        pid = Number(found[1]);
      }
    }
  } catch (error) {
    /* what was read so far is kept */
  }
  return chain;
}

/* The chain, remembered per caller. The command's own parent is a fresh shell on every run, so its id is
   no use as a key; what stays the same for one caller is the session and the set of variables it passes.
   A remembered chain is used for a minute, then looked up again: on Windows a lookup costs a PowerShell
   start, and the status line can run every second. */
function lineage(callerKey, now) {
  const cacheFile = LOG + ".parents.json";
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(cacheFile, "utf8")); } catch (error) { /* first run */ }
  const known = cache[callerKey];
  if (known && Array.isArray(known.chain) && now - known.at < 60000) return known.chain;
  const chain = ancestors();
  cache[callerKey] = { at: now, chain };
  try { fs.writeFileSync(cacheFile, JSON.stringify(cache)); } catch (error) { /* the log still gets the chain */ }
  return chain;
}

/* every key path of a value, without the values: "model.id", "cost.total_cost_usd", "rate_limits.five_hour.resets_at" */
function keyPaths(value, prefix, out) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const key of Object.keys(value).sort()) {
    const here = prefix ? prefix + "." + key : key;
    out.push(here);
    keyPaths(value[key], here, out);
  }
  return out;
}

function nextCount() {
  const file = LOG + ".count";
  let count = 0;
  try { count = Number(fs.readFileSync(file, "utf8")) || 0; } catch (error) { /* first run */ }
  count += 1;
  try { fs.writeFileSync(file, String(count)); } catch (error) { /* the count restarts */ }
  return count;
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => (raw += chunk));
process.stdin.on("end", () => {
  let payload = null;
  try { payload = JSON.parse(raw); } catch (error) { /* recorded as unparsed below */ }
  const count = nextCount();
  const now = new Date();
  const env = {};
  for (const name of Object.keys(process.env).sort()) {
    if (!NAME_PATTERN.test(name)) continue;
    env[name] = SAFE_VALUES.includes(name) ? process.env[name] : "(set)";
  }
  const session_id = payload && typeof payload.session_id === "string" ? payload.session_id : "none";
  const who = lineage(session_id + " " + Object.keys(env).join(","), now.getTime());
  const names = who.map(one => one.name).filter(Boolean).join(" < ") || "?";
  const record = {
    n: count,
    at: now.toISOString(),
    pid: process.pid,
    ppid: process.ppid,
    ancestors: who,
    platform: process.platform,
    cwd_is_home: process.cwd() === os.homedir(),
    stdout_is_tty: Boolean(process.stdout.isTTY),
    env,
    input_bytes: raw.length,
    input_parsed: Boolean(payload),
    input_keys: keyPaths(payload, "", []),
    session_id: payload && typeof payload.session_id === "string" ? payload.session_id : null,
    version: payload && typeof payload.version === "string" ? payload.version : null,
    model_id: payload && payload.model && typeof payload.model.id === "string" ? payload.model.id : null,
    output_style: payload && payload.output_style && typeof payload.output_style.name === "string" ? payload.output_style.name : null,
  };
  try { fs.appendFileSync(LOG, JSON.stringify(record) + "\n"); } catch (error) { /* the lines below still print */ }

  const time = now.toTimeString().slice(0, 8);
  const session = record.session_id ? record.session_id.slice(0, 8) : "none";
  const frame = ["\u25d0", "\u25d3", "\u25d1", "\u25d2"][count % 4];
  const link = "\u001b]8;;https://example.com/ctd-probe\u001b\\link\u001b]8;;\u001b\\";
  const lines = [
    `PROBE #${count} ${time} run by ${names} · session ${session}`,
    `card: \u001b[31mred\u001b[39m \u001b[32mgreen\u001b[39m \u001b[2mdim\u001b[22m \u001b[4;36m${link}\u001b[24;39m \ud83e\udd47\u25d0 \u2585 42% \u2502 ${frame}`,
  ];
  process.stdout.write(lines.join("\n") + "\n");
});
