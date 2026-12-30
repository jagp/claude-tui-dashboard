import { expect, test } from 'claude-code/testing'

import {
  ENGINE_ENV,
  HANDLER_ENV,
  classify,
  handlerArgv,
  handlerTimeoutMs,
  isDrawable,
  isEffort,
  isModelChoice,
  isWebAddress,
  stripHidden,
} from './actions'
import {
  MAX_PIECES,
  MAX_WEIGHT,
  checkLayout,
  groupParts,
  keepRows,
  normalizeLayout,
  shows,
  wrapRows,
} from './bar'
import { cellWidth } from './cells'
import { paint, xtermHex } from './colors'
import { SAMPLE_LAYOUT } from './layout.fixture'
import { epochSeconds } from './payload'
import { currentEntry, rowEntries, rowKey } from './press'

test('cellWidth: an approximation of the contract cellWidth', () => {
  expect(cellWidth('')).toBe(0)
  expect(cellWidth('abc 42%')).toBe(7)
  // At or below U+2E7F: one cell each.
  expect(cellWidth('▅●◐│Σ→⏱⑂✔')).toBe(9)
  // Above U+2E7F: two cells each.
  expect(cellWidth('🏆')).toBe(2)
  expect(cellWidth('📁 x')).toBe(4)
  expect(cellWidth('[📒]')).toBe(4)
  expect(cellWidth('日本')).toBe(4)
  // U+FE0F and the zero-width joiner are left out of the count.
  expect(cellWidth('⏱\uFE0F')).toBe(1)
  expect(cellWidth('👩\u200D💻')).toBe(4)
  // Combining marks, variation selectors and controls take no cell.
  expect(cellWidth('e\u0301')).toBe(1)
  expect(cellWidth('a\u{E0100}')).toBe(1)
  expect(cellWidth('a\u001b\u0007b')).toBe(2)
})

test('xtermHex: the standard 256-colour table', () => {
  expect(xtermHex(0)).toBe('#000000')
  expect(xtermHex(1)).toBe('#800000')
  expect(xtermHex(7)).toBe('#c0c0c0')
  expect(xtermHex(9)).toBe('#ff0000')
  expect(xtermHex(15)).toBe('#ffffff')
  expect(xtermHex(16)).toBe('#000000')
  expect(xtermHex(75)).toBe('#5fafff')
  expect(xtermHex(196)).toBe('#ff0000')
  expect(xtermHex(208)).toBe('#ff8700')
  expect(xtermHex(231)).toBe('#ffffff')
  expect(xtermHex(232)).toBe('#080808')
  expect(xtermHex(244)).toBe('#808080')
  expect(xtermHex(255)).toBe('#eeeeee')
  expect(xtermHex(256)).toBeNull()
  expect(xtermHex(-1)).toBeNull()
  expect(xtermHex(1.5)).toBeNull()
  expect(xtermHex(Number.NaN)).toBeNull()
})

test('paint: the engine colour names become Text props', () => {
  expect(paint('')).toEqual({})
  expect(paint('dim')).toEqual({ dimColor: true })
  for (const name of ['red', 'green', 'yellow', 'magenta', 'cyan']) {
    expect(paint(name)).toEqual({ color: name })
  }
  expect(paint('256:75')).toEqual({ color: '#5fafff' })
  expect(paint('256:999')).toEqual({})
  expect(paint('256:7x')).toEqual({})
  expect(paint('256:')).toEqual({})
  expect(paint('blue')).toEqual({})
  expect(paint('#ff0000')).toEqual({})
  expect(paint('constructor')).toEqual({})
})

test('epochSeconds: an ISO 8601 stamp in epoch seconds, or nothing', () => {
  expect(epochSeconds('1970-01-01T00:00:00Z')).toBe(0)
  expect(epochSeconds('2026-12-30T10:15:30Z')).toBe(1798625730)
  expect(epochSeconds('2026-12-30T10:15:30.250Z')).toBe(1798625730)
  expect(epochSeconds('2026-12-30T12:15:30+02:00')).toBe(1798625730)
  expect(epochSeconds('2026-12-30T05:45:30-0430')).toBe(1798625730)
  expect(epochSeconds('2024-02-29T00:00:00Z')).toBe(1709164800)
  expect(epochSeconds('2026-12-30')).toBeUndefined()
  expect(epochSeconds('2026-13-30T10:15:30Z')).toBeUndefined()
  expect(epochSeconds('2026-12-30T10:15:30')).toBeUndefined()
  expect(epochSeconds('tomorrow')).toBeUndefined()
  expect(epochSeconds(1798625730)).toBeUndefined()
  expect(epochSeconds(undefined)).toBeUndefined()
})

test('classify: only the exact shapes run', () => {
  // A mark may open a row; the row, not the mark, sets or compacts.
  expect(classify('claudectl://model/pick')).toEqual({ kind: 'row', row: 'model' })
  expect(classify('CLAUDECTL://Effort/pick')).toEqual({ kind: 'row', row: 'effort' })
  expect(classify('claudectl://compact/')).toEqual({ kind: 'row', row: 'compact' })
  expect(classify('claudectl://copy/a%20b%2Fc')).toEqual({ kind: 'copy', text: 'a b/c' })
  expect(classify('claudectl://open/C:/Users/dev/My%20Dir')).toEqual({
    kind: 'program',
    verb: 'open',
    uri: 'claudectl://open/C:/Users/dev/My%20Dir',
  })
  expect(classify('claudectl://spawn/C:/x/prompt/a%20b').kind).toBe('program')
  expect(classify('claudectl://vsexplorer/home/u/x').kind).toBe('program')

  for (const refused of [
    '',
    'javascript:alert(1)',
    'file:///C:/x',
    'https://example.com/',
    // A model or a level named by the layout itself: never from a mark.
    'claudectl://model/opus',
    'claudectl://model/fable',
    'claudectl://model/default',
    'claudectl://effort/max',
    'claudectl://effort/low',
    'claudectl://model/gpt-9',
    'claudectl://model/Pick',
    'claudectl://model/pick/',
    'claudectl://model/pick?x=1',
    'claudectl://model/',
    'claudectl://effort/ultra',
    'claudectl://effort/pick#x',
    'claudectl://compact/now',
    'claudectl://compact',
    // The tip verb, whole: its /do/ form hides another action.
    'claudectl://tip/hello',
    'claudectl://tip/x/do/claudectl%3A%2F%2Fopen%2FC%3A%2Fx',
    'claudectl://tip/x/do/https%3A%2F%2Fexample.com%2F',
    'claudectl://copy/%E0%A4%A',
    `claudectl://copy/${'a'.repeat(4097)}`,
    'claudectl://copy/',
    // One line only, and nothing that hides or reorders what is pasted.
    'claudectl://copy/a%1Bb',
    'claudectl://copy/a%0Ab',
    'claudectl://copy/a%0Db',
    'claudectl://copy/rm%20-rf%20x%0D%0A',
    'claudectl://copy/a%09b',
    'claudectl://copy/a%E2%80%A8b',
    'claudectl://copy/a%E2%80%A9b',
    'claudectl://copy/abc%E2%80%AEdef',
    'claudectl://copy/abc%E2%81%A6def',
    'claudectl://copy/a%C2%85b',
    'claudectl://open/C:/x" -Command calc',
    'claudectl://open/C:/x"',
    'claudectl://spawn/C:/x/prompt/a b',
    'claudectl://open/C:/x\ty',
    'claudectl://open/C:/x\u0000y',
    'claudectl://open/C:/x\u00a0y',
    `claudectl://open/${'a'.repeat(8192)}`,
    'claudectl://open/',
    'claudectl://run/calc',
    'claudectl:/open/C:/x',
    ' claudectl://compact/',
    'xclaudectl://compact/',
  ]) {
    expect(classify(refused).kind).toBe('refused')
    expect(isDrawable(refused)).toBe(refused === 'https://example.com/')
  }
  expect(classify(42 as unknown as string).kind).toBe('refused')
  expect(isDrawable('claudectl://model/pick')).toBe(true)
  expect(isDrawable('claudectl://copy/abc')).toBe(true)
})

test('the choices a row may run, and the test switches a run blanks', () => {
  for (const name of ['default', 'haiku', 'sonnet', 'opus', 'fable']) {
    expect(isModelChoice(name)).toBe(true)
  }
  for (const name of ['pick', 'gpt-9', 'Opus', '', 'constructor']) {
    expect(isModelChoice(name)).toBe(false)
  }
  for (const level of ['low', 'medium', 'high', 'xhigh', 'max']) {
    expect(isEffort(level)).toBe(true)
  }
  for (const level of ['pick', 'ultra', 'High', '']) {
    expect(isEffort(level)).toBe(false)
  }
  expect(HANDLER_ENV).toEqual({
    CLAUDECTL_DRYRUN: '',
    CLAUDECTL_LAUNCHER: '',
    CLAUDECTL_CODE: '',
    CLAUDECTL_OS: '',
  })
  expect(ENGINE_ENV).toEqual({ CLAUDECTL_PLATFORM: '' })
})

test('a row: its entries, the one the session is on, its keys', () => {
  const choices = { model: ['haiku', 'sonnet', 'opus', 'default'], effort: ['low', 'high'] }
  expect(rowEntries('model', choices)).toEqual(choices.model)
  expect(rowEntries('effort', choices)).toEqual(choices.effort)
  expect(rowEntries('compact', choices)).toEqual(['now'])

  const known = { model: 'claude-Sonnet-5-6[1m]', effort: 'high' }
  expect(currentEntry('model', choices.model, known)).toBe('sonnet')
  expect(currentEntry('effort', choices.effort, known)).toBe('high')
  expect(currentEntry('compact', ['now'], known)).toBeUndefined()
  expect(currentEntry('model', choices.model, { model: null, effort: null })).toBeUndefined()
  expect(currentEntry('model', ['default'], { model: 'default', effort: null })).toBeUndefined()
  expect(currentEntry('effort', choices.effort, { model: null, effort: 'max' })).toBeUndefined()

  expect(rowKey('model', 'opus')).toBe('pick:model:opus')
  expect(rowKey('compact', 'now')).toBe('pick:compact:now')
  expect(rowKey('effort', undefined)).toBe('pick:close')
})

test('handlerArgv: the action is one element, per platform', () => {
  const action = 'claudectl://open/C:/Users/dev/My%20Dir'
  expect(handlerArgv('windows', 'C:\\p', action)).toEqual([
    'powershell.exe',
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    'C:\\p/statusline/claudectl-handler.ps1',
    action,
  ])
  expect(handlerArgv('unix', '/p', action)).toEqual([
    'node',
    '/p/statusline/claudectl-handler.js',
    action,
  ])
  expect(handlerArgv('other', '/p', action)[0]).toBe('node')
})

test('normalizeLayout: keeps a v1 layout with rows, declines the rest', () => {
  expect(normalizeLayout(SAMPLE_LAYOUT)).toEqual(SAMPLE_LAYOUT)
  expect(normalizeLayout({ v: 1, error: 'x' })).toBeNull()
  expect(normalizeLayout({ v: 2, rows: [] })).toBeNull()
  expect(normalizeLayout({ v: 1, rows: 'no' })).toBeNull()
  expect(normalizeLayout(null)).toBeNull()
  expect(normalizeLayout('text')).toBeNull()
  expect(normalizeLayout([])).toBeNull()

  // What is not the contract's shape is dropped or blanked, never kept.
  const odd = normalizeLayout({
    v: 1,
    platform: 7,
    choices: { model: ['opus', 3, 'gpt-9', 'pick', 'opus'], effort: 'high' },
    rows: [
      null,
      { items: 'x' },
      {
        items: [
          { kind: 'sep' },
          { kind: 'widget', id: 5, parts: [{ text: 'a' }, 'b', { text: 9, color: {}, action: [] }] },
          { kind: 'other' },
          7,
        ],
      },
    ],
  })
  expect(odd).toEqual({
    v: 1,
    platform: 'other',
    ignored: '',
    choices: { model: ['opus'], effort: [] },
    rows: [
      {
        items: [
          { kind: 'sep', text: '' },
          {
            kind: 'widget',
            id: 'w1',
            state: '',
            tooltip: '',
            parts: [
              { text: 'a', color: '', action: '' },
              { text: '', color: '', action: '' },
            ],
          },
        ],
      },
    ],
  })
})

test('checkLayout: what a part may carry, and how large a bar may be', () => {
  const part = (text: string, action = '') => ({ text, color: '', action })
  const bar = (parts: unknown[], seps = 0) => ({
    v: 1,
    rows: [
      {
        items: [
          ...Array.from({ length: seps }, () => ({ kind: 'sep', text: ' ' })),
          { kind: 'widget', id: 'w', parts },
        ],
      },
    ],
  })
  const kept = (parts: unknown[]) => normalizeLayout(bar(parts))?.rows[0]?.items[0]

  // An action the mod would not run, or link to, is dropped: plain text.
  expect(
    kept([
      part('a', 'claudectl://model/pick'),
      part('b', 'claudectl://model/fable'),
      part('c', 'claudectl://effort/max'),
      part('d', 'claudectl://tip/x/do/claudectl%3A%2F%2Fopen%2FC%3A%2Fx'),
      part('e', 'claudectl://copy/a%0Ab'),
      part('f', 'https://example.com/x'),
      part('g', 'https://user:pw@example.com/'),
      part('h', 'claudectl://open/C:/x'),
      part('i', 'javascript:alert(1)'),
    ]),
  ).toMatchObject({
    parts: [
      part('a', 'claudectl://model/pick'),
      part('b'),
      part('c'),
      part('d'),
      part('e'),
      part('f', 'https://example.com/x'),
      part('g'),
      part('h', 'claudectl://open/C:/x'),
      part('i'),
    ],
  })

  // Characters that hide or reorder are stripped from every text, as
  // control characters are.
  expect(
    normalizeLayout({
      v: 1,
      ignored: 'in\u202evalid',
      rows: [
        {
          items: [
            { kind: 'sep', text: ' \u200b│\ufeff ' },
            { kind: 'widget', id: 'a\u200db', parts: [part('\u202eabc\u202c\u001b[31m\u2066x\u2069')] },
            // A widget left with no part draws nothing: it is not kept.
            { kind: 'widget', id: 'none', parts: ['x', 3] },
          ],
        },
      ],
    }),
  ).toMatchObject({
    ignored: 'invalid',
    rows: [{ items: [{ kind: 'sep', text: ' │ ' }, { kind: 'widget', id: 'ab', parts: [part('abc[31mx')] }] }],
  })

  // Parts and separators together: MAX_PIECES at most, or nothing is kept.
  const parts = (count: number) => Array.from({ length: count }, () => part('x'))
  expect(MAX_PIECES).toBe(600)
  expect('layout' in checkLayout(bar(parts(MAX_PIECES)))).toBe(true)
  expect(checkLayout(bar(parts(MAX_PIECES + 1)))).toEqual({ problem: 'too large' })
  expect('layout' in checkLayout(bar(parts(MAX_PIECES - 100), 100))).toBe(true)
  expect(checkLayout(bar(parts(MAX_PIECES - 100), 101))).toEqual({ problem: 'too large' })
  expect(checkLayout(bar(parts(2000)))).toEqual({ problem: 'too large' })
  // Fewer pieces, but each a Button, or each a long text: the tree they would
  // make is weighed, and declined near what a band row may hold.
  const buttons = (count: number) =>
    Array.from({ length: count }, () => part('x', 'claudectl://open/C:/x'))
  expect('layout' in checkLayout(bar(buttons(400)))).toBe(true)
  expect(checkLayout(bar(buttons(MAX_PIECES)))).toEqual({ problem: 'too large' })
  const long = (count: number) => Array.from({ length: count }, () => part('y'.repeat(500)))
  expect('layout' in checkLayout(bar(long(80)))).toBe(true)
  expect(checkLayout(bar(long(100)))).toEqual({ problem: 'too large' })
  expect(MAX_WEIGHT).toBe(90_000)
  expect(normalizeLayout(bar(parts(2000)))).toBeNull()
  expect(
    checkLayout({ v: 1, rows: Array.from({ length: 17 }, () => ({ items: [] })) }),
  ).toEqual({ problem: 'too large' })
  expect(checkLayout({ v: 1, error: 'x' })).toEqual({ problem: 'not a layout' })
  expect(checkLayout(null)).toEqual({ problem: 'not a layout' })
})

test('shows and stripHidden: what takes a cell, and what is never drawn', () => {
  expect(shows('a')).toBe(true)
  expect(shows(' 42% ')).toBe(true)
  expect(shows('🏆')).toBe(true)
  for (const nothing of ['', '   ', '\u00a0', '\u0301', '\ufe0f', '\u200d', ' \u0301 ']) {
    expect(shows(nothing)).toBe(false)
  }
  expect(stripHidden('a\u200bb\u200fc\u202ed\u2060e\u2069f\ufeffg')).toBe('abcdefg')
  expect(stripHidden('plain │ text 🏆')).toBe('plain │ text 🏆')
})

const widths = (lines: ReturnType<typeof wrapRows>) =>
  lines.map(line =>
    line.reduce(
      (cells, item) =>
        cells +
        cellWidth(item.kind === 'sep' ? item.text : item.parts.map(part => part.text).join('')),
      0,
    ),
  )

test('wrapRows: lines fit the columns and no separator starts or ends one', () => {
  const wide = wrapRows(SAMPLE_LAYOUT.rows, { columns: 200, indent: 0 })
  expect(wide).toHaveLength(SAMPLE_LAYOUT.rows.length)

  for (const columns of [80, 60, 40]) {
    const lines = wrapRows(SAMPLE_LAYOUT.rows, { columns, indent: 0 })
    expect(lines.length).toBeGreaterThan(wide.length)
    for (const cells of widths(lines)) {
      expect(cells).toBeLessThanOrEqual(columns)
    }
    for (const line of lines) {
      expect(line.length).toBeGreaterThan(0)
      expect(line[0]?.kind).toBe('widget')
      expect(line[line.length - 1]?.kind).toBe('widget')
    }
  }

  // Every widget that shows something is still there, in order.
  const shown = (lines: ReturnType<typeof wrapRows>) =>
    lines.flatMap(line =>
      line.flatMap(item =>
        item.kind === 'widget' && item.parts.some(part => part.text.trim() !== '') ? [item.id] : [],
      ),
    )
  expect(shown(wrapRows(SAMPLE_LAYOUT.rows, { columns: 40, indent: 0 }))).toEqual(
    shown(wide),
  )
})

test('wrapRows: a blank widget keeps its cells only inside a line', () => {
  const blank = (id: string) => ({
    kind: 'widget' as const,
    id,
    state: 'ok',
    tooltip: '',
    parts: [{ text: '   ', color: '', action: '' }],
  })
  const word = (id: string) => ({
    kind: 'widget' as const,
    id,
    state: 'ok',
    tooltip: '',
    parts: [{ text: id, color: '', action: '' }],
  })
  const sep = { kind: 'sep' as const, text: ' ' }
  const rows = [
    { items: [blank('b1'), sep, word('one'), sep, blank('b2'), sep, word('two'), sep, blank('b3')] },
  ]
  const [line] = wrapRows(rows, { columns: 80, indent: 0 })
  expect(line?.map(item => (item.kind === 'sep' ? '|' : item.id))).toEqual([
    'one',
    '|',
    'b2',
    '|',
    'two',
  ])

  // The same for the parts of the widgets at the two ends of a line: blank
  // ones are emptied (their places kept, so a Button's key does not move).
  const part = (text: string) => ({ text, color: '', action: '' })
  const git = { ...word('git'), parts: [part(' '), part('   '), part('✚'), part('7  '), part('  ')] }
  const [ends] = wrapRows([{ items: [blank('b1'), sep, git] }], { columns: 80, indent: 0 })
  expect(ends).toEqual([{ ...git, parts: [part(''), part(''), part('✚'), part('7  '), part('')] }])
  const [inside] = wrapRows([{ items: [word('one'), sep, git, sep, word('two')] }], {
    columns: 80,
    indent: 0,
  })
  expect(inside?.[2]).toEqual(git)
})

test('wrapRows: the first line indent, and columns too small to lay out in', () => {
  const indented = wrapRows(SAMPLE_LAYOUT.rows, { columns: 40, indent: 2 })
  expect(widths(indented)[0]).toBeLessThanOrEqual(38)
  // Columns that are missing or under 20 fall back to 80.
  const eighty = wrapRows(SAMPLE_LAYOUT.rows, { columns: 80, indent: 0 })
  expect(wrapRows(SAMPLE_LAYOUT.rows, { columns: 19, indent: 0 })).toEqual(eighty)
  expect(wrapRows(SAMPLE_LAYOUT.rows, { columns: Number.NaN, indent: 0 })).toEqual(eighty)
  expect(
    wrapRows(SAMPLE_LAYOUT.rows, { columns: undefined as unknown as number, indent: 0 }),
  ).toEqual(eighty)
  // A widget wider than a line still gets a line of its own.
  const wide = {
    kind: 'widget' as const,
    id: 'wide',
    state: 'ok',
    tooltip: '',
    parts: [{ text: 'x'.repeat(30), color: '', action: '' }],
  }
  expect(wrapRows([{ items: [wide, { kind: 'sep', text: ' ' }, wide] }], { columns: 20, indent: 0 })).toEqual([
    [wide],
    [wide],
  ])
})

test('keepRows: maxRows, less the rows set aside', () => {
  const lines = ['a', 'b', 'c', 'd']
  expect(keepRows(lines, 10, 0)).toEqual(lines)
  expect(keepRows(lines, 3, 0)).toEqual(['a', 'b', 'c'])
  expect(keepRows(lines, 3, 1)).toEqual(['a', 'b'])
  expect(keepRows(lines, 1, 1)).toEqual([])
  expect(keepRows(lines, 0, 1)).toEqual(lines)
  expect(keepRows(lines, -2, 0)).toEqual(lines)
  expect(keepRows(lines, Number.NaN, 0)).toEqual(lines)
  expect(keepRows(lines, undefined as unknown as number, 0)).toEqual(lines)
})

test('groupParts: one group for a whole mark, the blanks around it outside', () => {
  const part = (text: string, action = '', color = '') => ({ text, color, action })
  const A = 'claudectl://compact/'
  const B = 'claudectl://model/pick'

  expect(groupParts([])).toEqual([])
  expect(groupParts([part('  a ', A, 'green'), part(' b  ', A, 'red')])).toEqual([
    { index: 0, action: A, lead: '  ', trail: '  ', parts: [part('a ', A, 'green'), part(' b', A, 'red')] },
  ])
  // Parts of one action with only blanks between them are one mark: the
  // gauge's glyph, a blank, its percentage. The blank is inside the group.
  expect(groupParts([part('x', A), part(' '), part(' 42%', A), part('y', B), part('z')])).toEqual([
    { index: 0, action: A, lead: '', trail: '', parts: [part('x', A), part(' '), part(' 42%', A)] },
    { index: 3, action: B, lead: '', trail: '', parts: [part('y', B)] },
    { index: 4, action: '', lead: '', trail: '', parts: [part('z')] },
  ])
  expect(
    groupParts([part('x', A), part(' '), part(''), part('y', A), part('  '), part('z', A), part(' ')]),
  ).toEqual([
    {
      index: 0,
      action: A,
      lead: '',
      trail: '',
      parts: [part('x', A), part(' '), part('y', A), part('  '), part('z', A)],
    },
    { index: 6, action: '', lead: '', trail: '', parts: [part(' ')] },
  ])
  // Something shown between them, or another action, ends the mark.
  expect(groupParts([part('x', A), part('-'), part('y', A)])).toEqual([
    { index: 0, action: A, lead: '', trail: '', parts: [part('x', A)] },
    { index: 1, action: '', lead: '', trail: '', parts: [part('-')] },
    { index: 2, action: A, lead: '', trail: '', parts: [part('y', A)] },
  ])
  expect(groupParts([part('x', A), part(' '), part('y', B)])).toEqual([
    { index: 0, action: A, lead: '', trail: '', parts: [part('x', A)] },
    { index: 1, action: '', lead: '', trail: '', parts: [part(' ')] },
    { index: 2, action: B, lead: '', trail: '', parts: [part('y', B)] },
  ])
  // A group that shows nothing is plain text whatever action it carries:
  // blanks, or characters that take no cell.
  expect(groupParts([part('   ', A), part('', A)])).toEqual([
    { index: 0, action: '', lead: '', trail: '', parts: [part('   ', A), part('', A)] },
  ])
  expect(groupParts([part('\u0301', A)])).toEqual([
    { index: 0, action: '', lead: '', trail: '', parts: [part('\u0301', A)] },
  ])
  // A part that is all blank at an end of its group is cut away whole.
  expect(groupParts([part('  ', A), part('a', A), part(' ', A)])).toEqual([
    { index: 0, action: A, lead: '  ', trail: ' ', parts: [part('a', A)] },
  ])
})

test('isWebAddress: https, a plain host, nothing a terminal could misread', () => {
  for (const good of [
    'https://example.com',
    'https://example.com/',
    'https://github.com/acme/app/pull/7?a=1&b=%20#c',
    'https://sub.example.co.uk:8443/x',
    'https://example.com/@me',
  ]) {
    expect(isWebAddress(good)).toBe(true)
  }
  for (const bad of [
    'http://example.com/',
    'HTTPS://example.com/',
    'https://',
    'https:///x',
    'https://user:secret@example.com/',
    'https://user@example.com/',
    'https://exa mple.com/',
    'https://example.com/a b',
    'https://example.com/a\u001bb',
    'https://example.com/a\nb',
    'https://-example.com/',
    `https://example.com/${'a'.repeat(2048)}`,
    // Characters that hide or reorder what the address shows.
    'https://example.com/\u200bx',
    'https://example.com/\u202egnp.exe',
    'https://exam\u200dple.com/',
    'https://example.com/\ufeff',
    '',
  ]) {
    expect(isWebAddress(bad)).toBe(false)
  }
})

test('handlerTimeoutMs: the verb that waits on a dialog gets five minutes', () => {
  expect(handlerTimeoutMs('spawn')).toBe(300_000)
  expect(handlerTimeoutMs('open')).toBe(30_000)
  expect(handlerTimeoutMs('vsexplorer')).toBe(30_000)
})
