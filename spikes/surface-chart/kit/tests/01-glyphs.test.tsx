// THROWAWAY SPIKE, probe 1: every glyph family of ../../aspects.json, three
// ways: as plain Text, as the label of a plain Button, in a coloured Text.
// Each sample is its own element, read back and compared code unit for code unit.
import { test } from 'claude-code/testing'

import { SLOW, runTreeProbes, stage } from './harness'
import { GLYPH_PROBES } from './trees'

test('probe 1: glyph families', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), GLYPH_PROBES)
})
