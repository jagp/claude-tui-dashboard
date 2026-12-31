#!/usr/bin/env node
/* THROWAWAY SPIKE: one terminal run of the hand-off band probe and the status
   line probe together, to show both work before they are tried on another
   surface. Uses the live harness of the plugin (tests/live). */
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const LIVE = path.join(__dirname, '..', '..', '..', 'plugins', 'claude-tui-dashboard', 'tests', 'live')
const { startSession, sleep } = require(path.join(LIVE, 'session.js'))
const modelServer = require(path.join(LIVE, 'model-server.js'))

async function main() {
  const server = await modelServer.start({})
  const log = path.join(os.tmpdir(), `ctd-probe-check-${process.pid}.log`)
  const session = await startSession({
    baseUrl: server.url,
    pluginDir: path.join(__dirname, 'band-probe'),
    cols: 150,
    rows: 40,
    settings: { statusLine: { type: 'command', command: `node "${path.join(__dirname, 'statusline-probe.js')}"` } },
    env: () => ({ CTD_PROBE_LOG: log }),
  })
  const out = []
  try {
    await session.waitForPrompt(30000)
    await session.waitFor('BAND PROBE drawn for terminal', 15000)
    out.push('PASS band probe drawn: ' + session.screen().find(line => line.includes('BAND PROBE')).trim())
    await session.waitFor(/PROBE #\d+/, 15000)
    out.push('PASS status line probe drawn: ' + session.screen().find(line => /PROBE #\d+/.test(line)).trim())
    await sleep(2500)
    const status = session.screen().find(line => line.includes('status probe'))
    out.push(status ? 'PASS pinned status text drawn: ' + status.trim() : 'FINDING pinned status text ($.ui.status) is not on the screen')
    await session.clickOn('press me')
    await session.waitFor('pressed from terminal', 8000)
    out.push('PASS press: ' + session.screen().find(line => line.includes('pressed from')).trim())
    const rows = session.screen().map((line, i) => [i + 1, line]).filter(([, line]) => /BAND PROBE|PROBE #|status probe|card:/.test(line)).map(([n, line]) => `${n}: ${line.trim().slice(0, 100)}`)
    out.push('INFO rows: ' + rows.join(' || '))
    const debug = session.debugText().split(/\r?\n/).filter(line => /handoff-probe: StatusLine site/.test(line))
    out.push(`INFO StatusLine site raised ${debug.length} times; first: ${(debug[0] || '').replace(/^.*handoff-probe: /, '')}`)
    const records = fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    out.push(`INFO status line command ran ${records.length} times; chain "${records[0].ancestors.map(one => one.name).join(" < ")}"; input keys ${records[0].input_keys.length}; CLAUDE_CODE_ENTRYPOINT=${records[0].env.CLAUDE_CODE_ENTRYPOINT || '(unset)'}`)
  } catch (error) {
    out.push('FAIL ' + error.message.split('\n')[0])
    out.push(session.screen().filter(line => line.trim()).slice(-14).join('\n'))
  } finally {
    await session.stop()
    await server.close()
    for (const suffix of ['', '.count', '.parents.json']) fs.rmSync(log + suffix, { force: true })
  }
  console.log(out.join('\n'))
  process.exit(out.some(line => line.startsWith('FAIL')) ? 1 : 0)
}
main()
