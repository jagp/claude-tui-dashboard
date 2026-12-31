'use strict'
// THROWAWAY SPIKE. C: the status line card and the band card on screen
// together: the rows each takes, and their order around the prompt box, on
// each screen at 190, 100 and 60 columns.
//
// The band's rows are packed for the terminal's width (as a mod must do
// itself); the status line is the glyph manifest laid out once for 190
// columns, because the engine never reflows a row. One more case draws a band
// row WIDER than the terminal, to show what the band does with it.

const cards = require('./cards.js')
const read = require('./read.js')
const { result, withSession, SCREENS } = require('./lines.js')
const { PROBE_MOD, card, bandProps } = require('./measure-band.js')

const CONTAINER = 'both'
const TOTAL = cards.samples().length

const textRows = columns => cards.bandRows(columns).filter(row => row[0].form === 't')

function layout(session) {
  const screen = session.screen().map((text, i) => ({ row: i + 1, text }))
  const rowsOf = pattern => screen.filter(line => pattern.test(line.text)).map(line => line.row)
  const span = rows => (rows.length === 0 ? null : { first: rows[0], last: rows[rows.length - 1], count: rows.length })
  const box = session.promptBox()
  const tags = letter => {
    const seen = new Set()
    for (const line of screen) for (const match of line.text.matchAll(new RegExp(`${letter}(\\d\\d)=`, 'g'))) seen.add(match[1])
    return seen.size
  }
  return {
    columns: session.term.cols,
    terminalRows: session.term.rows,
    band: span(rowsOf(/t\d\d=/)),
    bandMark: span(rowsOf(/\[-\]\s*$/)),
    // The engine's own "n more" row under a band taller than it may be (never the transcript's "1 more notice hidden").
    moreRow: span(rowsOf(/\d+ more/).filter(row => box && row < box.row && rowsOf(/t\d\d=/).length > 0 && row > rowsOf(/t\d\d=/)[0])),
    effortHint: span(rowsOf(/\/effort/)),
    promptBox: box ? { first: box.row - 1, last: box.row + 1, count: 3 } : null,
    statusLine: span(rowsOf(/q\d\d=|x0\d=/)),
    modeHint: span(rowsOf(/⏵⏵/)),
    bandTagsOnScreen: tags('t'),
    statusTagsOnScreen: tags('q'),
    statusRowsEndInEllipsis: screen.filter(line => /q\d\d=/.test(line.text) && line.text.endsWith('…')).length,
  }
}

function order(seen) {
  const parts = [
    ['band', seen.band],
    ['effort hint', seen.effortHint],
    ['prompt box', seen.promptBox],
    ['status line', seen.statusLine],
    ['mode hint', seen.modeHint],
  ].filter(([, where]) => where !== null)
  parts.sort((a, b) => a[1].first - b[1].first)
  return parts.map(([name, where]) => `${name} ${where.first === where.last ? where.first : `${where.first}-${where.last}`}`).join(' > ')
}

async function both(ctx, { bandRowsDrawn }) {
  const { session, where, id } = ctx
  await session.waitFor('t01=', 20000)
  await session.waitUntil(() => read.rowsMatching(session, /q\d\d=/).length > 0, 20000, 'the status line card')
  await session.waitForQuiet(500, 5000)
  const seen = layout(session)
  const props = bandProps(session)
  result(
    where,
    'FINDING',
    id,
    'g13,g14',
    `both at once at ${seen.columns} columns (${seen.terminalRows} rows): top to bottom ${order(seen)}. ` +
      `The band takes ${seen.band.count} rows for ${bandRowsDrawn} rows of its tree and shows ${seen.bandTagsOnScreen} of ${TOTAL} samples; ` +
      `the status line takes ${seen.statusLine ? seen.statusLine.count : 0} rows for the manifest's ${cards.glyphManifest(190).rows.length} and shows ${seen.statusTagsOnScreen} of ${TOTAL} samples` +
      (seen.statusRowsEndInEllipsis > 0 ? ` (${seen.statusRowsEndInEllipsis} of its rows are cut and end in "…")` : '') +
      `; together ${seen.band.count + (seen.statusLine ? seen.statusLine.count : 0)} of ${seen.terminalRows} rows` +
      (seen.moreRow ? `; the engine drew an "n more" row at ${seen.moreRow.first}` : '') +
      `; the band's hook was handed maxRows ${props && props.maxRows}, bodyColumns ${props && props.bodyColumns}`,
    { numbers: { ...seen, order: order(seen), bandRowsOfTheTree: bandRowsDrawn, bandProps: props } },
  )
}

async function tooWide(ctx) {
  const { session, where, id } = ctx
  await session.waitUntil(() => read.rowsMatching(session, /t\d\d|=/).length > 0, 20000, 'the band')
  await session.waitForQuiet(500, 5000)
  const seen = layout(session)
  const box = session.promptBox()
  const above = session.screen().slice(0, box ? box.row - 1 : session.term.rows)
  const bandish = above.map((text, i) => ({ row: i + 1, text })).filter(line => /t\d|\d=|^[=\s]+$/.test(line.text) && line.text.trim() !== '')
  result(
    where,
    'FINDING',
    id,
    'g13,g14',
    `a band row wider than the terminal (rows laid out for 190 columns, drawn at ${seen.columns}): it is neither cut nor wrapped as a row. Each element of the row is squeezed and its own text broken over several lines, so a tag such as "t19=" is split: ${seen.bandTagsOnScreen} of ${TOTAL} tags are still whole on screen, in about ${bandish.length} rows for a tree of ${textRows(190).length}. First rows: ${bandish.slice(0, 3).map(line => `"${line.text.trim().slice(0, 60)}"`).join(' / ')}. A mod has to wrap its own rows to bodyColumns`,
    { numbers: { ...seen, rowsItTook: bandish.length, treeRows: textRows(190).length, firstRows: bandish.slice(0, 6).map(line => line.text) } },
  )
}

async function tooTall(ctx) {
  const { session, where, id } = ctx
  await session.waitUntil(() => read.rowsMatching(session, /t\d\d=/).length > 0, 20000, 'the band')
  await session.waitForQuiet(500, 5000)
  const seen = layout(session)
  const props = bandProps(session)
  const tagRows = read.rowsMatching(session, /t\d\d=/)
  const numbersSeen = tagRows.map(row => Number(/t(\d\d)=/.exec(row.text)[1]))
  const under = session.screen()[tagRows[tagRows.length - 1].row] || ''
  const inScrollback = session.scrollback().filter(text => /t\d\d=/.test(text)).length
  result(
    where,
    'FINDING',
    id,
    'g13',
    `a band taller than it may be (a tree of ${TOTAL} rows, one sample each, in a ${seen.terminalRows}-row terminal): ${tagRows.length} of its rows are on screen (t${String(numbersSeen[0]).padStart(2, '0')}-t${String(numbersSeen[numbersSeen.length - 1]).padStart(2, '0')}, rows ${tagRows[0].row}-${tagRows[tagRows.length - 1].row}), ${inScrollback} counting scrollback; the row under them reads "${under.trim().slice(0, 60)}"; the prompt box is ${seen.promptBox ? `on rows ${seen.promptBox.first}-${seen.promptBox.last}` : 'NOT ON SCREEN'}; the hook was handed maxRows ${props && props.maxRows}`,
    { numbers: { ...seen, rowsOnScreen: tagRows.length, rowsCountingScrollback: inScrollback, firstSample: numbersSeen[0], lastSample: numbersSeen[numbersSeen.length - 1], rowUnder: under.trim(), bandProps: props } },
  )
}

async function run(want, { screens }) {
  if (!want('C')) return
  const statusCard = { name: 'glyphs', manifest: cards.glyphManifest(190) }
  for (const screen of screens) {
    for (const cols of [190, 100, 60]) {
      const rows = textRows(cols)
      await withSession(
        { id: `C${SCREENS[screen].letter}.${cols}`, title: `the band card and the status line card together at ${cols} columns`, container: CONTAINER, screen, term: 'plain' },
        { cols, rows: 50, pluginDir: PROBE_MOD, preparePlugin: card({ card: 'c', rows }), ...read.withStatusLine(statusCard) },
        ctx => both(ctx, { bandRowsDrawn: rows.length }),
      )
    }
    await withSession(
      { id: `C${SCREENS[screen].letter}.wide`, title: 'a band row wider than the terminal', container: 'band', screen, term: 'plain' },
      { cols: 100, rows: 50, pluginDir: PROBE_MOD, preparePlugin: card({ card: 'c', rows: textRows(190) }) },
      tooWide,
    )
    await withSession(
      { id: `C${SCREENS[screen].letter}.tall`, title: 'a band with more rows than it may take', container: 'band', screen, term: 'plain' },
      { cols: 100, rows: 40, pluginDir: PROBE_MOD, preparePlugin: card({ card: 'c', rows: cards.samples().map(sample => [{ n: sample.n, text: sample.text, form: 't' }]) }) },
      tooTall,
    )
  }
}

module.exports = { run }
