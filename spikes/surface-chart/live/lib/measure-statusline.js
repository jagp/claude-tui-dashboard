'use strict'
// THROWAWAY SPIKE. A: the STATUS LINE container (the `statusLine` command's
// output, drawn under the prompt box).
//
//   A1  glyph widths (g01-g09, g13, g14)    the real engine, a temporary manifest
//   A2  colours and the link look (g11, g12) the real engine, plus raw styles
//   A3  links and tooltips (f01, f03, f05)   OSC 8: what arrives, what a click does
//   A4  the spinner (g10)                    how often the command runs and is redrawn
//   A5  rows and cutting (g13, g14)          how many rows, what happens to a wide row

const cards = require('./cards.js')
const read = require('./read.js')
const { describeCell, visible } = require('./probe-session.js')
const { result, withSession, turn, standins, sleep, SCREENS, TERMS } = require('./lines.js')

const CONTAINER = 'statusline'
const letterOf = screen => SCREENS[screen].letter
const idOf = (measure, screen, term, more = '') => `${measure}${letterOf(screen)}${term === 'plain' ? '' : `-${term}`}${more}`
const quote = text => `"${text}"`

// Programs a desktop would open an address with. Installed as stand-ins on
// the session's PATH: each only writes down how it was started.
const OPENERS = ['xdg-open', 'open', 'gio', 'gnome-open', 'kde-open', 'wslview', 'sensible-browser', 'x-www-browser', 'www-browser', 'firefox', 'google-chrome', 'chromium', 'code', 'explorer.exe', 'cmd.exe', 'powershell.exe', 'rundll32', 'start']
const installOpeners = dirs => standins.install(dirs.bin, Object.fromEntries(OPENERS.map(name => [name, {}])))

// ---------------------------------------------------------------------------
// A1 (and B1 through glyphLines): glyph widths
// ---------------------------------------------------------------------------

/**
 * Writes the result lines of a glyph card: one per family, then g13.
 * Shared with the band (B1), which adds its own cells.ts count.
 */
function glyphLines(where, id, readings, { withCellsTs, form }) {
  const families = cards.ASPECTS.glyphs.filter(family => cards.GLYPH_FAMILIES.includes(family.id))
  for (const family of families) {
    const mine = readings.filter(reading => reading.family === family.id)
    const off = mine.filter(reading => !read.agrees(reading, withCellsTs))
    const numbers = Object.fromEntries(
      mine.map(reading => [
        reading.text,
        {
          codePoints: reading.codePoints,
          cellWidth: reading.cellWidth,
          ...(withCellsTs ? { cellsTs: reading.cellsTs } : {}),
          claudeCodeLaysOut: reading.laid,
          cursorSetAgainAfterIt: reading.resync,
          bytesArrivedUnchanged: reading.streamWhole,
          ownWidth: reading.own,
          markerOffset: reading.live,
          glyphOnScreen: reading.held,
        },
      ]),
    )
    if (off.length === 0) {
      const widths = [...new Set(mine.map(reading => reading.cellWidth))].join(' or ')
      result(where, 'PASS', `${id}.${family.id}`, family.id, `${family.id} ${family.name}${form}: all ${mine.length} samples take ${widths} cell(s) by every count (cellWidth${withCellsTs ? ', cells.ts' : ''}, Claude Code's layout, both terminal models), bytes unchanged, glyph whole`, { numbers })
      continue
    }
    const groups = read.groupBySignature(off, withCellsTs)
    result(
      where,
      'FINDING',
      `${id}.${family.id}`,
      family.id,
      `${family.id} ${family.name}${form}: ${off.length} of ${mine.length} samples do not get the same cells by every count. ` + groups.map(group => `${group.samples.join(' ')} => ${group.signature}`).join(' ;; '),
      { numbers, evidence: off.slice(0, 3).map(reading => ({ sample: reading.text, bytesClaudeCodeSent: reading.streamBytes })) },
    )
  }
  // g13: does anything shift? The marker after each sample, against the column the contract predicts.
  const seen = readings.filter(reading => reading.live.unicode11 !== null)
  const shifted = model => seen.filter(reading => reading.live[model] !== reading.cellWidth)
  const clipped = model => seen.filter(reading => reading.held[model] !== 'whole')
  const gap = seen.filter(reading => reading.own.unicode11 < reading.live.unicode11)
  const text =
    `g13 fixed width${form}: of ${readings.length} samples, the marker stands where cellWidth says for ${seen.length - shifted('unicode11').length} on the unicode11 model and ${seen.length - shifted('clusters').length} on the clusters model` +
    (shifted('unicode11').length > 0 ? ` (off on unicode11: ${shifted('unicode11').map(reading => `${reading.text} +${reading.live.unicode11} not +${reading.cellWidth}`).join(', ')})` : '') +
    (shifted('clusters').length > 0 ? ` (off on clusters: ${shifted('clusters').map(reading => `${reading.text} +${reading.live.clusters} not +${reading.cellWidth}`).join(', ')})` : '') +
    `; glyph cut by the next character on unicode11: ${clipped('unicode11').length > 0 ? clipped('unicode11').map(reading => reading.text).join(' ') : 'none'}, on clusters: ${clipped('clusters').length > 0 ? clipped('clusters').map(reading => reading.text).join(' ') : 'none'}` +
    `; a blank cell left before the marker on unicode11: ${gap.length > 0 ? gap.map(reading => reading.text).join(' ') : 'none'}` +
    (readings.length - seen.length > 0 ? `; NOT ON SCREEN: ${readings.filter(reading => reading.live.unicode11 === null).map(reading => reading.n).join(' ')}` : '')
  const clean = shifted('unicode11').length + shifted('clusters').length + clipped('unicode11').length + clipped('clusters').length + gap.length === 0 && seen.length === readings.length
  result(where, clean ? 'PASS' : 'FINDING', `${id}.g13`, 'g13', text, {
    numbers: {
      samples: readings.length,
      onScreen: seen.length,
      markerWhereCellWidthSays: { unicode11: seen.length - shifted('unicode11').length, clusters: seen.length - shifted('clusters').length },
      glyphCut: { unicode11: clipped('unicode11').map(reading => reading.text), clusters: clipped('clusters').map(reading => reading.text) },
      blankCellBeforeMarker: { unicode11: gap.map(reading => reading.text) },
      cursorSetAgainAfter: readings.filter(reading => reading.resync).map(reading => reading.text),
    },
  })
}

async function a1(ctx) {
  const { session, where, id } = ctx
  await session.waitFor('q01=', 20000)
  await session.waitForQuiet(400, 4000)

  // What the real engine printed for the manifest, before Claude Code touched it.
  const printed = read.lastStdout(session)
  const list = cards.samples()
  const changedByEngine = list.filter(sample => !printed.includes(`q${sample.n}=${sample.text}|`))
  result(
    where,
    changedByEngine.length === 0 ? 'PASS' : 'FINDING',
    `${id}.engine`,
    'g01-g09',
    changedByEngine.length === 0
      ? `the real engine (statusline.js, $DASHBOARD_JSON = a temporary manifest of ${list.length} label atoms) printed every sample byte for byte between its tag and marker; Claude Code ran it ${read.runsOf(session).length} time(s)`
      : `the real engine changed ${changedByEngine.length} sample(s) on the way out: ${changedByEngine.map(sample => sample.text).join(' ')}`,
    { numbers: { samples: list.length, engineRuns: read.runsOf(session).length, rowsPrinted: printed.split('\n').filter(Boolean).length }, shows: 'what the ENGINE printed (its stdout), before Claude Code drew it' },
  )

  const readings = await read.readGlyphs(session, 'q')
  glyphLines(where, id, readings, { withCellsTs: false, form: '' })

  // g14: a label longer than its atom, cut by the engine to "…".
  const cuts = cards.CUTS.map(cut => {
    const found = read.entry(session.term, `${cut.tag}=`)
    return { ...cut, onScreen: found ? found.text : null, cells: found ? found.cells : null }
  })
  // Blank cells are left out of the comparison: the unicode11 model leaves one after each "❤️" (see g02).
  const bare = text => String(text).replace(/ /g, '')
  const cutOff = cuts.filter(cut => cut.cells !== cut.width || bare(cut.onScreen) !== bare(cut.shows))
  result(
    where,
    cutOff.length === 0 ? 'PASS' : 'FINDING',
    `${id}.g14`,
    'g14',
    cutOff.length === 0
      ? `g14 cut to …: a label longer than its atom arrives cut by the engine and still takes exactly the atom's cells: ${cuts.map(cut => `${quote(cut.text)} in ${cut.width} cells shows ${quote(cut.shows)}`).join(', ')}`
      : `g14 cut to …: ${cutOff.map(cut => `${quote(cut.text)} in ${cut.width} cells: engine ${quote(cut.shows)}, on screen ${quote(String(cut.onScreen))} taking ${cut.cells} cells`).join('; ')}`,
    { numbers: Object.fromEntries(cuts.map(cut => [cut.text + '@' + cut.width, { engineShows: cut.shows, onScreen: cut.onScreen, cells: cut.cells }])) },
  )
}

// ---------------------------------------------------------------------------
// A2: colours and the link look
// ---------------------------------------------------------------------------

async function a2(ctx) {
  const { session, where, id } = ctx
  await session.waitFor('Cnone', 20000)
  await session.waitForQuiet(400, 4000)
  const printed = read.lastStdout(session)
  const base = session.run('Cnone')
  const { tokens } = cards.colourManifest()

  const readToken = token => {
    const run = session.run(token)
    return {
      sentSgr: read.sgrBefore(printed, token),
      arrivedSgr: read.sgrBefore(session.raw, token),
      cell: run ? run.first : null,
      look: run ? describeCell(run.first) : 'NOT ON SCREEN',
    }
  }

  const baseLook = describeCell(base.first)
  result(where, 'INFO', `${id}.base`, 'g11', `uncoloured status line text is drawn: ${baseLook} (Claude Code's own grey for the status line, not SGR 2)`, { numbers: { cell: base.first } })

  // g11: the manifest's colours.
  const colours = tokens.filter(entry => !entry.dress).map(entry => ({ ...entry, ...readToken(entry.token) }))
  const lost = colours.filter(entry => entry.colour !== '' && entry.look === baseLook)
  result(
    where,
    lost.length === 0 ? 'PASS' : 'FINDING',
    `${id}.g11`,
    'g11',
    `g11 colours: ` +
      colours
        .filter(entry => entry.colour !== '')
        .map(entry => `${entry.colour}: engine ESC[${(entry.sentSgr || []).join(' ESC[')}m, Claude Code sends ESC[${(entry.arrivedSgr || []).join('m ESC[')}m, cell ${entry.look}`)
        .join('; ') +
      (lost.length > 0 ? ` ;; NO DIFFERENCE from uncoloured text: ${lost.map(entry => entry.colour).join(', ')}` : ''),
    { numbers: Object.fromEntries(colours.map(entry => [entry.colour || '(none)', { engineSgr: entry.sentSgr, claudeCodeSgr: entry.arrivedSgr, cell: entry.cell }])) },
  )

  // g12: the link look (underline, cyan), which the engine paints itself.
  const links = tokens.filter(entry => entry.dress).map(entry => ({ ...entry, ...readToken(entry.token) }))
  const plainLink = links.find(entry => entry.token === 'Clink')
  const hasLook = plainLink.cell && plainLink.cell.underline && plainLink.cell.fg !== base.first.fg
  result(
    where,
    hasLook ? 'PASS' : 'FINDING',
    `${id}.g12`,
    'g12',
    `g12 link look: ` +
      links.map(entry => `${entry.token.slice(1)} (dress link${entry.colour ? `, ${entry.colour}` : ''}): engine ESC[${(entry.sentSgr || []).join(' ESC[')}m, cell ${describeCell({ ...entry.cell, link: null })}`).join('; ') +
      (hasLook ? '' : ' ;; the underline or the cyan did NOT arrive') +
      `. The look is paint only: the link under it ${plainLink.cell && plainLink.cell.link ? `arrived too (${plainLink.cell.link.uri})` : 'did NOT arrive here (a tooltip address, see A3), so the mark looks like a link and is none'}`,
    { numbers: Object.fromEntries(links.map(entry => [entry.token, { engineSgr: entry.sentSgr, claudeCodeSgr: entry.arrivedSgr, cell: entry.cell }])) },
  )

  // Beyond the manifest: other SGR styles, printed raw.
  const styles = cards.RAW_STYLES.map(style => ({ ...style, ...readToken(style.token) }))
  const dropped = styles.filter(style => style.look === baseLook)
  result(
    where,
    'FINDING',
    `${id}.sgr`,
    'extra:other-sgr-styles',
    `other SGR styles a raw status line command prints (a manifest cannot ask for them): ` +
      styles.map(style => `ESC[${style.open}m ${style.token.slice(1)}: ${style.look === baseLook ? 'DROPPED (drawn as plain status text)' : `cell ${style.look}`}`).join('; ') +
      (styles.find(style => style.token === 'Rrgb').cell && !styles.find(style => style.token === 'Rrgb').cell.fg.startsWith('#') ? '. A 24-bit colour does NOT arrive as sent here: Claude Code sends the nearest of the 256 colours' : ''),
    { numbers: Object.fromEntries(styles.map(style => [style.open, { claudeCodeSgr: style.arrivedSgr, cell: style.cell, dropped: style.look === baseLook }])), evidence: { dropped: dropped.map(style => style.open) } },
  )

  // Sequences that are neither a style nor a link.
  const oscBodies = session.escapes().filter(escape => escape.kind === 'OSC').map(escape => escape.body)
  const move = session.find('Omove')
  const clip = session.find('Oclip')
  const withoutOsc = session.raw.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
  const others = {
    title: oscBodies.some(body => body.includes('SURFACE-CARD-TITLE')),
    clipboard: session.clipboardWrites().some(write => write.text === 'surface-card'),
    cursorRight: Boolean(move && clip && move.row === clip.row && move.col - (clip.col + 'Oclip'.length) > 1),
    eraseLine: !session.has('Rbold'),
    bell: withoutOsc.includes('\x07'),
  }
  const passed = Object.entries(others).filter(([, reached]) => reached).map(([name]) => name)
  result(
    where,
    passed.length === 0 ? 'PASS' : 'FINDING',
    `${id}.other`,
    'extra:other-escapes',
    passed.length === 0
      ? 'sequences that are neither a style nor a link do not reach the terminal from a status line command: window title (OSC 0), clipboard write (OSC 52), cursor move, erase line and BEL were all dropped; the text after each is drawn'
      : `REACHED the terminal from a status line command: ${passed.join(', ')} (dropped: ${Object.entries(others).filter(([, reached]) => !reached).map(([name]) => name).join(', ') || 'none'})`,
    { numbers: others },
  )
}

// ---------------------------------------------------------------------------
// A3: links and tooltips
// ---------------------------------------------------------------------------

/** Every OSC 8 link in a text: [{ uri, text }]. */
function linksIn(text) {
  const found = []
  const pattern = /\x1b\]8;[^;]*;([^\x07\x1b]+)(?:\x07|\x1b\\)([\s\S]*?)\x1b\]8;;(?:\x07|\x1b\\)/g
  for (const match of text.matchAll(pattern)) found.push({ uri: match[1], text: match[2].replace(/\x1b\[[0-9;]*m/g, '') })
  return found
}

/** One click on a token, and everything that followed within 1.6 s. */
async function clickOn(session, token, modifiers) {
  const hit = session.find(token)
  if (!hit) return { token, modifiers, onScreen: false }
  const calls = standins.calls(session.dirs.bin).length
  const debug = session.debugText().length
  // A notice of the same words as one already on screen is not a "new row": count them.
  const notices = () => session.scrollback().filter(text => /Couldn't open/.test(text)).length
  const noticesBefore = notices()
  const report = await session.mouse(hit.col + 1, hit.row, modifiers)
  const rows = await session.watch(1600)
  return {
    token,
    modifiers,
    onScreen: true,
    reportSent: report,
    // The footer's own hints come and go with every key and click: not an effect of the link.
    newRows: rows.filter(text => !/^[─━]+$/.test(text) && !/⏵⏵|\/effort|for agents|shift\+tab/.test(text)),
    couldNotOpenNotices: notices() - noticesBefore,
    openers: standins.calls(session.dirs.bin).slice(calls).map(call => ({ program: call.name, argv: call.argv })),
    debug: session
      .debugText()
      .slice(debug)
      .split(/\r?\n/)
      .filter(text => /open|browser|link|url/i.test(text) && !/StatusLine \[/.test(text))
      .map(text => text.slice(25, 260)),
  }
}

const modifierName = modifiers => (Object.keys(modifiers).length === 0 ? 'plain click' : `${Object.keys(modifiers).join('+')}+click`)

const describeClick = click =>
  !click.onScreen
    ? `${click.token}: not on screen`
    : `${modifierName(click.modifiers)} on ${click.token}: ` +
      (click.openers.length > 0
        ? `Claude Code STARTED ${click.openers.map(opener => `${opener.program} ${opener.argv.join(' ')}`).join(' and ')}`
        : click.newRows.length > 0
          ? `no program started; new on screen: ${click.newRows.map(quote).join(' / ')}`
          : click.couldNotOpenNotices > 0
            ? 'no program started; Claude Code said again that it could not open the browser'
            : 'nothing (no program started, nothing new on screen)')

async function a3(ctx, options = {}) {
  const { session, where, id } = ctx
  await session.waitFor('Lnone', 20000)
  await session.waitForQuiet(400, 4000)
  const printed = read.lastStdout(session)
  const sent = linksIn(printed)
  const arrived = session.osc8().filter(link => link.opens)

  const rows = sent.map(link => {
    const run = session.run(link.text)
    const reached = arrived.filter(other => other.uri === link.uri)
    return {
      token: link.text,
      sent: link.uri,
      scheme: /^[a-z][a-z0-9+.-]*:/i.exec(link.uri)[0].toLowerCase(),
      arrivedExact: reached.length > 0,
      arrivedParams: reached.length > 0 ? reached[0].params : null,
      arrivedTerminator: reached.length > 0 ? reached[0].terminator : null,
      cellLink: run && run.first.link ? run.first.link.uri : null,
      linkReadable: Boolean(run && run.first.link !== undefined),
      look: run ? describeCell({ ...run.first, link: null }) : 'NOT ON SCREEN',
    }
  })
  if (!options.clicksOnly) {
    const kept = rows.filter(row => row.arrivedExact)
    const droppedRows = rows.filter(row => !row.arrivedExact)
    const schemes = list => [...new Set(list.map(row => row.scheme))].join(' ')
    result(
      where,
      droppedRows.length === 0 ? 'PASS' : 'FINDING',
      `${id}.osc8`,
      'f01,f03,f05',
      `OSC 8 links the status line command printed: ${rows.length}. ` +
        `Reached the terminal with the exact address: ${kept.length} (${schemes(kept) || 'none'}${kept.length > 0 ? `; Claude Code adds "${kept[0].arrivedParams.replace(/=.*/, '=…')}" and ends the sequence with ${kept[0].arrivedTerminator}; the screen model's cell holds the same address for ${kept.filter(row => row.cellLink === row.sent).length} of them` : ''}). ` +
        `DROPPED by Claude Code, text drawn with no link: ${droppedRows.length}${droppedRows.length > 0 ? ` (${schemes(droppedRows)}): ${droppedRows.map(row => `${row.token} ${row.sent}`).join(', ')}` : ''}`,
      { numbers: Object.fromEntries(rows.map(row => [row.token, row])), evidence: { engineOutput: visible(printed.split('\n')[0]).slice(0, 900) } },
    )

    // The three controls of the chart, each by the address the engine prints for it.
    const of = token => rows.find(row => row.token === token)
    const verdict = row => (row.arrivedExact ? `ARRIVES (${row.sent})` : `is DROPPED (${row.sent})`)
    const kind = (...tokens) => (tokens.every(token => of(token).arrivedExact) ? 'PASS' : 'FINDING')
    result(where, kind('Ltip'), `${id}.f01`, 'f01', `f01 hover tooltip: the engine's tooltip is an OSC 8 link whose address is the text; that address ${verdict(of('Ltip'))}. A tooltip is drawn by the terminal program on hover: this model cannot show one.`, { numbers: of('Ltip'), shows: 'what Claude Code SENDS. Whether a tooltip appears is the terminal program\'s doing: needs a real terminal.' })
    result(where, kind('Lfolder', 'Lopen'), `${id}.f03`, 'f03', `f03 open a folder: the engine's folder link ${verdict(of('Lfolder'))}; the claudectl://open link ${verdict(of('Lopen'))}`, { numbers: { folder: of('Lfolder'), open: of('Lopen') } })
    result(where, kind('Lweb', 'Lboth'), `${id}.f05`, 'f05', `f05 open a web link: the engine's https link ${verdict(of('Lweb'))}; the same link with a tooltip ${verdict(of('Lboth'))}`, { numbers: { web: of('Lweb'), tipWeb: of('Lboth') } })
    result(where, kind('Lcopy'), `${id}.f02`, 'f02', `f02 copy the session id: the engine's claudectl://copy link ${verdict(of('Lcopy'))}`, { numbers: of('Lcopy') })
  }

  if (options.clicks === undefined) return

  // What a click on a link cell does.
  const clicks = []
  for (const [token, modifiers] of options.clicks) {
    clicks.push(await clickOn(session, token, modifiers))
    await session.key('esc')
    await sleep(350)
  }
  const mouse = session.modes().mouse
  const acted = clicks.filter(click => click.onScreen && (click.openers.length > 0 || click.newRows.length > 0 || click.couldNotOpenNotices > 0))
  result(
    where,
    'FINDING',
    `${id}.click`,
    'f03,f05,f12',
    (mouse === 'none'
      ? `the session asked for NO mouse reports (mouse tracking "none"): a real terminal sends none and handles a click on a link itself, which this model cannot show. The reports were sent anyway: `
      : `the session has the mouse (tracking "${mouse}"), so a click goes to Claude Code, not to the terminal's own link handling. With ${options.opener}: `) + clicks.map(describeClick).join(' ;; '),
    { numbers: { mouseTracking: mouse, opener: options.opener, clicksThatDidSomething: acted.length, clicks }, evidence: clicks.map(click => ({ token: click.token, modifiers: click.modifiers, address: (rows.find(row => row.token === click.token) || {}).sent || null, arrived: (rows.find(row => row.token === click.token) || {}).arrivedExact })) },
  )

  if (options.hover) {
    const hit = session.find(options.hover)
    if (hit) {
      const before = describeCell(session.cell(hit.col, hit.row))
      const report = await session.hover(hit.col + 1, hit.row)
      const rowsSeen = await session.watch(900)
      const after = describeCell(session.cell(hit.col, hit.row))
      result(
        where,
        rowsSeen.length === 0 && before === after ? 'PASS' : 'FINDING',
        `${id}.hover`,
        'f01',
        `pointer moved over the link ${options.hover} (a motion report${report.wouldARealTerminalSendIt ? '' : ', which a real terminal would not send here'}): ` +
          (rowsSeen.length === 0 && before === after ? 'Claude Code draws nothing of its own for it (no card, no change of style). A tooltip, if any, is the terminal program\'s.' : `the cell went from ${before} to ${after}; new on screen: ${rowsSeen.map(quote).join(' / ') || 'nothing'}`),
        { numbers: { before, after, newRows: rowsSeen, report } },
      )
    }
  }
}

const different = list => new Set(list).size

/** One line: under this terminal name, which kinds of address reach the terminal. */
async function a3who(ctx) {
  const { session, where, id } = ctx
  await session.waitFor('Lnone', 20000)
  await session.waitForQuiet(400, 4000)
  const arrived = session.osc8().filter(link => link.opens).map(link => link.uri)
  const sent = linksIn(read.lastStdout(session))
  const of = token => sent.find(link => link.text === token).uri
  const reached = { tooltip: arrived.includes(of('Ltip')), folder: arrived.includes(of('Lfolder')), copy: arrived.includes(of('Lcopy')), file: arrived.includes(of('Sfile')), web: arrived.includes(of('Lweb')) }
  const all = Object.values(reached).every(Boolean)
  result(
    where,
    all ? 'PASS' : 'FINDING',
    id,
    'f01,f02,f03,f05',
    `who gets which link address: here the web address ${reached.web ? 'arrives' : 'is DROPPED'}; the tooltip address (claudectl://tip/…) ${reached.tooltip ? 'arrives' : 'is DROPPED'}; open-folder (claudectl://open/…) ${reached.folder ? 'arrives' : 'is DROPPED'}; copy (claudectl://copy/…) ${reached.copy ? 'arrives' : 'is DROPPED'}; a file:// address ${reached.file ? 'arrives' : 'is DROPPED'}. ${different(arrived.filter(uri => sent.some(link => link.uri === uri)))} of the ${different(sent.map(link => link.uri))} different addresses printed arrive`,
    { numbers: { reached, differentAddressesPrinted: different(sent.map(link => link.uri)), differentAddressesArrived: different(arrived.filter(uri => sent.some(link => link.uri === uri))) } },
  )
}

// ---------------------------------------------------------------------------
// A4: the spinner
// ---------------------------------------------------------------------------

/** Samples the frame after "SPIN=" on screen for `ms`; returns each change with its time. */
async function watchFrame(session, ms) {
  const changes = []
  let last = null
  const began = Date.now()
  while (Date.now() - began < ms) {
    await sleep(20)
    await session.settled()
    const found = read.entry(session.term, 'SPIN=')
    const frame = found ? found.text : null
    if (frame !== last) {
      changes.push({ atMs: Date.now() - began, frame })
      last = frame
    }
  }
  return changes
}

const median = values => (values.length === 0 ? null : [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)])

async function a4(ctx, setting) {
  const { session, where, id } = ctx
  await session.waitFor('SPIN=', 20000)
  await sleep(1200)
  const WINDOW = 6500
  const before = read.runsOf(session).length
  const bytes = session.mark()
  const changes = await watchFrame(session, WINDOW)
  const runs = read.runsOf(session).slice(before)
  const gaps = runs.slice(1).map((run, i) => run.at - runs[i].at)
  const frameGaps = changes.slice(1).map((change, i) => change.atMs - changes[i].atMs)
  const numbers = {
    setting,
    windowMs: WINDOW,
    runsAtStart: before,
    runsInWindow: runs.length,
    medianMsBetweenRuns: median(gaps),
    frameChangesOnScreen: Math.max(0, changes.length - 1),
    medianMsBetweenFrames: median(frameGaps),
    framesSeen: changes.map(change => change.frame),
    bytesWrittenInWindow: session.mark() - bytes,
    commandTookMs: median(read.runsOf(session).map(run => run.tookMs)),
  }
  const named = setting.refreshInterval === undefined ? 'no refreshInterval' : `refreshInterval ${setting.refreshInterval}`
  const moving = numbers.frameChangesOnScreen > 0
  let text = `g10 spinner, ${named}: while idle for ${WINDOW / 1000} s the command ran ${runs.length} time(s)` + (gaps.length > 0 ? `, ${numbers.medianMsBetweenRuns} ms apart` : '') + `; the frame on screen changed ${numbers.frameChangesOnScreen} time(s)` + (frameGaps.length > 0 ? `, ${numbers.medianMsBetweenFrames} ms apart (${numbers.framesSeen.slice(0, 6).join(' ')})` : ` (stayed ${numbers.framesSeen[0]})`) + `; ${numbers.bytesWrittenInWindow} bytes written to the terminal meanwhile; one run of the engine through the card took ${numbers.commandTookMs} ms`
  if (setting.refreshInterval === undefined) {
    // What does make it run again, with no interval set?
    const idleRuns = read.runsOf(session).length
    await session.type('x')
    await sleep(900)
    const afterTyping = read.runsOf(session).length - idleRuns
    await session.key('backspace')
    await turn(ctx, 'hi')
    await sleep(900)
    const afterTurn = read.runsOf(session).length - idleRuns - afterTyping
    numbers.runsAfterTypingOneCharacter = afterTyping
    numbers.runsAfterOneTurn = afterTurn
    text += `. With no interval the command is run by events only: typing a character ran it ${afterTyping} time(s), a whole turn ${afterTurn} time(s)`
  }
  if (setting.refreshInterval !== undefined && setting.refreshInterval < 1 && runs.length === 0) text += '. A value under 1 is not honoured: it is the same as none, so one frame a second is the fastest this spinner goes'
  result(where, moving && setting.refreshInterval >= 1 ? 'PASS' : 'FINDING', id, 'g10', text, { numbers })
}

// ---------------------------------------------------------------------------
// A5: rows and cutting
// ---------------------------------------------------------------------------

// What each A5 session saw when far more lines were sent than fit: gathered for the limit's own line.
const limits = []

function rulerRows(session) {
  return session
    .screen()
    .map((text, i) => ({ row: i + 1, text }))
    .filter(row => /R\d\d:/.test(row.text))
}

function describeRulers(session, linesSent) {
  const rows = rulerRows(session)
  const box = session.promptBox()
  const widths = rows.map(row => row.text.trimStart().length)
  const first = rows[0]
  const numbersSeen = rows.map(row => Number(/R(\d\d):/.exec(row.text)[1]))
  const inScrollback = session.scrollback().filter(text => /R\d\d:/.test(text)).length
  return {
    linesSent,
    columns: session.term.cols,
    terminalRows: session.term.rows,
    rowsOnScreen: rows.length,
    rowsInScrollbackAndScreen: inScrollback,
    firstRow: first ? first.row : null,
    lastRow: rows.length > 0 ? rows[rows.length - 1].row : null,
    promptBoxRow: box ? box.row : null,
    firstRuler: numbersSeen[0] === undefined ? null : numbersSeen[0],
    lastRuler: numbersSeen.length > 0 ? numbersSeen[numbersSeen.length - 1] : null,
    inOrderOneRowEach: numbersSeen.every((n, i) => i === 0 || n === numbersSeen[i - 1] + 1),
    leftPadCells: first ? first.text.length - first.text.trimStart().length : null,
    textCells: widths.length > 0 ? Math.max(...widths) : null,
    lastColumnUsed: first ? first.text.length : null,
    endsWithEllipsis: rows.length > 0 && rows.every(row => row.text.endsWith('…')),
    lastScaleMark: first ? Number((first.text.match(/(\d+)[^\d]*$/) || [])[1]) : null,
  }
}

async function a5(ctx, { many }) {
  const { session, where, id } = ctx
  await session.waitUntil(() => rulerRows(session).length > 0, 20000, 'the ruler rows of the status line')
  await session.waitForQuiet(400, 4000)
  const few = describeRulers(session, 12)

  // The same session, a card of many more lines than the screen has rows.
  read.writeCard(session.dirs, { name: 'rows-many', lines: cards.rulerLines(many) })
  const from = read.runsOf(session).length
  await session.waitUntil(() => read.runsOf(session).length > from + 1, 8000, 'the status line command to run again with the long card')
  await session.waitForQuiet(500, 5000)
  const lots = describeRulers(session, many)

  limits.push({ screen: where.screen, terminalRows: lots.terminalRows, columns: lots.columns, linesSent: many, rowsDrawn: lots.rowsOnScreen, promptBoxOnScreen: lots.promptBoxRow !== null })
  const cut = few.endsWithEllipsis ? `cut at the row's edge and ended with "…" (${few.textCells} of the terminal's ${few.columns} cells hold text, after ${few.leftPadCells} blank cells on the left; the last mark of the ruler still readable is ${few.lastScaleMark})` : `NOT cut with "…" (${few.textCells} cells of text)`
  result(
    where,
    'FINDING',
    `${id}.rows`,
    'g13,g14',
    `rows and cutting at ${few.columns} columns (${few.terminalRows} rows): 12 lines sent, ${few.rowsOnScreen} drawn, one row each, rows ${few.firstRow}-${few.lastRow}, prompt box on row ${few.promptBoxRow}; a line of 250 cells is ${cut}; nothing wraps (${few.inOrderOneRowEach ? 'every row is the next line' : 'ROWS OUT OF ORDER'}). ` +
      `${many} lines sent: ${lots.rowsOnScreen} on screen (R${String(lots.firstRuler).padStart(2, '0')}-R${String(lots.lastRuler).padStart(2, '0')}), ${lots.rowsInScrollbackAndScreen} counting scrollback, prompt box ${lots.promptBoxRow === null ? 'NOT ON SCREEN (pushed off the top)' : `on row ${lots.promptBoxRow}`}`,
    { numbers: { twelveLines: few, manyLines: lots } },
  )
}

async function a5props(ctx) {
  const { session, where, id } = ctx
  await session.waitUntil(() => rulerRows(session).length > 0, 20000, 'the ruler rows of the status line')
  await session.waitForQuiet(400, 4000)
  const seen = session
    .debugText()
    .split(/\r?\n/)
    .map(text => /surface-probe statusline (\{.*\})/.exec(text))
    .filter(Boolean)
    .map(match => JSON.parse(match[1]))
  const last = seen[seen.length - 1]
  const rows = describeRulers(session, 12)
  if (!last) {
    result(where, 'UNMEASURED', id, 'g13', 'the StatusLine site was never asked of the probe mod (no "surface-probe statusline" line in the debug log), so its props could not be read')
    return
  }
  result(
    where,
    'FINDING',
    id,
    'g13',
    `the StatusLine site as a mod sees it (a hook that only passes on): maxRows ${last.maxRows}, columns ${last.columns} of the terminal's ${session.term.cols}, the command's text ${last.textRows} line(s); with the hook in place ${rows.rowsOnScreen} of 12 rows are drawn. maxRows is the cut for a tree a MOD answers; the command's own output is not cut at it`,
    { numbers: { props: last, onScreen: rows, timesAsked: seen.length } },
  )
}

// ---------------------------------------------------------------------------
// The cases
// ---------------------------------------------------------------------------

async function run(want, { screens, terms }) {
  const glyphCard = { name: 'glyphs', manifest: cards.glyphManifest(190) }
  const colourCard = { name: 'colours', manifest: cards.colourManifest().manifest, env: { CLAUDECTL_PLATFORM: 'unix' }, lines: [cards.rawStyleLine()] }
  const linkCard = { name: 'links', manifest: cards.linkManifest().manifest, env: { CLAUDECTL_PLATFORM: 'unix' }, lines: [cards.rawLinkLine()] }
  const spinCard = { name: 'spinner', manifest: cards.spinnerManifest() }

  if (want('A1')) {
    for (const screen of screens) {
      for (const term of terms) {
        await withSession({ id: idOf('A1', screen, term), title: 'glyph widths: every sample of g01-g09 through the real engine', container: CONTAINER, screen, term }, { cols: 190, rows: 50, ...read.withStatusLine(glyphCard) }, a1)
      }
    }
  }

  if (want('A2')) {
    for (const screen of screens) {
      for (const term of terms) {
        await withSession({ id: idOf('A2', screen, term), title: 'colours, the link look, and what else a status line may carry', container: CONTAINER, screen, term }, { cols: 190, rows: 40, ...read.withStatusLine(colourCard) }, a2)
      }
    }
  }

  if (want('A3')) {
    const all = [
      ['Lweb', {}],
      ['Lweb', { ctrl: true }],
      ['Lweb', { alt: true }],
      ['Lweb', { shift: true }],
      ['Ltip', { ctrl: true }],
      ['Lfolder', { ctrl: true }],
      ['Lopen', { ctrl: true }],
      ['Sfile', { ctrl: true }],
    ]
    for (const screen of screens) {
      for (const term of terms) {
        // Drawn; and clicked with no way to open anything (no display, no $BROWSER).
        const clicks = screen === 'fullscreen' ? { clicks: all.slice(0, 5), opener: 'no display and no $BROWSER (a headless Linux)', hover: 'Lweb' } : {}
        await withSession(
          { id: idOf('A3', screen, term), title: 'links: which OSC 8 addresses arrive', container: CONTAINER, screen, term },
          { cols: 190, rows: 40, ...read.withStatusLine(linkCard), prepare: dirs => (installOpeners(dirs), read.writeCard(dirs, linkCard)) },
          ctx => a3(ctx, clicks),
        )
      }
    }
    // The other names a session may be given: one line each, on the fullscreen screen (the classic one drops the same).
    for (const term of Object.keys(TERMS).filter(name => TERMS[name].only === 'A3')) {
      if (!terms.includes('plain')) continue
      const screen = screens.includes('fullscreen') ? 'fullscreen' : screens[0]
      await withSession({ id: idOf('A3', screen, term, '.who'), title: 'links: who gets an address that is not a web address', container: CONTAINER, screen, term }, { cols: 190, rows: 40, ...read.withStatusLine(linkCard) }, a3who)
    }
    // Clicked with an opener at hand: a display (so xdg-open), or $BROWSER.
    const withOpener = [
      { more: '.xdg', env: () => ({ DISPLAY: ':0' }), opener: 'DISPLAY set and a stand-in xdg-open first on PATH' },
      { more: '.browser', env: dirs => ({ BROWSER: `${dirs.bin}/firefox` }), opener: '$BROWSER naming a stand-in program' },
    ]
    for (const term of terms) {
      for (const variant of withOpener) {
        if (term === 'vscode' && variant.more === '.browser') continue
        if (!screens.includes('fullscreen')) continue
        await withSession(
          { id: idOf('A3', 'fullscreen', term, variant.more), title: `links: what a click does, with ${variant.opener}`, container: CONTAINER, screen: 'fullscreen', term },
          { cols: 190, rows: 40, ...read.withStatusLine(linkCard), prepare: dirs => (installOpeners(dirs), read.writeCard(dirs, linkCard)), env: variant.env },
          ctx => a3(ctx, { clicksOnly: true, clicks: all, opener: variant.opener }),
        )
      }
    }
    if (screens.includes('classic')) {
      await withSession(
        { id: idOf('A3', 'classic', 'plain', '.xdg'), title: 'links: what a click does on the classic screen', container: CONTAINER, screen: 'classic', term: 'plain' },
        { cols: 190, rows: 40, ...read.withStatusLine(linkCard), prepare: dirs => (installOpeners(dirs), read.writeCard(dirs, linkCard)), env: () => ({ DISPLAY: ':0' }) },
        ctx => a3(ctx, { clicksOnly: true, clicks: all.slice(0, 3), opener: 'DISPLAY set and a stand-in xdg-open first on PATH' }),
      )
    }
  }

  if (want('A4')) {
    const settings = [{}, { refreshInterval: 1 }, { refreshInterval: 2 }, { refreshInterval: 0.5 }]
    for (const screen of screens) {
      for (const setting of settings) {
        const more = setting.refreshInterval === undefined ? '.none' : `.${setting.refreshInterval}s`
        await withSession(
          { id: idOf('A4', screen, 'plain', more), title: `the spinner: the engine's placeholder frame, statusLine ${JSON.stringify(setting)}`, container: CONTAINER, screen, term: 'plain' },
          { cols: 120, rows: 40, ...read.withStatusLine(spinCard, setting) },
          ctx => a4(ctx, setting),
        )
      }
    }
  }

  if (want('A5')) {
    const rowsCard = { name: 'rows', lines: cards.rulerLines(12) }
    for (const screen of screens) {
      for (const cols of [190, 100, 60]) {
        await withSession(
          { id: idOf('A5', screen, 'plain', `.${cols}`), title: `rows and cutting at ${cols} columns`, container: CONTAINER, screen, term: 'plain' },
          { cols, rows: 40, ...read.withStatusLine(rowsCard, { refreshInterval: 1 }) },
          ctx => a5(ctx, { many: 100 }),
        )
      }
    }
    // The row limit against the terminal's height (fullscreen keeps the prompt on screen).
    if (screens.includes('fullscreen')) {
      for (const rows of [24, 50]) {
        await withSession(
          { id: idOf('A5', 'fullscreen', 'plain', `.h${rows}`), title: `the row limit in a terminal ${rows} rows high`, container: CONTAINER, screen: 'fullscreen', term: 'plain' },
          { cols: 100, rows, ...read.withStatusLine(rowsCard, { refreshInterval: 1 }) },
          ctx => a5(ctx, { many: 100 }),
        )
      }
    }
    for (const screen of screens) {
      const mine = limits.filter(limit => limit.screen === screen)
      if (mine.length === 0) continue
      const heights = [...new Map(mine.map(limit => [limit.terminalRows, limit])).values()].sort((a, b) => a.terminalRows - b.terminalRows)
      const halfLess5 = heights.every(limit => limit.rowsDrawn === Math.floor(limit.terminalRows / 2) - 5)
      const allLess5 = heights.every(limit => limit.rowsDrawn === limit.terminalRows - 5)
      result(
        { container: CONTAINER, screen, term: 'plain' },
        'FINDING',
        idOf('A5', screen, 'plain', '.limit'),
        'g13',
        `the most rows a status line gets on the ${screen} screen, 100 lines sent: ${heights.map(limit => `${limit.rowsDrawn} of a ${limit.terminalRows}-row terminal`).join(', ')}` +
          (halfLess5 ? ': half the terminal\'s rows less 5 (the prompt box, the hint rows), the same at every width; the prompt box stays on screen' : allLess5 ? ': the terminal\'s rows less 5, and the prompt box is pushed off the top of the screen' : '') +
          '. The documented five rows are the cut for a tree a mod answers at the StatusLine site, not for the command\'s output',
        { numbers: { perSession: mine, rule: halfLess5 ? 'floor(rows / 2) - 5' : allLess5 ? 'rows - 5' : null } },
      )
    }
    for (const screen of screens) {
      await withSession(
        { id: idOf('A5', screen, 'plain', '.site'), title: 'the StatusLine site\'s props, read by a mod that only passes on', container: CONTAINER, screen, term: 'plain' },
        { cols: 100, rows: 40, ...read.withStatusLine(rowsCard), pluginDir: require('./measure-band.js').PROBE_MOD, preparePlugin: require('./measure-band.js').card({ card: 'none' }) },
        a5props,
      )
    }
  }
}

module.exports = { run, glyphLines, clickOn, describeClick, modifierName, installOpeners, linksIn, OPENERS, idOf, quote }
