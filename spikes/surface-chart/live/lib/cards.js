'use strict'
// THROWAWAY SPIKE. The test cards: what each one draws, for the status line
// (a manifest for the real engine, or raw lines for the throwaway command)
// and for the band (the file ../probe-mod/hooks/card.ts that the probe reads).
//
// Every sample stands between an ASCII tag and a "|" marker, so a machine can
// find it on the screen and count the cells it was given:
//     q07=🔗|      status line, printed by the real engine from a manifest
//     t07=🔗|      band, drawn as a Text
//     b07=🔗|      band, drawn as a plain Button's label
// The number is the sample's place in aspects.json, families g01 to g09.

const path = require('node:path')

const REPO = path.resolve(__dirname, '..', '..', '..', '..')
const PLUGIN = path.join(REPO, 'plugins', 'claude-tui-dashboard')
const ASPECTS = require(path.join(REPO, 'spikes', 'surface-chart', 'aspects.json'))
const CONTRACT = require(path.join(PLUGIN, 'statusline', 'statusline-contract.js'))

const GLYPH_FAMILIES = ['g01', 'g02', 'g03', 'g04', 'g05', 'g06', 'g07', 'g08', 'g09']

/** Every sample of g01 to g09, numbered in order: { n: "07", family: "g01", name, text }. */
function samples() {
  const all = []
  for (const family of ASPECTS.glyphs) {
    if (!GLYPH_FAMILIES.includes(family.id)) continue
    for (const text of family.samples) {
      all.push({ n: String(all.length + 1).padStart(2, '0'), family: family.id, name: family.name, text })
    }
  }
  return all
}

const codePoints = text => Array.from(text, character => `U+${character.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`).join(' ')

// The widest any rule in this spike gives a sample: what a row must leave room for.
const roomFor = sample => Math.max(CONTRACT.cellWidth(sample.text), Array.from(sample.text).length * 2)

/** Splits the samples into rows that fit `cells` cells, each entry taking tag + sample + marker + a space. */
function packRows(list, cells) {
  const rows = [[]]
  let used = 0
  for (const sample of list) {
    const need = 4 + roomFor(sample) + 2
    if (used + need > cells && rows[rows.length - 1].length > 0) {
      rows.push([])
      used = 0
    }
    rows[rows.length - 1].push(sample)
    used += need
  }
  return rows
}

const SEPARATORS = { space: { text: ' ', width: 1 } }

/**
 * The glyph card as a manifest: each sample a widget of three label atoms
 * (tag, sample, marker), the sample's atom as wide as the contract's
 * cellWidth says it is, so the engine neither pads nor cuts it.
 * g14 (cut to …) gets four widgets of its own on the last row: a label too
 * long for its atom.
 */
function glyphManifest(columns) {
  const rows = packRows(samples(), columns - 6).map(row => ({
    budget: columns,
    items: row.flatMap(sample => [
      {
        id: `s${sample.n}`,
        atoms: [
          { label: `q${sample.n}=`, width: 4 },
          { label: sample.text, width: CONTRACT.cellWidth(sample.text) },
          { label: '|', width: 1 },
        ],
      },
      { sep: 'space' },
    ]),
  }))
  rows.push({
    budget: columns,
    items: CUTS.flatMap(cut => [
      { id: cut.tag, atoms: [{ label: `${cut.tag}=`, width: 4 }, { label: cut.text, width: cut.width }, { label: '|', width: 1 }] },
      { sep: 'space' },
    ]),
  })
  return { version: 2, separator: 'space', separators: SEPARATORS, rows }
}

// g14: a text longer than its atom. `shows` is what the contract's fitText gives.
const CUTS = [
  { tag: 'x01', text: 'abcdefghij', width: 5 },
  { tag: 'x02', text: '🥉🥈🥇', width: 4 },
  { tag: 'x03', text: '🥉🥈🥇', width: 5 },
  { tag: 'x04', text: '❤️❤️❤️', width: 4 },
].map(cut => ({ ...cut, shows: CONTRACT.fitText(cut.text, cut.width) }))

/** The band's glyph card: the same samples, as Texts then as Buttons, in rows that fit. */
function bandRows(columns) {
  const rows = []
  for (const form of ['t', 'b']) {
    for (const row of packRows(samples(), columns - 8)) rows.push(row.map(sample => ({ n: sample.n, text: sample.text, form })))
  }
  return rows
}

/** The text of probe-mod/hooks/card.ts for one card. */
function cardFile({ card, rows = [], extra = '', periodMs = 250 }) {
  return [
    '// Written by spikes/surface-chart/live/run.js for one run. Do not edit.',
    "export type Sample = { n: string; text: string; form: 't' | 'b' }",
    '',
    `export const CARD: string = ${JSON.stringify(card)}`,
    `export const ROWS: readonly (readonly Sample[])[] = ${JSON.stringify(rows)}`,
    `export const EXTRA: string = ${JSON.stringify(extra)}`,
    `export const PERIOD_MS: number = ${Number(periodMs)}`,
    '',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Colours (g11) and the link look (g12)
// ---------------------------------------------------------------------------

const COLOURS = ASPECTS.glyphs.find(family => family.id === 'g11').samples

/** A manifest that prints one token per colour of g11, and three widgets in the link dress. */
function colourManifest() {
  const token = name => `C${name.replace(/[^a-z0-9]/gi, '')}`
  const items = [{ id: 'c-none', atoms: [{ label: 'Cnone', width: 5 }] }, { sep: 'space' }]
  for (const colour of COLOURS) {
    items.push({ id: `c-${token(colour)}`, atoms: [{ label: token(colour), width: token(colour).length, color: colour }] }, { sep: 'space' })
  }
  items.push(
    { id: 'c-link', dress: 'link', tooltip: ['link', 'look'], atoms: [{ label: 'Clink', width: 5 }] },
    { sep: 'space' },
    { id: 'c-linkred', dress: 'link', tooltip: ['link', 'red'], atoms: [{ label: 'Clinkred', width: 8, color: 'red' }] },
    { sep: 'space' },
    { id: 'c-linkdim', dress: 'link', tooltip: ['link', 'dim'], atoms: [{ label: 'Clinkdim', width: 8, color: 'dim' }] },
  )
  return {
    manifest: { version: 2, separator: 'space', separators: SEPARATORS, rows: [{ budget: 150, items }] },
    tokens: [
      { token: 'Cnone', colour: '' },
      ...COLOURS.map(colour => ({ token: token(colour), colour })),
      { token: 'Clink', colour: '', dress: 'link' },
      { token: 'Clinkred', colour: 'red', dress: 'link' },
      { token: 'Clinkdim', colour: 'dim', dress: 'link' },
    ],
  }
}

const ESC = '\x1b'

// What a manifest cannot ask for, printed by the throwaway command itself:
// other SGR styles, and sequences that are neither a style nor a link.
const RAW_STYLES = [
  { token: 'Rbold', open: '1', close: '22' },
  { token: 'Ritalic', open: '3', close: '23' },
  { token: 'Runder', open: '4', close: '24' },
  { token: 'Rinverse', open: '7', close: '27' },
  { token: 'Rstrike', open: '9', close: '29' },
  { token: 'Rblink', open: '5', close: '25' },
  { token: 'Rrgb', open: '38;2;1;2;3', close: '39' },
  { token: 'Rbright', open: '92', close: '39' },
  { token: 'Rbgred', open: '41', close: '49' },
  { token: 'Rbg256', open: '48;5;208', close: '49' },
]

const RAW_OTHERS = [
  { token: 'Otitle', bytes: `${ESC}]0;SURFACE-CARD-TITLE\x07`, what: 'OSC 0 (window title)' },
  { token: 'Oclip', bytes: `${ESC}]52;c;c3VyZmFjZS1jYXJk\x07`, what: 'OSC 52 (clipboard write)' },
  { token: 'Omove', bytes: `${ESC}[5C`, what: 'CSI 5 C (cursor right)' },
  { token: 'Oclear', bytes: `${ESC}[2K`, what: 'CSI 2 K (erase line)' },
  { token: 'Obell', bytes: '\x07', what: 'BEL' },
]

function rawStyleLine() {
  return `${RAW_STYLES.map(style => `${ESC}[${style.open}m${style.token}${ESC}[${style.close}m`).join(' ')} ${RAW_OTHERS.map(other => `${other.bytes}${other.token}`).join(' ')}`
}

// ---------------------------------------------------------------------------
// Links and tooltips (f01, f03, f05)
// ---------------------------------------------------------------------------

/** A manifest whose widgets carry a tooltip, an action, or both: every kind of address the engine prints. */
function linkManifest() {
  const widget = (token, more) => ({ id: token.toLowerCase(), atoms: [{ label: token, width: token.length }], ...more })
  const items = [
    widget('Ltip', { tooltip: ['ctx', '42%', 'used'] }),
    widget('Lweb', { dress: 'link', action: 'https://example.com/pr/7?tab=checks' }),
    widget('Lboth', { dress: 'link', tooltip: ['PR', 'checks'], action: 'https://example.com/pr/7' }),
    widget('Lfolder', { action: 'file:///tmp' }),
    widget('Lcopy', { action: 'claudectl://copy/session-id-0001' }),
    widget('Lopen', { action: 'claudectl://open//tmp' }),
    widget('Lnone', {}),
  ]
  return {
    manifest: { version: 2, separator: 'space', separators: SEPARATORS, rows: [{ budget: 150, items: items.flatMap(item => [item, { sep: 'space' }]) }] },
    tokens: ['Ltip', 'Lweb', 'Lboth', 'Lfolder', 'Lcopy', 'Lopen', 'Lnone'],
  }
}

// Addresses the contract would never print (it drops their scheme), written
// by the throwaway command: which schemes does Claude Code let through?
const RAW_LINKS = [
  { token: 'Sweb', uri: 'https://example.com/raw?q=1' },
  { token: 'Shttp', uri: 'http://example.com/raw' },
  { token: 'Sfile', uri: 'file:///tmp/raw.txt' },
  { token: 'Stip', uri: 'claudectl://tip/raw+tip+42%25' },
  { token: 'Sopen', uri: 'claudectl://open//tmp' },
  { token: 'Svscode', uri: 'vscode://file/tmp/raw.txt' },
  { token: 'Smailto', uri: 'mailto:someone@example.com' },
  { token: 'Scustom', uri: 'x-surface-card://thing' },
  { token: 'Sbel', uri: 'https://example.com/bel-terminated', bel: true },
  { token: 'Sid', uri: 'https://example.com/with-id', params: 'id=mine' },
]

function rawLinkLine() {
  return RAW_LINKS.map(link => {
    const end = link.bel ? '\x07' : `${ESC}\\`
    return `${ESC}]8;${link.params || ''};${link.uri}${end}${link.token}${ESC}]8;;${end}`
  }).join(' ')
}

// ---------------------------------------------------------------------------
// The spinner (g10) and rows (g13, g14)
// ---------------------------------------------------------------------------

/**
 * A manifest with one widget that has no data in a test session (the 5-hour
 * rate limit window: an API-key session reports none), so the engine draws
 * its placeholder frame there, picked by the clock's second.
 */
function spinnerManifest() {
  return {
    version: 2,
    separator: 'space',
    separators: SEPARATORS,
    placeholder: { frames: ASPECTS.glyphs.find(family => family.id === 'g10').samples, color: 'dim' },
    rows: [
      {
        budget: 60,
        items: [
          { id: 'spin-tag', atoms: [{ label: 'SPIN=', width: 5 }] },
          { id: 'spin', args: { windows: { key: 'five_hour' } }, atoms: [{ value: 'windows.remaining', width: 1 }] },
          { id: 'spin-end', atoms: [{ label: '|', width: 1 }] },
        ],
      },
    ],
  }
}

/** Numbered rows, each a ruler longer than any terminal here: "R07:....10........20" and so on to 250 cells. */
function rulerLines(count) {
  const ruler = n => {
    let text = `R${String(n).padStart(2, '0')}:`
    for (let mark = 10; text.length < 250; mark += 10) text = `${text}.........`.slice(0, mark - String(mark).length) + String(mark)
    return text
  }
  return Array.from({ length: count }, (_, i) => ruler(i + 1))
}

module.exports = {
  REPO,
  PLUGIN,
  ASPECTS,
  CONTRACT,
  GLYPH_FAMILIES,
  CUTS,
  COLOURS,
  RAW_STYLES,
  RAW_OTHERS,
  RAW_LINKS,
  samples,
  codePoints,
  packRows,
  glyphManifest,
  bandRows,
  cardFile,
  colourManifest,
  rawStyleLine,
  linkManifest,
  rawLinkLine,
  spinnerManifest,
  rulerLines,
}
