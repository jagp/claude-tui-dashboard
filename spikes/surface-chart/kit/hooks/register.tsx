// THROWAWAY SPIKE: the probe mod. Never install it.
//
// It draws ONE probe at a time, at two sites: the band above the prompt
// (`AbovePrompt`) and the status line site (`StatusLine`). Which probe is a
// `$.state` value a test answers (`state.get`): a tree written as plain data
// (types/index.d.ts, `Spec`), or one of a few fixed modes.
//
// Reporting, so a test reads every outcome without a failed test:
//  - an element constructor that throws while the tree is built is drawn as a
//    Text `@@THREW <message>`, a name the element table lacks as `@@ABSENT <name>`;
//  - a tree the site or the surface refuses reaches this hook's `.catch`, which
//    draws `@@REFUSED <kind> <message>`, the engine's own words;
//  - what a handler (`onPress`, ...) did goes out as a `$.ui.log` line
//    `@@ACT <json>`, which the test's `ui.log` hook hears.
import { atom, read } from 'claude-code'
import type { Register, RenderNode, Timer } from 'claude-code'

import type { Spec } from '../types'

const probeAtom = atom({ plugin: 'surface-probe', key: 'probe' } as const, null)

type Table = Record<string, unknown>
type Act = (...args: unknown[]) => unknown
type Acts = Record<string, Act>
type PressLike = { surface?: string; element?: string; component?: string; requestId?: string }

const FRAMES = ['◐', '◓', '◑', '◒']
const STAGE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>'

/** The press (or input, or select) argument among a handler's arguments. */
const pressOf = (args: readonly unknown[]): PressLike => {
  for (const arg of [...args].reverse()) {
    if (typeof arg === 'object' && arg !== null && 'surface' in arg && 'element' in arg) {
      return arg as PressLike
    }
  }

  return {}
}

/** The table has no element of that name: the probe's own finding, not an engine refusal. */
class Absent extends Error {}

/** A tree written as data, built with the surface's own element table. */
const build = (els: Table, acts: Acts, spec: Spec): RenderNode => {
  if (typeof spec === 'string') {
    return spec
  }

  const Tag = els[spec.t] as any

  if (Tag === undefined) {
    throw new Absent(spec.t)
  }

  const props: Record<string, unknown> = { ...(spec.p ?? {}) }

  for (const [prop, act] of Object.entries(spec.on ?? {})) {
    props[prop] = acts[act]
  }

  if (spec.c === undefined) {
    return <Tag {...props} />
  }

  return <Tag {...props}>{spec.c.map(child => build(els, acts, child))}</Tag>
}

// The spinner probe's own counters: how often the timer fired, how often the
// hook drew. A test reads both off the drawn text.
let timer: Timer | null = null
let ticks = 0
let renders = 0

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const probe = await read($, probeAtom)

    if (probe !== null && probe.mode === 'spinner') {
      timer?.cancel()
      ticks = 0
      renders = 0
      timer = $.clock.every(probe.everyMs ?? 100, () => {
        ticks += 1
        $.ui.invalidate('ui.render')
      })
    }

    if (probe !== null && probe.mode === 'announce') {
      for (const call of probe.calls ?? []) {
        const record = { act: call.kind, label: call.label, sent: call.text.length, surface: e.surface }

        try {
          if (call.kind === 'status') {
            $.ui.status(call.text)
          } else {
            $.ui.toast(call.text, call.options as any)
          }

          $.ui.log(`@@ACT ${JSON.stringify({ ...record, ok: true })}`, { to: 'debug' })
        } catch (err) {
          $.ui.log(`@@ACT ${JSON.stringify({ ...record, ok: false, error: String(err) })}`, { to: 'debug' })
        }
      }
    }

    return next(e)
  })

  on('ui.render', { component: ['AbovePrompt', 'StatusLine'] }, async ($, e, next) => {
    const probe = await read($, probeAtom)

    if (probe === null || probe.mode === 'pass') {
      return next(e)
    }

    if (probe.mode === 'text' && e.component === 'StatusLine') {
      return next({ ...e, props: { ...e.props, text: probe.text ?? null } })
    }

    const els = $.ui.resolve(e) as unknown as Table
    const { Text } = $.ui.resolve(e)

    if (probe.mode === 'table') {
      return <Text>{Object.keys(els).join(',')}</Text>
    }

    if (probe.mode === 'echo') {
      return (
        <Text>
          {JSON.stringify({
            surface: e.surface,
            component: e.component,
            plugin: e.plugin ?? null,
            viewport: e.viewport ?? null,
            props: e.props,
          })}
        </Text>
      )
    }

    if (probe.mode === 'spinner') {
      renders += 1

      const now = await $.clock.now()
      const frame = FRAMES[Math.floor(now / 100) % FRAMES.length]

      return <Text>{`spin ${frame} renders=${renders} ticks=${ticks} now=${now}`}</Text>
    }

    if (probe.mode === 'client') {
      // The module path is read off this source: it has to be a literal here.
      const { Client } = $.ui.resolve(e) as any

      return <Client key="spin" module="./spin-client.tsx" props={{ everyMs: 100 }} />
    }

    if (probe.mode === 'shader') {
      const { Shader, Svg } = $.ui.resolve(e) as any

      return (
        <Shader module="./probe-shader.ts">
          <Svg source={STAGE_SVG} alt="a square" />
        </Shader>
      )
    }

    // What a handler did, said where the test's `ui.log` hook hears it.
    const attempt = async (act: string, press: PressLike, call: () => unknown): Promise<void> => {
      const record = {
        act,
        surface: press.surface ?? null,
        element: press.element ?? null,
        component: press.component ?? null,
        requestId: press.requestId ?? null,
      }

      try {
        const value = await call()

        $.ui.log(`@@ACT ${JSON.stringify({ ...record, ok: true, value: value ?? null })}`, { to: 'debug' })
      } catch (err) {
        $.ui.log(`@@ACT ${JSON.stringify({ ...record, ok: false, error: String(err) })}`, { to: 'debug' })
      }
    }

    const acts: Acts = {
      noop: (...args) => attempt('noop', pressOf(args), () => null),
      copy: (...args) =>
        attempt('copy', pressOf(args), () =>
          $.ui.copy({ text: '0a1b2c3d-session-id', surface: pressOf(args).surface as any }),
        ),
      copyNoSurface: (...args) => attempt('copyNoSurface', pressOf(args), () => $.ui.copy({ text: '0a1b2c3d-session-id' })),
      toast: (...args) => attempt('toast', pressOf(args), () => $.ui.toast('probe toast')),
      toastBar: (...args) =>
        attempt('toastBar', pressOf(args), () => $.ui.toast('probe toast', { place: 'bar', key: 'probe' })),
      status: (...args) => attempt('status', pressOf(args), () => $.ui.status('x')),
      model: (...args) => attempt('model', pressOf(args), () => $.command.run({ command: 'model', args: 'sonnet' })),
      effort: (...args) => attempt('effort', pressOf(args), () => $.command.run({ command: 'effort', args: 'high' })),
      switchModel: (...args) =>
        attempt('switchModel', pressOf(args), () => $.tool.call({ tool: 'SwitchModel', model: 'sonnet' } as any)),
      compact: (...args) => attempt('compact', pressOf(args), () => $.session.compact()),
      openFolder: (...args) =>
        attempt('openFolder', pressOf(args), () => $.process.run(['xdg-open', '/home/dev/project'])),
      openVsCode: (...args) => attempt('openVsCode', pressOf(args), () => $.process.run(['code', '/home/dev/project'])),
      newSession: (...args) =>
        attempt('newSession', pressOf(args), () => $.process.run(['x-terminal-emulator', '-e', 'claude'])),
      openLogs: (...args) =>
        attempt('openLogs', pressOf(args), () => $.process.run(['xdg-open', '/home/dev/.claude/projects/p/t.jsonl'])),
      focus: (...args) =>
        attempt('focus', pressOf(args), () =>
          $.ui.focus({ requestId: pressOf(args).requestId ?? '', key: 'target' }),
        ),
      link: (...args) =>
        attempt('link', pressOf(args), () => ({ href: (args[0] as { href?: string } | undefined)?.href ?? null })),
      value: (...args) => attempt('value', pressOf(args), () => ({ value: args[0] ?? null })),
    }

    if (probe.mode === 'statusInRender') {
      // A drawing that also pins a status line: is the call let through here?
      try {
        $.ui.status('pinned while drawing')

        return <Text>status call returned</Text>
      } catch (err) {
        return <Text>{`@@THREW ${err instanceof Error ? err.message : String(err)}`}</Text>
      }
    }

    try {
      const tree = build(els, acts, probe.tree ?? '') as any

      if (probe.mode === 'keep') {
        // What the mods beneath (and the engine) draw at this site, kept above the probe's own.
        const { Box } = $.ui.resolve(e)

        return (
          <Box flexDirection="column">
            {await next(e)}
            {tree}
          </Box>
        )
      }

      return tree
    } catch (err) {
      return err instanceof Absent ? (
        <Text>{`@@ABSENT ${err.message}`}</Text>
      ) : (
        <Text>{`@@THREW ${err instanceof Error ? err.message : String(err)}`}</Text>
      )
    }
  }).catch(($, e, next) => {
    const { Text } = $.ui.resolve(e)

    return <Text>{`@@REFUSED ${next.error.kind} ${next.error.message ?? ''}`}</Text>
  })
}
