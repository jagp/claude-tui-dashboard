'use strict'
// Driver for ONE real interactive Claude Code session inside a pseudo-terminal.
//
//   node-pty          gives the child a real terminal (ConPTY on Windows).
//   @xterm/headless   turns the child's byte stream into a screen a test can
//                     read and search, and answers the terminal queries the
//                     child sends at startup the way a real terminal would.
//   @xterm/addon-unicode11  gives that screen today's cell widths (emoji: 2).
//
// Every session gets a fresh temporary home, configuration folder and project
// folder, and an environment built from scratch: the process that runs the
// tests may itself be a Claude Code session, and none of its CLAUDE_* or
// ANTHROPIC_* variables may reach the child.
//
// Node only. Coordinates are 1-based (column 1, row 1 is the top left cell),
// as terminal mouse reports are.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const pty = require('node-pty')
const { Terminal } = require('@xterm/headless')
const { Unicode11Addon } = require('@xterm/addon-unicode11')

const IS_WINDOWS = process.platform === 'win32'
const ARTEFACTS_DIR = path.join(__dirname, 'artefacts')
// A key in the API's format that belongs to no account. The stand-in server
// accepts anything; the real API would refuse it.
const DUMMY_API_KEY = 'live-test-stand-in-key-of-no-account-0000000000'

// Two clicks on one cell closer together than this are kept apart (see click()).
const MULTI_CLICK_MS = 700

// How long to wait after a lone Esc before the next key (see key()).
const ESC_PAUSE_MS = 300

const KEYS = {
  enter: '\r',
  return: '\r',
  esc: '\x1b',
  escape: '\x1b',
  tab: '\t',
  'shift+tab': '\x1b[Z',
  backspace: '\x7f',
  delete: '\x1b[3~',
  space: ' ',
  up: '\x1b[A',
  down: '\x1b[B',
  right: '\x1b[C',
  left: '\x1b[D',
  home: '\x1b[H',
  end: '\x1b[F',
  pageup: '\x1b[5~',
  pagedown: '\x1b[6~',
}

/**
 * Finds the `claude` program on PATH.
 *
 * PLATFORM-SPECIFIC (as are spawnTarget, projectSpellings and the Windows
 * branch of buildEnv; nothing else is). On Windows the program is `claude.exe`
 * (native installer) or `claude.cmd` (npm shim), looked for in each PATH
 * folder; elsewhere it is an executable file named `claude`.
 * `CLAUDE_BIN` names it outright (a variable of this harness, never passed on).
 */
function findClaude(env = process.env) {
  if (env.CLAUDE_BIN) return env.CLAUDE_BIN
  const pathValue = env.PATH || env.Path || env.path || ''
  const dirs = pathValue.split(path.delimiter).filter(Boolean)
  const names = IS_WINDOWS ? ['claude.exe', 'claude.cmd', 'claude.bat'] : ['claude']
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name)
      try {
        fs.accessSync(candidate, IS_WINDOWS ? fs.constants.F_OK : fs.constants.X_OK)
        if (fs.statSync(candidate).isFile()) return candidate
      } catch {
        // not here; keep looking
      }
    }
  }
  throw new Error(`claude was not found on PATH (looked for ${names.join(', ')}); set CLAUDE_BIN to its full path`)
}

/**
 * What to hand node-pty for a resolved program.
 * PLATFORM-SPECIFIC: a .cmd or .bat file is not a program ConPTY can start by
 * itself, so it goes through the command interpreter.
 */
function spawnTarget(program, args) {
  if (IS_WINDOWS && /\.(cmd|bat)$/i.test(program)) {
    const comspec = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe'
    return { file: comspec, args: ['/d', '/s', '/c', program, ...args] }
  }
  return { file: program, args }
}

/** Whether `dir` is `parent` or lies inside it (case as the system compares paths). */
function isInside(dir, parent) {
  const rel = path.relative(parent, dir)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * The folder run folders are made in. A session reads CLAUDE.md, rules and
 * skills from every folder ABOVE its project, so a run folder inside the
 * person's home would bring their own ~/.claude into the test (seen on
 * Windows, where %TEMP% is inside the profile: the session stopped at "Allow
 * external CLAUDE.md file imports?" and had loaded their skills). So: the
 * system temp folder when it is outside the home, else the first of these
 * that exists: %PUBLIC%, %ProgramData% (Windows), /var/tmp. CTD_LIVE_TMP
 * names another one.
 */
function runBase() {
  const home = fs.realpathSync(os.homedir())
  const usable = dir => {
    try {
      return Boolean(dir) && fs.statSync(dir).isDirectory() && !isInside(fs.realpathSync(dir), home)
    } catch {
      return false
    }
  }
  const given = process.env.CTD_LIVE_TMP
  if (given) {
    if (!usable(given)) throw new Error(`CTD_LIVE_TMP (${given}) must be an existing folder outside your home folder`)
    return fs.realpathSync(given)
  }
  const tmp = fs.realpathSync(os.tmpdir())
  if (!isInside(tmp, home)) return tmp
  const others = process.platform === 'win32' ? [process.env.PUBLIC, process.env.ProgramData] : ['/var/tmp']
  for (const candidate of others) {
    if (!usable(candidate)) continue
    const base = path.join(fs.realpathSync(candidate), 'ctd-live')
    fs.mkdirSync(base, { recursive: true })
    return base
  }
  throw new Error('the temp folder is inside your home folder and no other was found: set CTD_LIVE_TMP to a folder outside it')
}

/** Makes one run folder in runBase() and returns its real path. */
function makeRunRoot(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(runBase(), prefix)))
}

/** Removes the shared base folder runBase() made, when nothing is left in it. */
function tidyRunBase(root) {
  const base = path.dirname(root)
  if (path.basename(base) !== 'ctd-live') return
  try {
    fs.rmdirSync(base)
  } catch {
    // Another run is using it, or it is not empty: leave it.
  }
}

/** The folders of the parent's PATH a child may have: all but those inside the real ~/.claude. */
function parentPathEntries() {
  const realClaudeDir = path.join(os.homedir(), '.claude') + path.sep
  return String(process.env.PATH || '')
    .split(path.delimiter)
    .filter(dir => dir !== '' && !(path.resolve(dir) + path.sep).startsWith(realClaudeDir))
}

/**
 * The child's whole environment, built from nothing. Returns the variables
 * and, for the README and the run record, why each is there.
 */
function buildEnv({ home, configDir, tmpDir, baseUrl, fullscreen, extra, binDir }) {
  const env = {}
  const why = {}
  const set = (name, value, reason) => {
    env[name] = value
    why[name] = reason
  }
  const copy = (name, reason) => {
    if (process.env[name] !== undefined) set(name, process.env[name], reason)
  }

  // The parent's PATH, less any folder inside the real ~/.claude (a Claude
  // Code session that runs the tests puts wrapper programs of its own there),
  // behind the run's own bin folder, where a test may put stand-in programs.
  set(
    'PATH',
    [binDir, ...parentPathEntries()].filter(Boolean).join(path.delimiter),
    'to find git, a shell and node: the parent\'s PATH without folders inside the real ~/.claude, behind the run\'s own bin folder',
  )
  if (IS_WINDOWS) {
    // Windows programs do not start without these.
    for (const name of [
      'PATHEXT', 'SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'OS',
      'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'ProgramData',
      'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles',
    ]) {
      copy(name, 'Windows needs it to start a program')
    }
    set('USERPROFILE', home, 'temporary home (Windows spelling)')
    set('HOMEDRIVE', path.parse(home).root.replace(/[\\/]$/, ''), 'temporary home (Windows spelling)')
    set('HOMEPATH', home.slice(path.parse(home).root.length - 1), 'temporary home (Windows spelling)')
    set('APPDATA', path.join(home, 'AppData', 'Roaming'), 'keeps per-user program data inside the temporary home')
    set('LOCALAPPDATA', path.join(home, 'AppData', 'Local'), 'keeps per-user program data inside the temporary home')
    set('TEMP', tmpDir, 'temporary files stay inside the run folder')
    set('TMP', tmpDir, 'temporary files stay inside the run folder')
  } else {
    copy('SHELL', 'the shell the Bash tool would use')
    set('TMPDIR', tmpDir, 'temporary files stay inside the run folder')
  }
  set('HOME', home, 'temporary home: the real ~/.claude is never read or written')
  set('TERM', 'xterm-256color', 'the terminal the screen model emulates')
  set('COLORTERM', 'truecolor', 'the screen model takes 24-bit colour')
  set('LANG', 'en_US.UTF-8', 'UTF-8 output, English messages to match on')
  set('LC_ALL', 'en_US.UTF-8', 'UTF-8 output, English messages to match on')
  set('CLAUDE_CONFIG_DIR', configDir, 'temporary configuration folder, pre-seeded by this harness')
  set('ANTHROPIC_BASE_URL', baseUrl, 'every model request goes to the stand-in server')
  set('ANTHROPIC_API_KEY', DUMMY_API_KEY, 'a key of no account: no sign-in, nothing real can be billed')
  // Proxy variables are read in either case on Linux and macOS, so both are
  // set there; Windows names have no case, and one spelling is all there is.
  const setBothCases = (name, value, reason) => {
    set(name, value, reason)
    if (!IS_WINDOWS) set(name.toLowerCase(), value, 'same, lowercase spelling')
  }
  setBothCases('NO_PROXY', '127.0.0.1,localhost', 'requests to the stand-in server never go through a proxy')
  // Everything else is sent to the stand-in as to a proxy, where it is
  // recorded by host and refused. So the child reaches nothing real, whatever
  // credential files the machine holds, and a test can list what it tried.
  setBothCases('HTTPS_PROXY', baseUrl, 'any other host goes to the stand-in, which records and refuses it')
  setBothCases('HTTP_PROXY', baseUrl, 'same, for plain HTTP')
  set('DISABLE_TELEMETRY', '1', 'no usage telemetry')
  set('DISABLE_ERROR_REPORTING', '1', 'no crash reports')
  set('DISABLE_AUTOUPDATER', '1', 'no update check or download')
  set('DISABLE_BUG_COMMAND', '1', 'no feedback upload')
  set('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', '1', 'no other background traffic (release notes, surveys, flags)')
  set('CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL', '1', 'no clone of the official plugin marketplace at first start')
  set('CLAUDE_CODE_DISABLE_TERMINAL_TITLE', '1', 'no title escape sequences in the stream')
  if (fullscreen === true) {
    set('CLAUDE_CODE_NO_FLICKER', '1', 'selects the fullscreen (alternate screen) renderer')
  } else if (fullscreen === false) {
    set('CLAUDE_CODE_NO_FLICKER', '0', 'selects the classic main-screen renderer')
  }
  for (const [name, value] of Object.entries(extra || {})) {
    if (value === undefined) {
      delete env[name]
      delete why[name]
    } else {
      set(name, String(value), 'given by the test')
    }
  }
  return { env, why }
}

/**
 * The spellings one folder may be recorded under in .claude.json `projects`.
 * On Linux and macOS there is one. PLATFORM-SPECIFIC: on Windows the same
 * folder can be spelled with back or forward slashes, and with or without 8.3
 * short names, and which one the child keys its trust record by has not been
 * observed yet, so every spelling is seeded.
 */
function projectSpellings(project) {
  const bases = new Set([project])
  try {
    bases.add(fs.realpathSync.native(project))
  } catch {
    // keep the spelling there is
  }
  if (!IS_WINDOWS) return [...bases]
  const spellings = new Set()
  for (const base of bases) {
    for (const slashed of [base, base.replace(/\\/g, '/'), base.replace(/\//g, '\\')]) {
      spellings.add(slashed)
      spellings.add(slashed.replace(/^[a-z]:/, drive => drive.toUpperCase()))
      spellings.add(slashed.replace(/^[A-Z]:/, drive => drive.toLowerCase()))
    }
  }
  return [...spellings]
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) copyDir(source, target)
    else if (entry.isFile()) fs.copyFileSync(source, target)
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

class Session {
  constructor() {
    this.term = null
    this.pty = null
    this.raw = ''
    this.exit = null
    this.dirs = null
    this.seeded = []
    this.env = null
    this.envWhy = null
    this.command = null
    this.debugLog = null
    this._parsed = Promise.resolve()
    this._exitWaiters = []
    this._lastClick = null
  }

  /**
   * Starts the session and resolves once the child is running (not once the
   * prompt is ready: follow with `waitForPrompt()`).
   *
   * @param {object} options
   * @param {string} options.baseUrl     the stand-in model server's URL (required)
   * @param {string|string[]} [options.pluginDir]  plugin folder(s) for --plugin-dir. Each is
   *   COPIED into the run folder first: the engine writes `.claude-plugin/types/`
   *   into a folder it loads, and the source tree must stay untouched.
   * @param {number} [options.cols=120]
   * @param {number} [options.rows=40]
   * @param {boolean} [options.fullscreen] true: fullscreen renderer; false: classic main
   *   screen; left out: whatever the product picks by itself.
   * @param {string} [options.cwd]       project folder; a fresh one when left out
   * @param {string[]} [options.args]    more command-line arguments
   * @param {object|((dirs: object) => object)} [options.env]  more variables (undefined removes one)
   * @param {object|((dirs: object) => object)} [options.settings]  the seeded user settings.json
   * @param {object} [options.config]    merged into the seeded .claude.json
   * @param {boolean} [options.seed=true] false: seed nothing (to see the first-run dialogs)
   * @param {(copy: string) => void} [options.preparePlugin] called with each plugin COPY before the child starts
   * @param {(dirs: object) => void} [options.prepare] called with the run folders before the child starts:
   *   to put files in the temporary home (`dirs.home`), or stand-in programs in `dirs.bin`, which is
   *   the first folder of the child's PATH
   */
  async start(options) {
    if (!options || !options.baseUrl) throw new Error('Session.start: baseUrl (the stand-in model server) is required')
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(options.baseUrl)) {
      throw new Error(`Session.start: baseUrl must be the stand-in server on 127.0.0.1, got ${options.baseUrl}`)
    }
    const cols = options.cols || 120
    const rows = options.rows || 40

    // realpath: on macOS the temp folder is behind a symlink, and the trust
    // record below is keyed by the path the child itself resolves.
    // Outside the person's home: see runBase().
    const root = makeRunRoot('ctd-live-')
    const dirs = {
      root,
      home: path.join(root, 'home'),
      config: path.join(root, 'config'),
      tmp: path.join(root, 'tmp'),
      project: options.cwd ? fs.realpathSync(options.cwd) : path.join(root, 'project'),
      plugins: path.join(root, 'plugins'),
      // First on the child's PATH, and empty unless the test puts stand-in
      // programs there (an opener, a dialog tool, a terminal).
      bin: path.join(root, 'bin'),
    }
    for (const dir of [dirs.home, dirs.config, dirs.tmp, dirs.project, dirs.plugins, dirs.bin]) {
      fs.mkdirSync(dir, { recursive: true })
    }
    this.dirs = dirs
    this.debugLog = path.join(root, 'debug.log')

    if (options.seed !== false) this._seed(options)

    const pluginDirs = []
    const given = options.pluginDir === undefined ? [] : [].concat(options.pluginDir)
    for (const source of given) {
      const target = path.join(dirs.plugins, path.basename(path.resolve(source)))
      copyDir(path.resolve(source), target)
      // The copy is the test's to prepare (a tap on a program the mod starts,
      // say): the source tree is never touched.
      if (typeof options.preparePlugin === 'function') options.preparePlugin(target)
      pluginDirs.push(target)
    }
    this.pluginDirs = pluginDirs

    if (typeof options.prepare === 'function') options.prepare(dirs)

    const { env, why } = buildEnv({
      binDir: dirs.bin,
      home: dirs.home,
      configDir: dirs.config,
      tmpDir: dirs.tmp,
      baseUrl: options.baseUrl,
      fullscreen: options.fullscreen,
      // A function is given the run folders, for a variable that names one
      // (a PATH that begins with the run's bin folder, say).
      extra: typeof options.env === 'function' ? options.env(dirs) : options.env,
    })
    this.env = env
    this.envWhy = why

    const args = ['--debug-file', this.debugLog]
    for (const dir of pluginDirs) args.push('--plugin-dir', dir)
    args.push(...(options.args || []))
    const target = spawnTarget(findClaude(), args)
    this.command = [target.file, ...target.args]

    this.term = new Terminal({ cols, rows, scrollback: 5000, allowProposedApi: true })
    // Unicode 11 cell widths: an emoji takes two cells, as in Windows Terminal,
    // the VS Code terminal and the engine's own layout. With the screen model's
    // default (Unicode 6) an emoji takes one, and every cell to its right is
    // then one column off, so a click computed from the screen would miss.
    this.term.loadAddon(new Unicode11Addon())
    this.term.unicode.activeVersion = '11'
    this.pty = pty.spawn(target.file, target.args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: dirs.project,
      env,
    })
    this.pty.onData(data => {
      this.raw += data
      this._parsed = new Promise(resolve => this.term.write(data, resolve))
    })
    // The screen model answers the queries a terminal is asked at startup
    // (device attributes, cursor position, mode reports). Without the answers
    // the child waits for them.
    this.term.onData(answer => {
      if (this.exit === null) this.pty.write(answer)
    })
    this.pty.onExit(event => {
      this.exit = event
      for (const resolve of this._exitWaiters.splice(0)) resolve(event)
    })
    return this
  }

  // Writes the files that keep first-run dialogs away from the prompt, and
  // records each with its reason (`this.seeded`, printed by the spike).
  _seed(options) {
    const { config, project } = this.dirs
    const write = (file, value, reason) => {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
      this.seeded.push({ file: path.relative(this.dirs.root, file), value, reason })
    }
    const trusted = {
      hasTrustDialogAccepted: true,
      hasCompletedProjectOnboarding: true,
      projectOnboardingSeenCount: 1,
    }
    const projects = {}
    for (const spelling of projectSpellings(project)) projects[spelling] = { ...trusted }
    const claudeJson = {
      hasCompletedOnboarding: true,
      theme: 'dark',
      customApiKeyResponses: { approved: [DUMMY_API_KEY.slice(-20)], rejected: [] },
      projects,
      ...(options.config || {}),
    }
    write(
      path.join(config, '.claude.json'),
      claudeJson,
      'hasCompletedOnboarding + theme: skips the welcome and theme picker; ' +
        'customApiKeyResponses.approved (last 20 characters of the key): skips "use this API key?"; ' +
        'projects[<cwd>].hasTrustDialogAccepted: skips "do you trust this folder?"',
    )
    // A function is given the run folders, for a setting that names one (a
    // status line command inside the plugin copy, say).
    const given = typeof options.settings === 'function' ? options.settings(this.dirs) : options.settings
    const settings = {
      ...(given || {}),
    }
    write(
      path.join(config, 'settings.json'),
      settings,
      'user settings: empty unless the test gives some (present so that nothing is inherited)',
    )
  }

  /** Resolves once everything the child has written so far is on the screen model. */
  async settled() {
    let seen
    do {
      seen = this._parsed
      await seen
    } while (seen !== this._parsed)
  }

  /** The visible screen: one string per row, trailing blanks cut. */
  screen() {
    const buffer = this.term.buffer.active
    const lines = []
    for (let y = 0; y < this.term.rows; y++) {
      const line = buffer.getLine(buffer.viewportY + y)
      lines.push(line ? line.translateToString(true) : '')
    }
    return lines
  }

  /** Everything, scrollback included (the main screen keeps its history there). */
  scrollback() {
    const buffer = this.term.buffer.active
    const lines = []
    for (let y = 0; y < buffer.length; y++) {
      const line = buffer.getLine(y)
      lines.push(line ? line.translateToString(true) : '')
    }
    return lines
  }

  screenText() {
    return this.screen().join('\n')
  }

  /** What the terminal has been switched to: this is how a test tells the screen modes apart. */
  modes() {
    return {
      altScreen: this.term.buffer.active.type === 'alternate',
      // 'none' | 'x10' | 'vt200' | 'drag' | 'any': whether the child asked for mouse reports.
      mouse: this.term.modes.mouseTrackingMode,
      sgrMouse: this.modeHistory().filter(m => /^\?1006[hl]$/.test(m)).pop() === '?1006h',
      bracketedPaste: this.term.modes.bracketedPasteMode,
      applicationCursorKeys: this.term.modes.applicationCursorKeysMode,
      focusReports: this.term.modes.sendFocusMode,
    }
  }

  /**
   * What the child asked the terminal to put on the clipboard: every OSC 52
   * write in the byte stream, decoded, oldest first.
   * @returns {{ selection: string, text: string, at: number }[]} at: offset in the stream
   */
  clipboardWrites() {
    const writes = []
    for (const match of this.raw.matchAll(/\x1b\]52;([a-z0-9]*);([A-Za-z0-9+/=]*)(?:\x07|\x1b\\)/g)) {
      writes.push({ selection: match[1], text: Buffer.from(match[2], 'base64').toString('utf8'), at: match.index })
    }
    return writes
  }

  /**
   * Watches the screen for `ms` and returns every row text that was not on
   * screen when the watch began, in the order it first appeared: how a test
   * reads something shown only for a few seconds (a toast).
   */
  async watch(ms, everyMs = 60) {
    await this.settled()
    const before = new Set(this.screen().map(line => line.trim()))
    const seen = []
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      await sleep(everyMs)
      await this.settled()
      for (const line of this.screen()) {
        const text = line.trim()
        if (text !== '' && !before.has(text) && !seen.includes(text)) seen.push(text)
      }
    }
    return seen
  }

  /** Every DEC private mode the child set or reset, in order, e.g. "?1049h". */
  modeHistory() {
    const seen = []
    for (const match of this.raw.matchAll(/\x1b\[(\?[0-9;]+)([hl])/g)) {
      for (const number of match[1].slice(1).split(';')) seen.push(`?${number}${match[2]}`)
    }
    return seen
  }

  // One row as text, plus the cell each character starts at and the cell it
  // ends at (a wide character takes two cells).
  _row(y) {
    const buffer = this.term.buffer.active
    const line = buffer.getLine(buffer.viewportY + y)
    let text = ''
    const columns = []
    const lastCells = []
    if (!line) return { text, columns, lastCells }
    for (let x = 0; x < this.term.cols; x++) {
      const cell = line.getCell(x)
      if (!cell || cell.getWidth() === 0) continue
      const chars = cell.getChars() || ' '
      for (let i = 0; i < chars.length; i++) {
        columns.push(x)
        lastCells.push(x + cell.getWidth() - 1)
      }
      text += chars
    }
    return { text, columns, lastCells }
  }

  /**
   * The first match on the visible screen, top to bottom.
   * @param {string|RegExp} what
   * @param {{ row?: number, after?: { col: number, row: number } }} [where]
   *   row: look in that row only. after: skip matches that start at or before
   *   that cell (to step through repeats of one glyph).
   * @returns {{ col: number, row: number, text: string, width: number } | null}
   *   1-based cell of the match's first character; `width` in cells.
   */
  find(what, where = {}) {
    return this._matches(what, where, true)[0] || null
  }

  /** Every match on the visible screen, in reading order. */
  findAll(what, where = {}) {
    return this._matches(what, where, false)
  }

  _matches(what, where, firstOnly) {
    const hits = []
    const firstRow = where.row !== undefined ? where.row - 1 : where.after ? where.after.row - 1 : 0
    const lastRow = where.row !== undefined ? where.row - 1 : this.term.rows - 1
    for (let y = Math.max(0, firstRow); y <= Math.min(lastRow, this.term.rows - 1); y++) {
      const { text, columns, lastCells } = this._row(y)
      const pattern =
        typeof what === 'string'
          ? new RegExp(what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
          : new RegExp(what.source, what.flags.includes('g') ? what.flags : `${what.flags}g`)
      for (const match of text.matchAll(pattern)) {
        if (match[0].length === 0 || match.index >= columns.length) continue
        const startCell = columns[match.index]
        const endIndex = Math.min(match.index + match[0].length, columns.length) - 1
        const endCell = lastCells[endIndex]
        const hit = { col: startCell + 1, row: y + 1, text: match[0], width: endCell - startCell + 1 }
        if (where.after && hit.row === where.after.row && hit.col <= where.after.col) continue
        hits.push(hit)
        if (firstOnly) return hits
      }
    }
    return hits
  }

  /**
   * Runs of cells drawn inverse: where the focus ring is. The engine draws a
   * focused Button inverse, and nothing in the screen's text says so.
   * @param {{ row?: number }} [where]
   * @returns {{ col: number, row: number, text: string }[]}
   */
  highlighted(where = {}) {
    const buffer = this.term.buffer.active
    const runs = []
    for (let y = 0; y < this.term.rows; y++) {
      if (where.row !== undefined && where.row - 1 !== y) continue
      const line = buffer.getLine(buffer.viewportY + y)
      if (!line) continue
      let run = null
      for (let x = 0; x < this.term.cols; x++) {
        const cell = line.getCell(x)
        if (!cell || cell.getWidth() === 0) continue
        if (cell.isInverse() !== 0) {
          if (run === null) {
            run = { col: x + 1, row: y + 1, text: '' }
            runs.push(run)
          }
          run.text += cell.getChars() || ' '
        } else {
          run = null
        }
      }
    }
    return runs
  }

  has(what) {
    return this.find(what) !== null
  }

  /**
   * How one cell is drawn. A focused Button is drawn inverse, which the text
   * of the screen alone does not show.
   * @returns {{ char: string, inverse: boolean, bold: boolean, dim: boolean, underline: boolean, fg: string, bg: string }}
   */
  style(col, row) {
    const buffer = this.term.buffer.active
    const line = buffer.getLine(buffer.viewportY + row - 1)
    const cell = line ? line.getCell(col - 1) : undefined
    if (!cell) return { char: '', inverse: false, bold: false, dim: false, underline: false, fg: 'default', bg: 'default' }
    const colour = (isDefault, isRgb, value) =>
      isDefault ? 'default' : isRgb ? `#${value.toString(16).padStart(6, '0')}` : `palette:${value}`
    return {
      char: cell.getChars(),
      inverse: cell.isInverse() !== 0,
      bold: cell.isBold() !== 0,
      dim: cell.isDim() !== 0,
      underline: cell.isUnderline() !== 0,
      fg: colour(cell.isFgDefault(), cell.isFgRGB(), cell.getFgColor()),
      bg: colour(cell.isBgDefault(), cell.isBgRGB(), cell.getBgColor()),
    }
  }

  /** The style of the first cell of the first match, or null when it is not on screen. */
  styleOf(what) {
    const hit = this.find(what)
    return hit === null ? null : this.style(hit.col, hit.row)
  }

  /**
   * Waits until the text (or pattern) is on the visible screen.
   * Rejects with the screen in the message when it does not come.
   */
  async waitFor(what, timeoutMs = 15000) {
    return this.waitUntil(() => this.find(what), timeoutMs, `"${String(what)}" on screen`)
  }

  /**
   * The prompt box, when it is on screen: a row that starts with the prompt
   * mark, between two rule rows. A dialog takes the box's place, so "the box is
   * there" is how a test knows nothing blocks the prompt.
   * @returns {{ row: number, text: string } | null} text: what is typed in it
   */
  promptBox() {
    const lines = this.screen()
    for (let y = lines.length - 2; y >= 1; y--) {
      const match = /^\s*[❯>]([\s\u00a0].*)?$/.exec(lines[y])
      if (match && /^[─━-]{10,}/.test(lines[y - 1].trim()) && /^[─━-]{10,}/.test(lines[y + 1].trim())) {
        return { row: y + 1, text: (match[1] || '').replace(/\u00a0/g, ' ').trim() }
      }
    }
    return null
  }

  /** Waits until the prompt box is on screen and the screen has stopped changing. */
  async waitForPrompt(timeoutMs = 20000) {
    await this.waitUntil(() => this.promptBox(), timeoutMs, 'the prompt box')
    await this.waitForQuiet(300, 5000)
    return this.promptBox()
  }

  /** Waits until the text is gone from the visible screen. */
  async waitForGone(what, timeoutMs = 15000) {
    return this.waitUntil(() => this.find(what) === null, timeoutMs, `"${String(what)}" gone from screen`)
  }

  async waitUntil(check, timeoutMs = 15000, label = 'condition') {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      await this.settled()
      const value = check()
      if (value) return value
      if (this.exit !== null) {
        throw new Error(`waiting for ${label}: the session exited (code ${this.exit.exitCode})\n${this.screenText()}`)
      }
      if (Date.now() >= deadline) {
        throw new Error(`waiting for ${label}: not within ${timeoutMs} ms. Screen:\n${this.screenText()}`)
      }
      await sleep(40)
    }
  }

  /** Waits until the screen has not changed for `quietMs`. */
  async waitForQuiet(quietMs = 400, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs
    let last = ''
    let since = Date.now()
    for (;;) {
      await this.settled()
      const now = this.screenText()
      if (now !== last) {
        last = now
        since = Date.now()
      } else if (Date.now() - since >= quietMs) {
        return
      }
      if (Date.now() >= deadline) return
      await sleep(40)
    }
  }

  /** Types text as a person would: one character at a time. */
  async type(text, delayMs = 8) {
    for (const character of text) {
      this.pty.write(character)
      if (delayMs > 0) await sleep(delayMs)
    }
    await this.settled()
  }

  /**
   * Presses one key or chord: enter, esc, tab, shift+tab, up, down, left,
   * right, backspace, space, home, end, pageup, pagedown, ctrl+<letter>, or a
   * single character.
   */
  async key(name) {
    const lower = name.toLowerCase()
    let bytes
    if (KEYS[lower] !== undefined) {
      bytes = KEYS[lower]
      // A terminal in application cursor mode sends ESC O x for the arrows.
      if (this.term.modes.applicationCursorKeysMode && /^(up|down|left|right|home|end)$/.test(lower)) {
        bytes = `\x1bO${bytes.slice(-1)}`
      }
    } else if (/^ctrl\+[a-z]$/.test(lower)) {
      bytes = String.fromCharCode(lower.charCodeAt(5) - 96)
    } else if ([...name].length === 1) {
      bytes = name
    } else {
      throw new Error(`Session.key: unknown key "${name}"`)
    }
    this.pty.write(bytes)
    // A lone Esc is told from the start of an escape sequence (and from
    // Alt+key) only by the pause after it: a key sent straight after an Esc is
    // read with it as one chord, and its character is lost.
    await sleep(bytes === '\x1b' ? ESC_PAUSE_MS : 30)
    await this.settled()
  }

  /** Several keys in order, e.g. keys('ctrl+x', 'tab'). */
  async keys(...names) {
    for (const name of names) await this.key(name)
  }

  /**
   * A left click at a cell: an SGR (1006) mouse press then release, the report
   * a terminal sends once a program has asked for mouse tracking. When the
   * child has NOT asked for it, a real terminal would send nothing; this sends
   * the report anyway and says so in the result, so a test can show what the
   * product does with it.
   * @param {{ allowDoubleClick?: boolean }} [options] true: do not keep two clicks on one cell apart
   */
  async click(col, row, options = {}) {
    // A second click on the same cell within about half a second is a double
    // click to the engine, and a double click presses a Button once. A person
    // who means two presses waits; so does this, unless the test says not to.
    const last = this._lastClick
    if (options.allowDoubleClick !== true && last && last.col === col && last.row === row) {
      const since = Date.now() - last.at
      if (since < MULTI_CLICK_MS) await sleep(MULTI_CLICK_MS - since)
    }
    this._lastClick = { col, row, at: Date.now() }
    const mouse = this.term.modes.mouseTrackingMode
    if (mouse === 'any') {
      // A pointer arrives before it presses: one motion report, no button held.
      this.pty.write(`\x1b[<35;${col};${row}M`)
      await sleep(30)
    }
    this.pty.write(`\x1b[<0;${col};${row}M`)
    await sleep(40)
    this.pty.write(`\x1b[<0;${col};${row}m`)
    await sleep(40)
    await this.settled()
    return { col, row, mouseTracking: mouse, wouldARealTerminalSendIt: mouse !== 'none' }
  }

  /** Clicks the middle of the first match of `what`. */
  async clickOn(what) {
    const hit = this.find(what)
    if (hit === null) throw new Error(`clickOn: "${String(what)}" is not on screen:\n${this.screenText()}`)
    const col = hit.col + Math.floor((hit.width - 1) / 2)
    return { ...(await this.click(col, hit.row)), hit }
  }

  /** Types a line and presses Enter. */
  async submit(text) {
    await this.type(text)
    await sleep(120)
    await this.key('enter')
  }

  resize(cols, rows) {
    this.term.resize(cols, rows)
    this.pty.resize(cols, rows)
  }

  /** The end of the session's debug log (`--debug-file`). */
  debugTail(lines = 120) {
    try {
      const all = fs.readFileSync(this.debugLog, 'utf8').split(/\r?\n/)
      return all.slice(-lines).join('\n')
    } catch (error) {
      return `(no debug log: ${error.message})`
    }
  }

  debugText() {
    try {
      return fs.readFileSync(this.debugLog, 'utf8')
    } catch {
      return ''
    }
  }

  /**
   * Writes the current screen, the scrollback, the mode record and the end of
   * the debug log to `artefacts/<label>/`. Called on a failure; returns the folder.
   */
  async dump(label, extra) {
    await this.settled().catch(() => {})
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const safe = String(label).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 60)
    const dir = path.join(ARTEFACTS_DIR, `${stamp}-${safe}`)
    fs.mkdirSync(dir, { recursive: true })
    const numbered = this.screen().map((line, i) => `${String(i + 1).padStart(3)}| ${line}`)
    fs.writeFileSync(path.join(dir, 'screen.txt'), `${numbered.join('\n')}\n`)
    fs.writeFileSync(path.join(dir, 'scrollback.txt'), `${this.scrollback().join('\n')}\n`)
    fs.writeFileSync(path.join(dir, 'debug-tail.log'), `${this.debugTail(400)}\n`)
    fs.writeFileSync(
      path.join(dir, 'session.json'),
      `${JSON.stringify(
        {
          command: this.command,
          modes: this.term ? this.modes() : null,
          modeHistory: this.term ? this.modeHistory() : null,
          exit: this.exit,
          envNames: this.env ? Object.keys(this.env).sort() : null,
          seeded: this.seeded,
          extra: extra === undefined ? null : extra,
        },
        null,
        2,
      )}\n`,
    )
    return dir
  }

  _waitExit(timeoutMs) {
    if (this.exit !== null) return Promise.resolve(true)
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), timeoutMs)
      this._exitWaiters.push(() => {
        clearTimeout(timer)
        resolve(true)
      })
    })
  }

  /**
   * Ends the session: asks it to leave (`/exit`), and only if it does not,
   * kills the one child this driver started. Then removes the run folder.
   * @returns {Promise<{ clean: boolean, exit: object | null }>}
   */
  async stop(options = {}) {
    let clean = false
    if (this.pty && this.exit === null) {
      try {
        // Esc twice: leave any dialog or focused band, and clear the box.
        this.pty.write('\x1b')
        await sleep(ESC_PAUSE_MS)
        this.pty.write('\x1b')
        await sleep(ESC_PAUSE_MS)
        this.pty.write('/exit')
        await sleep(300)
        this.pty.write('\r')
        clean = await this._waitExit(8000)
      } catch {
        // the terminal is already gone
      }
      if (!clean && this.exit === null) {
        try {
          this.pty.kill()
        } catch {
          // already gone
        }
        await this._waitExit(3000)
      }
    } else if (this.exit !== null) {
      clean = true
    }
    await this.settled().catch(() => {})
    if (this.term) this.term.dispose()
    if (this.dirs && options.keepFiles !== true) {
      fs.rmSync(this.dirs.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      tidyRunBase(this.dirs.root)
    }
    return { clean, exit: this.exit }
  }
}

/** Shorthand: `const session = await startSession({ ... })`. */
async function startSession(options) {
  return new Session().start(options)
}

module.exports = { Session, startSession, findClaude, buildEnv, parentPathEntries, runBase, makeRunRoot, tidyRunBase, DUMMY_API_KEY, ARTEFACTS_DIR, sleep }
