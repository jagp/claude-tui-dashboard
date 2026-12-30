// Asking the Node engine for the layout: `node statusline/statusline.js
// --layout`, the payload on stdin, one line of JSON back.
//
// This file never sees `$` (the engine refuses a module that hands it to a
// function of its own): the hook that owns `$` spells each call as a closure
// and hands those over as `EnginePorts`.
import type { ProcessRunResult } from 'claude-code'

import type { BarLayout } from '../types'

import { checkLayout } from './bar'
import { gatherPayload } from './payload'
import type { Readings } from './payload'

export const ENGINE_TIMEOUT_MS = 8000

/** Characters of the engine's answer the mod will parse; a usual bar is a few thousand. */
export const MAX_ANSWER = 1_000_000

// Why there is no fresh layout, in the mod's own words: the band draws one of
// these when no layout ever arrived, so none may carry text a bar supplied.
export const NOTICES = {
  start: 'could not start node',
  slow: 'the engine took too long',
  large: 'the bar is too large to draw',
  unusable: 'the engine answered nothing usable',
} as const

// The engine's own fixed words for a failure, and what the band says for each.
const ENGINE_ERRORS = new Map<string, string>([
  ['statusline-contract.js missing', 'the engine said: statusline-contract.js missing'],
  ['no manifest', 'the engine said: no manifest'],
  ['layout failed', 'the engine said: layout failed'],
  ['bar too large', NOTICES.large],
])

/** One value of the mod's `$.state`, read and written through the hook's `$`. */
export type Cell<T> = {
  get: () => Promise<T>
  set: (value: T) => Promise<unknown>
}

export type EnginePorts = {
  readings: Readings
  /** `$.process.run` of the engine with that text on stdin, killed after `timeoutMs`. */
  run: (argv: readonly string[], stdin: string, timeoutMs: number) => Promise<ProcessRunResult>
  /** `$.plugin.root`. */
  pluginRoot: string
  layout: Cell<BarLayout | null>
  effort: Cell<string | null>
  model: Cell<string | null>
  notice: Cell<string | null>
  /** A line for the debug log. */
  log: (text: string) => void
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const reason = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, 200)

/** Writes `value` only when it differs: a write draws the band again. */
export const keep = async <T>(cell: Cell<T>, value: T): Promise<boolean> => {
  if (JSON.stringify(await cell.get()) === JSON.stringify(value)) {
    return false
  }

  await cell.set(value)

  return true
}

/**
 * One run of the engine. A layout it prints (`v` 1, an array of rows, no more
 * pieces than the band can draw) is kept; on any failure the previous layout
 * stays and a notice, one of the mod's fixed phrases, says why. Never throws.
 */
export const runEngine = async (ports: EnginePorts): Promise<void> => {
  let notice: string | null = null
  let detail = ''

  try {
    const { payload, model } = await gatherPayload(ports.readings, await ports.effort.get())

    if (model !== null) {
      await keep(ports.model, model)
    }

    let ran: ProcessRunResult | null = null

    try {
      ran = await ports.run(
        ['node', `${ports.pluginRoot}/statusline/statusline.js`, '--layout'],
        JSON.stringify(payload),
        ENGINE_TIMEOUT_MS,
      )
    } catch (error) {
      // The call rejects when the program cannot start, or is still running
      // at its time limit.
      detail = reason(error)
      notice = /tim(?:e|ed)[ -]?out|still running|time limit/i.test(detail)
        ? NOTICES.slow
        : NOTICES.start
    }

    if (ran !== null) {
      detail = ran.exitCode === 0 ? '' : `exit ${ran.exitCode}`

      if (ran.isStdoutTruncated === true || ran.stdout.length > MAX_ANSWER) {
        notice = NOTICES.large
      } else {
        let printed: unknown

        try {
          printed = JSON.parse(ran.stdout)
        } catch {
          printed = undefined
        }

        const checked = checkLayout(printed)

        if ('layout' in checked) {
          await keep(ports.layout, checked.layout)
        } else if (checked.problem === 'too large') {
          notice = NOTICES.large
        } else {
          const said = isRecord(printed) && typeof printed.error === 'string' ? printed.error : ''

          notice = ENGINE_ERRORS.get(said) ?? NOTICES.unusable
        }
      }
    }
  } catch (error) {
    detail = reason(error)
    notice = NOTICES.unusable
  }

  // Why the layout is not fresh is kept, and said once in the debug log.
  try {
    if ((await keep(ports.notice, notice)) && notice !== null) {
      ports.log(detail === '' ? notice : `${notice} (${detail})`)
    }
  } catch {
    // A notice is never worth a failure.
  }
}

// One engine run at a time, whoever asks. A refresh asked for while one runs
// is folded into exactly one more run, made when the first ends, through the
// ports that asked last.
let running: Promise<void> | null = null
let asked: EnginePorts | null = null

/** Resolves once the engine has run for this ask; never rejects. */
export const refresh = (ports: EnginePorts): Promise<void> => {
  if (running !== null) {
    asked = ports

    return running
  }

  running = (async () => {
    let use = ports

    try {
      for (;;) {
        asked = null
        await runEngine(use)

        if (asked === null) {
          break
        }

        use = asked
      }
    } finally {
      running = null
    }
  })()

  return running
}
