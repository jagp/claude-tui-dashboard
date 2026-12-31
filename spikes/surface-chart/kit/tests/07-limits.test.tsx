// THROWAWAY SPIKE, probe 7: limits. Each probe is a test of its own, so one
// that takes the run down leaves the others standing.
import { test } from 'claude-code/testing'

import { CONTAINERS, SITE, SLOW, SURFACES, box, button, clip, emit, leaf, mountProbe, plan, row, runTreeProbes, stage, text, words } from './harness'
import type { Row, TreeProbe } from './harness'
import type { Spec } from '../types'

const count = (found: readonly unknown[], what: string, sent: number): string =>
  `${found.length} of ${sent} ${what} are in the drawing the kit holds`

const lengthOf = (sent: number) => async (ui: any): Promise<string> => {
  const found: string[] = (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  const whole = found.filter(one => one.length === sent).length
  const other = found.filter(one => one.length !== sent)

  return other.length === 0
    ? `all ${found.length} Text(s) read back whole, ${sent} code units each`
    : `${whole} Text(s) read back whole (${sent} code units each); ${other.length} did not: lengths ${clip(JSON.stringify(other.map(one => one.length)), 90)}, the first ending ${JSON.stringify(other[0]!.slice(-48))}`
}

/** `depth` Boxes one inside the other around one Text. */
const nest = (depth: number): Spec => {
  let tree: Spec = text('deep')

  for (let level = 0; level < depth; level += 1) {
    tree = box([tree])
  }

  return tree
}

const ROWS: TreeProbe[] = [
  {
    id: 'limit.rows',
    group: 7,
    probe: `rows beyond maxRows: a column of 25 Text rows (the band is given maxRows ${SITE.band.props.maxRows}, the status line ${SITE.statusline.props.maxRows})`,
    tree: box(Array.from({ length: 25 }, (_, index) => text(`row ${index + 1}`)), { flexDirection: 'column' }),
    readback: async ui => count(await ui.findAll({ type: 'Text' }), 'rows', 25),
  },
]

const MANY: TreeProbe[] = [
  {
    id: 'limit.buttons-500',
    group: 7,
    probe: '500 plain Buttons in one row',
    tree: row(Array.from({ length: 500 }, (_, index) => button({ key: `b${index}`, label: `${index}`, plain: true })), { flexWrap: 'wrap' }),
    readback: async ui => count(await ui.findAll({ type: 'Button' }), 'Buttons', 500),
  },
  {
    id: 'limit.links-500',
    group: 7,
    probe: '500 Links in one row',
    tree: row(Array.from({ length: 500 }, (_, index) => leaf('Link', { href: `https://example.com/${index}`, label: `${index}` })), { flexWrap: 'wrap' }),
    readback: async ui => count(await ui.findAll({ type: 'Link' }), 'Links', 500),
  },
  {
    id: 'limit.hotkeys',
    group: 7,
    probe: '36 Buttons each with a hotkey of its own (0-9, a-z)',
    aspect: 'f11',
    tree: row([...'0123456789abcdefghijklmnopqrstuvwxyz'].map(key => button({ key: `k${key}`, label: key, hotkey: key, plain: true }))),
    readback: async ui => count(await ui.findAll({ type: 'Button' }), 'Buttons', 36),
  },
  {
    id: 'limit.hotkey-twice',
    group: 7,
    probe: 'two Buttons on one hotkey',
    aspect: 'f11',
    tree: row([button({ key: 'a', label: 'a', hotkey: '1' }), button({ key: 'b', label: 'b', hotkey: '1' })]),
  },
]

const LONG: TreeProbe[] = [
  { id: 'limit.text-5000', group: 7, probe: 'one Text of 5,000 characters', aspect: 'g14', tree: text('x'.repeat(5000)), readback: lengthOf(5000) },
  { id: 'limit.text-100000', group: 7, probe: 'one Text of 100,000 characters', tree: text('x'.repeat(100_000)), readback: lengthOf(100_000) },
  { id: 'limit.text-100001', group: 7, probe: 'one Text of 100,001 characters', tree: text('x'.repeat(100_001)), readback: lengthOf(100_001) },
  {
    id: 'limit.texts-150000',
    group: 7,
    probe: '30 Texts of 5,000 characters each (150,000 in the tree)',
    tree: box(Array.from({ length: 30 }, () => text('x'.repeat(5000))), { flexDirection: 'column' }),
    readback: lengthOf(5000),
  },
  { id: 'limit.label-5000', group: 7, probe: 'a Button with a 5,000-character label', tree: button({ key: 'b', label: 'x'.repeat(5000), plain: true }) },
]

const DEEP: TreeProbe[] = [
  { id: 'limit.depth-40', group: 7, probe: 'nesting 40 deep: 40 Boxes around one Text', tree: nest(40) },
]

const NODES: TreeProbe[] = [
  {
    id: 'limit.nodes-20001',
    group: 7,
    probe: 'one Box of 20,001 Texts',
    tree: box(Array.from({ length: 20_001 }, () => text('·'))),
    readback: async ui => count(await ui.findAll({ type: 'Text' }), 'Texts', 20_001),
  },
]

const MOST: Row = {
  id: 'limit.nodes-search',
  group: 7,
  probe: 'the most Texts one Box holds (9,998 to 10,001 tried; the types: "20,000 nodes")',
}

const DEEPEST: Row = {
  id: 'limit.depth-search',
  group: 7,
  probe: 'the deepest nesting that stands (Boxes around one Text, tried from 1 up to 45)',
}

test('probe 7: rows beyond maxRows', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), ROWS)
})

test('probe 7: many Buttons, Links and hotkeys', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), MANY)
})

test('probe 7: long texts', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), LONG)
})

test('probe 7: nesting 40 deep', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), DEEP)
})

test('probe 7: the deepest nesting that stands', SLOW, async ($, on) => {
  const world = stage(on)

  plan([DEEPEST])

  for (const container of CONTAINERS) {
    for (const surface of SURFACES) {
      try {
        let deepest = 0
        let reason = 'every depth up to 45 stood'

        for (let depth = 1; depth <= 45; depth += 1) {
          const out = await mountProbe($, world, { mode: 'tree', tree: nest(depth) }, container, surface)

          if (out.result === 'refused') {
            reason = `${depth} Boxes were refused: ${out.stage}: ${out.reason}`
            break
          }

          await out.ui.unmount()
          deepest = depth
        }

        emit({ ...DEEPEST, container, surface, result: 'accepted', detail: `${deepest} Boxes around one Text stand; ${reason}` })
      } catch (err) {
        emit({ ...DEEPEST, container, surface, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
      }
    }
  }
})

test('probe 7: twenty thousand nodes', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), NODES)
})

test('probe 7: the most Texts one Box holds', SLOW, async ($, on) => {
  const world = stage(on)

  plan([MOST])

  for (const container of CONTAINERS) {
    for (const surface of SURFACES) {
      try {
        const lines: string[] = []

        for (const texts of [9998, 9999, 10_000, 10_001]) {
          const out = await mountProbe($, world, { mode: 'tree', tree: box(Array.from({ length: texts }, () => text('·'))) }, container, surface)

          if (out.result === 'refused') {
            lines.push(`${texts} Texts were refused (${out.reason})`)
          } else {
            await out.ui.unmount()
            lines.push(`${texts} Texts stand`)
          }
        }

        emit({ ...MOST, container, surface, result: 'accepted', detail: `${lines.join('; ')}. Each Text here holds one string, which the count seems to take as a node too` })
      } catch (err) {
        emit({ ...MOST, container, surface, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
      }
    }
  }
})
