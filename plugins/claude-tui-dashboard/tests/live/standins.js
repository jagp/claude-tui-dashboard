'use strict'
// Stand-in programs for the ones a mod's press would start on the person's
// desktop (a file manager opener, a dialog tool, a terminal, a clipboard
// tool). A test installs them in the run's bin folder, which is the first
// folder of the child's PATH, so the real ones are never reached; each
// stand-in only writes down how it was started and exits.
//
// PLATFORM-SPECIFIC: a stand-in is a Node script made executable with a "#!"
// line, which Linux and macOS run. Windows has no such thing, and the Windows
// handler (PowerShell) does not look its helpers up on PATH: there the effect
// of a press is checked another way (see bar.live.js, openEffect).

const fs = require('node:fs')
const path = require('node:path')

const CALLS = 'calls.jsonl'

// The stand-in itself. It learns its name from the file it was started as.
const BODY = `
const fs = require('fs')
const path = require('path')
const dir = path.dirname(process.argv[1])
const name = path.basename(process.argv[1])
let code = 0
try { code = Number(fs.readFileSync(path.join(dir, name + '.exit'), 'utf8').trim()) || 0 } catch {}
let stdin = ''
const done = () => {
  let ran
  // A stand-in terminal runs the command it was given, as a terminal would,
  // without a window: what that command starts is then seen too.
  if (fs.existsSync(path.join(dir, name + '.runs')) && process.argv.length > 2) {
    const child = require('child_process').spawnSync(process.argv[2], process.argv.slice(3), { stdio: 'ignore', timeout: 20000 })
    ran = child.error ? String(child.error.message) : child.status
  }
  fs.appendFileSync(path.join(dir, ${JSON.stringify(CALLS)}),
    JSON.stringify({ at: Date.now(), name, argv: process.argv.slice(2), cwd: process.cwd(), stdin, exit: code, ran }) + '\\n')
  process.exit(code)
}
// Clipboard tools are handed their text on stdin; nothing else is, and a
// stand-in must never wait on input that does not end.
if (fs.existsSync(path.join(dir, name + '.stdin'))) {
  setTimeout(done, 1500)
  process.stdin.on('data', chunk => { stdin += chunk }).on('end', done).on('error', done)
} else {
  done()
}
`

/**
 * Installs stand-ins in `binDir`.
 * @param {string} binDir
 * @param {Record<string, { exit?: number, readsStdin?: boolean, runs?: boolean }>} programs name -> behaviour:
 *   exit: the code it answers; readsStdin: it is handed text on stdin (a clipboard tool);
 *   runs: it runs its arguments as a command and waits for it (a terminal)
 */
function install(binDir, programs) {
  fs.mkdirSync(binDir, { recursive: true })
  for (const [name, behaviour] of Object.entries(programs)) {
    const file = path.join(binDir, name)
    fs.writeFileSync(file, `#!${process.execPath}\n${BODY}`)
    fs.chmodSync(file, 0o755)
    if (behaviour.exit) fs.writeFileSync(path.join(binDir, `${name}.exit`), String(behaviour.exit))
    if (behaviour.readsStdin) fs.writeFileSync(path.join(binDir, `${name}.stdin`), '')
    if (behaviour.runs) fs.writeFileSync(path.join(binDir, `${name}.runs`), '')
  }
}

/** Every start of a stand-in so far, oldest first. */
function calls(binDir) {
  let text = ''
  try {
    text = fs.readFileSync(path.join(binDir, CALLS), 'utf8')
  } catch {
    return []
  }
  return text
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line))
}

/** The first folder on `pathValue` that holds a program of that name, or null. */
function onPath(name, pathValue = process.env.PATH || '') {
  for (const dir of String(pathValue).split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    const file = path.join(dir, name)
    try {
      if (fs.statSync(file).isFile()) {
        fs.accessSync(file, fs.constants.X_OK)
        return file
      }
    } catch {
      // not here
    }
  }
  return null
}

module.exports = { install, calls, onPath }
