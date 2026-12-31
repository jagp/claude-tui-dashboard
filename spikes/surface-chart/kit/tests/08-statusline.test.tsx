// THROWAWAY SPIKE, probe 8: the `StatusLine` site, documented "Raised on the
// terminal surface only". Asked of all four surfaces, to see what the kit does
// with the other three.
import { test } from 'claude-code/testing'

import { GLYPHS } from './aspects.gen'
import { SLOW, SURFACES, box, clip, emit, leaf, mountProbe, plan, points, refusal, row, runTreeProbes, stage, text, words } from './harness'
import type { Row, TreeProbe } from './harness'

const ESC = '\u001b'
const BEL = '\u0007'
const EVERY_GLYPH = GLYPHS.filter(family => !['g11', 'g12'].includes(family.id))
  .flatMap(family => family.samples)
  .join(' ')

type Rewrite = Row & { text: unknown }

const rewrite = (id: string, probe: string, value: unknown, aspect?: string): Rewrite => ({
  id: `statusline.text.${id}`,
  group: 8,
  probe: `rewrite \`text\`: ${probe}`,
  ...(aspect === undefined ? {} : { aspect }),
  text: value,
})

const REWRITES: Rewrite[] = [
  rewrite('plain', 'plain words', 'opus · 42% · main'),
  rewrite('null', 'null (no line)', null),
  rewrite('empty', 'an empty string', ''),
  rewrite('glyphs', 'every glyph sample of the chart in one line', EVERY_GLYPH, 'g01'),
  rewrite('sgr-16', 'SGR colours (ESC[31m … ESC[0m)', `${ESC}[31mred${ESC}[0m ${ESC}[2mdim${ESC}[0m ${ESC}[1;36mbold cyan${ESC}[0m`, 'g11'),
  rewrite('sgr-256', 'SGR 256-colour (ESC[38;5;143m), the bar\'s "256:143"', `${ESC}[38;5;143m143${ESC}[0m ${ESC}[38;5;208m208${ESC}[0m`, 'g11'),
  rewrite('sgr-rgb', 'SGR true colour (ESC[38;2;r;g;bm)', `${ESC}[38;2;215;175;95mgold${ESC}[0m`, 'g11'),
  rewrite('sgr-underline', 'SGR underline + cyan (the link look)', `${ESC}[4;36mdress: link${ESC}[0m`, 'g12'),
  rewrite('osc8-st', 'an OSC 8 link to https://, ended by ST', `${ESC}]8;;https://example.com/pr/1${ESC}\\PR #1${ESC}]8;;${ESC}\\`, 'f05'),
  rewrite('osc8-bel', 'an OSC 8 link to https://, ended by BEL', `${ESC}]8;;https://example.com/pr/1${BEL}PR #1${ESC}]8;;${BEL}`, 'f05'),
  rewrite('osc8-claudectl', 'an OSC 8 link to claudectl://open/… (the bar\'s click handler)', `${ESC}]8;;claudectl://open/C%3A%5CUsers%5Cdev${ESC}\\📁${ESC}]8;;${ESC}\\`, 'f03'),
  rewrite('osc8-file', 'an OSC 8 link to file:///…', `${ESC}]8;;file:///home/dev/project${ESC}\\folder${ESC}]8;;${ESC}\\`, 'f03'),
  rewrite('other-escapes', 'other escape sequences (erase line, cursor up, an OSC 52 clipboard write)', `a${ESC}[2K${ESC}[1Ab${ESC}]52;c;eA==${BEL}c`),
  rewrite('two-lines', 'two lines', 'line one\nline two', 'g13'),
  rewrite('six-lines', 'six lines (maxRows is 5)', '1\n2\n3\n4\n5\n6', 'g14'),
  rewrite('long', 'one line of 5,000 characters (columns is 120)', 'x'.repeat(5000), 'g14'),
  rewrite('number', 'a number in place of the string', 42),
]

test('probe 8: a hook rewrites the status line text', SLOW, async ($, on) => {
  const world = stage(on)
  // This hook stands for the engine beneath the mod: it records the props the
  // mod handed down, and draws a line of its own in place of the engine's.
  let received: { text: unknown } | null = null

  on('ui.render', { component: 'StatusLine' }, ($$, e) => {
    const { Text } = $$.ui.resolve(e)

    received = { text: (e.props as any).text }

    return <Text>the engine draws the line</Text>
  })

  plan(REWRITES, ['statusline'])

  for (const probe of REWRITES) {
    for (const surface of SURFACES) {
      const { text: sent, ...rowOf } = probe
      const base = { ...rowOf, container: 'statusline', surface }

      try {
        received = null

        const out = await mountProbe($, world, { mode: 'text', text: sent as any }, 'statusline', surface)

        if (out.result === 'refused') {
          emit(refusal(base, out))
          continue
        }

        await out.ui.unmount()

        const got = (received as { text: unknown } | null)?.text
        const isSame = received !== null && got === sent
        const size = typeof sent === 'string' ? `${sent.length} code units` : JSON.stringify(sent)

        emit({
          ...base,
          result: 'accepted',
          detail:
            received === null
              ? 'the mount stood, but the hook beneath the mod (this test standing for the engine) was never asked'
              : isSame
                ? `next({ ...e, props: { ...e.props, text } }) reached the hook beneath the mod (this test standing for the engine) with the text identical: ${size}${typeof sent === 'string' && /[\u0000-\u001f]/.test(sent) ? ', control characters and escape sequences included' : ''}. What the engine then paints or drops is not the kit's to show`
                : `THE TEXT CHANGED on the way down: sent ${clip(JSON.stringify(sent), 120)}, the hook beneath got ${clip(JSON.stringify(got), 120)}${typeof got === 'string' ? ` (${clip(points(got), 120)})` : ''}`,
        })
      } catch (err) {
        emit({ ...base, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
      }
    }
  }
})

// Trees of the mod's own at the site.
const TREES: TreeProbe[] = [
  { id: 'statusline.tree.empty-box', group: 8, probe: 'answer an empty Box (hide the line)', tree: { t: 'Box' } },
  { id: 'statusline.tree.text', group: 8, probe: 'answer one Text', tree: text('opus · 42%') },
  { id: 'statusline.tree.link', group: 8, probe: 'answer one Link (https)', aspect: 'f05', tree: leaf('Link', { href: 'https://example.com/pr/1', label: 'PR #1' }) },
  {
    id: 'statusline.tree.row',
    group: 8,
    probe: 'answer a row Box of coloured Texts and a Link (the bar as a tree)',
    aspect: 'g11',
    tree: row([text('🥇', { color: 'yellow' }), text(' opus ', { color: '#d97757' }), text('│', { dimColor: true }), leaf('Link', { href: 'https://example.com/pr/1', label: ' PR #1' })]),
  },
  {
    id: 'statusline.tree.two-rows',
    group: 8,
    probe: 'answer a column Box of two rows (the two-line bar)',
    aspect: 'g13',
    tree: box([row([text('row one')]), row([text('row two')])], { flexDirection: 'column' }),
  },
  { id: 'statusline.tree.button', group: 8, probe: 'answer a Button (the doc: "it never takes the keys")', aspect: 'f12', tree: { t: 'Button', p: { key: 'go', label: 'go', plain: true }, on: { onPress: 'noop' } } },
  { id: 'statusline.tree.text-and-button', group: 8, probe: 'answer a row with a Text and a Button', aspect: 'f12', tree: row([text('opus'), { t: 'Button', p: { key: 'go', label: 'go', plain: true }, on: { onPress: 'noop' } }]) },
]

test('probe 8: a hook answers a tree at the status line', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), TREES, ['statusline'])
})

const FIXED: (Row & { mode: string })[] = [
  { id: 'statusline.pass', group: 8, probe: 'mount the site with the hook answering `next(e)` alone', mode: 'pass' },
  { id: 'statusline.keep', group: 8, probe: 'answer a column Box holding `await next(e)` and a Text of the mod\'s (a row added under the line)', mode: 'keep' },
  { id: 'statusline.echo', group: 8, probe: 'what the hook is handed at this site (`e.surface`, `e.viewport`, `e.props`)', mode: 'echo' },
]

test('probe 8: mounting the site on each surface', SLOW, async ($, on) => {
  const world = stage(on)

  plan(FIXED, ['statusline'])

  for (const probe of FIXED) {
    for (const surface of SURFACES) {
      const { mode, ...rowOf } = probe
      const base = { ...rowOf, container: 'statusline', surface }

      try {
        const out = await mountProbe($, world, mode === 'keep' ? { mode, tree: text('a row of the mod') } : { mode }, 'statusline', surface)

        if (out.result === 'refused') {
          emit(refusal(base, out))
          continue
        }

        let keeps: string

        try {
          keeps = `keepsBeneath() says ${await out.ui.keepsBeneath()}`
        } catch (err) {
          keeps = `keepsBeneath() rejected: ${words(err)}`
        }

        const detail =
          mode === 'echo'
            ? `the hook was handed ${(await out.ui.find({ type: 'Text' }))?.text}`
            : `the kit mounted the site on this surface and holds ${clip(JSON.stringify(out.drawn), 260)}; ${keeps}. Whether a real session raises this site on this surface is not the kit's to show (the types say: terminal only)`

        await out.ui.unmount()
        emit({ ...base, result: 'accepted', detail: clip(detail) })
      } catch (err) {
        emit({ ...base, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
      }
    }
  }
})
