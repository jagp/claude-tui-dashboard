// THROWAWAY SPIKE, probe 3: a glyph that changes over time.
//
// Two ways to turn one: (a) the mod's own timer (`$.clock.every`) calls
// `$.ui.invalidate("ui.render")` and the hook draws the frame the clock is at;
// (b) a `Client` surface module turns it on the surface's own frame clock, no
// hook involved. The kit's mocked clocks drive both.
import { mock, test } from 'claude-code/testing'

import { CONTAINERS, SLOW, SURFACES, emit, isHollow, mountProbe, plan, refusal, stage, words } from './harness'
import type { Row } from './harness'

const REDRAW: Row = {
  id: 'spinner.invalidate',
  group: 3,
  probe: 'spinner by timer: `$.clock.every` + `$.ui.invalidate("ui.render")`, the hook draws the frame the clock is at',
  aspect: 'g10',
}
const RATE: Row = {
  id: 'spinner.rate',
  group: 3,
  probe: 'redraw rate limit: are invalidates that come faster than the documented rate folded?',
  aspect: 'g10',
}
const CLIENT: Row = {
  id: 'spinner.client',
  group: 3,
  probe: 'spinner by `Client`: a surface module turns the frame on its own clock (`surface.every`)',
  aspect: 'g10',
}

/** `spin ◐ renders=3 ticks=2 now=200` as the mod draws it. */
const reading = async (ui: any): Promise<{ frame: string; renders: number; ticks: number; now: number }> => {
  const found = (await ui.find({ type: 'Text', text: /^spin / }))?.text ?? ''
  const [, frame = '?', renders = '-1', ticks = '-1', now = '-1'] =
    /^spin (\S+) renders=(\d+) ticks=(\d+) now=(\d+)$/.exec(found) ?? []

  return { frame, renders: Number(renders), ticks: Number(ticks), now: Number(now) }
}

test('probe 3: a spinner the mod turns with a timer', SLOW, async ($, on) => {
  const world = stage(on)
  const clock = mock.clock(on, { now: 0 })

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  plan([REDRAW, RATE])

  for (const container of CONTAINERS) {
    for (const surface of SURFACES) {
      try {
        const lines: string[] = []
        let isFolded = false
        let hasTurned = false
        let fallen: { stage: string; reason: string } | null = null

        // A timer every 100 ms (one frame a tick), every 10 ms, every 1 ms:
        // one mocked second of each.
        for (const everyMs of [100, 10, 1]) {
          world.probe = { mode: 'spinner', everyMs }
          world.version += 1
          await $.session.start({ cwd: '/', surface, isInteractive: true } as any)

          const out = await mountProbe($, world, { mode: 'spinner', everyMs }, container, surface)

          if (out.result === 'refused') {
            fallen = out
            break
          }

          const first = await reading(out.ui)

          await clock.advance(100)

          const next = await reading(out.ui)

          await clock.advance(900)

          const last = await reading(out.ui)
          const fired = last.ticks - first.ticks
          const drew = last.renders - first.renders

          hasTurned ||= next.frame !== first.frame
          isFolded ||= drew < fired
          lines.push(
            `timer every ${everyMs} ms: the frame ${next.frame !== first.frame ? 'changed' : 'DID NOT CHANGE'} after 100 ms; in one mocked second the timer fired ${fired} times and the hook drew ${drew} times`,
          )
          await out.ui.unmount()
        }

        if (fallen !== null) {
          emit(refusal({ ...REDRAW, container, surface }, fallen))
          emit({ ...RATE, container, surface, result: 'kit cannot show', detail: 'the spinner tree was refused, so no rate was measured' })
          continue
        }

        emit({
          ...REDRAW,
          container,
          surface,
          result: hasTurned ? 'accepted' : 'refused',
          detail: `${hasTurned ? 'the drawing followed each invalidate' : 'THE FRAME NEVER CHANGED'}; ${lines.join('; ')}`,
        })
        emit({
          ...RATE,
          container,
          surface,
          result: isFolded ? 'accepted' : 'kit cannot show',
          detail: isFolded
            ? `the kit folded invalidates: ${lines.join('; ')}`
            : `the kit drew once for every invalidate, even 1000 in one mocked second (${lines[2] ?? ''}): it folds nothing, so the documented limit ("ten a second at most, thirty in the terminal for a shown pane, expanded band and prompt hint") is the engine's own and cannot be seen here`,
        })
      } catch (err) {
        emit({ ...REDRAW, container, surface, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
        emit({ ...RATE, container, surface, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
      }
    }
  }
})

test('probe 3: a spinner a Client turns on the surface clock', SLOW, async ($, on) => {
  const world = stage(on)

  plan([CLIENT])

  for (const container of CONTAINERS) {
    for (const surface of SURFACES) {
      const base = { ...CLIENT, container, surface }

      try {
        const out = await mountProbe($, world, { mode: 'client' }, container, surface)

        if (out.result === 'refused') {
          emit(refusal(base, out))
          continue
        }

        if (out.drawn.type !== 'Client') {
          await out.ui.unmount()
          emit({
            ...base,
            result: 'accepted',
            detail: `DRAWN DIFFERS FROM SENT: sent <Client>, drawn <${out.drawn.type}>${isHollow(out.drawn) ? ' with nothing in it' : ''}: no Client runs here, so nothing turns`,
          })
          continue
        }

        const read = async (): Promise<string> =>
          (await out.ui.find({ in: 'spin', type: 'Text' }))?.text ?? 'no Text found in the Client'
        const first = await read()

        await out.ui.advance(100)

        const next = await read()

        await out.ui.advance(1000)

        const last = await read()

        await out.ui.unmount()
        emit({
          ...base,
          result: next !== first ? 'accepted' : 'refused',
          detail: `the Client's module drew "${first}", then "${next}" after ui.advance(100), then "${last}" after 1000 ms more (a timer every 100 ms): the surface clock turns it with no hook run`,
        })
      } catch (err) {
        emit({ ...base, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
      }
    }
  }
})
