'use strict'
// THROWAWAY SPIKE. B: the BAND container (a mod's row above the prompt box),
// drawn by the probe mod in ../probe-mod.
//
//   B1  glyph widths as Text and as plain Button labels (g01-g09, g13)
//   B2  Text colours: raw name, hex, theme key, dim, other spellings (g11)
//   B3  the tooltip substitute: a hover-revealed card (f01)
//   B4  Links: what is drawn and what a click does (f03, f05)
//   B5  a glyph that changes every 250 ms (g10)
//   B6  activation by mouse and by keyboard (f11, f12)
//   B7  $.ui.status and $.ui.toast: where each is drawn

const fs = require('node:fs')
const path = require('node:path')

const cards = require('./cards.js')
const read = require('./read.js')
const { describeCell, visible } = require('./probe-session.js')
const { result, withSession, standins, sleep } = require('./lines.js')
const { glyphLines, clickOn, describeClick, installOpeners, idOf, quote } = require('./measure-statusline.js')

const CONTAINER = 'band'
const PROBE_MOD = path.resolve(__dirname, '..', 'probe-mod')
const MOD_NAME = 'surface-probe'

/** A `preparePlugin` that writes the card into the COPY of the mod a session loads. */
const card = options => copy => fs.writeFileSync(path.join(copy, 'hooks', 'card.ts'), cards.cardFile(options))

// The debug log says "loaded" for the first load and "reloaded in N ms" for each one after a save.
const loads = session => (session.debugText().match(new RegExp(`hooks module ${MOD_NAME}@inline (?:re)?loaded`, 'g')) || []).length

/**
 * Changes the card of a running session: rewrites card.ts in the loaded copy,
 * which the engine watches and reloads. A save the watcher misses is made
 * again; false when the mod was not reloaded after four tries.
 */
async function setCard(session, options) {
  const file = path.join(session.pluginDirs[0], 'hooks', 'card.ts')
  for (let attempt = 1; attempt <= 4; attempt++) {
    const before = loads(session)
    fs.writeFileSync(file, `${cards.cardFile(options)}// save ${attempt} at ${Date.now()}\n`)
    const deadline = Date.now() + 2500
    while (Date.now() < deadline) {
      await sleep(80)
      if (loads(session) > before) {
        await session.settled()
        return true
      }
    }
  }
  return false
}

/** What the band's hook was handed, from the probe's own debug lines: the last { maxRows, bodyColumns, viewport }. */
function bandProps(session) {
  const seen = session
    .debugText()
    .split(/\r?\n/)
    .map(text => /surface-probe band (\{.*\})/.exec(text))
    .filter(Boolean)
  return seen.length > 0 ? { ...JSON.parse(seen[seen.length - 1][1]), timesDrawn: seen.length } : null
}

/** The engine's own words when it refused the probe's tree, or null. */
function refusal(session, from = 0) {
  const match = /ui\.render hook skipped: ([^\n]*)/.exec(session.debugText().slice(from))
  return match ? match[1].trim() : null
}

// ---------------------------------------------------------------------------
// B1: glyph widths
// ---------------------------------------------------------------------------

async function b1(ctx) {
  const { session, where, id } = ctx
  await session.waitFor('t01=', 20000)
  await session.waitForQuiet(400, 4000)
  const props = bandProps(session)
  const tagRows = read.rowsMatching(session, /[tb]\d\d=/)
  result(where, 'INFO', `${id}.band`, 'g13', `the band drew the glyph card in ${tagRows.length} rows (${tagRows[0].row}-${tagRows[tagRows.length - 1].row}); the hook was handed maxRows ${props && props.maxRows}, bodyColumns ${props && props.bodyColumns} of ${session.term.cols} columns`, { numbers: { rows: tagRows.length, props } })
  if (read.cellsTs === null) result(where, 'UNMEASURED', `${id}.cellsts`, 'g13', 'hooks/cells.ts could not be loaded by this Node (it needs 22.18 or later to read a .ts file), so the band\'s own count is missing from the lines below')
  glyphLines(where, `${id}.t`, await read.readGlyphs(session, 't'), { withCellsTs: true, form: ' (band, as a Text)' })
  glyphLines(where, `${id}.b`, await read.readGlyphs(session, 'b'), { withCellsTs: true, form: ' (band, as a plain Button label)' })
}

// ---------------------------------------------------------------------------
// B2: colours
// ---------------------------------------------------------------------------

const NAMES = ['red', 'green', 'yellow', 'magenta', 'cyan', 'blue', 'white', 'gray']
const HEXES = ['#d97757', '#00ff00']
const KEYS = ['text', 'claude', 'success', 'error', 'warning', 'suggestion', 'subtle', 'inactive', 'permission', 'promptBorder']
const STYLES = ['dim', 'bold', 'italic', 'underline', 'strike', 'inverse', 'bgblue', 'bghex', 'reddim', 'button', 'dimbutton', 'redbutton']
// Spellings the type's doc does not settle. Each is tried alone: one the engine refuses takes the whole tree with it.
// Five at most: the engine reloads a saved mod five times in quick succession, and the sixth save waits about ten seconds.
const DOUBTFUL = ['rgb(215,119,87)', 'ansi256(208)', '256:208', 'ansi:red', 'nosuchcolour']

async function b2(ctx, { doubtful }) {
  const { session, where, id } = ctx
  await session.waitFor('cPLAIN', 20000)
  await session.waitForQuiet(400, 4000)
  const look = token => {
    const run = session.run(token)
    return { token, cell: run ? run.first : null, look: run ? describeCell(run.first) : 'NOT ON SCREEN', sgr: read.sgrBefore(session.raw, token) }
  }
  const plain = look('cPLAIN')
  const group = (prefix, list) => list.map(name => ({ name, ...look(`${prefix}:${name}`) }))
  const names = group('n', NAMES)
  const hexes = group('s', HEXES)
  const keys = group('k', KEYS)
  const styles = group('a', STYLES)
  const numbers = list => Object.fromEntries(list.map(entry => [entry.name, { cell: entry.cell, claudeCodeSgr: entry.sgr }]))
  const same = list => list.filter(entry => entry.look === plain.look).map(entry => entry.name)

  result(
    where,
    'FINDING',
    `${id}.names`,
    'g11',
    `g11 Text colour by raw name: ${names.map(entry => `${entry.name} => ${entry.look}`).join('; ')}. A name is drawn as a colour of Claude Code's own palette, sent as ESC[${(names[0].sgr || []).slice(-1)[0]}m: not the terminal's own "red" (ESC[31m) that the status line engine prints` + (same(names).length > 0 ? ` ;; NO colour for: ${same(names).join(', ')}` : ''),
    { numbers: numbers(names) },
  )
  result(where, same(hexes).length === 0 ? 'PASS' : 'FINDING', `${id}.hex`, 'g11', `g11 Text colour by hex: ${hexes.map(entry => `${entry.name} => ${entry.look}`).join('; ')}`, { numbers: numbers(hexes) })
  result(where, 'PASS', `${id}.keys`, 'g11', `g11 Text colour by theme key (dark theme): ${keys.map(entry => `${entry.name} => ${entry.look}`).join('; ')}`, { numbers: numbers(keys) })
  result(
    where,
    'FINDING',
    `${id}.styles`,
    'g11,g12',
    `g11 dim and the other Text styles: ${styles.map(entry => `${entry.name} => ${entry.look}`).join('; ')}. dimColor is drawn as a grey foreground, not SGR 2, and wins over a colour (reddim); a plain Button's label is plain text, dim with dimColor, coloured by a Text child`,
    { numbers: numbers(styles) },
  )

  if (!doubtful) return
  const tried = []
  for (const spelling of DOUBTFUL) {
    const from = session.debugText().length
    const reloaded = await setCard(session, { card: 'b2', extra: spelling })
    if (!reloaded) {
      tried.push({ spelling, outcome: 'unmeasured', why: 'the engine did not reload the mod after four saves of card.ts' })
      continue
    }
    let outcome = null
    const deadline = Date.now() + 4000
    while (outcome === null && Date.now() < deadline) {
      await sleep(80)
      await session.settled()
      const refused = refusal(session, from)
      if (refused) outcome = { spelling, outcome: 'refused', why: refused }
      else if (session.has(`s:${spelling}`)) outcome = { spelling, outcome: 'drawn', ...look(`s:${spelling}`) }
    }
    tried.push(outcome || { spelling, outcome: 'unmeasured', why: 'neither drawn nor refused within 4 s of the reload' })
  }
  const unmeasured = tried.filter(entry => entry.outcome === 'unmeasured')
  result(
    where,
    'FINDING',
    `${id}.spellings`,
    'g11',
    `g11 other colour spellings, each tried alone by reloading the mod: ` +
      tried
        .map(entry =>
          entry.outcome === 'drawn'
            ? `${quote(entry.spelling)} drawn ${entry.look === plain.look ? 'with NO colour (plain)' : entry.look}`
            : entry.outcome === 'refused'
              ? `${quote(entry.spelling)} REFUSED, and the whole band row with it`
              : `${quote(entry.spelling)} could not be measured (${entry.why})`,
        )
        .join('; ') +
      (tried.some(entry => entry.outcome === 'refused') ? `. The engine's words: ${quote(tried.find(entry => entry.outcome === 'refused').why.slice(0, 160))}` : ''),
    { numbers: Object.fromEntries(tried.map(entry => [entry.spelling, { outcome: entry.outcome, cell: entry.cell || null, why: entry.why || null }])) },
  )
  for (const entry of unmeasured) result(where, 'UNMEASURED', `${id}.spellings`, 'g11', `colour spelling ${quote(entry.spelling)}: ${entry.why}`)
}

// ---------------------------------------------------------------------------
// B3: the tooltip substitute
// ---------------------------------------------------------------------------

const HOVER_CARDS = ['CARD-ABOVE', 'CARD-BELOW', 'CARD-BESIDE', 'CARD-FAR-ABOVE']
const HOVER_TARGETS = [
  { token: 'HA◆', card: 'CARD-ABOVE', what: 'card placed one row above its glyph (still inside the band)' },
  { token: 'HB◆', card: 'CARD-BELOW', what: 'card placed one row below its glyph (inside the band)' },
  { token: 'HC◆', card: 'CARD-BESIDE', what: 'card placed on the glyph\'s own row, to its right' },
  { token: 'HF◆', card: 'CARD-FAR-ABOVE', what: 'card placed four rows above its glyph (over the transcript, outside the band)' },
  { token: 'HD◆style', what: 'Text asking for inverse and underline while hovered' },
  { token: 'HE◆button', what: 'plain Button asking for underline while hovered' },
  { token: 'HG◆colour', what: 'Text asking for red while hovered' },
]

async function b3(ctx) {
  const { session, where, id } = ctx
  await session.waitFor('HA◆', 20000)
  await session.waitForQuiet(400, 4000)
  const neutral = session.find('HN◆neutral')
  const outcomes = []
  let report = null
  for (const target of HOVER_TARGETS) {
    await session.hover(neutral.col + 2, neutral.row)
    await sleep(350)
    await session.settled()
    const glyph = session.find(target.token)
    const before = describeCell(session.cell(glyph.col, glyph.row))
    report = await session.hover(glyph.col + 1, glyph.row)
    let shown = null
    let during = before
    const deadline = Date.now() + 1200
    while (Date.now() < deadline) {
      await sleep(40)
      await session.settled()
      const now = session.find(target.token)
      if (now) during = describeCell(session.cell(now.col, now.row))
      const cardNow = target.card ? session.find(target.card) : null
      if (cardNow) shown = cardNow
      if ((target.card && shown) || (!target.card && during !== before)) break
    }
    const others = HOVER_CARDS.filter(name => name !== target.card && session.has(name))
    // Leaving: does the card go away again?
    await session.hover(neutral.col + 2, neutral.row)
    await sleep(500)
    await session.settled()
    const after = session.find(target.token)
    outcomes.push({
      ...target,
      glyphAt: { col: glyph.col, row: glyph.row },
      cardAt: shown ? { col: shown.col, row: shown.row, rowsFromGlyph: shown.row - glyph.row, colsFromGlyph: shown.col - glyph.col } : null,
      styleBefore: before,
      styleDuring: during,
      styleAfterLeaving: after ? describeCell(session.cell(after.col, after.row)) : null,
      cardGoneAfterLeaving: target.card ? !session.has(target.card) : null,
      otherCardsShown: others,
    })
  }
  const props = bandProps(session)
  const mouse = session.modes().mouse
  const worked = outcomes.filter(outcome => (outcome.card ? outcome.cardAt !== null : outcome.styleDuring !== outcome.styleBefore))
  const describe = outcome =>
    outcome.card
      ? `${outcome.what}: ${outcome.cardAt ? `APPEARS (${outcome.cardAt.rowsFromGlyph} rows, ${outcome.cardAt.colsFromGlyph} columns from the glyph${outcome.cardGoneAfterLeaving ? ', gone when the pointer leaves' : ', STAYS when the pointer leaves'})` : 'does NOT appear'}`
      : `${outcome.what}: ${outcome.styleDuring === outcome.styleBefore ? 'NO change' : `${outcome.styleBefore} -> ${outcome.styleDuring}`}`
  result(
    where,
    'FINDING',
    `${id}.hover`,
    'f01',
    (mouse === 'any'
      ? `f01 hover card (keyed Box, absolute child, hover reveals it): the session asked for pointer motion (tracking "any"); a motion report over each target gives: `
      : `f01 hover card: the session asked for NO mouse reports (tracking "${mouse}"), so a real terminal tells it nothing about the pointer; motion reports sent anyway give: `) +
      outcomes.map(describe).join('; ') +
      `. ${worked.length} of ${outcomes.length} hover effects showed. The band is ${read.rowsMatching(session, /H[A-N]◆|hover row|row three/).length} rows high`,
    { numbers: { mouseTracking: mouse, wouldARealTerminalSendMotion: report ? report.wouldARealTerminalSendIt : null, worked: worked.length, of: outcomes.length, outcomes, bandProps: props } },
  )

  // The keyboard has no hover: does focusing the Button stand in for it?
  await session.keys('ctrl+x', 'tab')
  await sleep(300)
  await session.settled()
  const ring = session.highlighted().map(run => run.text.trim()).filter(Boolean)
  const cardsWithFocus = HOVER_CARDS.filter(name => session.has(name))
  const button = session.run('HE◆button')
  result(
    where,
    'FINDING',
    `${id}.focus`,
    'f01,f11',
    `f01 by keyboard: ctrl+x tab puts the ring on ${ring.length > 0 ? ring.map(quote).join(', ') : 'nothing'}; the focused Button is drawn ${button ? describeCell(button.first) : '(not found)'}; hover cards shown by focus: ${cardsWithFocus.length > 0 ? cardsWithFocus.join(', ') : 'none'}. Only Buttons take the ring, and the ring reveals no hover card: a keyboard user never sees one`,
    { numbers: { ring, cardsWithFocus, focusedButton: button ? button.first : null } },
  )
  await session.key('esc')
}

// ---------------------------------------------------------------------------
// B4: Links
// ---------------------------------------------------------------------------

const BAND_LINKS = [
  { token: 'LWEB', href: 'https://example.com/band-link?x=1' },
  { token: 'LHTTP', href: 'http://example.com/band-http' },
  { token: 'LFILE', href: 'file:///tmp/surface-probe-file.txt' },
  { token: 'LCTL', href: 'claudectl://open//tmp' },
]

async function b4(ctx, options = {}) {
  const { session, where, id } = ctx
  await session.waitFor('LWEB', 20000)
  await session.waitForQuiet(400, 4000)
  const arrived = session.osc8().filter(link => link.opens)
  // An address written out after its label may be broken over two rows of the band: look for it with the breaks taken out.
  const squeezed = session.screen().join('').replace(/\s+/g, '')
  const rows = BAND_LINKS.map(link => {
    const run = session.run(link.token)
    return {
      ...link,
      osc8Sent: arrived.some(other => other.uri === link.href),
      cellLink: run && run.first.link ? run.first.link.uri : null,
      look: run ? describeCell({ ...run.first, link: null }) : 'NOT ON SCREEN',
      addressDrawnAsText: squeezed.includes(link.href),
    }
  })
  const bare = { href: 'https://example.com/no-label', osc8Sent: arrived.some(other => other.uri === 'https://example.com/no-label'), drawn: squeezed.includes('https://example.com/no-label') }
  if (!options.clicksOnly) {
    result(
      where,
      'FINDING',
      `${id}.draw`,
      'f03,f05,g12',
      `a mod's Link in the band: ` +
        rows.map(row => `${row.token} (${row.href}): ${row.osc8Sent ? `OSC 8 with the exact address, label ${row.look}` : `NO OSC 8, label ${row.look}`}${row.addressDrawnAsText ? ', and the address written out after the label' : ', address not written out'}`).join('; ') +
        `; a Link with no label: ${bare.drawn ? 'the address is its text' : 'NOT DRAWN'}${bare.osc8Sent ? ', as an OSC 8 link' : ', no OSC 8'}`,
      { numbers: { links: Object.fromEntries(rows.map(row => [row.token, row])), noLabel: bare, bandRows: read.rowsMatching(session, /LWEB|LHTTP|LFILE|LCTL|example\.com|claudectl:/).length } },
    )
  }
  if (!options.clicks) return
  const clicks = []
  for (const [token, modifiers] of options.clicks) {
    clicks.push(await clickOn(session, token, modifiers))
    await session.key('esc')
    await sleep(350)
  }
  const mouse = session.modes().mouse
  result(
    where,
    'FINDING',
    `${id}.click`,
    'f03,f05,f12',
    (mouse === 'none'
      ? 'the session asked for NO mouse reports: a real terminal sends none and handles a click on an OSC 8 link itself, which this model cannot show. Reports sent anyway: '
      : `the session has the mouse (tracking "${mouse}"). With ${options.opener}: `) + clicks.map(describeClick).join(' ;; '),
    { numbers: { mouseTracking: mouse, opener: options.opener, clicks } },
  )
}

// ---------------------------------------------------------------------------
// B5: the spinner
// ---------------------------------------------------------------------------

async function b5(ctx, periodMs) {
  const { session, where, id } = ctx
  await session.waitFor(/SPIN. TICK\d+/, 20000)
  await sleep(600)
  await session.settled()
  const WINDOW = 6000
  // Every screen state, as each chunk of the child's output lands on the model.
  const states = []
  let last = null
  const began = Date.now()
  const listener = session.term.onWriteParsed(() => {
    const found = session.find(/SPIN. TICK\d+/)
    const now = found ? found.text : null
    if (now !== null && now !== last) {
      states.push({ atMs: Date.now() - began, text: now })
      last = now
    }
  })
  const bytes = session.mark()
  const draws = bandProps(session).timesDrawn
  await sleep(WINDOW)
  await session.settled()
  listener.dispose()
  const ticks = states.map(state => Number(/TICK(\d+)/.exec(state.text)[1]))
  const gaps = states.slice(1).map((state, i) => state.atMs - states[i].atMs)
  const span = ticks.length > 1 ? ticks[ticks.length - 1] - ticks[0] : 0
  const sorted = [...gaps].sort((a, b) => a - b)
  const numbers = {
    periodMs,
    windowMs: WINDOW,
    statesOnScreen: states.length,
    redrawsPerSecond: states.length > 1 ? Number(((states.length - 1) / ((states[states.length - 1].atMs - states[0].atMs) / 1000)).toFixed(2)) : 0,
    ticksCountedByTheMod: span,
    ticksNeverDrawn: Math.max(0, span - (states.length - 1)),
    medianMsBetweenRedraws: sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null,
    shortestMs: sorted.length > 0 ? sorted[0] : null,
    longestMs: sorted.length > 0 ? sorted[sorted.length - 1] : null,
    hookRunsInWindow: bandProps(session).timesDrawn - draws,
    bytesWrittenInWindow: session.mark() - bytes,
    framesSeen: [...new Set(states.map(state => state.text.slice(4, 5)))],
  }
  const asked = 1000 / periodMs
  const kept = numbers.redrawsPerSecond >= asked * 0.9
  result(
    where,
    kept ? 'PASS' : 'FINDING',
    id,
    'g10',
    `g10 spinner in the band ($.clock.every(${periodMs}) writing $.state, ${asked} changes a second asked): ${numbers.redrawsPerSecond} redraws a second seen on screen over ${WINDOW / 1000} s (median ${numbers.medianMsBetweenRedraws} ms apart, ${numbers.shortestMs}-${numbers.longestMs} ms); the mod counted ${span} ticks, ${numbers.ticksNeverDrawn} never reached the screen; the render hook ran ${numbers.hookRunsInWindow} times; ${numbers.bytesWrittenInWindow} bytes written; frames ${numbers.framesSeen.join(' ')}`,
    { numbers },
  )
}

// ---------------------------------------------------------------------------
// B6: activation
// ---------------------------------------------------------------------------

async function b6(ctx) {
  const { session, where, id } = ctx
  await session.waitFor('PRESSED0', 20000)
  await session.waitForQuiet(300, 3000)
  const pressed = () => Number((session.find(/PRESSED\d+/) || { text: 'PRESSED-1' }).text.slice(7))
  const mouse = session.modes().mouse

  const button = session.find('[ Press ]')
  const before = describeCell(session.cell(button.col + 2, button.row))
  await session.hover(button.col + 3, button.row)
  await sleep(400)
  await session.settled()
  const hovered = describeCell(session.cell(button.col + 2, button.row))

  const click = await session.clickOn('[ Press ]')
  await sleep(700)
  await session.settled()
  const afterClick = pressed()
  result(
    where,
    (mouse === 'none') === (afterClick === 0) ? 'PASS' : 'FINDING',
    `${id}.mouse`,
    'f12',
    mouse === 'none'
      ? `f12 activate with the mouse: the session asked for no mouse reports; a click report sent anyway pressed the Button ${afterClick} time(s) (expected 0: on this screen the terminal keeps the mouse). Confirms tests/live/spike.live.js C3`
      : `f12 activate with the mouse: a left click on [ Press ] pressed it ${afterClick} time(s) (tracking "${mouse}"); under the pointer the Button is drawn ${hovered} (before: ${before}). Confirms tests/live/spike.live.js B3 and E10`,
    { numbers: { mouseTracking: mouse, pressesAfterOneClick: afterClick, styleBefore: before, styleUnderPointer: hovered, reportWouldBeSent: click.wouldARealTerminalSendIt } },
  )

  await session.key('esc')
  await session.keys('ctrl+x', 'tab')
  await sleep(300)
  const ring = session.highlighted().map(run => run.text.trim()).filter(Boolean)
  await session.key('enter')
  await sleep(700)
  await session.settled()
  const afterKeys = pressed()
  await session.key('esc')
  result(
    where,
    afterKeys === afterClick + 1 ? 'PASS' : 'FINDING',
    `${id}.keys`,
    'f11',
    `f11 activate with the keyboard: ctrl+x tab put the ring on ${ring.map(quote).join(', ') || 'nothing'}; Enter pressed it ${afterKeys - afterClick} time(s). Confirms tests/live/spike.live.js A6-A7 and C4`,
    { numbers: { ring, pressesByEnter: afterKeys - afterClick } },
  )
}

// ---------------------------------------------------------------------------
// B7: $.ui.status and $.ui.toast
// ---------------------------------------------------------------------------

/** The rows that frame the bottom of the screen, by what they hold. */
function landmarks(session) {
  const box = session.promptBox()
  const row = pattern => (read.rowsMatching(session, pattern)[0] || { row: null }).row
  return {
    bandRow: row(/say {2}s: status/),
    promptBoxRow: box ? box.row : null,
    statusLineRow: row(/STATUSLINE-ROW-ONE/),
    modeHintRow: row(/⏵⏵/),
    terminalRows: session.term.rows,
  }
}

const relative = (row, marks) =>
  row === null
    ? 'not on screen'
    : `row ${row}` +
      (marks.promptBoxRow !== null ? `, ${row > marks.promptBoxRow ? `${row - marks.promptBoxRow} below` : `${marks.promptBoxRow - row} above`} the prompt row` : '') +
      (marks.statusLineRow !== null ? `, ${row === marks.statusLineRow ? 'ON' : row > marks.statusLineRow ? `${row - marks.statusLineRow} below` : `${marks.statusLineRow - row} above`} the status line's row` : '') +
      (marks.modeHintRow !== null ? `, ${row === marks.modeHintRow ? 'ON' : row > marks.modeHintRow ? `${row - marks.modeHintRow} below` : `${marks.modeHintRow - row} above`} the mode hint's row` : '')

async function b7(ctx) {
  const { session, where, id } = ctx
  await session.waitFor('SAID-', 20000)
  await session.waitFor('STATUSLINE-ROW-ONE', 15000)
  await session.waitForQuiet(400, 4000)
  const press = async (key, said) => {
    await session.key('esc')
    await session.keys('ctrl+x', 'tab')
    await sleep(250)
    await session.key(key)
    await session.waitFor(`SAID${said}`, 8000)
    await sleep(350)
    await session.settled()
  }
  const startMarks = landmarks(session)

  // $.ui.status with a plain text.
  await press('s', 'S')
  const plain = session.run('probe status PLAIN')
  const marks = landmarks(session)
  const plainRowText = plain ? session.screen()[plain.row - 1].trim() : null
  result(
    where,
    'FINDING',
    `${id}.status`,
    'extra:ui.status',
    plain
      ? `$.ui.status("probe status PLAIN") is drawn as ${quote(plainRowText)}: ${relative(plain.row, marks)}; in ${describeCell(plain.first)}. Top to bottom: ${[['band', marks.bandRow], ['prompt', marks.promptBoxRow], ['status line command', marks.statusLineRow], ['mod status', plain.row], ['mode hint', marks.modeHintRow]].filter(([, row]) => row !== null).sort((a, b) => a[1] - b[1]).map(([name, row]) => `${name} row ${row}`).join(', ')} (before the call: prompt row ${startMarks.promptBoxRow}, status line command row ${startMarks.statusLineRow}, mode hint row ${startMarks.modeHintRow})`
      : '$.ui.status("probe status PLAIN") was called (the Button answered) but the text is NOT on screen',
    { numbers: { at: plain ? { col: plain.col, row: plain.row } : null, rowText: plainRowText, cell: plain ? plain.first : null, landmarks: marks, landmarksBefore: startMarks } },
  )

  // The same call with a colour and a link in the text.
  await press('c', 'C')
  const red = session.run('REDPART')
  const link = session.run('LINKPART')
  const statusRow = red ? session.screen()[red.row - 1] : ''
  const isRed = Boolean(red && red.first.fg !== (plain ? plain.first.fg : null))
  const isLink = Boolean(link && link.first.link)
  const showsBytes = /\[31m/.test(statusRow)
  result(
    where,
    isRed || isLink ? 'PASS' : 'FINDING',
    `${id}.status-styled`,
    'extra:ui.status,g11,f05',
    `$.ui.status with ESC[31m…ESC[39m and an OSC 8 link in its text: the coloured part is ${isRed ? `coloured (${describeCell(red.first)})` : `NOT coloured (${red ? describeCell(red.first) : 'not on screen'})`}, the linked part is ${isLink ? `a link to ${link.first.link.uri}` : 'NOT a link'}` + (showsBytes ? `; the escape bytes are drawn as text: ${quote(statusRow.trim().slice(0, 110))}` : ''),
    { numbers: { red: red ? red.first : null, link: link ? link.first : null, rowText: statusRow.trim(), osc8ForTheStatusAddress: session.osc8().some(other => other.uri === 'https://example.com/status-link') } },
  )

  // A toast on the notification bar.
  const waitToast = async text => {
    const deadline = Date.now() + 9000
    while (Date.now() < deadline) {
      await sleep(60)
      await session.settled()
      const run = session.run(text)
      if (run) return run
    }
    return null
  }
  const describeToast = (run, name) => {
    if (!run) return { text: `${name} never appeared within 9 s`, numbers: null }
    const now = landmarks(session)
    const rowText = session.screen()[run.row - 1]
    const boxed = /[╭│╰]/.test(session.screen()[run.row - 2] || '') || /[╭│╰]/.test(rowText)
    return {
      text: `${name} is drawn at ${relative(run.row, now)}, column ${run.col} of ${session.term.cols}, ${boxed ? 'inside a box with the mod\'s name' : `as one line: ${quote(rowText.trim().slice(-70))}`}, in ${describeCell(run.first)}`,
      numbers: { at: { col: run.col, row: run.row }, boxed, rowText: rowText.trim(), cell: run.first, landmarks: now },
    }
  }
  await press('b', 'B')
  const bar = describeToast(await waitToast('probe toast BAR'), '$.ui.toast(text, { place: "bar" })')
  await session.waitForGone('probe toast BAR', 9000).catch(() => {})
  await press('t', 'T')
  const float = describeToast(await waitToast('probe toast FLOAT'), '$.ui.toast(text)')
  result(where, 'FINDING', `${id}.toast`, 'extra:ui.toast', `${float.text} ;; ${bar.text}`, { numbers: { toast: float.numbers, barToast: bar.numbers } })

  await press('u', 'U')
  await sleep(500)
  result(where, session.has('probe status') ? 'FINDING' : 'PASS', `${id}.status-clear`, 'extra:ui.status', `$.ui.status(undefined) ${session.has('probe status') ? 'did NOT remove the row' : 'removes the row'}`, { numbers: { landmarks: landmarks(session) } })
}

// ---------------------------------------------------------------------------
// The cases
// ---------------------------------------------------------------------------

async function run(want, { screens, terms }) {
  const mod = options => ({ pluginDir: PROBE_MOD, preparePlugin: card(options) })

  if (want('B1')) {
    for (const screen of screens) {
      for (const term of terms) {
        await withSession({ id: idOf('B1', screen, term), title: 'glyph widths: every sample of g01-g09 as a Text and as a plain Button label', container: CONTAINER, screen, term }, { cols: 190, rows: 50, ...mod({ card: 'b1', rows: cards.bandRows(190) }) }, b1)
      }
    }
  }

  if (want('B2')) {
    for (const screen of screens) {
      for (const term of terms) {
        await withSession({ id: idOf('B2', screen, term), title: 'Text colours and styles', container: CONTAINER, screen, term }, { cols: 190, rows: 40, ...mod({ card: 'b2' }) }, ctx => b2(ctx, { doubtful: term === 'plain' }))
      }
    }
  }

  if (want('B3')) {
    for (const screen of screens) {
      await withSession({ id: idOf('B3', screen, 'plain'), title: 'the tooltip substitute: a card revealed by hover', container: CONTAINER, screen, term: 'plain' }, { cols: 120, rows: 40, ...mod({ card: 'b3' }) }, b3)
    }
  }

  if (want('B4')) {
    const all = [
      ['LWEB', {}],
      ['LWEB', { ctrl: true }],
      ['LWEB', { alt: true }],
      ['LHTTP', { ctrl: true }],
      ['LFILE', { ctrl: true }],
      ['LCTL', { ctrl: true }],
    ]
    for (const screen of screens) {
      for (const term of terms) {
        const clicks = screen === 'fullscreen' ? { clicks: all.slice(0, 2), opener: 'no display and no $BROWSER (a headless Linux)' } : {}
        await withSession({ id: idOf('B4', screen, term), title: 'Links: https, http, file and claudectl addresses', container: CONTAINER, screen, term }, { cols: 190, rows: 40, ...mod({ card: 'b4' }), prepare: installOpeners }, ctx => b4(ctx, clicks))
      }
    }
    const opener = 'DISPLAY set and a stand-in xdg-open first on PATH'
    for (const term of terms) {
      if (!screens.includes('fullscreen')) continue
      await withSession({ id: idOf('B4', 'fullscreen', term, '.xdg'), title: `Links: what a click does, with ${opener}`, container: CONTAINER, screen: 'fullscreen', term }, { cols: 190, rows: 40, ...mod({ card: 'b4' }), prepare: installOpeners, env: { DISPLAY: ':0' } }, ctx => b4(ctx, { clicksOnly: true, clicks: all, opener }))
    }
    if (screens.includes('classic')) {
      await withSession({ id: idOf('B4', 'classic', 'plain', '.xdg'), title: 'Links: what a click does on the classic screen', container: CONTAINER, screen: 'classic', term: 'plain' }, { cols: 190, rows: 40, ...mod({ card: 'b4' }), prepare: installOpeners, env: { DISPLAY: ':0' } }, ctx => b4(ctx, { clicksOnly: true, clicks: all.slice(0, 2), opener }))
    }
  }

  if (want('B5')) {
    for (const screen of screens) {
      for (const periodMs of [250, 50, 20]) {
        await withSession({ id: idOf('B5', screen, 'plain', `.${periodMs}ms`), title: `a glyph that changes every ${periodMs} ms`, container: CONTAINER, screen, term: 'plain' }, { cols: 120, rows: 40, ...mod({ card: 'b5', periodMs }) }, ctx => b5(ctx, periodMs))
      }
    }
  }

  if (want('B6')) {
    for (const screen of screens) {
      await withSession({ id: idOf('B6', screen, 'plain'), title: 'one Button: mouse and keyboard', container: CONTAINER, screen, term: 'plain' }, { cols: 120, rows: 40, ...mod({ card: 'b6' }) }, b6)
    }
  }

  if (want('B7')) {
    for (const screen of screens) {
      await withSession(
        { id: idOf('B7', screen, 'plain'), title: '$.ui.status and $.ui.toast, with a one-row status line also set', container: CONTAINER, screen, term: 'plain' },
        { cols: 120, rows: 40, ...mod({ card: 'b7' }), ...read.withStatusLine({ name: 'one-row', lines: ['STATUSLINE-ROW-ONE'] }) },
        b7,
      )
    }
  }
}

module.exports = { run, PROBE_MOD, card, setCard, bandProps, refusal }
