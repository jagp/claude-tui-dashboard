// THROWAWAY SPIKE: what every probe test shares.
//
// A test file has no file system: each result leaves as one line on the
// console, `@@CELL <json>`, which `claude plugin test` passes through and
// ../run.mjs collects. `@@PLAN` lines say which cells a test means to report,
// so a probe that takes its test down still shows up, as "kit cannot show".
import type { On } from 'claude-code'
import type { Engine } from 'claude-code/testing'

import type { Probe, Spec } from '../types'

declare const console: { log: (...values: unknown[]) => void }

export const PLUGIN = 'surface-probe'
export const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
export const CONTAINERS = ['band', 'statusline'] as const

export type Surface = (typeof SURFACES)[number]
export type Container = (typeof CONTAINERS)[number]
export type Result = 'accepted' | 'refused' | 'kit cannot show'

export type Cell = {
  id: string
  group: number
  probe: string
  aspect?: string
  container: string
  surface: string
  result: Result
  detail: string
  /** For a refusal: the reason alone, word for word as the engine or the kit gave it. */
  reason?: string
}

export type Row = { id: string; group: number; probe: string; aspect?: string }

/** The props the engine hands each site, as a test has to spell them. */
export const SITE = {
  band: {
    component: 'AbovePrompt',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns: 120,
      scroll: { offset: 0, bodyRows: 10 },
      view: {},
    },
  },
  statusline: {
    component: 'StatusLine',
    props: { text: 'what the statusLine command printed', isManaged: false, isWorking: false, maxRows: 5, columns: 120 },
  },
} as const

/** Long enough for every loop here; the kit's default is five seconds. */
export const SLOW = { timeoutMs: 240_000 } as const

const ascii = (text: string): string =>
  text.replace(/[\u007f-\uffff]/g, unit => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)

export const emit = (cell: Cell): void => {
  console.log(`@@CELL ${ascii(JSON.stringify(cell))}`)
}

/** Says ahead of the work which cells these rows will report. */
export const plan = (
  rows: readonly Row[],
  containers: readonly string[] = CONTAINERS,
  surfaces: readonly string[] = SURFACES,
): void => {
  for (const { id, group, probe, aspect } of rows) {
    for (const container of containers) {
      for (const surface of surfaces) {
        // Only the row's own four fields: a probe's tree can be far too long for a line.
        console.log(`@@PLAN ${ascii(JSON.stringify({ id, group, probe, aspect, container, surface }))}`)
      }
    }
  }
}

export const clip = (text: string, most = 700): string =>
  text.length <= most ? text : `${text.slice(0, most)}… (+${text.length - most} characters)`

export const words = (err: unknown): string => String(err)

/** A string's code points, for saying exactly what changed. */
export const points = (text: string): string =>
  [...text].map(char => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ')

export type World = {
  probe: Probe | null
  version: number
  /** Every `$.ui.log` line the mod wrote. */
  logs: string[]
}

/**
 * The two hooks every probe test needs beneath the mod: the probe it reads
 * from `$.state`, and its `$.ui.log` lines.
 */
export const stage = (on: On): World => {
  const world: World = { probe: null, version: 0, logs: [] }

  on('state.get', () => ({ value: { value: world.probe, version: world.version } }) as any)
  on('ui.log', (_, e) => {
    world.logs.push(e.text)

    return { value: undefined }
  })

  return world
}

/** The `@@ACT` records among the mod's log lines, from `from` on. */
export const actsSince = (world: World, from: number): Record<string, any>[] =>
  world.logs
    .slice(from)
    .filter(line => line.startsWith('@@ACT '))
    .map(line => JSON.parse(line.slice(6)))

export type Outcome =
  | { result: 'accepted'; drawn: any; ui: any }
  | { result: 'refused'; stage: string; reason: string }

/**
 * Mounts one probe at a site on a surface and says whether a tree of the
 * mod's stands: refused when the mount or the read rejects, or when the mod
 * drew one of its two marks in the tree's place.
 */
export const mountProbe = async (
  $: Engine,
  world: World,
  probe: Probe,
  container: Container,
  surface: Surface,
  extra: Record<string, unknown> = {},
): Promise<Outcome> => {
  world.probe = probe
  world.version += 1

  let ui: any

  try {
    ui = await ($.ui.mount as any)({
      plugin: PLUGIN,
      surface,
      component: SITE[container].component,
      props: SITE[container].props,
      ...extra,
    })
  } catch (err) {
    return { result: 'refused', stage: 'the kit rejected the mount', reason: words(err) }
  }

  try {
    const drawn = await ui.drawn()
    const marks = await ui.findAll({ type: 'Text', text: /^@@(REFUSED|THREW|ABSENT) / })

    if (marks.length > 0) {
      const text: string = marks[0].text

      await ui.unmount()

      if (text.startsWith('@@ABSENT ')) {
        return {
          result: 'refused',
          stage: 'no such element',
          reason: `the table $.ui.resolve(e) answers holds no <${text.slice('@@ABSENT '.length)}>, so the mod had nothing to build (the probe's own words, not the engine's)`,
        }
      }

      if (text.startsWith('@@THREW ')) {
        return {
          result: 'refused',
          stage: 'the element constructor threw while the hook built the tree',
          reason: text.slice('@@THREW '.length),
        }
      }

      const [, kind = '?', reason = ''] = /^@@REFUSED (\S+) ([\s\S]*)$/.exec(text) ?? []

      return {
        result: 'refused',
        stage: `the hook's answer was refused (its .catch read next.error, kind "${kind}")`,
        reason,
      }
    }

    return { result: 'accepted', drawn, ui }
  } catch (err) {
    try {
      await ui.unmount()
    } catch {
      // Already gone.
    }

    return { result: 'refused', stage: 'the kit rejected the read of the drawing', reason: words(err) }
  }
}

/** The cell for a probe whose tree did not stand: where it fell, and the reason word for word. */
export const refusal = (
  base: Omit<Cell, 'result' | 'detail' | 'reason'>,
  out: { stage: string; reason: string },
  lead = '',
): Cell => ({ ...base, result: 'refused', detail: `${lead}${out.stage}: ${out.reason}`, reason: out.reason })

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

const short = (value: unknown): string => {
  const text = value === undefined ? 'nothing' : JSON.stringify(value)

  return text.length <= 60 ? text : `${text.slice(0, 60)}…`
}

/** Adjacent strings are one run of text however the kit splits them. */
const joined = (children: readonly unknown[]): unknown[] => {
  const out: unknown[] = []

  for (const child of children) {
    const last = out[out.length - 1]

    if (typeof child === 'string' && typeof last === 'string') {
      out[out.length - 1] = last + child
    } else {
      out.push(child)
    }
  }

  return out
}

/** True for a Box that holds nothing but Boxes that hold nothing: nothing of it would show. */
export const isHollow = (node: any): boolean =>
  typeof node === 'object' && node !== null && node.type === 'Box' && (node.children ?? []).every(isHollow)

/** How two texts differ, without printing either whole. */
const textDiff = (sent: string, drawn: string): string => {
  if (sent.length <= 40 && drawn.length <= 40) {
    return `sent the text ${JSON.stringify(sent)}, drawn ${JSON.stringify(drawn)} (${points(drawn).slice(0, 80)})`
  }

  let agree = 0

  while (agree < sent.length && agree < drawn.length && sent[agree] === drawn[agree]) {
    agree += 1
  }

  return `sent a text of ${sent.length} code units, drawn one of ${drawn.length}; they agree for the first ${agree}, then the drawn one reads ${JSON.stringify(drawn.slice(agree, agree + 60))}`
}

/**
 * Where the tree the kit holds differs from the tree the mod was asked to
 * draw. The kit keeps an element's `hover` beside its `props`, and holds a
 * lone leaf inside a column Box of its own: neither is a difference.
 */
export const diffTree = (spec: Spec, node: any, path = 'root'): string[] => {
  if (typeof spec === 'string') {
    if (node === spec) {
      return []
    }

    return [typeof node === 'string' ? `${path}: ${textDiff(spec, node)}` : `${path}: sent a text, drawn ${short(node)}`]
  }

  if (typeof node !== 'object' || node === null) {
    return [`${path}: sent <${spec.t}>, drawn ${short(node)}`]
  }

  if (node.type !== spec.t) {
    return [`${path}: sent <${spec.t}>, drawn <${node.type}>${isHollow(node) ? ' with nothing in it' : ` holding ${short(node.children)}`}`]
  }

  const out: string[] = []
  const sent = spec.p ?? {}
  const kept = { ...(node.props ?? {}), ...(node.hover === undefined ? {} : { hover: node.hover }) }

  for (const key of new Set([...Object.keys(sent), ...Object.keys(kept)])) {
    if (!same(sent[key], kept[key])) {
      out.push(`${path}<${spec.t}>.${key}: sent ${short(sent[key])}, drawn ${short(kept[key])}`)
    }
  }

  const want = joined(spec.c ?? [])
  const have = joined(node.children ?? [])

  if (want.length !== have.length) {
    out.push(`${path}<${spec.t}>: sent ${want.length} children, drawn ${have.length}`)

    return out
  }

  want.forEach((child, index) => {
    out.push(...diffTree(child as Spec, have[index], `${path}/${index}`))
  })

  return out
}

/** The drawing without the column Box the kit holds a lone leaf in. */
export const unwrapped = (spec: Spec, drawn: any): any => {
  const isWrapper =
    typeof spec !== 'string' &&
    spec.t !== 'Box' &&
    drawn?.type === 'Box' &&
    same(drawn.props, { flexDirection: 'column' }) &&
    (drawn.children ?? []).length === 1

  return isWrapper ? drawn.children[0] : drawn
}

export const sayDiffs = (diffs: readonly string[]): string =>
  diffs.length === 0
    ? 'drawn as sent'
    : `DRAWN DIFFERS FROM SENT: ${diffs.slice(0, 4).join('; ')}${diffs.length > 4 ? `; and ${diffs.length - 4} more` : ''}`

export type TreeProbe = Row & {
  tree: Spec
  /** A further read of the mounted drawing, added to the cell's detail. */
  readback?: (ui: any, drawn: any) => Promise<string>
}

/** One cell for a tree probe: mounted, read back, compared, let go. */
export const treeCell = async (
  $: Engine,
  world: World,
  probe: TreeProbe,
  container: Container,
  surface: Surface,
  extra: Record<string, unknown> = {},
): Promise<Cell> => {
  const base = {
    id: probe.id,
    group: probe.group,
    probe: probe.probe,
    ...(probe.aspect === undefined ? {} : { aspect: probe.aspect }),
    container,
    surface,
  }

  try {
    const out = await mountProbe($, world, { mode: 'tree', tree: probe.tree }, container, surface, extra)

    if (out.result === 'refused') {
      return refusal(base, out)
    }

    let detail = sayDiffs(diffTree(probe.tree, unwrapped(probe.tree, out.drawn)))

    if (probe.readback !== undefined) {
      detail += `; ${await probe.readback(out.ui, out.drawn)}`
    }

    await out.ui.unmount()

    return { ...base, result: 'accepted', detail: clip(detail) }
  } catch (err) {
    return { ...base, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` }
  }
}

/** Every cell of a list of tree probes, each reported as it lands. */
export const runTreeProbes = async (
  $: Engine,
  world: World,
  probes: readonly TreeProbe[],
  containers: readonly Container[] = CONTAINERS,
): Promise<void> => {
  plan(probes, containers)

  for (const probe of probes) {
    for (const container of containers) {
      for (const surface of SURFACES) {
        emit(await treeCell($, world, probe, container, surface))
      }
    }
  }
}

// Builders for trees written as data.
type Props = Record<string, unknown>

export const text = (words_: string, props?: Props): Spec =>
  props === undefined ? { t: 'Text', c: [words_] } : { t: 'Text', p: props, c: [words_] }

export const box = (children: Spec[], props?: Props): Spec =>
  props === undefined ? { t: 'Box', c: children } : { t: 'Box', p: props, c: children }

export const row = (children: Spec[], props: Props = {}): Spec =>
  box(children, { flexDirection: 'row', ...props })

export const button = (props: Props, children?: Spec[], act = 'noop'): Spec =>
  children === undefined
    ? { t: 'Button', p: props, on: { onPress: act } }
    : { t: 'Button', p: props, c: children, on: { onPress: act } }

export const leaf = (tag: string, props: Props, handlers?: Record<string, string>): Spec =>
  handlers === undefined ? { t: tag, p: props } : { t: tag, p: props, on: handlers }
