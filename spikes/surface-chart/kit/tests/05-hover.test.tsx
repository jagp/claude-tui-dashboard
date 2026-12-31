// THROWAWAY SPIKE, probe 5: what stands in for a tooltip. The kit has no
// pointer over a Box or a Text, so this shows which hover trees validate,
// never that a card appears.
import { test } from 'claude-code/testing'

import { SLOW, runTreeProbes, stage } from './harness'
import { HOVER_PROBES } from './trees'

test('probe 5: hover and the tooltip substitute', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), HOVER_PROBES)
})
