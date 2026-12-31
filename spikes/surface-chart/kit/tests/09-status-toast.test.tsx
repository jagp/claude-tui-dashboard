// THROWAWAY SPIKE, probe 9: `$.ui.status(text)` and `$.ui.toast(text)` made
// by a hook, with the session started on each surface in turn. The hooks of
// this test stand for the engine: they show what the API hands down, and so
// whether anything is cut before the engine gets it.
import { test } from 'claude-code/testing'

import { GLYPHS } from './aspects.gen'
import { CONTAINERS, SLOW, SURFACES, actsSince, clip, emit, mountProbe, plan, refusal, stage, words } from './harness'
import type { Row } from './harness'
import type { Announce } from '../types'

const LENGTHS = [1, 2000, 2001, 10_000, 10_001, 100_000]
const EVERY_GLYPH = GLYPHS.filter(family => !['g11', 'g12'].includes(family.id))
  .flatMap(family => family.samples)
  .join(' ')

type Call = Row & { call: Announce }

const say = (kind: 'status' | 'toast', id: string, probe: string, text: string, options?: Record<string, unknown>): Call => ({
  id: `announce.${kind}.${id}`,
  group: 9,
  probe: `\`$.ui.${kind}\` from a session.start hook: ${probe}`,
  call: { kind, label: id, text, ...(options === undefined ? {} : { options }) },
})

const CALLS: Call[] = [
  ...LENGTHS.map(length => say('status', `len-${length}`, `${length.toLocaleString('en-US')} characters`, 'x'.repeat(length))),
  say('status', 'glyphs', 'every glyph sample of the chart', EVERY_GLYPH),
  say('status', 'escape', 'a text holding an SGR escape', '\u001b[31mred\u001b[0m'),
  say('status', 'newline', 'a text of two lines', 'one\ntwo'),
  ...LENGTHS.map(length => say('toast', `len-${length}`, `${length.toLocaleString('en-US')} characters`, 'x'.repeat(length))),
  say('toast', 'glyphs', 'every glyph sample of the chart', EVERY_GLYPH),
  say('toast', 'bar', 'with { place: "bar", key }', 'three checks failed', { place: 'bar', key: 'checks' }),
  say('toast', 'key-no-bar', 'with { key } and no place (the types: refused without place "bar")', 'three checks failed', { key: 'checks' }),
  say('toast', 'timeout', 'with { timeoutMs: 60000 }', 'stays a minute', { timeoutMs: 60_000 }),
]

const CUT: Row = {
  id: 'announce.cut',
  group: 9,
  probe: 'is a long status or toast text cut? (the types: a toast shows its first 2,000 characters, 10,000 remotely)',
}

const IN_RENDER: Row = {
  id: 'announce.in-render',
  group: 9,
  probe: '`$.ui.status` called while the site\'s `ui.render` hook draws',
}

test('probe 9: status and toast from a hook', SLOW, async ($, on) => {
  const world = stage(on)
  const heard: { event: string; e: any }[] = []

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', (_, e) => (heard.push({ event: 'ui.status', e }), { value: undefined }) as any)
  on('ui.toast', (_, e) => (heard.push({ event: 'ui.toast', e }), { value: undefined }) as any)

  plan(CALLS, ['none'])
  plan([CUT], ['none'])
  plan([IN_RENDER])

  for (const surface of SURFACES) {
    let longestCut = ''

    for (const probe of CALLS) {
      const { call, ...rowOf } = probe
      const base = { ...rowOf, container: 'none', surface }

      try {
        const logsFrom = world.logs.length
        const heardFrom = heard.length

        world.probe = { mode: 'announce', calls: [call] }
        world.version += 1
        await $.session.start({ cwd: '/', surface, isInteractive: true } as any)

        const [did] = actsSince(world, logsFrom)
        const got = heard.slice(heardFrom).find(one => one.event === `ui.${call.kind}`)

        if (did === undefined) {
          emit({ ...base, result: 'kit cannot show', detail: 'the mod\'s session.start hook left no record of the call' })
        } else if (!did.ok) {
          emit({ ...base, result: 'refused', detail: `the call threw in the hook (session started with surface="${did.surface}"): ${did.error}`, reason: String(did.error) })
        } else if (got === undefined) {
          emit({ ...base, result: 'refused', detail: `dropped without a throw: the call returned undefined in the mod's hook (session started on surface="${did.surface}"), and this test's ui.${call.kind} hook (standing for the engine) heard nothing. The mod is told nothing; the engine's reason goes to its own report only, which the kit prints for a failing test`, reason: 'dropped without a throw: the call returned undefined and never reached the hook beneath the mod (the probe\'s own words; the engine tells the mod nothing)' })
        } else {
          const text: unknown = got.e.text
          const isWhole = text === call.text
          const rest = Object.fromEntries(Object.entries(got.e).filter(([key]) => key !== 'text'))

          if (!isWhole) {
            longestCut = `ui.${call.kind} "${call.label}": ${call.text.length} sent, ${typeof text === 'string' ? text.length : typeof text} received`
          }

          emit({
            ...base,
            result: 'accepted',
            detail: `called with the session started on surface="${did.surface}"; this test's ui.${call.kind} hook (standing for the engine) received ${isWhole ? `the text whole: ${call.text.length} of ${call.text.length} code units` : `A DIFFERENT TEXT: ${typeof text === 'string' ? `${text.length} of ${call.text.length} code units` : JSON.stringify(text)}`}${Object.keys(rest).length === 0 ? '' : `, with ${clip(JSON.stringify(rest), 160)}`}`,
          })
        }
      } catch (err) {
        emit({ ...base, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
      }
    }

    emit({
      ...CUT,
      container: 'none',
      surface,
      result: longestCut === '' ? 'kit cannot show' : 'accepted',
      detail:
        longestCut === ''
          ? 'nothing was cut above this test\'s hook: every text, up to 100,000 characters, arrived whole. The cut the types describe is made by the engine beneath that hook, where the kit has nothing'
          : `a cut above the hook: ${longestCut}`,
    })
  }

  for (const container of CONTAINERS) {
    for (const surface of SURFACES) {
      const base = { ...IN_RENDER, container, surface }

      try {
        const heardFrom = heard.length
        const out = await mountProbe($, world, { mode: 'statusInRender' }, container, surface)

        if (out.result === 'refused') {
          emit(refusal(base, out))
          continue
        }

        await out.ui.unmount()

        const got = heard.slice(heardFrom).filter(one => one.event === 'ui.status')

        emit({
          ...base,
          result: got.length > 0 ? 'accepted' : 'refused',
          detail: `the hook drew its tree and its $.ui.status call ${got.length > 0 ? `reached this test's ui.status hook ${got.length} time(s) with ${JSON.stringify(got[0]!.e)}` : 'never reached this test\'s ui.status hook'}`,
        })
      } catch (err) {
        emit({ ...base, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
      }
    }
  }
})
