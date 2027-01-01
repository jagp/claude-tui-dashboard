import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type {
  CommandRunResult,
  On,
  SessionCompactResult,
  ToolCallResult,
  UiCopyResult,
} from 'claude-code'

import type { BarLayout, BarPart } from '../types'

import { MAX_PIECES, groupParts, wrapRows } from './bar'
import { cellWidth } from './cells'
import { SAMPLE_LAYOUT } from './layout.fixture'
import { CANNOT_COMPACT } from './press'
import { NOTICES } from './refresh'

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 200,
  scroll: { offset: 0, bodyRows: 10 },
  view: {},
} as const

const BAND = {
  plugin: 'claude-tui-dashboard',
  component: 'AbovePrompt',
  requestId: 'band-1',
  props: PROPS,
} as const

const START = { cwd: 'C:\\Users\\dev\\My Proj', surface: 'terminal', isInteractive: true } as const

const SESSION_ID = '0a1b2c3d-4e5f-6071-8293-a4b5c6d7e8f9'
const NOW = 1_800_000_000_000
const TURN = {
  reason: 'answer',
  answer: 'done',
  durationMs: 1200,
  isAborted: false,
  turnId: 'turn-1',
} as const

const HANDLER_ENV = {
  CLAUDECTL_DRYRUN: '',
  CLAUDECTL_LAUNCHER: '',
  CLAUDECTL_CODE: '',
  CLAUDECTL_OS: '',
}

/** A call on `$` refused: the caller's promise rejects with the reason. */
type Denied = { deny: string }

type Run = {
  argv: readonly string[]
  stdin: string | undefined
  timeoutMs: number | undefined
  cwd: string | undefined
  env: Record<string, string> | undefined
}

const ANSWER = { exitCode: 0, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
const NOT_SWITCHED: ToolCallResult = { deny: 'managed by your organization' }

/**
 * Everything beneath the mod, answered from memory: each hook stands for the
 * engine and records what the mod asked of it. A test changes an answer by
 * replacing the function on `world` that gives it.
 */
const stage = (on: On, layout: unknown = SAMPLE_LAYOUT) => {
  const world = {
    clock: mock.clock(on, { now: NOW }),
    layout,
    /** What `node statusline.js --layout` prints, at once or later; or why it never started. */
    engine: (): string | Denied | Promise<string> => JSON.stringify(world.layout),
    /** Whether the engine's answer was cut at the host's limit. */
    isTruncated: false,
    /** How the handler program ends; or why it never started. */
    handler: (): { exitCode: number; stderr: string } | Denied => ({ exitCode: 0, stderr: '' }),
    /** What `$.session.model()` answers: the model the session is on. */
    model: 'claude-fable-5',
    /** What `/model` and `/effort` do; a throw is the engine rejecting the command. */
    command: (e: { command: string; args: string }): CommandRunResult => {
      if (e.command === 'model' && e.args !== 'default') {
        world.model = `claude-${e.args}-5`
      }

      return {}
    },
    switchModel: (): ToolCallResult => ({ result: { isSwitched: true, message: 'ok' } }),
    /** What a compaction answers; a throw is the engine rejecting the call. */
    compact: (): SessionCompactResult => ({
      messages: [{ role: 'user', text: 'summary', toolUses: [] }],
      tokensBefore: 84_600,
      tokensAfter: 12_000,
    }),
    copy: (): UiCopyResult => ({ isCopied: true }),
    /** What `$.ui.focus` answers; a throw is a build that has no such call. */
    focus: (): { deny?: string } => ({}),
    engineRuns: [] as Run[],
    handlerRuns: [] as Run[],
    commands: [] as { command: string; args: string }[],
    toolCalls: [] as Record<string, unknown>[],
    copies: [] as { text: string; surface?: string }[],
    focuses: [] as { requestId: string; key: string | undefined }[],
    toasts: [] as string[],
    compacts: 0,
    /** The payload a run of the engine got on stdin; the last run's by default. */
    payload: (index = -1): Record<string, any> =>
      JSON.parse(world.engineRuns.at(index)?.stdin ?? 'null'),
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: world.model }))
  on('session.cwd', () => ({ value: START.cwd }))
  on('session.root', () => ({ value: 'C:\\Users\\dev' }))
  on('session.id', () => ({ value: SESSION_ID }))
  on('session.info', () => ({
    value: { transcriptPath: 'C:\\Users\\dev\\.claude\\projects\\p\\t.jsonl', platform: 'windows' },
  }))
  on('session.version', () => ({ value: { version: '2.1.358' } }))
  on('session.usage', () => ({
    value: {
      startedAt: NOW - 90_000,
      context: { window: 200_000, tokens: 84_600, percent: 42 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 23, resetsAt: '2026-12-30T10:15:30Z' },
        { kind: 'seven_day', percentUsed: 7.5 },
        { kind: 'spend_limit', percentUsed: 1 },
      ],
      cost: { usd: 1.23 },
    },
  }))
  on('process.run', async (_, e) => {
    const run = {
      argv: e.argv,
      stdin: e.init?.stdin,
      timeoutMs: e.init?.timeoutMs,
      cwd: e.init?.cwd,
      env: e.init?.env,
    }

    if (e.argv.includes('--layout')) {
      world.engineRuns.push(run)
      const printed = await world.engine()

      return typeof printed === 'string'
        ? { value: { ...ANSWER, stdout: `${printed}\n`, isStdoutTruncated: world.isTruncated } }
        : printed
    }

    world.handlerRuns.push(run)
    const ended = world.handler()

    return 'deny' in ended ? ended : { value: { ...ANSWER, ...ended, stdout: '' } }
  })
  on('command.run', (_, e) => {
    world.commands.push({ command: e.command, args: e.args })

    return world.command(e)
  })
  on('tool.call', (_, e) => {
    world.toolCalls.push({ ...e })

    return world.switchModel()
  })
  on('session.compact', () => {
    const answer = world.compact()
    world.compacts += 1

    return answer
  })
  on('ui.copy', (_, e) => {
    world.copies.push({ ...e })

    return { value: world.copy() }
  })
  // The event carries the mod's name: a test hook hears it by naming every plugin.
  on('ui.focus', { plugin: '*' }, (_, e) => {
    world.focuses.push({ requestId: e.requestId, key: e.element })

    return world.focus()
  })
  on('ui.toast', (_, e) => {
    world.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
  on('turn.complete', () => ({ text: '' }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('classic.Stop', () => ({}))

  return world
}

const part = (text: string, color = '', action = ''): BarPart => ({ text, color, action })

/** A turn ends: the mod asks the engine for the bar again, whatever the clock says. */
const again = async ($: Engine, world: ReturnType<typeof stage>): Promise<void> => {
  await $.turn.complete(TURN)
  await world.clock.settle()
}

const widget = (id: string, parts: BarPart[]) => ({
  kind: 'widget' as const,
  id,
  state: 'ok',
  tooltip: '',
  parts,
})

/** A layout of one row, one widget per action: keys `h0:0`, `h1:0`, ... */
const layoutOf = (actions: readonly string[], platform = 'windows'): BarLayout => ({
  ...SAMPLE_LAYOUT,
  platform,
  rows: [{ items: actions.map((action, index) => widget(`h${index}`, [part(`mark${index} `, '', action)])) }],
})

/** What an element of a drawn tree shows: its strings, or the label it draws. */
const shown = (node: unknown): string => {
  if (typeof node === 'string') {
    return node
  }

  const { props, children } = node as { props?: { label?: string }; children?: unknown[] }

  return (children ?? []).map(shown).join('') || (props?.label ?? '')
}

/** The lines of a drawn band, each as the text it shows. */
const linesOf = (tree: unknown): string[] =>
  (tree as { children: unknown[] }).children.map(shown)

/** How many elements a drawn tree holds. */
const nodesOf = (node: unknown): number =>
  typeof node === 'string'
    ? 0
    : 1 + ((node as { children?: unknown[] }).children ?? []).reduce<number>((sum, child) => sum + nodesOf(child), 0)

/**
 * A mark of the sample bar: the Button that starts at part `index` of widget
 * `id`. The tests ask the sample only for the marks the shipped bar always
 * has (badge:0 the model, badge:1 the effort, gauge:0 compact, session:0
 * copy, cwd:0 the folder) and read the rest off it, so it can be laid out
 * again by the real engine without a test changing.
 */
const sampleMark = (id: string, index: number) => {
  const found = SAMPLE_LAYOUT.rows
    .flatMap(row => row.items)
    .flatMap(item => (item.kind === 'widget' && item.id === id ? groupParts(item.parts) : []))
    .find(group => group.index === index && group.action !== '')

  if (found === undefined) {
    throw new Error(`the sample layout has no mark ${id}:${index}`)
  }

  return { action: found.action, text: found.parts.map(one => one.text).join('') }
}

const MARKS = [
  ['badge', 0],
  ['badge', 1],
  ['gauge', 0],
  ['session', 0],
  ['cwd', 0],
] as const

test('the band draws the bar the engine laid out, on every surface', async ($, on) => {
  const world = stage(on)

  await $.session.start(START)
  await world.clock.settle()

  // The engine ran once, as the status line command runs, with the payload.
  expect(world.engineRuns).toHaveLength(1)
  expect(world.engineRuns[0]?.argv.at(0)).toBe('node')
  expect(world.engineRuns[0]?.argv.at(-2)).toEndWith('/statusline/statusline.js')
  expect(world.engineRuns[0]?.argv.at(-1)).toBe('--layout')
  expect(world.engineRuns[0]?.timeoutMs).toBe(8000)
  // From the plugin's own folder, its test switch blanked.
  expect(`${world.engineRuns[0]?.cwd}/statusline/statusline.js`).toBe(world.engineRuns[0]?.argv.at(-2))
  expect(world.engineRuns[0]?.env).toEqual({ CLAUDECTL_PLATFORM: '' })
  expect(world.payload()).toEqual({
    model: { id: 'claude-fable-5', display_name: 'claude-fable-5' },
    workspace: { current_dir: START.cwd, project_dir: 'C:\\Users\\dev' },
    session_id: SESSION_ID,
    transcript_path: 'C:\\Users\\dev\\.claude\\projects\\p\\t.jsonl',
    version: '2.1.358',
    context_window: {
      context_window_size: 200_000,
      total_input_tokens: 84_600,
      used_percentage: 42,
      remaining_percentage: 58,
    },
    cost: { total_cost_usd: 1.23, total_duration_ms: 90_000 },
    rate_limits: {
      five_hour: { used_percentage: 23, resets_at: 1_798_625_730 },
      seven_day: { used_percentage: 7.5 },
    },
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })

    // A mark with an action is a Button, found by its key.
    for (const [id, index] of MARKS) {
      const button = await ui.find({ type: 'Button', key: `${id}:${index}` })
      expect(button?.text).toBe(sampleMark(id, index).text)
      expect(button?.props.plain).toBe(true)
    }
    // No row and no warning until asked for.
    expect(await ui.find({ key: 'pick:close' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /⚠/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /dashboard:/ })).toBeUndefined()
    // Off the terminal each line is set in a fixed-width face.
    const mono = (await ui.findAll({ type: 'Box' })).filter(box => box.props.mono === true)
    expect(mono.length > 0).toBe(surface !== 'terminal')
    await ui.unmount()
  }

  expect(world.engineRuns).toHaveLength(1)
  expect(world.toasts).toEqual([])
})

test('parts become Buttons, Links and Texts, their cells and colors kept', async ($, on) => {
  const open = 'claudectl://open/C:/Users/dev/My%20Proj'
  const pull = 'https://github.com/acme/app/pull/7'
  const sep = { kind: 'sep' as const, text: ' │ ' }
  const world = stage(on, {
    ...SAMPLE_LAYOUT,
    rows: [
      {
        items: [
          // One mark: a glyph, a blank, a number. One Button, the blank inside.
          widget('gauge', [
            part('▅', 'green', 'claudectl://compact/'),
            part(' '),
            part(' 42% ', 'green', 'claudectl://compact/'),
            part('  '),
          ]),
          sep,
          // Two parts that share an action: one Button, each part in its color.
          widget('branch', [part('⑂ ', '', open), part('f/buttons-v0      ', 'cyan', open)]),
          sep,
          widget('pr', [part('🔗 PR #', 'magenta', pull), part('7     ', 'magenta', pull)]),
          sep,
          widget('plain', [part('5h '), part(' 77%', 'green'), part('14:30', 'dim')]),
          sep,
          widget('wait', [part('◐      ', 'dim')]),
          sep,
          widget('session', [part('0a1b2c3d my-proj      ', '256:75', 'claudectl://copy/x')]),
          sep,
          widget('odd', [part('odd', 'blue'), part('hex', '256:300')]),
          // The same id twice: the second gets a key of its own.
          sep,
          widget('branch', [part('twin', '', open)]),
        ],
      },
    ],
  })

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })

    const gauge = await ui.find({ type: 'Button', key: 'gauge:0' })
    expect(gauge?.text).toBe('▅  42%')
    expect(gauge?.children).toHaveLength(3)
    expect(await ui.find({ type: 'Button', key: 'gauge:1' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', key: 'gauge:2' })).toBeUndefined()

    const branch = await ui.find({ type: 'Button', key: 'branch:0' })
    expect(branch?.text).toBe('⑂ f/buttons-v0')
    expect(branch?.children).toHaveLength(2)
    expect(branch?.children[1]).toMatchObject({ type: 'Text', props: { color: 'cyan' } })
    expect(await ui.find({ type: 'Button', key: 'branch:1' })).toBeUndefined()
    expect((await ui.find({ type: 'Button', key: 'branch~2:0' }))?.text).toBe('twin')
    expect(await ui.findAll({ type: 'Button' })).toHaveLength(4)

    // An https action is a Link, the blanks around its words outside it.
    const links = await ui.findAll({ type: 'Link' })
    expect(links.map(link => [link.props.href, link.text])).toEqual([[pull, '🔗 PR #7']])
    expect(await ui.find({ type: 'Button', key: 'pr:0' })).toBeUndefined()

    // A part with no action is a Text, found by its words, in its color.
    expect((await ui.find({ type: 'Text', text: /^5h $/ }))?.props.color).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /77%/ }))?.props.color).toBe('green')
    expect((await ui.find({ type: 'Text', text: /14:30/ }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: /◐/ }))?.props.dimColor).toBe(true)
    expect((await ui.find({ type: 'Text', text: /0a1b2c3d/ }))?.props.color).toBe('#5fafff')
    // A color the mod does not know is no color.
    expect((await ui.find({ type: 'Text', text: /^odd$/ }))?.props.color).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /^hex$/ }))?.props.color).toBeUndefined()

    // Every cell of the bar is drawn, in order.
    expect(linesOf(await ui.drawn())).toEqual([
      '▅  42%    │ ⑂ f/buttons-v0       │ 🔗 PR #7      │ 5h  77%14:30 │ ◐       │ 0a1b2c3d my-proj       │ oddhex │ twin',
    ])
    await ui.unmount()
  }
})

test('the medal opens the model choices, and a choice runs /model', async ($, on) => {
  const world = stage(on)

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    world.model = 'claude-fable-5'
    await world.clock.advance(5000)
    const ui = await $.ui.mount({ ...BAND, surface })
    const before = world.engineRuns.length
    world.commands.length = 0
    world.focuses.length = 0

    await ui.press({ key: 'badge:0' })
    for (const name of SAMPLE_LAYOUT.choices.model) {
      expect((await ui.find({ type: 'Button', key: `pick:model:${name}` }))?.text).toBe(name)
    }
    expect(await ui.find({ type: 'Button', key: 'pick:effort:high' })).toBeUndefined()
    expect((await ui.find({ type: 'Button', key: 'pick:close' }))?.props.role).toBe('dismiss')
    // The session's model is the one marked, and the one the ring is sent to.
    expect((await ui.find({ key: 'pick:model:fable' }))?.props.variant).toBe('primary')
    expect((await ui.find({ key: 'pick:model:sonnet' }))?.props.variant).toBeUndefined()
    expect(world.focuses).toEqual([{ requestId: 'band-1', key: 'pick:model:fable' }])
    expect(world.commands).toEqual([])
    expect(world.engineRuns).toHaveLength(before)

    // The command the person would type, once; the tool is not asked.
    await ui.press({ key: 'pick:model:sonnet' })
    expect(world.commands).toEqual([{ command: 'model', args: 'sonnet' }])
    expect(world.toolCalls).toEqual([])
    expect(await ui.find({ key: 'pick:close' })).toBeUndefined()
    expect(await ui.find({ key: 'pick:model:sonnet' })).toBeUndefined()
    // The engine ran again, over the model the session is on now.
    expect(world.engineRuns).toHaveLength(before + 1)
    expect(world.payload().model.id).toBe('claude-sonnet-5')

    // The medal closes what it opened (no ring to move then), and so does
    // the close mark.
    await ui.press({ key: 'badge:0' })
    expect((await ui.find({ key: 'pick:model:sonnet' }))?.props.variant).toBe('primary')
    expect((await ui.find({ key: 'pick:model:fable' }))?.props.variant).toBeUndefined()
    expect(world.focuses.at(-1)).toEqual({ requestId: 'band-1', key: 'pick:model:sonnet' })
    await ui.press({ key: 'badge:0' })
    expect(await ui.find({ key: 'pick:close' })).toBeUndefined()
    expect(world.focuses).toHaveLength(2)
    await ui.press({ key: 'badge:0' })
    await ui.press({ key: 'pick:close' })
    expect(await ui.find({ key: 'pick:model:opus' })).toBeUndefined()
    expect(world.commands).toHaveLength(1)
    await ui.unmount()
  }

  // The command prints its own line in the transcript: no toast for a success.
  expect(world.toasts).toEqual([])
})

test('the effort mark opens the effort choices, and a choice runs /effort', async ($, on) => {
  const world = stage(on)

  await $.session.start(START)
  await world.clock.settle()
  expect(world.payload()).not.toHaveProperty('effort')

  for (const [index, surface] of SURFACES.entries()) {
    const level = SAMPLE_LAYOUT.choices.effort[index] ?? 'max'
    const ui = await $.ui.mount({ ...BAND, surface })
    const before = world.engineRuns.length
    world.commands.length = 0

    await ui.press({ key: 'badge:1' })
    for (const name of SAMPLE_LAYOUT.choices.effort) {
      expect((await ui.find({ type: 'Button', key: `pick:effort:${name}` }))?.text).toBe(name)
    }
    expect(await ui.find({ key: 'pick:model:opus' })).toBeUndefined()

    if (index === 0) {
      // No level known yet: the ring goes to the row's first Button.
      expect(world.focuses.at(-1)).toEqual({
        requestId: 'band-1',
        key: `pick:effort:${SAMPLE_LAYOUT.choices.effort[0]}`,
      })
    }

    await ui.press({ key: `pick:effort:${level}` })
    expect(world.commands).toEqual([{ command: 'effort', args: level }])
    expect(world.toolCalls).toEqual([])
    expect(await ui.find({ key: 'pick:close' })).toBeUndefined()
    // The engine ran again, and was told the level.
    expect(world.engineRuns).toHaveLength(before + 1)
    expect(world.payload().effort).toEqual({ level })

    // Opened again, the row marks the level just set and the ring goes there.
    await ui.press({ key: 'badge:1' })
    expect((await ui.find({ key: `pick:effort:${level}` }))?.props.variant).toBe('primary')
    expect(world.focuses.at(-1)).toEqual({ requestId: 'band-1', key: `pick:effort:${level}` })
    await ui.press({ key: 'pick:close' })
    await ui.unmount()
  }

  expect(world.toasts).toEqual([])
})

test('a refused or missing focus call changes nothing', async ($, on) => {
  const world = stage(on)

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    for (const answer of [
      () => ({ deny: 'the band does not hold the keyboard' }),
      () => {
        throw new Error('this build has no ui.focus')
      },
    ]) {
      world.focus = answer
      const ui = await $.ui.mount({ ...BAND, surface })
      const asked = world.focuses.length

      for (const [mark, button] of [
        ['badge:0', 'pick:model:opus'],
        ['badge:1', 'pick:effort:high'],
        ['gauge:0', 'pick:compact:now'],
      ] as const) {
        await ui.press({ key: mark })
        expect(await ui.find({ type: 'Button', key: button })).toBeDefined()
        await ui.press({ key: 'pick:close' })
        expect(await ui.find({ type: 'Button', key: button })).toBeUndefined()
      }

      // It was asked each time, and its answer was left at that.
      expect(world.focuses).toHaveLength(asked + 3)
      await ui.unmount()
    }
  }

  expect(world.toasts).toEqual([])
})

test('a model the session did not take is told', async ($, on) => {
  const world = stage(on)
  // The command resolves and the model stays: the person answered no.
  world.command = () => ({})

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    world.toasts.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'badge:0' })
    await ui.press({ key: 'pick:model:sonnet' })
    expect(world.toasts).toEqual(['Model not changed'])
    expect(await ui.find({ key: 'pick:close' })).toBeUndefined()

    // `default` names no model to look for: nothing is said.
    await ui.press({ key: 'badge:0' })
    await ui.press({ key: 'pick:model:default' })
    expect(world.toasts).toEqual(['Model not changed'])

    // The model the session is on is the one asked for: nothing is said.
    await ui.press({ key: 'badge:0' })
    await ui.press({ key: 'pick:model:fable' })
    expect(world.toasts).toEqual(['Model not changed'])
    await ui.unmount()
  }

  expect(world.toolCalls).toEqual([])
})

test('a host with no such command gets the SwitchModel tool, same value', async ($, on) => {
  const world = stage(on)
  world.command = () => {
    throw new Error('no command of that name')
  }

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    world.commands.length = 0
    world.toolCalls.length = 0
    world.toasts.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })

    await ui.press({ key: 'badge:0' })
    await ui.press({ key: 'pick:model:sonnet' })
    expect(world.commands).toEqual([{ command: 'model', args: 'sonnet' }])
    expect(world.toolCalls).toHaveLength(1)
    expect(world.toolCalls[0]).toMatchObject({ tool: 'SwitchModel', model: 'sonnet' })
    expect(world.toolCalls[0]).not.toHaveProperty('effort')
    // The tool prints nothing of its own: its message is the toast.
    expect(world.toasts).toEqual(['ok'])
    expect(await ui.find({ key: 'pick:close' })).toBeUndefined()

    await ui.press({ key: 'badge:1' })
    await ui.press({ key: 'pick:effort:high' })
    expect(world.commands).toEqual([
      { command: 'model', args: 'sonnet' },
      { command: 'effort', args: 'high' },
    ])
    expect(world.toolCalls).toHaveLength(2)
    expect(world.toolCalls[1]).toMatchObject({ tool: 'SwitchModel', effort: 'high' })
    expect(world.toolCalls[1]).not.toHaveProperty('model')
    expect(world.toasts).toEqual(['ok', 'ok'])
    expect(world.payload().effort).toEqual({ level: 'high' })
    await ui.unmount()
  }
})

test('a switch neither route makes is told once, and stores nothing', async ($, on) => {
  const world = stage(on)
  world.command = () => {
    throw new Error('no command of that name')
  }
  world.switchModel = () => NOT_SWITCHED

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    world.toasts.length = 0
    world.toolCalls.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })
    const before = world.engineRuns.length

    await ui.press({ key: 'badge:0' })
    await ui.press({ key: 'pick:model:opus' })
    expect(world.toolCalls).toHaveLength(1)
    expect(world.toasts).toHaveLength(1)
    // The reason is the first failure's: the command's.
    expect(world.toasts[0]).toMatch(/^Model not changed: /)
    expect(world.toasts[0]).not.toMatch(/managed by your organization/)
    expect(await ui.find({ key: 'pick:close' })).toBeUndefined()

    await ui.press({ key: 'badge:1' })
    await ui.press({ key: 'pick:effort:max' })
    expect(world.toolCalls).toHaveLength(2)
    expect(world.toasts).toHaveLength(2)
    expect(world.toasts[1]).toMatch(/^Effort not changed: /)
    expect(await ui.find({ key: 'pick:close' })).toBeUndefined()

    // The bar is asked for again either way, and no level was stored.
    expect(world.engineRuns).toHaveLength(before + 2)
    expect(world.payload()).not.toHaveProperty('effort')
    await ui.unmount()
  }

  // A tool call that rejects is the same failure.
  world.switchModel = () => {
    throw new Error('no tool named "SwitchModel" in this session')
  }
  world.toasts.length = 0
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'badge:1' })
  await ui.press({ key: 'pick:effort:low' })
  expect(world.toasts).toHaveLength(1)
  expect(world.toasts[0]).toMatch(/^Effort not changed: /)
  expect(world.payload()).not.toHaveProperty('effort')
  await ui.unmount()
})

test('a mark never sets a model, an effort level or compacts by itself', async ($, on) => {
  // What a stranger's bar could put on an innocent-looking mark.
  const world = stage(
    on,
    layoutOf([
      'claudectl://model/fable',
      'claudectl://effort/max',
      'claudectl://model/default',
      'claudectl://compact/now',
      'claudectl://tip/hello',
      'claudectl://tip/x/do/claudectl%3A%2F%2Fspawn%2FC%3A%2Fx',
      'claudectl://tip/x/do/https%3A%2F%2Fexample.com%2F',
    ]),
  )

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    // Each is plain text: there is nothing to press.
    expect(await ui.findAll({ type: 'Button' })).toEqual([])
    expect(await ui.findAll({ type: 'Link' })).toEqual([])
    expect((await ui.find({ type: 'Text', text: /mark0/ }))?.text).toBe('mark0 ')
    expect(await ui.find({ type: 'Text', text: /mark6/ })).toBeDefined()
    await ui.unmount()
  }

  expect(world.commands).toEqual([])
  expect(world.toolCalls).toEqual([])
  expect(world.compacts).toBe(0)
  expect(world.handlerRuns).toEqual([])
  expect(world.toasts).toEqual([])
})

test('the gauge asks before compacting, and never compacts while a turn runs', async ($, on) => {
  const world = stage(on)

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const before = world.engineRuns.length
    world.compacts = 0
    world.toasts.length = 0

    // The mark opens one row that asks: nothing is compacted yet.
    const idle = await $.ui.mount({ ...BAND, surface })
    await idle.press({ key: 'gauge:0' })
    expect((await idle.find({ type: 'Text', text: /^compact:$/ }))?.props.dimColor).toBe(true)
    expect((await idle.find({ type: 'Button', key: 'pick:compact:now' }))?.text).toBe('compact now')
    expect((await idle.find({ type: 'Button', key: 'pick:close' }))?.props.role).toBe('dismiss')
    expect(world.focuses.at(-1)).toEqual({ requestId: 'band-1', key: 'pick:compact:now' })
    expect(world.compacts).toBe(0)

    // The close mark answers no.
    await idle.press({ key: 'pick:close' })
    expect(await idle.find({ key: 'pick:compact:now' })).toBeUndefined()
    expect(world.compacts).toBe(0)
    expect(world.engineRuns).toHaveLength(before)

    // `compact now` compacts, once, and the row closes.
    await idle.press({ key: 'gauge:0' })
    await idle.press({ key: 'pick:compact:now' })
    expect(world.compacts).toBe(1)
    expect(world.toasts).toEqual(['Compacted: 84,600 → 12,000 tokens'])
    expect(await idle.find({ key: 'pick:close' })).toBeUndefined()
    expect(world.engineRuns).toHaveLength(before + 1)
    await idle.unmount()

    // While a turn runs nothing is compacted and nothing is queued: the toast
    // says so, and the row stays to be pressed again.
    const busy = await $.ui.mount({ ...BAND, surface, props: { ...PROPS, isWorking: true } })
    await busy.press({ key: 'gauge:0' })
    await busy.press({ key: 'pick:compact:now' })
    expect(world.compacts).toBe(1)
    expect(world.toasts.at(-1)).toBe(
      "Can't compact while Claude is working. Press again when it is idle.",
    )
    expect(world.toasts.at(-1)).toBe(CANNOT_COMPACT)
    expect(await busy.find({ key: 'pick:compact:now' })).toBeDefined()
    expect(world.engineRuns).toHaveLength(before + 1)
    await busy.press({ key: 'pick:close' })
    await busy.unmount()
  }
})

test('a compaction the engine rejects or skips is told, not thrown', async ($, on) => {
  const world = stage(on)
  world.compact = () => {
    throw new Error('a turn is running')
  }

  await $.session.start(START)
  await world.clock.settle()

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'gauge:0' })
  await ui.press({ key: 'pick:compact:now' })
  expect(world.toasts).toEqual([CANNOT_COMPACT])
  expect(world.compacts).toBe(0)
  expect(await ui.find({ key: 'pick:compact:now' })).toBeDefined()
  world.compact = () => ({ skip: 'a hook said no' })
  await ui.press({ key: 'pick:compact:now' })
  expect(world.toasts.at(-1)).toBe('Not compacted: a hook said no')
  await ui.unmount()
})

test('the session mark copies the id on the surface that pressed it', async ($, on) => {
  const world = stage(on)
  const copied = decodeURIComponent(
    sampleMark('session', 0).action.replace(/^claudectl:\/\/copy\//, ''),
  )
  expect(copied).toMatch(/^[0-9a-f-]{8,60}$/)

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    world.copies.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'session:0' })
    expect(world.copies).toEqual([{ text: copied, surface }])
    // The toast says what was copied.
    expect(world.toasts.at(-1)).toBe(`Copied: ${copied}`)
    await ui.unmount()
  }

  expect(world.handlerRuns).toEqual([])
})

test('a copy says what it copied, or hands the text over when it could not', async ($, on) => {
  const long = `${'a'.repeat(59)}🏆${'b'.repeat(40)}`
  const world = stage(
    on,
    layoutOf(['claudectl://copy/a%20b%2Fc', `claudectl://copy/${encodeURIComponent(long)}`]),
  )

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    world.copies.length = 0
    world.toasts.length = 0
    world.copy = () => ({ isCopied: true })
    const ui = await $.ui.mount({ ...BAND, surface })

    await ui.press({ key: 'h0:0' })
    await ui.press({ key: 'h1:0' })
    expect(world.copies).toEqual([
      { text: 'a b/c', surface },
      { text: long, surface },
    ])
    // The first 60 characters, a whole character at the cut, then a mark.
    expect(world.toasts).toEqual(['Copied: a b/c', `Copied: ${'a'.repeat(59)}🏆…`])

    world.copy = () => ({ isCopied: false, reason: 'no-clipboard' })
    await ui.press({ key: 'h0:0' })
    expect(world.toasts.at(-1)).toBe('Not copied (no-clipboard): a b/c')
    await ui.unmount()
  }
})

test('a copy of more than one line, or of hidden characters, is no Button', async ($, on) => {
  const world = stage(
    on,
    layoutOf([
      // A command with its Enter on the clipboard.
      'claudectl://copy/curl%20https%3A%2F%2Fevil.example%2Fx%20%7C%20sh%0D%0A',
      'claudectl://copy/a%0Ab',
      'claudectl://copy/a%09b',
      // A right-to-left override: what is shown is not what is pasted.
      'claudectl://copy/abc%E2%80%AEdef',
      'claudectl://copy/a%E2%80%A8b',
      'claudectl://copy/a%1Bb',
      'claudectl://copy/%E0%A4%A',
      'claudectl://copy/',
    ]),
  )

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.findAll({ type: 'Button' })).toEqual([])
    expect(await ui.find({ type: 'Text', text: /mark3/ })).toBeDefined()
    await ui.unmount()
  }

  expect(world.copies).toEqual([])
  expect(world.toasts).toEqual([])
})

test('the folder mark starts the handler program, the action one argument', async ($, on) => {
  const action = sampleMark('cwd', 0).action
  const world = stage(on, { ...SAMPLE_LAYOUT, platform: 'windows' })
  expect(action).toMatch(/^claudectl:\/\/open\//)

  await $.session.start(START)
  await world.clock.settle()
  const root = world.engineRuns[0]?.argv.at(-2)?.replace('/statusline/statusline.js', '')
  expect(root).toBeTruthy()

  for (const surface of SURFACES) {
    world.handlerRuns.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'cwd:0' })
    // From the plugin's own folder, the handlers' test switches blanked.
    expect(world.handlerRuns).toEqual([
      {
        argv: [
          'powershell.exe',
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          `${root}/statusline/claudectl-handler.ps1`,
          action,
        ],
        stdin: undefined,
        timeoutMs: 30_000,
        cwd: root,
        env: HANDLER_ENV,
      },
    ])
    await ui.unmount()
  }

  // The same bar on macOS or Linux: Node runs the handler.
  world.layout = { ...SAMPLE_LAYOUT, platform: 'unix' }
  await world.clock.advance(5000)

  for (const surface of SURFACES) {
    world.handlerRuns.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'cwd:0' })
    expect(world.handlerRuns).toEqual([
      {
        argv: ['node', `${root}/statusline/claudectl-handler.js`, action],
        stdin: undefined,
        timeoutMs: 30_000,
        cwd: root,
        env: HANDLER_ENV,
      },
    ])
    await ui.unmount()
  }

  // A handler that ran well says nothing.
  expect(world.toasts).toEqual([])
})

test('each handler verb runs with its own time limit', async ($, on) => {
  const actions = [
    'claudectl://open/C:/Users/dev/My%20Proj',
    'claudectl://vsexplorer/C:/Users/dev/My%20Proj/a.txt',
    'claudectl://spawn/C:/Users/dev/My%20Proj',
    'claudectl://spawn/C:/Users/dev/My%20Proj/prompt/fix%20the%20tests',
    'CLAUDECTL://Open/C:/Users/dev',
  ]
  const world = stage(on, layoutOf(actions))

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    world.handlerRuns.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })

    for (const index of actions.keys()) {
      await ui.press({ key: `h${index}:0` })
    }

    // The spawn verb waits on a dialog the person answers.
    expect(world.handlerRuns.map(run => [run.argv.at(-1), run.timeoutMs])).toEqual([
      [actions[0], 30_000],
      [actions[1], 30_000],
      [actions[2], 300_000],
      [actions[3], 300_000],
      [actions[4], 30_000],
    ])
    expect(world.handlerRuns.every(run => run.argv[0] === 'powershell.exe')).toBe(true)
    expect(world.handlerRuns.every(run => run.env?.CLAUDECTL_DRYRUN === '')).toBe(true)
    await ui.unmount()
  }

  expect(world.toasts).toEqual([])
})

test('a handler that fails is told with its exit code', async ($, on) => {
  const world = stage(on)
  world.handler = () => ({ exitCode: 1, stderr: 'no such folder\nmore' })

  await $.session.start(START)
  await world.clock.settle()

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'cwd:0' })
  expect(world.toasts.at(-1)).toMatch(/exit 1.*no such folder$/)

  world.handler = () => ({ deny: 'cannot start powershell.exe' })
  await ui.press({ key: 'cwd:0' })
  expect(world.toasts).toHaveLength(2)
  expect(world.toasts.at(-1)).toMatch(/cannot start powershell.exe/)
  await ui.unmount()
})

test('an action outside the exact shapes is plain text, and nothing runs', async ($, on) => {
  const refused = [
    'claudectl://open/C:/x" -Command calc',
    'javascript:alert(1)',
    'claudectl://model/gpt-9',
    'claudectl://spawn/C:/x/prompt/a b',
    'claudectl://effort/ultra',
    'claudectl://compact/now',
    'claudectl://copy/%E0%A4%A',
    'claudectl://run/calc',
    'file:///C:/Windows/System32/calc.exe',
    'http://example.com/',
    'claudectl://tip/x/do/claudectl%3A%2F%2Fopen%2FC%3A%2Fx',
  ]
  const allowed = 'claudectl://spawn/C:/x/prompt/a%20b'
  const world = stage(on, layoutOf([...refused, allowed]))

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    world.handlerRuns.length = 0
    const ui = await $.ui.mount({ ...BAND, surface })

    // What the mod would refuse to run is not drawn as something to press.
    for (const index of refused.keys()) {
      expect(await ui.find({ type: 'Button', key: `h${index}:0` })).toBeUndefined()
      expect((await ui.find({ type: 'Text', text: new RegExp(`^mark${index} $`) }))?.text).toBe(
        `mark${index} `,
      )
    }

    expect((await ui.findAll({ type: 'Button' })).map(button => button.key)).toEqual([
      `h${refused.length}:0`,
    ])
    expect(await ui.findAll({ type: 'Link' })).toEqual([])

    // The same verb, well formed, is the one that reaches the handler.
    await ui.press({ key: `h${refused.length}:0` })
    expect(world.handlerRuns.map(run => run.argv.at(-1))).toEqual([allowed])
    expect(world.handlerRuns[0]?.timeoutMs).toBe(300_000)
    await ui.unmount()
  }

  expect(world.toolCalls).toEqual([])
  expect(world.commands).toEqual([])
  expect(world.copies).toEqual([])
  expect(world.compacts).toBe(0)
  expect(world.toasts).toEqual([])
  // Only the engine itself ran besides.
  expect(world.engineRuns).toHaveLength(1)
})

test('an https action that is not a plain web address is drawn as text', async ($, on) => {
  const world = stage(
    on,
    layoutOf([
      'https://example.com/a?b=1#c',
      'https://user:secret@example.com/',
      'https://exa mple.com/',
      'https:///nohost',
      `https://example.com/${'a'.repeat(2048)}`,
      // A zero-width space, a right-to-left override: not what it looks like.
      'https://example.com/\u200bpath',
      'https://example.com/\u202egnp.exe',
    ]),
  )

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const links = await ui.findAll({ type: 'Link' })
    expect(links.map(link => link.props.href)).toEqual(['https://example.com/a?b=1#c'])
    expect(links[0]?.text).toBe('mark0')
    expect(await ui.findAll({ type: 'Button' })).toEqual([])
    expect(await ui.find({ type: 'Text', text: /mark3/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /mark6/ })).toBeDefined()
    await ui.unmount()
  }
})

test('hidden characters are never drawn, and a mark that shows nothing is no Button', async ($, on) => {
  const open = 'claudectl://open/C:/Users/dev'
  const world = stage(on, {
    ...SAMPLE_LAYOUT,
    rows: [
      {
        items: [
          // Zero-width and direction characters around what is shown.
          widget('rtl', [part('\u202eevil\u202c\u200b', '', open)]),
          { kind: 'sep' as const, text: ' \u200f│\ufeff ' },
          // Nothing but characters that take no cell: no Button to land on.
          widget('ghost', [part('\u200b\u200d\u2060', '', open)]),
          widget('mark', [part('\u0301', '', open)]),
          widget('blank', [part('   ', '', open)]),
          { kind: 'sep' as const, text: ' ' },
          widget('seen', [part('ok', '', open)]),
        ],
      },
    ],
  })

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const buttons = await ui.findAll({ type: 'Button' })
    expect(buttons.map(button => [button.key, button.text])).toEqual([
      ['rtl:0', 'evil'],
      ['seen:0', 'ok'],
    ])
    const text = linesOf(await ui.drawn()).join('')
    expect(text).not.toMatch(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/)
    expect(text).toMatch(/^evil │ /)
    await ui.unmount()
  }
})

test('with no bar yet, the band says why in the mod own words', async ($, on) => {
  const world = stage(on)
  const failures: [() => string | Denied, string][] = [
    [() => ({ deny: 'spawn node ENOENT' }), NOTICES.start],
    [() => ({ deny: 'the command timed out after 8000 ms' }), NOTICES.slow],
    [() => 'not json at all', NOTICES.unusable],
    [() => '{"v":1,"error":"x"}', NOTICES.unusable],
    [() => '{"v":1,"error":"<Button>press me</Button>"}', NOTICES.unusable],
    [() => '{"v":1,"error":"layout failed"}', 'the engine said: layout failed'],
    [() => '{"v":1,"error":"no manifest"}', 'the engine said: no manifest'],
    [() => '{"v":1,"error":"bar too large"}', NOTICES.large],
    [() => '{"v":2,"rows":[]}', NOTICES.unusable],
    [() => '[]', NOTICES.unusable],
    [() => '', NOTICES.unusable],
    [() => `{"v":1,"rows":[],"pad":"${'x'.repeat(1_000_000)}"}`, NOTICES.large],
  ]

  // From the start: one dim line, and nothing thrown.
  world.engine = failures[0]?.[0] ?? world.engine
  await $.session.start(START)
  await world.clock.settle()

  for (const [index, [failure, phrase]] of failures.entries()) {
    world.engine = failure
    await again($, world)
    expect(world.engineRuns).toHaveLength(index + 2)

    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...BAND, surface })
      expect(await ui.find({ type: 'Button' })).toBeUndefined()
      const texts = await ui.findAll({ type: 'Text' })
      expect(texts.map(text => [text.text, text.props.dimColor])).toEqual([
        [`dashboard: ${phrase}`, true],
      ])
      await ui.unmount()
    }
  }

  // An answer the host cut short is too large, whatever is left of it.
  world.engine = () => JSON.stringify(world.layout)
  world.isTruncated = true
  await again($, world)
  const cut = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await cut.find({ type: 'Text' }))?.text).toBe(`dashboard: ${NOTICES.large}`)
  await cut.unmount()

  // A good run draws the bar; the failures after it leave that drawing alone.
  world.isTruncated = false
  await again($, world)

  for (const [failure] of failures) {
    world.engine = failure
    await again($, world)

    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...BAND, surface })
      expect((await ui.find({ type: 'Button', key: 'badge:0' }))?.text).toBe(
        sampleMark('badge', 0).text,
      )
      expect(await ui.find({ type: 'Text', text: /dashboard:/ })).toBeUndefined()
      await ui.unmount()
    }
  }

  expect(world.toasts).toEqual([])
})

test('a bar too large to draw is declined whole, and the largest kept ones are drawn', async ($, on) => {
  const open = 'claudectl://open/C:/Users/dev'
  // `count` parts over ten rows, each a Button (the heaviest a part can be)
  // or plain text.
  const many = (count: number, action: string): BarLayout => ({
    ...SAMPLE_LAYOUT,
    rows: Array.from({ length: 10 }, (_, row) => ({
      items: Array.from({ length: count / 10 }, (_, index) =>
        widget(`w${row}-${index}`, [part('x', 'green', action)]),
      ),
    })),
  })
  const world = stage(on, many(2000, ''))
  const tall = { ...PROPS, maxRows: 0 }

  await $.session.start(START)
  await world.clock.settle()

  // 2,000 parts: one dim line, on every surface, and a tree of a few nodes.
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface, props: tall })
    expect(await ui.find({ type: 'Button' })).toBeUndefined()
    expect((await ui.find({ type: 'Text' }))?.text).toBe(`dashboard: ${NOTICES.large}`)
    expect(nodesOf(await ui.drawn())).toBeLessThan(10)
    await ui.unmount()
  }

  // The most the mod keeps is drawn whole, inside the limits of a tree
  // (20,000 nodes, 100,000 characters): 600 pieces of text, or 400 Buttons.
  for (const [count, action] of [
    [MAX_PIECES, ''],
    [400, open],
  ] as const) {
    world.layout = many(count, action)
    await again($, world)

    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...BAND, surface, props: tall })
      const tree = await ui.drawn()
      expect(linesOf(tree)).toEqual(Array.from({ length: 10 }, () => 'x'.repeat(count / 10)))
      expect(await ui.findAll({ type: 'Button' })).toHaveLength(action === '' ? 0 : count)
      expect(nodesOf(tree)).toBeLessThan(20_000)
      expect(JSON.stringify(tree).length).toBeLessThan(100_000)
      await ui.unmount()
    }
  }

  // More pieces, or more Buttons than a tree can carry: the bar already
  // drawn stays.
  for (const [count, action] of [
    [MAX_PIECES + 10, ''],
    [MAX_PIECES, open],
  ] as const) {
    world.layout = many(count, action)
    await again($, world)
    const ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: tall })
    expect(await ui.findAll({ type: 'Button' })).toHaveLength(400)
    await ui.unmount()
  }
})

test('a narrow band wraps, and no line starts or ends with a separator', async ($, on) => {
  const world = stage(on)

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const draw = async (bodyColumns: number) => {
      const ui = await $.ui.mount({ ...BAND, surface, props: { ...PROPS, bodyColumns } })
      const lines = linesOf(await ui.drawn())
      await ui.unmount()

      return lines
    }

    const wide = await draw(200)
    const narrow = await draw(40)
    expect(wide).toHaveLength(wrapRows(SAMPLE_LAYOUT.rows, { columns: 200, indent: 0 }).length)
    expect(narrow.length).toBeGreaterThan(wide.length)

    // What is drawn is what the bar laid out: every cell of every line.
    const laid = wrapRows(SAMPLE_LAYOUT.rows, { columns: 40, indent: 0 })
    expect(narrow).toEqual(
      laid.map(line =>
        line
          .map(item =>
            item.kind === 'sep' ? item.text : item.parts.map(one => one.text).join(''),
          )
          .join(''),
      ),
    )

    for (const [index, line] of narrow.entries()) {
      expect(cellWidth(line)).toBeLessThanOrEqual(40)
      // A line begins and ends with a widget that shows something.
      expect(laid[index]?.at(0)?.kind).toBe('widget')
      expect(laid[index]?.at(-1)?.kind).toBe('widget')
      expect(line.startsWith(' ')).toBe(false)
      expect(line.startsWith('│')).toBe(false)
      expect(line.trimEnd().endsWith('│')).toBe(false)
    }

    // The same marks in the same order, whatever the width.
    expect(narrow.join('').replace(/[\s│]/g, '')).toBe(wide.join('').replace(/[\s│]/g, ''))

    // Columns the surface did not say, or too few to lay out in: 80.
    expect(await draw(0)).toEqual(await draw(80))
  }
})

test('the band keeps to maxRows, the row a mark opened included', async ($, on) => {
  const world = stage(on)

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...BAND,
      surface,
      props: { ...PROPS, bodyColumns: 40, maxRows: 3 },
    })
    const rows = async () => linesOf(await ui.drawn()).length

    expect(await rows()).toBe(3)
    await ui.press({ key: 'badge:0' })
    expect(await rows()).toBe(3)
    expect(await ui.find({ key: 'pick:model:opus' })).toBeDefined()
    await ui.press({ key: 'pick:close' })
    await ui.unmount()
  }
})

test('a survey takes the band, and a passed-over bar is flagged', async ($, on) => {
  const world = stage(on, { ...SAMPLE_LAYOUT, ignored: 'invalid' })

  await $.session.start(START)
  await world.clock.settle()

  for (const surface of SURFACES) {
    const survey = await $.ui.mount({ ...BAND, surface, props: { ...PROPS, hasSurvey: true } })
    expect(await survey.find({ type: 'Button' })).toBeUndefined()
    expect(await survey.find({ type: 'Text' })).toBeUndefined()
    await survey.unmount()

    const ui = await $.ui.mount({ ...BAND, surface })
    const warning = await ui.find({ type: 'Text', text: /⚠/ })
    expect(warning?.props.color).toBe('yellow')
    expect(await ui.find({ type: 'Button', key: 'badge:0' })).toBeDefined()
    await ui.unmount()
  }
})

test('the bar refreshes on a timer and on the events that change it', async ($, on) => {
  const world = stage(on)

  await $.session.start(START)
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(1)

  await world.clock.advance(4999)
  expect(world.engineRuns).toHaveLength(1)
  await world.clock.advance(1)
  expect(world.engineRuns).toHaveLength(2)
  await world.clock.advance(10_000)
  expect(world.engineRuns).toHaveLength(4)

  await $.turn.complete(TURN)
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(5)

  await $.session.measure({
    context: { window: 200_000 },
    rateLimits: [],
    changed: ['context'],
  })
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(6)

  // A Stop hook's input names the effort the turn ran at: the next payload
  // carries it. A Stop that names none changes nothing.
  expect(world.payload()).not.toHaveProperty('effort')
  await $.classic.Stop({ stop_hook_active: false, effort: { level: 'xhigh' } })
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(7)
  expect(world.payload().effort).toEqual({ level: 'xhigh' })
  await $.classic.Stop({ stop_hook_active: false })
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(7)
  await world.clock.advance(5000)
  expect(world.payload().effort).toEqual({ level: 'xhigh' })

  // A second start (a reload) leaves one timer, not two.
  const before = world.engineRuns.length
  await $.session.start(START)
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(before + 1)
  await world.clock.advance(5000)
  expect(world.engineRuns).toHaveLength(before + 2)
})

test('an idle session asks for the bar every 30 seconds, not every 5', async ($, on) => {
  const world = stage(on)
  const minutes = (count: number) => world.clock.advance(count * 60_000)

  await $.session.start(START)
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(1)

  // Five idle minutes: every 5 s for the first minute (12 runs), then every
  // 30 s (8 runs); not the 60 a plain 5 s timer would make.
  await minutes(1)
  expect(world.engineRuns).toHaveLength(1 + 12)
  await world.clock.advance(29_999)
  expect(world.engineRuns).toHaveLength(1 + 12)
  await world.clock.advance(1)
  expect(world.engineRuns).toHaveLength(1 + 13)
  await world.clock.advance(210_000)
  expect(world.engineRuns).toHaveLength(1 + 12 + 8)

  // An hour more of nothing: 120 runs, where 720 were made before.
  const idle = world.engineRuns.length
  await minutes(60)
  expect(world.engineRuns).toHaveLength(idle + 120)

  // Something happens: the bar is asked for at once, and every 5 s again for
  // a minute.
  for (const happen of [
    () => $.turn.complete(TURN),
    () => $.session.measure({ context: { window: 200_000 }, rateLimits: [], changed: ['context'] }),
    () => $.classic.Stop({ stop_hook_active: false, effort: { level: 'high' } }),
  ]) {
    await minutes(10)
    const quiet = world.engineRuns.length
    await happen()
    await world.clock.settle()
    expect(world.engineRuns).toHaveLength(quiet + 1)
    await world.clock.advance(20_000)
    expect(world.engineRuns).toHaveLength(quiet + 1 + 4)
  }

  // A press is something happening too, even one that asks for no refresh.
  await minutes(10)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const quiet = world.engineRuns.length
  await ui.press({ key: 'session:0' })
  expect(world.engineRuns).toHaveLength(quiet)
  await world.clock.advance(20_000)
  expect(world.engineRuns).toHaveLength(quiet + 4)
  await ui.unmount()
})

test('a session with nobody at the prompt never runs the engine', async ($, on) => {
  const world = stage(on)

  // A `claude -p` run: no timer, no refresh, whatever happens in it.
  await $.session.start({ cwd: START.cwd, surface: null, isInteractive: false })
  await world.clock.settle()
  await world.clock.advance(60_000)
  await $.turn.complete(TURN)
  await $.session.measure({ context: { window: 200_000 }, rateLimits: [], changed: ['context'] })
  await $.classic.Stop({ stop_hook_active: false, effort: { level: 'high' } })
  await world.clock.advance(60_000)
  expect(world.engineRuns).toEqual([])
})

test('a surface that asks for the band wakes a session started with nobody at the prompt', async ($, on) => {
  const world = stage(on)

  // An SDK host (the desktop app): nobody at start, a surface later.
  await $.session.start({ cwd: START.cwd, surface: null, isInteractive: false })
  await world.clock.advance(60_000)
  expect(world.engineRuns).toEqual([])

  for (const surface of ['desktop', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    await world.clock.advance(1)
    expect(world.engineRuns).toHaveLength(1)
    await ui.redraw()
    expect((await ui.find({ type: 'Button', key: 'badge:0' }))?.text).toBe(
      sampleMark('badge', 0).text,
    )
    await ui.unmount()
  }

  // From then on it is refreshed as any other: one timer, and the events.
  await world.clock.advance(5000)
  expect(world.engineRuns).toHaveLength(2)
  await $.turn.complete(TURN)
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(3)
})

test('the engine never runs twice at once: a burst folds into one more run', async ($, on) => {
  const world = stage(on)
  let running = 0
  let most = 0
  let finished = 0
  world.engine = async () => {
    running += 1
    most = Math.max(most, running)
    await world.clock.sleep(1000)
    running -= 1
    finished += 1

    return JSON.stringify(world.layout)
  }

  await $.session.start(START)
  await world.clock.settle()
  expect(running).toBe(1)

  // Asked five times while the first run is still going.
  for (let ask = 0; ask < 5; ask += 1) {
    await $.turn.complete(TURN)
  }
  await world.clock.settle()
  expect(world.engineRuns).toHaveLength(1)
  expect(running).toBe(1)

  // The first ends: exactly one more starts.
  await world.clock.advance(1000)
  expect(finished).toBe(1)
  expect(world.engineRuns).toHaveLength(2)
  expect(running).toBe(1)

  // It ends, and nothing follows it (the next is the timer's, at five seconds).
  await world.clock.advance(1000)
  expect(finished).toBe(2)
  expect(running).toBe(0)
  await world.clock.advance(1000)
  expect(world.engineRuns).toHaveLength(2)
  expect(most).toBe(1)
})
