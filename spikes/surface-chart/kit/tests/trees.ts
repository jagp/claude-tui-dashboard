// THROWAWAY SPIKE: the probes that are one small tree each, so a refusal
// names one thing. Probes 1, 2, 4 and 5 draw them at both sites on every
// surface; the terminal-modes test draws them again under both viewports.
import { GLYPHS } from './aspects.gen'
import { box, button, leaf, points, row, text } from './harness'
import type { TreeProbe } from './harness'
import type { Spec } from '../types'

// ---------------------------------------------------------------- 1. glyphs

// The families whose samples are glyphs; g11 (colour names) and g12 (a link
// look) are drawn by the colour and Link probes, g13 and g14 have no samples.
const FAMILIES = GLYPHS.filter(family => family.samples.length > 0 && !['g11', 'g12'].includes(family.id))

const compare = (samples: readonly string[], read: readonly (string | undefined)[], what: string): string => {
  const wrong = samples
    .map((sample, index) => ({ sample, got: read[index] }))
    .filter(pair => pair.sample !== pair.got)

  if (read.length === samples.length && wrong.length === 0) {
    return `${samples.length}/${samples.length} samples read back identical as ${what}, code unit for code unit`
  }

  return `READ BACK CHANGED as ${what}: ${read.length} read for ${samples.length} sent; ${wrong
    .slice(0, 3)
    .map(pair => `sent ${pair.sample} (${points(pair.sample)}), read ${pair.got === undefined ? 'nothing' : `${pair.got} (${points(pair.got)})`}`)
    .join('; ')}`
}

export const GLYPH_PROBES: TreeProbe[] = FAMILIES.flatMap(family => [
  {
    id: `glyph.text.${family.id}`,
    group: 1,
    probe: `${family.id} as plain Text: ${family.name} (${family.samples.join(' ')})`,
    aspect: family.id,
    tree: row(family.samples.map(sample => text(sample))),
    readback: async (ui: any) =>
      compare(family.samples, (await ui.findAll({ type: 'Text' })).map((found: any) => found.text), 'Text'),
  },
  {
    id: `glyph.button.${family.id}`,
    group: 1,
    probe: `${family.id} as the label of a plain Button: ${family.name}`,
    aspect: family.id,
    tree: row(family.samples.map((sample, index) => button({ key: `s${index}`, label: sample, plain: true }))),
    readback: async (ui: any) => {
      const found = await ui.findAll({ type: 'Button' })

      return `${compare(family.samples, found.map((one: any) => one.props.label), 'Button label')}; ${compare(family.samples, found.map((one: any) => one.text), 'Button text')}`
    },
  },
  {
    id: `glyph.colour.${family.id}`,
    group: 1,
    probe: `${family.id} in a Text with a colour (cyan): ${family.name}`,
    aspect: family.id,
    tree: row(family.samples.map(sample => text(sample, { color: 'cyan' }))),
    readback: async (ui: any) =>
      compare(family.samples, (await ui.findAll({ type: 'Text' })).map((found: any) => found.text), 'coloured Text'),
  },
])

// --------------------------------------------------------------- 2. colours

const ESC = '\u001b'
const SGR_RED = `${ESC}[31mred${ESC}[0m`
const OSC8 = `${ESC}]8;;https://example.com/pr/1${ESC}\\PR${ESC}]8;;${ESC}\\`

const styled = (id: string, probe: string, props: Record<string, unknown>, aspect?: string, words = 'sample'): TreeProbe => ({
  id: `colour.${id}`,
  group: 2,
  probe,
  ...(aspect === undefined ? {} : { aspect }),
  tree: text(words, props),
})

export const COLOUR_PROBES: TreeProbe[] = [
  ...['red', 'green', 'yellow', 'magenta', 'cyan'].map(name =>
    styled(`named.${name}`, `Text color="${name}"`, { color: name }, 'g11'),
  ),
  styled('dim', 'Text dimColor', { dimColor: true }, 'g11'),
  styled('hex', 'Text color="#d7af5f" (hex)', { color: '#d7af5f' }),
  styled('theme', 'Text color="warning" (a theme key)', { color: 'warning' }),
  styled('theme-other', 'Text color="userMessageBackground" (a theme key outside the listed ones)', {
    color: 'userMessageBackground',
  }),
  styled('256-143', 'Text color="256:143" (the bar\'s 256-colour spelling)', { color: '256:143' }, 'g11'),
  styled('256-208', 'Text color="256:208"', { color: '256:208' }, 'g11'),
  styled('ansi256', 'Text color="ansi256(143)"', { color: 'ansi256(143)' }),
  styled('rgb', 'Text color="rgb(215,175,95)"', { color: 'rgb(215,175,95)' }),
  styled('hex-short', 'Text color="#da5" (three-digit hex)', { color: '#da5' }),
  styled('hex-alpha', 'Text color="#d7af5f80" (hex with alpha)', { color: '#d7af5f80' }),
  styled('digits', 'Text color="143" (digits alone)', { color: '143' }),
  styled('ansi-prefix', 'Text color="ansi:yellow"', { color: 'ansi:yellow' }),
  styled('bright', 'Text color="yellowBright"', { color: 'yellowBright' }),
  styled('nonsense', 'Text color="not-a-colour" (a string no surface knows)', { color: 'not-a-colour' }),
  styled('background-256', 'Text backgroundColor="256:143"', { backgroundColor: '256:143' }, 'g11'),
  styled('empty', 'Text color="" (an empty string)', { color: '' }),
  styled('number', 'Text color={143} (a number, not a string)', { color: 143 }),
  styled('sgr-inside', 'Text whose words hold an SGR escape (ESC[31m…ESC[0m)', {}, 'g11', SGR_RED),
  styled('osc8-inside', 'Text whose words hold an OSC 8 link escape', {}, 'g12', OSC8),
  styled('newline-inside', 'Text whose words hold a line break', {}, undefined, 'line one\nline two'),
  styled('tab-inside', 'Text whose words hold a tab', {}, undefined, 'a\tb'),
  styled('background', 'Text backgroundColor="blue"', { backgroundColor: 'blue' }),
  styled('background-hex', 'Text backgroundColor="#303030"', { backgroundColor: '#303030' }),
  styled('inverse', 'Text inverse', { inverse: true }),
  styled('underline', 'Text underline', { underline: true }, 'g12'),
  styled('link-look', 'Text color="cyan" underline (the bar\'s link look)', { color: 'cyan', underline: true }, 'g12'),
  styled('bold', 'Text bold', { bold: true }),
  styled('italic', 'Text italic', { italic: true }),
  styled('strikethrough', 'Text strikethrough', { strikethrough: true }),
  {
    id: 'colour.nested',
    group: 2,
    probe: 'a coloured Text inside a Text (one line, several colours)',
    aspect: 'g11',
    tree: { t: 'Text', c: ['plain ', text('red', { color: 'red' }), ' ', text('dim', { dimColor: true })] },
  },
]

// -------------------------------------------------------------- 4. elements

const el = (id: string, probe: string, tree: Spec, aspect?: string): TreeProbe => ({
  id: `element.${id}`,
  group: 4,
  probe,
  ...(aspect === undefined ? {} : { aspect }),
  tree,
})

const two = [text('one'), text('two')]
const HTTPS = 'https://example.com/pr/1'
const longAddress = (length: number): string => `https://example.com/${'a'.repeat(length - 'https://example.com/'.length)}`
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>'
const SVG_LIVE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><title>context 42% used</title><circle cx="4" cy="4" r="3"><animateTransform attributeName="transform" type="rotate" from="0 4 4" to="360 4 4" dur="1s" repeatCount="indefinite"/></circle></svg>'
// One Raster cell each: [code point, foreground, background] as little-endian u32, base64.
const CELL = { block: 'iCUAAACI/wAAAAAB', braille: 'PygAAACI/wAAAAAB', emoji: '0vQBAACI/wAAAAAB', wide: 'oSYAAACI/wAAAAAB' }

export const ELEMENT_PROBES: TreeProbe[] = [
  // Box
  el('box.empty', 'Box, empty', { t: 'Box' }),
  el('box.row', 'Box flexDirection="row"', box(two, { flexDirection: 'row' })),
  el('box.column', 'Box flexDirection="column"', box(two, { flexDirection: 'column' })),
  el('box.mono', 'Box mono (a fixed-width face off the terminal)', box(two, { mono: true }), 'g13'),
  el('box.wrap', 'Box flexWrap="wrap"', box(two, { flexDirection: 'row', flexWrap: 'wrap' })),
  el('box.gap-number', 'Box gap={1}', box(two, { flexDirection: 'row', gap: 1 })),
  el('box.gap-name', 'Box gap="sm"', box(two, { flexDirection: 'row', gap: 'sm' })),
  el('box.border', 'Box borderStyle="round"', box(two, { borderStyle: 'round' })),
  el('box.background', 'Box backgroundColor="#303030"', box(two, { backgroundColor: '#303030' })),
  el('box.size', 'Box width={20} height={1}', box(two, { width: 20, height: 1 }), 'g13'),
  el('box.padding', 'Box paddingX={1}', box(two, { paddingX: 1 })),
  el('box.justify', 'Box justifyContent="space-between"', box(two, { flexDirection: 'row', justifyContent: 'space-between' })),
  el('box.overflow', 'Box overflow="hidden"', box(two, { overflow: 'hidden' }), 'g14'),
  el('box.title', 'Box title="…" (no such prop: a native tooltip?)', box(two, { title: 'a tooltip' }), 'f01'),
  el('root.string', 'a bare string as the whole answer', 'just words'),

  // Text
  ...['wrap', 'truncate-end', 'truncate-middle', 'truncate-start', 'truncate', 'end', 'middle', 'clip'].map(wrap =>
    el(`text.wrap.${wrap}`, `Text wrap="${wrap}"`, text('a line that may be too long for its cell', { wrap }), 'g14'),
  ),
  el('text.wrap.unknown', 'Text wrap="ellipsis" (not one of the spellings)', text('words', { wrap: 'ellipsis' }), 'g14'),
  el('text.maxlines', 'Text maxLines={1}', text('a line that may be too long for its cell', { maxLines: 1 }), 'g14'),
  ...['caption', 'footnote', 'body', 'heading', 'title'].map(size =>
    el(`text.size.${size}`, `Text size="${size}"`, text('words', { size })),
  ),
  ...['regular', 'medium', 'semibold', 'bold'].map(weight =>
    el(`text.weight.${weight}`, `Text weight="${weight}"`, text('words', { weight })),
  ),
  el('text.mono', 'Text mono', text('▁▂▃▄▅▆▇█', { mono: true }), 'g13'),
  el('text.tabular', 'Text tabular (digits of one width)', text('12:34', { tabular: true }), 'g13'),
  el('text.title', 'Text title="…" (no such prop: a native tooltip?)', text('words', { title: 'a tooltip' }), 'f01'),

  // Button
  el('button.default', 'Button (label, with chrome)', button({ key: 'b', label: 'Go' }), 'f12'),
  el('button.plain', 'Button plain', button({ key: 'b', label: 'Go', plain: true }), 'f12'),
  el('button.primary', 'Button variant="primary"', button({ key: 'b', label: 'Go', variant: 'primary' })),
  el('button.secondary', 'Button variant="secondary"', button({ key: 'b', label: 'Go', variant: 'secondary' })),
  el('button.hotkey-digit', 'Button hotkey="1"', button({ key: 'b', label: 'Go', hotkey: '1' }), 'f11'),
  el('button.hotkey-letter', 'Button hotkey="m"', button({ key: 'b', label: 'Go', hotkey: 'm' }), 'f11'),
  el('button.hotkey-upper', 'Button hotkey="M" (uppercase)', button({ key: 'b', label: 'Go', hotkey: 'M' }), 'f11'),
  el('button.hotkey-chord', 'Button hotkey="ctrl+m" (a chord)', button({ key: 'b', label: 'Go', hotkey: 'ctrl+m' }), 'f11'),
  el('button.action', 'Button action="app:cycleDiffBase" (an engine keybinding action)', button({ key: 'b', label: 'Go', action: 'app:cycleDiffBase' }), 'f11'),
  el('button.action-unknown', 'Button action="surface-probe:nothing" (an unknown action)', button({ key: 'b', label: 'Go', action: 'surface-probe:nothing' }), 'f11'),
  el('button.dismiss', 'Button role="dismiss"', button({ key: 'b', label: '×', role: 'dismiss' })),
  el('button.autofocus', 'Button autoFocus', button({ key: 'b', label: 'Go', autoFocus: true }), 'f11'),
  el('button.dim', 'Button dimColor', button({ key: 'b', label: 'Go', dimColor: true })),
  el('button.text-child', 'Button with one Text child (a coloured mark)', button({ key: 'b', plain: true }, [text('opus', { color: '#d97757' })])),
  el('button.two-text-children', 'Button with two Text children', button({ key: 'b', plain: true }, [text('🥇', { color: 'yellow' }), text('opus', { dimColor: true })])),
  el('button.string-and-text', 'Button with a string and a Text child', button({ key: 'b', plain: true }, ['opus ', text('2m', { dimColor: true })])),
  el('button.string-child', 'Button with one string child and no key', button({ plain: true }, ['Go'])),
  el('button.text-child-no-key', 'Button with a Text child and neither key nor label', button({ plain: true }, [text('opus')])),
  el('button.box-child', 'Button holding a Box (a card)', button({ key: 'b', label: 'card' }, [box([text('in a card')])])),
  el('button.in-button', 'Button inside a Button', button({ key: 'outer', label: 'outer' }, [button({ key: 'inner', label: 'inner' })])),
  el('button.shared-key', 'two Buttons under one key', row([button({ key: 'b', label: 'one' }), button({ key: 'b', label: 'two' })])),
  el('button.color', 'Button color="red" (no such prop)', button({ key: 'b', label: 'Go', color: 'red' })),
  el('button.tooltip', 'Button tooltip="…" (no such prop)', button({ key: 'b', label: 'Go', tooltip: 'a tooltip' }), 'f01'),
  el('button.title', 'Button title="…" (no such prop)', button({ key: 'b', label: 'Go', title: 'a tooltip' }), 'f01'),
  el('button.disabled', 'Button disabled (no such prop)', button({ key: 'b', label: 'Go', disabled: true })),

  // Link
  el('link.https', 'Link href="https://…"', leaf('Link', { href: HTTPS }), 'f05'),
  el('link.https-label', 'Link href="https://…" label="PR"', leaf('Link', { href: HTTPS, label: 'PR' }), 'f05'),
  el('link.https-text-child', 'Link href="https://…" holding a coloured Text', { t: 'Link', p: { href: HTTPS }, c: [text('PR', { color: 'cyan', underline: true })] }, 'g12'),
  el('link.http', 'Link href="http://…"', leaf('Link', { href: 'http://example.com/', label: 'http' }), 'f05'),
  el('link.file', 'Link href="file:///…" (a folder or the transcript)', leaf('Link', { href: 'file:///home/dev/project', label: 'folder' }), 'f03'),
  el('link.claudectl', 'Link href="claudectl://open/x" (the bar\'s own handler)', leaf('Link', { href: 'claudectl://open/x', label: 'open' }), 'f03'),
  el('link.vscode', 'Link href="vscode://file/…"', leaf('Link', { href: 'vscode://file/home/dev/project', label: 'code' }), 'f04'),
  el('link.blank', 'Link href="" (blank)', leaf('Link', { href: '', label: 'nowhere' })),
  el('link.2048', 'Link with a 2,048-character address', leaf('Link', { href: longAddress(2048), label: 'long' })),
  el('link.3000', 'Link with a 3,000-character address', leaf('Link', { href: longAddress(3000), label: 'long' })),

  // The leaves
  el('progress.value', 'Progress value={0.5}', leaf('Progress', { label: 'context', value: 0.5 })),
  el('progress.running', 'Progress with no value (a task with no known end: the engine\'s own spinner)', leaf('Progress', { label: 'working' }), 'g10'),
  el('input', 'Input', leaf('Input', { key: 'q', label: 'model' }, { onSubmit: 'value' })),
  el('select', 'Select (a model or effort picker)', leaf('Select', { key: 'model', label: 'model', options: [{ value: 'opus' }, { value: 'sonnet' }], value: 'opus' }, { onSelect: 'value' }), 'f08'),
  el('code', 'Code', leaf('Code', { source: 'const a = 1', language: 'ts' })),
  el('markdown', 'Markdown', leaf('Markdown', { text: '**bold** and `code`' })),
  el('markdown.link', 'Markdown with a link and onLinkPress', leaf('Markdown', { key: 'md', text: `[PR](${HTTPS})` }, { onLinkPress: 'link' }), 'f05'),
  el('image', 'Image (one RGBA pixel)', leaf('Image', { source: { rgba: '/wAA/w==', width: 1, height: 1 }, columns: 2, rows: 1, alt: 'a red dot' })),
  el('svg', 'Svg (a still picture)', leaf('Svg', { source: SVG, alt: 'a square' })),
  el('svg.interactive', 'Svg isInteractive, with a <title> tooltip and a SMIL animation', leaf('Svg', { source: SVG_LIVE, alt: 'context 42% used', isInteractive: true }), 'f01'),
  el('raster.block', 'Raster, one cell: █', leaf('Raster', { key: 'r', columns: 1, rows: 1, cells: CELL.block }), 'g06'),
  el('raster.braille', 'Raster, one cell: ⠿ (braille)', leaf('Raster', { key: 'r', columns: 1, rows: 1, cells: CELL.braille }), 'g07'),
  el('raster.wide', 'Raster, one cell: ⚡ (a BMP symbol that may take two cells)', leaf('Raster', { key: 'r', columns: 1, rows: 1, cells: CELL.wide }), 'g03'),
  el('raster.emoji', 'Raster, one cell: 📒 (an emoji outside the BMP)', leaf('Raster', { key: 'r', columns: 1, rows: 1, cells: CELL.emoji }), 'g01'),
  el('unknown.tooltip', 'Tooltip (is there such an element?)', { t: 'Tooltip', p: { text: 'a tooltip' }, c: [text('glyph')] }, 'f01'),
  el('unknown.spinner', 'Spinner (is there such an element?)', { t: 'Spinner' }, 'g10'),
  el('unknown.icon', 'Icon (is there such an element?)', { t: 'Icon', p: { name: 'folder' } }),
]

// ----------------------------------------------------------------- 5. hover

const hover = (id: string, probe: string, tree: Spec): TreeProbe => ({ id: `hover.${id}`, group: 5, probe, aspect: 'f01', tree })
const card = (props: Record<string, unknown>): Spec => box([text('context 42% used')], props)

export const HOVER_PROBES: TreeProbe[] = [
  hover('card', 'tooltip substitute: keyed Box, absolute child drawn display="none" with hover display="flex"',
    box([text('🔋'), card({ position: 'absolute', top: -2, left: 2, display: 'none', hover: { display: 'flex' } })], { key: 'tip' })),
  hover('card-bordered', 'the same card with a border and a background',
    box([text('🔋'), card({ position: 'absolute', top: -3, left: 0, display: 'none', hover: { display: 'flex' }, borderStyle: 'round', backgroundColor: '#303030' })], { key: 'tip' })),
  hover('card-no-key', 'the same card under a Box with no key (and no scope)',
    box([text('🔋'), card({ position: 'absolute', top: -2, left: 2, display: 'none', hover: { display: 'flex' } })])),
  hover('card-scope', 'the card revealed by a hover scope instead of a keyed Box',
    box([text('🔋', { hover: { scope: 'tip', underline: true } }), card({ position: 'absolute', top: -2, left: 2, display: 'none', hover: { scope: 'tip', display: 'flex' } })])),
  hover('card-in-flow', 'a hidden Box in the flow revealed on hover (it would move its siblings)',
    box([text('🔋'), card({ display: 'none', hover: { display: 'flex' } })], { key: 'tip' })),
  hover('card-over-button', 'the card over a plain Button (a mark that is pressed and explained)',
    box([button({ key: 'm', label: '🔋', plain: true }), card({ position: 'absolute', top: -2, left: 2, display: 'none', hover: { display: 'flex' } })], { key: 'tip' })),
  hover('absolute-alone', 'Box position="absolute" with no hover', box([text('🔋'), card({ position: 'absolute', top: -1, left: 0 })])),
  hover('hidden-alone', 'Box display="none" with no hover', box([text('🔋'), card({ display: 'none' })])),
  hover('box-style', 'Box hover={{ backgroundColor }} on a keyed Box', box([text('🔋')], { key: 'tip', hover: { backgroundColor: '#303030' } })),
  hover('text-in-keyed-box', 'Text hover={{ color, underline }} inside a keyed Box', box([text('🔋', { hover: { color: 'cyan', underline: true } })], { key: 'tip' })),
  hover('text-no-keyed-box', 'Text hover outside any keyed Box, no scope', text('🔋', { hover: { color: 'cyan' } })),
  hover('text-scope', 'Text hover naming a scope, outside any keyed Box', text('🔋', { hover: { scope: 'tip', inverse: true } })),
  hover('button-in-keyed-box', 'Button hover inside a keyed Box', box([button({ key: 'm', label: '🔋', plain: true, hover: { color: 'cyan' } })], { key: 'tip' })),
  hover('button-no-keyed-box', 'Button hover outside any keyed Box, no scope', button({ key: 'm', label: '🔋', plain: true, hover: { color: 'cyan' } })),
  hover('display-inside-button', 'a hover display="flex" Box inside a Button', button({ key: 'm', label: 'mark' }, [box([text('x')], { display: 'none', hover: { display: 'flex' } })])),
]

export const ALL_TREE_PROBES: TreeProbe[] = [...GLYPH_PROBES, ...COLOUR_PROBES, ...ELEMENT_PROBES, ...HOVER_PROBES]
