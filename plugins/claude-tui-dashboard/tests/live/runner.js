'use strict'
// What spike.live.js and bar.live.js share: the result lines, the scenario
// runner (one stand-in model server and one session per scenario), and the
// few things every scenario does with a session.
//
// One line is printed per step:
//   PASS     the step was done in this run and its check held
//   FAIL     the check did not hold; the screen, the end of the debug log and
//            the request log are written to artefacts/ (exit code 1)
//   FINDING  something the product or the mod does that its author has to
//            know; never a failure
//   NOT RUN  the step could not be made on this machine, with the reason
//   INFO     a fact about the run

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const modelServer = require('./model-server.js')
const { startSession, findClaude, buildEnv, makeRunRoot, tidyRunBase, DUMMY_API_KEY, ARTEFACTS_DIR, sleep } = require('./session.js')

const { REPLY_MARK } = modelServer

const results = []
const open = new Set()
// Called with (ctx, t) at the end of every scenario, before the session
// stops: where a test file gathers what it reports across scenarios.
const afterEach = []

function report(kind, id, text) {
  results.push({ kind, id, text })
  process.stdout.write(`${kind.padEnd(8)}${String(id).padEnd(5)}${text}\n`)
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const firstLine = text => String(text).split('\n')[0]

async function closeAll() {
  for (const thing of [...open]) {
    open.delete(thing)
    try {
      if (typeof thing.stop === 'function') await thing.stop()
      else await thing.close()
    } catch {
      // closing is best effort; the child is killed by stop() in any case
    }
  }
}

/**
 * Runs one scenario: a server, a session, and the steps `body` asks for. A
 * failed step ends the scenario (its later steps would only fail for the same
 * reason) and the next scenario starts clean.
 *
 * @param {string} id      the letter its result lines begin with
 * @param {string} title
 * @param {object} options the session's options (see Session.start), plus
 *   `server`: options for the stand-in model server
 * @param {(ctx: { server: object, session: object }, t: object) => Promise<void>} body
 */
async function scenario(id, title, options, body) {
  process.stdout.write(`\n--- ${id}: ${title}\n`)
  let server
  let session
  let current = { id, text: 'starting the server and the session' }
  const t = {
    async step(n, text, check) {
      current = { id: `${id}${n}`, text }
      const detail = await check()
      report('PASS', current.id, detail ? `${text} [${detail}]` : text)
    },
    finding: (n, text) => report('FINDING', `${id}${n}`, text),
    info: (n, text) => report('INFO', `${id}${n}`, text),
    notRun: (n, text) => report('NOT RUN', `${id}${n}`, text),
  }
  const { server: serverOptions, ...sessionOptions } = options
  try {
    server = await modelServer.start({ expectedApiKey: DUMMY_API_KEY, ...(serverOptions || {}) })
    open.add(server)
    session = await startSession({ baseUrl: server.url, ...sessionOptions })
    open.add(session)
    await body({ server, session }, t)
  } catch (error) {
    report('FAIL', current.id, `${current.text}: ${firstLine(error.message)}`)
    if (session) {
      const dir = await session.dump(`${current.id}`, {
        error: String(error.stack || error),
        requests: server ? server.requests : [],
      })
      report('INFO', current.id, `screen, debug log tail and request log written to ${dir}`)
    }
    report('INFO', id, 'this scenario stopped at the failed step; its later steps did not run')
  } finally {
    if (session) {
      for (const collect of afterEach) {
        try {
          await collect({ server, session }, t)
        } catch {
          // gathering is best effort
        }
      }
      open.delete(session)
      const stopped = await session.stop()
      if (!stopped.clean) report('INFO', id, 'the session did not leave on /exit and was killed')
    }
    if (server) {
      open.delete(server)
      await server.close()
    }
  }
}

/** Sends a prompt, waits for the stand-in reply on screen; returns the server's record of the request. */
async function turn({ server, session }, text) {
  await session.waitForPrompt()
  const from = server.requests.length
  await session.submit(text)
  const request = await server.waitFor(r => r.isMainLoop, 20000, from)
  await session.waitFor(`${REPLY_MARK}${request.mainTurn} `, 20000)
  await session.waitForPrompt()
  return request
}

/** The requests that carried anything but the harness's dummy key. */
function unexpectedAuth(server) {
  return server
    .messages()
    .filter(r => r.auth.header !== 'x-api-key' || r.auth.apiKeyIsExpected !== true)
    .map(r => `#${r.n} ${r.auth.header}`)
}

function claudeVersion(program) {
  // `claude --version` with the same scrubbed environment and a throwaway
  // configuration folder, so that nothing of the real one is read.
  const root = makeRunRoot('ctd-live-version-')
  try {
    for (const dir of ['home', 'config', 'tmp']) fs.mkdirSync(path.join(root, dir))
    const { env } = buildEnv({
      home: path.join(root, 'home'),
      configDir: path.join(root, 'config'),
      tmpDir: path.join(root, 'tmp'),
      baseUrl: 'http://127.0.0.1:9',
    })
    const isScript = process.platform === 'win32' && /\.(cmd|bat)$/i.test(program)
    const run = spawnSync(program, ['--version'], { env, cwd: root, encoding: 'utf8', timeout: 30000, shell: isScript })
    return (run.stdout || run.stderr || '').trim() || `(no answer, exit ${run.status})`
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    tidyRunBase(root)
  }
}

function finish() {
  const count = kind => results.filter(result => result.kind === kind).length
  const failed = count('FAIL')
  const notRun = count('NOT RUN')
  process.stdout.write(
    `\n${count('PASS')} passed, ${failed} failed, ${count('FINDING')} findings${notRun > 0 ? `, ${notRun} not run` : ''}\n`,
  )
  try {
    fs.mkdirSync(ARTEFACTS_DIR, { recursive: true })
    fs.writeFileSync(path.join(ARTEFACTS_DIR, 'last-run.json'), `${JSON.stringify({ at: new Date().toISOString(), results }, null, 2)}\n`)
  } catch {
    // the record is a convenience; the printed lines are the result
  }
  process.exit(failed === 0 ? 0 : 1)
}

/**
 * Runs the scenarios named on the command line (all of them when none is
 * named), then prints the totals and exits: 0 when nothing failed.
 * @param {Record<string, () => Promise<void>>} scenarios by name, in order
 * @param {{ limitMs?: number, atEnd?: () => Promise<void> | void }} [options]
 */
function main(scenarios, options = {}) {
  const limitMs = options.limitMs || 8 * 60 * 1000

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
      report('FAIL', '', `stopped by ${signal}`)
      await closeAll()
      finish()
    })
  }

  const run = async () => {
    const wanted = process.argv.slice(2).map(name => name.toUpperCase())
    const names = wanted.length > 0 ? wanted : Object.keys(scenarios)
    for (const name of names) assert(scenarios[name], `no scenario "${name}" (there are: ${Object.keys(scenarios).join(' ')})`)

    const program = findClaude()
    report('INFO', '', `claude: ${program} (${claudeVersion(program)}); node ${process.version} on ${process.platform} ${os.release()}`)

    const limit = setTimeout(async () => {
      report('FAIL', '', `the run passed its limit of ${limitMs / 1000} s and was stopped`)
      await closeAll()
      finish()
    }, limitMs)

    for (const name of names) await scenarios[name]()
    if (options.atEnd) await options.atEnd()

    clearTimeout(limit)
    await closeAll()
    finish()
  }

  run().catch(async error => {
    report('FAIL', '', `the harness itself failed: ${error.stack || error}`)
    await closeAll()
    finish()
  })
}

module.exports = { main, scenario, turn, report, assert, unexpectedAuth, afterEach, results, sleep, REPLY_MARK }
