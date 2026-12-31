// THROWAWAY SPIKE, probe 4: which elements and props each surface's table
// takes, at each site. An element a surface lacks is not always refused: the
// kit may hold an empty Box in its place, which a cell then says.
import { test } from 'claude-code/testing'

import { CONTAINERS, SLOW, SURFACES, clip, emit, isHollow, mountProbe, plan, refusal, runTreeProbes, stage, words } from './harness'
import type { Row } from './harness'
import { ELEMENT_PROBES } from './trees'

test('probe 4: elements and props', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), ELEMENT_PROBES)
})

// The three probes the mod draws from source of its own: `$.ui.resolve(e)`'s
// keys, and the two elements whose `module` must be a literal in the mod.
const FIXED: (Row & { mode: string; sent: string })[] = [
  { id: 'element.table', group: 4, probe: 'the element table: the names `$.ui.resolve(e)` holds, in its order', mode: 'table', sent: 'Text' },
  { id: 'element.client', group: 4, probe: 'Client (a region a surface module of the mod draws)', aspect: 'g10', mode: 'client', sent: 'Client' },
  { id: 'element.shader', group: 4, probe: 'Shader around an Svg', mode: 'shader', sent: 'Shader' },
]

test('probe 4: the table, Client and Shader', SLOW, async ($, on) => {
  const world = stage(on)

  plan(FIXED)

  for (const probe of FIXED) {
    for (const container of CONTAINERS) {
      for (const surface of SURFACES) {
        const { mode, sent, ...row } = probe
        const base = { ...row, container, surface }

        try {
          const out = await mountProbe($, world, { mode }, container, surface)

          if (out.result === 'refused') {
            emit(refusal(base, out))
            continue
          }

          let detail: string

          if (mode === 'table') {
            detail = `$.ui.resolve(e) holds: ${(await out.ui.find({ type: 'Text' }))?.text}`
          } else if (out.drawn.type === sent) {
            detail = `drawn as sent: <${out.drawn.type}> ${clip(JSON.stringify(out.drawn.props ?? {}), 200)}${out.drawn.children === undefined ? '' : ` holding ${clip(JSON.stringify(out.drawn.children), 160)}`}`
          } else {
            detail = `DRAWN DIFFERS FROM SENT: sent <${sent}>, drawn <${out.drawn.type}>${isHollow(out.drawn) ? ' with nothing in it' : ` holding ${clip(JSON.stringify(out.drawn.children), 200)}`}`
          }

          await out.ui.unmount()
          emit({ ...base, result: 'accepted', detail })
        } catch (err) {
          emit({ ...base, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
        }
      }
    }
  }
})
