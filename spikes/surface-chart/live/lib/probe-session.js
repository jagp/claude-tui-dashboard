'use strict'
// THROWAWAY SPIKE. What this spike adds to the live harness's Session, by
// subclassing it (the harness itself is not changed or copied):
//
//   cell(col, row)       every attribute of one cell of the screen model:
//                        colours with their mode, bold, dim, italic, underline
//                        and its style, inverse, strikethrough, overline, and
//                        the OSC 8 address the cell belongs to (read from the
//                        model's link table, which has no public reader)
//   run(text)            the cells a text on screen covers, as one record
//   hover(col, row)      a mouse MOTION report with no button held (SGR 35)
//   mouse(...)           any SGR mouse report: button, modifiers, press/release
//   osc8()               every OSC 8 sequence in the byte stream, in order
//   escapes(from)        every escape sequence in the byte stream from an offset
//   mark()               the current length of the byte stream (an offset)
//   replay(model)        the whole byte stream played into a SECOND screen
//                        model with another width rule (see lib/width-models.js)
//   dump()               writes to the spike's own results folder, never to the
//                        harness's artefacts folder
//
// Everything read here is what CLAUDE CODE SENT, as a standards-following
// terminal model lays it out. None of it is what a person sees.

const fs = require('node:fs')
const path = require('node:path')

const HARNESS = path.resolve(__dirname, '..', '..', '..', '..', 'plugins', 'claude-tui-dashboard', 'tests', 'live')
const { Session, sleep } = require(path.join(HARNESS, 'session.js'))
const { makeTerminal } = require('./width-models.js')

const RESULTS = process.env.SURFACE_CHART_OUT || path.resolve(__dirname, '..', '..', 'results')

// xterm's colour modes, as IBufferCell reports them.
const colourOf = (cell, which) => {
  const isDefault = which === 'fg' ? cell.isFgDefault() : cell.isBgDefault()
  const isRgb = which === 'fg' ? cell.isFgRGB() : cell.isBgRGB()
  const isPalette = which === 'fg' ? cell.isFgPalette() : cell.isBgPalette()
  const value = which === 'fg' ? cell.getFgColor() : cell.getBgColor()
  if (isDefault) return 'default'
  if (isRgb) return `#${value.toString(16).padStart(6, '0')}`
  if (isPalette) return value < 16 ? `ansi:${value}` : `256:${value}`
  return `?:${value}`
}

/** One cell of any xterm Terminal (the session's, or a replay), 1-based. */
function readCell(term, col, row) {
  const buffer = term.buffer.active
  const line = buffer.getLine(buffer.viewportY + row - 1)
  const cell = line ? line.getCell(col - 1) : undefined
  if (!cell) return null
  // The OSC 8 link of a cell is kept in the model's extended attributes and
  // its link table; the public buffer API has no reader for it.
  let link = null
  let underlineStyle = 0
  try {
    const core = term._core
    const internalLine = core.buffer.lines.get(core.buffer.ydisp + row - 1)
    const scratch = internalLine.loadCell(col - 1, new (Object.getPrototypeOf(core.buffer.getNullCell()).constructor)())
    if (scratch.hasExtendedAttrs() && scratch.extended) {
      underlineStyle = scratch.extended.underlineStyle
      if (scratch.extended.urlId) {
        const data = core._oscLinkService.getLinkData(scratch.extended.urlId)
        link = data ? { uri: data.uri, id: data.id === undefined ? null : data.id } : null
      }
    }
  } catch {
    // the internals moved: the link stays unread, and A3 says so
    link = undefined
  }
  return {
    chars: cell.getChars(),
    width: cell.getWidth(),
    fg: colourOf(cell, 'fg'),
    bg: colourOf(cell, 'bg'),
    bold: cell.isBold() !== 0,
    dim: cell.isDim() !== 0,
    italic: cell.isItalic() !== 0,
    underline: cell.isUnderline() !== 0,
    underlineStyle,
    inverse: cell.isInverse() !== 0,
    strikethrough: cell.isStrikethrough() !== 0,
    overline: cell.isOverline() !== 0,
    blink: cell.isBlink() !== 0,
    invisible: cell.isInvisible() !== 0,
    link,
  }
}

/** The style of a cell as one short text, for result lines: only what is set. */
function describeCell(cell) {
  if (!cell) return '(no cell)'
  const parts = []
  if (cell.fg !== 'default') parts.push(`fg ${cell.fg}`)
  if (cell.bg !== 'default') parts.push(`bg ${cell.bg}`)
  for (const flag of ['bold', 'dim', 'italic', 'underline', 'inverse', 'strikethrough', 'overline', 'blink', 'invisible']) {
    if (cell[flag]) parts.push(flag)
  }
  if (cell.link) parts.push(`link ${cell.link.uri}`)
  return parts.length > 0 ? parts.join(', ') : 'plain'
}

/** One row of any Terminal as text plus the cell each character starts and ends at (0-based). */
function rowOf(term, y) {
  const buffer = term.buffer.active
  const line = buffer.getLine(buffer.viewportY + y)
  let text = ''
  const columns = []
  const lastCells = []
  if (!line) return { text, columns, lastCells }
  for (let x = 0; x < term.cols; x++) {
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

/** The visible screen of any Terminal: one string per row, trailing blanks cut. */
function screenOf(term) {
  const buffer = term.buffer.active
  const lines = []
  for (let y = 0; y < term.rows; y++) {
    const line = buffer.getLine(buffer.viewportY + y)
    lines.push(line ? line.translateToString(true) : '')
  }
  return lines
}

/** Every match of a literal text on any Terminal: { col, row, width }, 1-based. */
function findAllIn(term, what) {
  const hits = []
  for (let y = 0; y < term.rows; y++) {
    const { text, columns, lastCells } = rowOf(term, y)
    let from = 0
    for (;;) {
      const index = text.indexOf(what, from)
      if (index < 0 || index >= columns.length) break
      const endIndex = Math.min(index + what.length, columns.length) - 1
      hits.push({ col: columns[index] + 1, row: y + 1, width: lastCells[endIndex] - columns[index] + 1, index, text: what })
      from = index + Math.max(1, what.length)
    }
  }
  return hits
}

// Every escape sequence a byte stream holds, each as { at, kind, text }.
//   CSI  ESC [ params intermediates final
//   OSC  ESC ] ... (BEL | ESC \)
//   DCS/APC/PM  ESC P|_|^ ... ESC \
//   other two-byte ESC x
const ESCAPE = /\x1b(?:\[([0-9:;<=>?]*)([ -/]*)([@-~])|\]([^\x07\x1b]*)(\x07|\x1b\\)|([P_^])([^\x1b]*)\x1b\\|([ -/]*[0-~]))/g

function escapesIn(text, from = 0) {
  const found = []
  ESCAPE.lastIndex = from
  for (let match = ESCAPE.exec(text); match !== null; match = ESCAPE.exec(text)) {
    if (match[3] !== undefined) found.push({ at: match.index, kind: 'CSI', params: match[1], final: match[2] + match[3], text: match[0] })
    else if (match[5] !== undefined) found.push({ at: match.index, kind: 'OSC', body: match[4], terminator: match[5] === '\x07' ? 'BEL' : 'ST', text: match[0] })
    else if (match[6] !== undefined) found.push({ at: match.index, kind: match[6] === 'P' ? 'DCS' : match[6] === '_' ? 'APC' : 'PM', body: match[7], text: match[0] })
    else found.push({ at: match.index, kind: 'ESC', text: match[0] })
  }
  return found
}

/** Escape sequences written so that a result line can hold them: ESC as "\e". */
const visible = text => String(text).replace(/\x1b/g, '\\e').replace(/\x07/g, '\\a').replace(/[\x00-\x1f]/g, c => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`)

class ProbeSession extends Session {
  /** Every attribute of one cell (1-based), the OSC 8 link included. */
  cell(col, row) {
    return readCell(this.term, col, row)
  }

  /** Where a text is on screen and the attributes of each cell it covers, or null. */
  run(what, where = {}) {
    const hit = this.find(what, where)
    if (hit === null) return null
    const cells = []
    for (let x = hit.col; x < hit.col + hit.width; x++) cells.push(this.cell(x, hit.row))
    return { ...hit, cells, first: cells[0] }
  }

  /** The current length of the byte stream: an offset for escapes() and osc8(). */
  mark() {
    return this.raw.length
  }

  escapes(from = 0) {
    return escapesIn(this.raw, from)
  }

  /** Every SGR sequence from an offset, as its parameter text ("2;4", "38;5;208", ""). */
  sgr(from = 0) {
    return this.escapes(from).filter(e => e.kind === 'CSI' && e.final === 'm').map(e => e.params)
  }

  /**
   * Every OSC 8 sequence in the byte stream from an offset.
   * @returns {{ at: number, params: string, uri: string, terminator: 'BEL'|'ST', opens: boolean }[]}
   */
  osc8(from = 0) {
    const links = []
    for (const escape of this.escapes(from)) {
      if (escape.kind !== 'OSC') continue
      const match = /^8;([^;]*);(.*)$/s.exec(escape.body)
      if (match) links.push({ at: escape.at, params: match[1], uri: match[2], terminator: escape.terminator, opens: match[2] !== '' })
    }
    return links
  }

  /**
   * A mouse MOTION report with no button held: what a terminal sends when the
   * pointer moves while a program has asked for all-motion tracking (?1003h).
   * When the program has NOT asked, a real terminal sends nothing; this sends
   * it anyway and says so, to show what the product does with it.
   */
  async hover(col, row) {
    const mouse = this.term.modes.mouseTrackingMode
    this.pty.write(`\x1b[<35;${col};${row}M`)
    await sleep(60)
    await this.settled()
    return { col, row, mouseTracking: mouse, wouldARealTerminalSendIt: mouse === 'any' }
  }

  /**
   * Any SGR mouse press and release. button: 0 left, 1 middle, 2 right.
   * modifiers: shift (+4), alt/meta (+8), ctrl (+16), as xterm encodes them.
   */
  async mouse(col, row, { button = 0, shift = false, alt = false, ctrl = false } = {}) {
    const code = button + (shift ? 4 : 0) + (alt ? 8 : 0) + (ctrl ? 16 : 0)
    const mouse = this.term.modes.mouseTrackingMode
    if (mouse === 'any') {
      this.pty.write(`\x1b[<35;${col};${row}M`)
      await sleep(30)
    }
    this.pty.write(`\x1b[<${code};${col};${row}M`)
    await sleep(40)
    this.pty.write(`\x1b[<${code};${col};${row}m`)
    await sleep(40)
    await this.settled()
    return { col, row, code, mouseTracking: mouse, wouldARealTerminalSendIt: mouse !== 'none' }
  }

  /**
   * Plays everything the child has written so far into a second screen model
   * with another width rule, at the session's size. The child is not asked
   * again: these are the same bytes, laid out by another terminal model.
   * Only right for a session that was never resized.
   */
  async replay(model) {
    await this.settled()
    const term = makeTerminal(model, this.term.cols, this.term.rows)
    await new Promise(resolve => term.write(this.raw, resolve))
    return term
  }

  /** The rows of the screen with their numbers, for a result's evidence. */
  numbered(from = 1, to = this.term.rows) {
    return this.screen()
      .map((text, i) => ({ row: i + 1, text }))
      .filter(line => line.row >= from && line.row <= to)
  }

  /** Writes the screen, the scrollback, the modes and the end of the debug log to the spike's results folder. */
  async dump(label, extra) {
    await this.settled().catch(() => {})
    const safe = String(label).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 60)
    const dir = path.join(RESULTS, 'live-terminal.failures', `${new Date().toISOString().replace(/[:.]/g, '-')}-${safe}`)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'screen.txt'), `${this.screen().map((line, i) => `${String(i + 1).padStart(3)}| ${line}`).join('\n')}\n`)
    fs.writeFileSync(path.join(dir, 'scrollback.txt'), `${this.scrollback().join('\n')}\n`)
    fs.writeFileSync(path.join(dir, 'debug-tail.log'), `${this.debugTail(400)}\n`)
    fs.writeFileSync(path.join(dir, 'raw-tail.txt'), `${visible(this.raw.slice(-20000))}\n`)
    fs.writeFileSync(
      path.join(dir, 'session.json'),
      `${JSON.stringify({ command: this.command, modes: this.term ? this.modes() : null, exit: this.exit, extra: extra === undefined ? null : extra }, null, 2)}\n`,
    )
    return dir
  }
}

async function startProbeSession(options) {
  return new ProbeSession().start(options)
}

module.exports = { ProbeSession, startProbeSession, readCell, describeCell, rowOf, screenOf, findAllIn, escapesIn, visible, sleep, HARNESS, RESULTS }
