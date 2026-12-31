'use strict'
// THROWAWAY SPIKE. Readers both containers share: where a tagged sample is on
// a screen model and how many cells it was given, what the byte stream holds
// around it, and the status line's control folder.

const fs = require('node:fs')
const path = require('node:path')

const { rowOf, findAllIn, escapesIn, visible } = require('./probe-session.js')
const { advance, MODELS } = require('./width-models.js')
const cards = require('./cards.js')

const CARD_COMMAND = path.resolve(__dirname, '..', 'cards', 'statusline-card.js')

// The band's own cell count (hooks/cells.ts). Node 22.18 and later load a
// .ts file by leaving its types out; an older Node cannot, and B1 says so.
let cellsTs = null
try {
  cellsTs = require(path.join(cards.PLUGIN, 'hooks', 'cells.ts')).cellWidth
} catch {
  cellsTs = null
}

// ---------------------------------------------------------------------------
// The status line's control folder (see cards/statusline-card.js)
// ---------------------------------------------------------------------------

const controlDir = dirs => path.join(dirs.root, 'card')

/** Writes the card the status line command prints from now on. `manifest` is a manifest OBJECT. */
function writeCard(dirs, card) {
  const dir = controlDir(dirs)
  fs.mkdirSync(dir, { recursive: true })
  const onDisk = { name: card.name, lines: card.lines || [], env: card.env || {} }
  if (card.manifest) {
    onDisk.manifest = path.join(dir, `${card.name}.manifest.json`)
    fs.writeFileSync(onDisk.manifest, `${JSON.stringify(card.manifest, null, 2)}\n`)
  }
  // Written beside and renamed: the command may run while the card changes.
  fs.writeFileSync(path.join(dir, 'card.json.new'), JSON.stringify(onDisk))
  fs.renameSync(path.join(dir, 'card.json.new'), path.join(dir, 'card.json'))
}

/**
 * The Session.start options that give a session this status line.
 * @param {object} card  { name, manifest?, env?, lines? }
 * @param {{ refreshInterval?: number, padding?: number }} [setting] more keys of the `statusLine` setting
 */
function withStatusLine(card, setting = {}) {
  return {
    prepare: dirs => writeCard(dirs, card),
    settings: dirs => ({ statusLine: { type: 'command', command: `node "${CARD_COMMAND}" "${controlDir(dirs)}"`, ...setting } }),
  }
}

/** Every run of the status line command so far: { n, at, card, tookMs, ... }. */
function runsOf(session) {
  try {
    return fs
      .readFileSync(path.join(controlDir(session.dirs), 'runs.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(text => JSON.parse(text))
  } catch {
    return []
  }
}

/** What the status line command printed on its last run, bytes as sent. */
function lastStdout(session) {
  try {
    return fs.readFileSync(path.join(controlDir(session.dirs), 'last-stdout.txt'), 'utf8')
  } catch {
    return ''
  }
}

function lastStdin(session) {
  try {
    return JSON.parse(fs.readFileSync(path.join(controlDir(session.dirs), 'last-stdin.json'), 'utf8'))
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// A tagged sample on a screen model
// ---------------------------------------------------------------------------

/**
 * Where "<tag><sample>|" is on a screen model and what stands between the
 * tag and the marker.
 * @returns {{ col, row, cells, text } | null} col, row: the tag's first cell
 *   (1-based); cells: from the end of the tag to the marker; text: the
 *   characters in those cells
 */
function entry(term, tag) {
  const hit = findAllIn(term, tag)[0]
  if (!hit) return null
  const buffer = term.buffer.active
  const row = buffer.getLine(buffer.viewportY + hit.row - 1)
  const start = hit.col - 1 + tag.length
  let text = ''
  for (let x = start; x < Math.min(term.cols, start + 16); x++) {
    const cell = row.getCell(x)
    if (!cell) break
    if (cell.getChars() === '|') return { col: hit.col, row: hit.row, cells: x - start, text }
    if (cell.getWidth() !== 0) text += cell.getChars() || ' '
  }
  return { col: hit.col, row: hit.row, cells: null, text }
}

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * How the byte stream holds one tagged sample: whether the sample's bytes
 * are there whole, and whether Claude Code set the cursor column again after
 * it (CSI n G), which is how it keeps the next character where ITS layout
 * wants it whatever the terminal thinks the sample's width is.
 * @returns {{ whole: boolean, resync: boolean, laidCells: number | null, bytes: string } | null}
 */
function streamForm(raw, tag, sample) {
  const pattern = new RegExp(`${escapeRegExp(tag)}((?:\\x1b\\[[0-9;]*[Gm]| )*)${escapeRegExp(sample)}((?:\\r?\\x1b\\[[0-9;]*G)?)(?:\\x1b\\[[0-9;]*m)*\\|`)
  const match = pattern.exec(raw)
  if (!match) return { whole: raw.includes(sample), resync: false, laidCells: null, bytes: null }
  const before = [...match[1].matchAll(/\x1b\[(\d+)G/g)].map(m => Number(m[1]))
  const after = /\x1b\[(\d+)G/.exec(match[2])
  const from = before.length > 0 ? before[before.length - 1] : null
  return {
    whole: true,
    resync: after !== null,
    laidCells: after !== null && from !== null ? Number(after[1]) - from : null,
    bytes: visible(match[0]),
  }
}

/**
 * Reads every sample of a glyph card: on the live screen (the harness's
 * unicode11 model), on a replay of the same bytes in the clusters model, in
 * the byte stream, and by the contract's and the band's own counts.
 *
 * @param {object} session
 * @param {string} letter  the tag's first letter: q (status line), t (band Text), b (band Button)
 * @returns {Promise<object[]>} one record per sample
 */
async function readGlyphs(session, letter) {
  const clusters = await session.replay('clusters')
  const list = cards.samples()
  const out = []
  for (let index = 0; index < list.length; index++) {
    const sample = list[index]
    const tag = `${letter}${sample.n}=`
    const live = entry(session.term, tag)
    const other = entry(clusters, tag)
    const next = index + 1 < list.length ? entry(session.term, `${letter}${list[index + 1].n}=`) : null
    const stream = streamForm(session.raw, tag, sample.text)
    const own = {}
    for (const model of MODELS) own[model] = await advance(model, sample.text)
    const held = (found, sampleText) => (found === null ? 'not on screen' : found.text.trimEnd() === sampleText ? 'whole' : 'clipped')
    out.push({
      n: sample.n,
      family: sample.family,
      text: sample.text,
      codePoints: cards.codePoints(sample.text),
      // what the bar's own code counts
      cellWidth: cards.CONTRACT.cellWidth(sample.text),
      cellsTs: cellsTs ? cellsTs(sample.text) : null,
      // the cells each terminal model gives these bytes when nothing stands in between
      own,
      // where the marker stands after Claude Code laid the row out
      live: { unicode11: live ? live.cells : null, clusters: other ? other.cells : null },
      // the cells Claude Code's own layout gave it: from its cursor moves, else from where the next tag begins
      laid: stream.laidCells !== null ? stream.laidCells : live && next && next.row === live.row ? next.col - live.col - tag.length - 2 : null,
      resync: stream.resync,
      streamWhole: stream.whole,
      streamBytes: stream.bytes,
      held: { unicode11: held(live, sample.text), clusters: held(other, sample.text) },
      at: live ? { col: live.col, row: live.row } : null,
    })
  }
  clusters.dispose()
  return out
}

/** A sample "agrees" when every count is the same number and the glyph is whole on both models. */
function agrees(reading, withCellsTs) {
  const counts = [reading.cellWidth, reading.own.unicode11, reading.own.clusters, reading.live.unicode11, reading.live.clusters]
  if (reading.laid !== null) counts.push(reading.laid)
  if (withCellsTs && reading.cellsTs !== null) counts.push(reading.cellsTs)
  return counts.every(value => value === counts[0]) && reading.held.unicode11 === 'whole' && reading.held.clusters === 'whole' && reading.streamWhole
}

/** One reading's numbers as a short text: "cellWidth 2 | cells.ts 1 | Claude Code 2 (cursor set again) | unicode11 1, marker at +2, whole | clusters 2, marker at +2, whole". */
function signature(reading, withCellsTs) {
  const parts = [`cellWidth ${reading.cellWidth}`]
  if (withCellsTs) parts.push(`cells.ts ${reading.cellsTs === null ? 'not read' : reading.cellsTs}`)
  parts.push(`Claude Code lays out ${reading.laid === null ? '?' : reading.laid}${reading.resync ? ' and sets the cursor again after it' : ''}`)
  for (const model of MODELS) {
    parts.push(`${model} model: own width ${reading.own[model]}, marker at +${reading.live[model]}, glyph ${reading.held[model]}`)
  }
  if (!reading.streamWhole) parts.push('BYTES CHANGED on the way')
  return parts.join(' | ')
}

/** Groups readings that share a signature: [{ signature, samples: [text], readings }]. */
function groupBySignature(readings, withCellsTs) {
  const groups = new Map()
  for (const reading of readings) {
    const key = signature(reading, withCellsTs)
    if (!groups.has(key)) groups.set(key, { signature: key, samples: [], readings: [] })
    groups.get(key).samples.push(reading.text)
    groups.get(key).readings.push(reading)
  }
  return [...groups.values()]
}

/**
 * The SGR sequences that stand right before a token in a text (the command's
 * output, or the byte stream), nearest last: ["2", "38;5;208"].
 */
function sgrBefore(text, token) {
  const at = text.indexOf(token)
  if (at < 0) return null
  const lead = /(?:\x1b\[[0-9;]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))*$/.exec(text.slice(Math.max(0, at - 160), at))
  return escapesIn(lead ? lead[0] : '')
    .filter(escape => escape.kind === 'CSI' && escape.final === 'm')
    .map(escape => escape.params)
}

/** The rows of the screen that match a pattern: [{ row, text }]. */
function rowsMatching(session, pattern) {
  return session
    .screen()
    .map((text, i) => ({ row: i + 1, text }))
    .filter(row => pattern.test(row.text))
}

module.exports = {
  CARD_COMMAND,
  cellsTs,
  controlDir,
  writeCard,
  withStatusLine,
  runsOf,
  lastStdout,
  lastStdin,
  entry,
  streamForm,
  readGlyphs,
  agrees,
  signature,
  groupBySignature,
  sgrBefore,
  rowsMatching,
  rowOf,
}
