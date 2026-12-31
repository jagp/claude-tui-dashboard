#!/usr/bin/env node
'use strict'
// THROWAWAY SPIKE. Test cards in a REAL interactive Claude Code session,
// read by machine: what can be drawn and activated in the status line (under
// the prompt) and in a mod's band (above it), on the fullscreen and the
// classic screen.
//
//   node spikes/surface-chart/live/run.js            everything (about 10 minutes)
//   node spikes/surface-chart/live/run.js A          the status line (A1 to A5)
//   node spikes/surface-chart/live/run.js B C        the band, then both at once
//   node spikes/surface-chart/live/run.js A3 B4      single measurements
//   ... --screens=fullscreen        only one screen (fullscreen, classic)
//   ... --terms=plain,wt            which terminal the session is told it is in
//                                   (plain, wt, vscode; see lib/lines.js)
//
// One line per measurement: PASS, FINDING, UNMEASURED or INFO; FAIL only when
// the harness itself failed, and only then is the exit code non-zero. The
// lines and one JSON record per measurement go to the results folder
// (live-terminal.last-run.txt / .json after every run; live-terminal.txt /
// .json only when everything was run). See README.md.

const lines = require('./lib/lines.js')
const statusline = require('./lib/measure-statusline.js')
const band = require('./lib/measure-band.js')
const both = require('./lib/measure-both.js')

const LIMIT_MS = 45 * 60 * 1000
const MEASURES = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'C']

function parse(argv) {
  const options = { screens: Object.keys(lines.SCREENS), terms: Object.keys(lines.TERMS).filter(term => !lines.TERMS[term].only), names: [] }
  for (const arg of argv) {
    const flag = /^--(screens|terms)=(.+)$/.exec(arg)
    if (flag) {
      options[flag[1]] = flag[2].split(',').filter(Boolean)
      continue
    }
    options.names.push(arg.toUpperCase())
  }
  for (const screen of options.screens) if (!lines.SCREENS[screen]) throw new Error(`no screen "${screen}" (there are: ${Object.keys(lines.SCREENS).join(', ')})`)
  for (const term of options.terms) if (!lines.TERMS[term]) throw new Error(`no terminal "${term}" (there are: ${Object.keys(lines.TERMS).join(', ')})`)
  for (const name of options.names) {
    if (!MEASURES.some(measure => measure === name || measure.startsWith(name))) throw new Error(`no measurement "${name}" (there are: A B C, or ${MEASURES.join(' ')})`)
  }
  return options
}

async function main() {
  const options = parse(process.argv.slice(2))
  const want = measure => options.names.length === 0 || options.names.some(name => measure === name || measure.startsWith(name))
  const isWhole = options.names.length === 0 && options.screens.length === Object.keys(lines.SCREENS).length && options.terms.length === Object.keys(lines.TERMS).filter(term => !lines.TERMS[term].only).length
  const began = Date.now()

  const program = lines.findClaude()
  const version = lines.claudeVersion(program)
  lines.line('INFO', '', `claude: ${program} (${version}); ${lines.platform()}`)
  lines.line('INFO', '', `screens: ${options.screens.join(', ')}; terminal named to the session: ${options.terms.join(', ')}; measurements: ${MEASURES.filter(want).join(' ')}`)
  lines.line('INFO', '', 'every line below is what Claude Code SENT, as laid out by a headless terminal model (@xterm/headless). None of it is what a person sees in Windows Terminal, iTerm or VS Code.')

  const finish = async code => {
    await lines.closeAll()
    const meta = { at: new Date().toISOString(), claude: version, platform: lines.platform(), screens: options.screens, terms: Object.fromEntries(options.terms.map(term => [term, lines.TERMS[term].label])), measurements: MEASURES.filter(want), tookSeconds: Math.round((Date.now() - began) / 1000), shows: lines.SHOWS_SENT }
    const totals = lines.writeOut(isWhole ? ['live-terminal.last-run', 'live-terminal'] : ['live-terminal.last-run'], meta)
    process.stdout.write(`\n${totals} (${meta.tookSeconds} s); written to ${lines.RESULTS}/${isWhole ? 'live-terminal' : 'live-terminal.last-run'}.{txt,json}\n`)
    process.exit(code !== undefined ? code : lines.count('FAIL') === 0 ? 0 : 1)
  }

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
      lines.line('FAIL', '', `stopped by ${signal}`)
      await finish(1)
    })
  }
  const limit = setTimeout(async () => {
    lines.line('FAIL', '', `the run passed its limit of ${LIMIT_MS / 60000} minutes and was stopped`)
    await finish(1)
  }, LIMIT_MS)

  try {
    await statusline.run(want, options)
    await band.run(want, options)
    await both.run(want, options)
  } catch (error) {
    lines.line('FAIL', '', `the harness itself failed: ${error.stack || error}`)
  }
  clearTimeout(limit)
  await finish()
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exit(1)
})
