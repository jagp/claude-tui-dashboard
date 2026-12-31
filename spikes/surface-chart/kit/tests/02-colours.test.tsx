// THROWAWAY SPIKE, probe 2: colours and text styles, one Text each.
import { test } from 'claude-code/testing'

import { SLOW, runTreeProbes, stage } from './harness'
import { COLOUR_PROBES } from './trees'

test('probe 2: colours and text styles', SLOW, async ($, on) => {
  await runTreeProbes($, stage(on), COLOUR_PROBES)
})
