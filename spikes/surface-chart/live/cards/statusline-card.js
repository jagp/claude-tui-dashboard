#!/usr/bin/env node
'use strict'
// THROWAWAY SPIKE. The `statusLine` command of the test sessions.
//
//   node statusline-card.js <control folder>
//
// Claude Code runs it as it runs any status line command: the session's JSON
// on stdin, the status line on stdout. What it prints is decided by
// <control folder>/card.json, which the spike writes before (or while) the
// session runs:
//
//   { "name": "...", "manifest": "<file>", "env": { ... }, "lines": ["..."] }
//
//   manifest  runs the REAL engine (statusline/statusline.js) with
//             $DASHBOARD_JSON pointing at that manifest, the same stdin and
//             `env` over the command's own, and prints its output
//   lines     then prints these lines as they are, bytes and escape sequences
//             included: what a manifest cannot ask for. In a line, {n} is the
//             number of this run, {ms} the clock in milliseconds, {frame} one
//             of ◐ ◓ ◑ ◒ picked by the clock's second, {cols} the COLUMNS the
//             command was given (or "-").
//
// Every run is written down in <control folder>/runs.jsonl (when, which card,
// how long, how many bytes in and out), and the last stdin and stdout are kept
// beside it: that record is how the spike counts how often Claude Code really
// runs the command.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const control = process.argv[2]
const ENGINE = path.resolve(__dirname, '..', '..', '..', '..', 'plugins', 'claude-tui-dashboard', 'statusline', 'statusline.js')
const FRAMES = ['◐', '◓', '◑', '◒']

const began = Date.now()
let stdin = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', chunk => (stdin += chunk))
process.stdin.on('end', () => {
  let card = { name: 'none', lines: ['statusline-card: no card.json'] }
  try {
    card = JSON.parse(fs.readFileSync(path.join(control, 'card.json'), 'utf8'))
  } catch {
    // keep the fallback line: a missing card must still show something
  }
  let runs = 0
  try {
    runs = fs.readFileSync(path.join(control, 'runs.jsonl'), 'utf8').split('\n').filter(Boolean).length
  } catch {
    // the first run
  }
  const n = runs + 1
  let out = ''
  let engineExit = null
  if (card.manifest) {
    const run = spawnSync(process.execPath, [ENGINE], {
      input: stdin,
      encoding: 'utf8',
      timeout: 10000,
      env: { ...process.env, DASHBOARD_JSON: card.manifest, ...(card.env || {}) },
    })
    out = run.stdout || ''
    engineExit = run.status
  }
  if (Array.isArray(card.lines) && card.lines.length > 0) {
    out += `${card.lines
      .join('\n')
      .replace(/\{n\}/g, String(n))
      .replace(/\{ms\}/g, String(began))
      .replace(/\{frame\}/g, FRAMES[Math.floor(began / 1000) % FRAMES.length])
      .replace(/\{cols\}/g, process.env.COLUMNS || '-')}\n`
  }
  const record = {
    n,
    at: began,
    card: card.name || 'unnamed',
    tookMs: Date.now() - began,
    stdinBytes: Buffer.byteLength(stdin),
    stdoutBytes: Buffer.byteLength(out),
    engineExit,
    columnsEnv: process.env.COLUMNS || null,
    isTTY: { stdin: Boolean(process.stdin.isTTY), stdout: Boolean(process.stdout.isTTY) },
  }
  try {
    fs.appendFileSync(path.join(control, 'runs.jsonl'), `${JSON.stringify(record)}\n`)
    fs.writeFileSync(path.join(control, 'last-stdin.json'), stdin)
    fs.writeFileSync(path.join(control, 'last-stdout.txt'), out)
  } catch {
    // the record is the spike's; the status line must print whatever happens
  }
  process.stdout.write(out)
})
