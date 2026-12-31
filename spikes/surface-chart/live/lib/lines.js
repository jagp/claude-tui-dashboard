'use strict'
// THROWAWAY SPIKE. The spike's own small runner: the result lines, the JSON
// records, and one stand-in model server plus one real session per case.
//
// It follows the live harness's line format (kind, id, text) but is its own
// file, because this spike is a set of MEASUREMENTS, not of assertions:
//
//   PASS        the thing was measured and is as an author would expect
//   FINDING     the thing was measured and its author has to know it;
//               never a failure
//   UNMEASURED  the measurement could not be made, with the reason;
//               never a failure
//   INFO        a fact about the run
//   FAIL        the HARNESS failed (a session did not start, a step threw):
//               the only kind that makes the exit code non-zero
//
// Nothing is written into the harness's folders: results go to the results
// folder (RESULTS in probe-session.js), failure dumps to its
// live-terminal.failures/.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { startProbeSession, HARNESS, RESULTS, sleep } = require('./probe-session.js')

const modelServer = require(path.join(HARNESS, 'model-server.js'))
const standins = require(path.join(HARNESS, 'standins.js'))
const { findClaude, buildEnv, makeRunRoot, tidyRunBase, DUMMY_API_KEY } = require(path.join(HARNESS, 'session.js'))

const { REPLY_MARK } = modelServer

// What a headless terminal model can show, said once per record.
const SHOWS_SENT = 'what Claude Code SENDS: the bytes, and where a standards-following terminal model puts them. Not what a person sees.'

// How the session is told which terminal it is in. Claude Code changes what
// it sends by this (which link addresses it lets through, how a mod's Link is
// drawn, how many colours it uses), so it is an axis of the chart.
const TERMS = {
  plain: { env: {}, label: 'no terminal named (TERM=xterm-256color only)' },
  wt: { env: { WT_SESSION: '00000000-0000-4000-8000-000000000001' }, label: 'named as Windows Terminal (WT_SESSION set)' },
  vscode: { env: { TERM_PROGRAM: 'vscode', TERM_PROGRAM_VERSION: '1.96.0' }, label: 'named as the VS Code terminal (TERM_PROGRAM=vscode)' },
  // The rest are run by A3 alone, for one question: who gets a link address that is not a web address?
  hyperlinks: { env: { FORCE_HYPERLINK: '1' }, label: 'no terminal named, FORCE_HYPERLINK=1 set', only: 'A3' },
  iterm: { env: { TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.5.0' }, label: 'named as iTerm (TERM_PROGRAM=iTerm.app)', only: 'A3' },
  vte: { env: { VTE_VERSION: '7600' }, label: 'named as a VTE terminal such as GNOME Terminal (VTE_VERSION set)', only: 'A3' },
  kitty: { env: { TERM: 'xterm-kitty' }, label: 'named as kitty (TERM=xterm-kitty)', only: 'A3' },
  tmux: { env: { TMUX: '/tmp/tmux-0/default,1,0', TERM_PROGRAM: 'tmux' }, label: 'named as tmux (TMUX and TERM_PROGRAM=tmux set)', only: 'A3' },
  apple: { env: { TERM_PROGRAM: 'Apple_Terminal' }, label: 'named as the macOS Terminal (TERM_PROGRAM=Apple_Terminal)', only: 'A3' },
}

const SCREENS = {
  fullscreen: { letter: 'F', fullscreen: true },
  classic: { letter: 'C', fullscreen: false },
}

const lines = []
const records = []
const open = new Set()

function line(kind, id, text) {
  const printed = `${kind.padEnd(11)}${String(id).padEnd(22)}${text}`
  lines.push(printed)
  process.stdout.write(`${printed}\n`)
}

function heading(text) {
  const printed = `\n--- ${text}`
  lines.push(printed)
  process.stdout.write(`${printed}\n`)
}

/**
 * One measurement's result: a line on the screen and a record in the JSON.
 * @param {object} where  { container, screen, term } of the case
 * @param {'PASS'|'FINDING'|'UNMEASURED'|'INFO'} result
 * @param {string} id
 * @param {string} aspect   the chart row(s) it speaks to: "g02", "f01", "g01-g09", or "extra:<name>"
 * @param {string} text     the line
 * @param {{ numbers?: object, evidence?: any, shows?: string }} [more]
 */
function result(where, kind, id, aspect, text, more = {}) {
  line(kind, id, text)
  records.push({
    id,
    aspect,
    container: where.container,
    screen: where.screen,
    term: where.term,
    result: kind,
    text,
    numbers: more.numbers === undefined ? {} : more.numbers,
    evidence: more.evidence === undefined ? null : more.evidence,
    shows: more.shows || SHOWS_SENT,
  })
}

const firstLine = text => String(text).split('\n')[0]

/**
 * Runs one case: a stand-in model server, a real session, and `body`. A
 * throw is a harness failure: it is reported as FAIL, the screen is dumped,
 * and the next case starts clean.
 *
 * @param {{ id: string, title: string, container: string, screen: 'fullscreen'|'classic', term: string }} about
 * @param {object} options  Session.start options (see the harness), without baseUrl, fullscreen
 * @param {(ctx: { server, session, where, id }) => Promise<void>} body
 */
async function withSession(about, options, body) {
  heading(`${about.id}: ${about.title} [${about.container}, ${about.screen} screen, ${TERMS[about.term].label}]`)
  const where = { container: about.container, screen: about.screen, term: about.term }
  let server
  let session
  try {
    server = await modelServer.start({ expectedApiKey: DUMMY_API_KEY })
    open.add(server)
    const given = options.env
    session = await startProbeSession({
      ...options,
      baseUrl: server.url,
      fullscreen: SCREENS[about.screen].fullscreen,
      env: dirs => ({ ...TERMS[about.term].env, ...(typeof given === 'function' ? given(dirs) : given || {}) }),
    })
    open.add(session)
    await body({ server, session, where, id: about.id })
  } catch (error) {
    line('FAIL', about.id, `the harness failed in this case: ${firstLine(error.message).slice(0, 400)}`)
    records.push({ id: about.id, aspect: 'harness', ...where, result: 'FAIL', text: firstLine(error.message), numbers: {}, evidence: String(error.stack || error).slice(0, 4000), shows: SHOWS_SENT })
    if (session) {
      const dir = await session.dump(about.id, { error: String(error.stack || error) }).catch(() => null)
      if (dir) line('INFO', about.id, `screen, scrollback, debug log tail and byte stream tail written to ${dir}`)
    }
  } finally {
    if (session) {
      open.delete(session)
      const stopped = await session.stop().catch(() => ({ clean: false }))
      if (!stopped.clean) line('INFO', about.id, 'the session did not leave on /exit and was killed')
    }
    if (server) {
      open.delete(server)
      await server.close().catch(() => {})
    }
  }
}

async function closeAll() {
  for (const thing of [...open]) {
    open.delete(thing)
    try {
      if (typeof thing.stop === 'function') await thing.stop()
      else await thing.close()
    } catch {
      // best effort: stop() kills the child in any case
    }
  }
}

/** Sends a prompt and waits for the stand-in's reply on screen. */
async function turn({ server, session }, text) {
  await session.waitForPrompt()
  const from = server.requests.length
  await session.submit(text)
  const request = await server.waitFor(r => r.isMainLoop, 20000, from)
  await session.waitFor(`${REPLY_MARK}${request.mainTurn} `, 20000)
  await session.waitForPrompt()
  return request
}

function claudeVersion(program) {
  const root = makeRunRoot('ctd-live-version-')
  try {
    for (const dir of ['home', 'config', 'tmp']) fs.mkdirSync(path.join(root, dir))
    const { env } = buildEnv({ home: path.join(root, 'home'), configDir: path.join(root, 'config'), tmpDir: path.join(root, 'tmp'), baseUrl: 'http://127.0.0.1:9' })
    const run = spawnSync(program, ['--version'], { env, cwd: root, encoding: 'utf8', timeout: 30000 })
    return (run.stdout || run.stderr || '').trim() || `(no answer, exit ${run.status})`
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    tidyRunBase(root)
  }
}

const count = kind => lines.filter(printed => printed.startsWith(`${kind} `)).length

/** Writes the lines and the records; returns the totals line. */
function writeOut(names, meta) {
  const totals = `${count('PASS')} passed, ${count('FINDING')} findings, ${count('UNMEASURED')} unmeasured, ${count('FAIL')} harness failures`
  fs.mkdirSync(RESULTS, { recursive: true })
  for (const name of names) {
    fs.writeFileSync(path.join(RESULTS, `${name}.txt`), `${lines.join('\n')}\n\n${totals}\n`)
    fs.writeFileSync(path.join(RESULTS, `${name}.json`), `${JSON.stringify({ ...meta, totals: { pass: count('PASS'), finding: count('FINDING'), unmeasured: count('UNMEASURED'), fail: count('FAIL') }, records }, null, 2)}\n`)
  }
  return totals
}

module.exports = {
  TERMS,
  SCREENS,
  SHOWS_SENT,
  RESULTS,
  REPLY_MARK,
  DUMMY_API_KEY,
  standins,
  line,
  heading,
  result,
  withSession,
  closeAll,
  turn,
  claudeVersion,
  findClaude,
  writeOut,
  count,
  sleep,
  platform: () => `node ${process.version} on ${process.platform} ${os.release()}`,
}
