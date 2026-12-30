// What a press runs. There are two doors, and nothing else runs anything:
//   runAction   a mark of the bar, with the action the layout gave it. The
//               action is checked against the mod's own shapes first
//               (./actions): it may open a row, copy one line or start the
//               plugin's handler program, and nothing more.
//   runChoice   a Button of the mod's own row, which the person opened and
//               reads before pressing: the only door that sets a model, sets
//               an effort level or compacts. The layout cannot reach it.
//
// This file never sees `$` (the engine refuses a module that hands it to a
// function of its own): the render hook spells each call as a closure and
// hands those over as `PressPorts`.
import type {
  ProcessRunResult,
  RenderSurface,
  SessionCompactResult,
  ToolCallResult,
  UiCopyArgs,
  UiCopyResult,
} from 'claude-code'

import type { BarPicker } from '../types'

import { classify, handlerArgv, handlerTimeoutMs, isEffort, isModelChoice } from './actions'
import type { Effort, RowKind } from './actions'

export type PressPorts = {
  /** `$.ui.toast`. */
  toast: (text: string) => void
  /** `$.command.run` of `/model <name>`: the route a terminal session has. */
  modelCommand: (name: string) => Promise<unknown>
  /** `$.command.run` of `/effort <level>`. */
  effortCommand: (level: Effort) => Promise<unknown>
  /**
   * `$.tool.call` on the SwitchModel tool, with a model or with an effort
   * level: tried only when the command rejects (a host with no such command).
   */
  switchModel: (input: { model: string } | { effort: Effort }) => Promise<ToolCallResult<'SwitchModel'>>
  /** `$.session.model`: what the session is on now. */
  sessionModel: () => Promise<string>
  /** `$.session.compact`. */
  compact: () => Promise<SessionCompactResult>
  /** `$.ui.copy`. */
  copy: (args: UiCopyArgs) => Promise<UiCopyResult>
  /** `$.process.run` of the handler program, killed after `timeoutMs`. */
  run: (argv: readonly string[], timeoutMs: number) => Promise<ProcessRunResult>
  /** `$.plugin.root`. */
  pluginRoot: string
  /** Opens that row, or closes it when it is the one open; resolves the row now open. */
  toggleRow: (row: RowKind) => Promise<BarPicker>
  closeRow: () => Promise<unknown>
  setEffort: (level: string) => Promise<unknown>
  setModel: (model: string) => Promise<unknown>
  /** The model and the effort level the mod last knew, from its `$.state`. */
  knownModel: () => Promise<string | null>
  knownEffort: () => Promise<string | null>
  /** `$.ui.focus`: the band's focus ring onto the Button keyed `key`. */
  focus: (requestId: string, key: string) => Promise<unknown>
  /** Asks the engine for the layout again. */
  refresh: () => Promise<unknown>
}

/** Where a press came from: its surface, and the band's instance. */
export type Pressed = { surface: RenderSurface; requestId: string }

/** What stood when the pressed Button was drawn. */
export type Drawn = {
  /** Whether a turn was running. */
  isWorking: boolean
  /** The layout's platform: which handler program a press starts. */
  platform: string
  /** The layout's choices: what the model and effort rows offer. */
  choices: { model: readonly string[]; effort: readonly string[] }
}

export const CANNOT_COMPACT = "Can't compact while Claude is working. Press again when it is idle."

/** The one Button of the row that asks before compacting. */
export const COMPACT_NOW = 'now'

/** The entries a row offers, in the order it draws them. */
export const rowEntries = (row: RowKind, choices: Drawn['choices']): readonly string[] =>
  row === 'compact' ? [COMPACT_NOW] : choices[row]

/** The entry of a row that names what the session is on now, when one does. */
export const currentEntry = (
  row: RowKind,
  entries: readonly string[],
  known: { model: string | null; effort: string | null },
): string | undefined => {
  if (row === 'effort') {
    return entries.find(entry => entry === known.effort)
  }

  if (row === 'model') {
    const model = (known.model ?? '').toLowerCase()

    return entries.find(entry => entry !== 'default' && model.includes(entry))
  }

  return undefined
}

/** A row's Button, by its entry; the close mark's when the row offers none. */
export const rowKey = (row: RowKind, entry: string | undefined): string =>
  entry === undefined ? 'pick:close' : `pick:${row}:${entry}`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const reason = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, 200)

const firstLine = (text: string): string => (text.trim().split(/\r?\n/)[0] ?? '').slice(0, 200)

const grouped = (count: number): string => String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** The first 60 characters of what was copied, marked when there is more. */
const preview = (text: string): string => {
  const characters = Array.from(text)

  return characters.length > 60 ? `${characters.slice(0, 60).join('')}…` : text
}

// A toast may never be what makes a press fail.
const sayThrough =
  (ports: PressPorts) =>
  (text: string): void => {
    try {
      ports.toast(text)
    } catch {
      // Nothing draws here: there is nobody to tell.
    }
  }

/** Calls the SwitchModel tool; whether it took, and what to tell the person. */
const switchByTool = async (
  ports: PressPorts,
  input: { model: string } | { effort: Effort },
): Promise<{ isDone: boolean; text: string }> => {
  try {
    const answer = await ports.switchModel(input)

    if (answer.deny !== undefined) {
      return { isDone: false, text: `Not switched: ${answer.deny}` }
    }

    const result: unknown = answer.result
    const message =
      isRecord(result) && typeof result.message === 'string' && result.message !== ''
        ? result.message
        : undefined

    if (answer.isError === true) {
      return { isDone: false, text: message ?? answer.text ?? 'Not switched' }
    }

    const isDone = !(isRecord(result) && result.isSwitched === false)

    return { isDone, text: message ?? answer.text ?? (isDone ? 'Switched' : 'Not switched') }
  } catch (error) {
    return { isDone: false, text: `Not switched: ${reason(error)}` }
  }
}

/** How a model or an effort level was set, or why neither route set it. */
type Switched =
  | { route: 'command' }
  | { route: 'tool'; text: string }
  | { route: 'none'; why: string }

/**
 * Sets a model or an effort level: first as the slash command the person
 * would type, which prints its own line in the transcript, and only when that
 * call rejects through the SwitchModel tool. When both fail, the reason is
 * the first failure's.
 */
const switchBy = async (
  command: () => Promise<unknown>,
  tool: () => Promise<{ isDone: boolean; text: string }>,
): Promise<Switched> => {
  let why: string

  try {
    await command()

    return { route: 'command' }
  } catch (error) {
    why = reason(error)
  }

  const byTool = await tool()

  return byTool.isDone ? { route: 'tool', text: byTool.text } : { route: 'none', why }
}

/**
 * Moves the band's focus ring onto the row a press just opened: its entry
 * for what the session is on now, else its first. A surface that refuses, or
 * a build with no such call, changes nothing.
 */
const focusRow = async (
  ports: PressPorts,
  row: RowKind,
  pressed: Pressed,
  drawn: Drawn,
): Promise<void> => {
  try {
    const entries = rowEntries(row, drawn.choices)
    const known = {
      model: row === 'model' ? await ports.knownModel() : null,
      effort: row === 'effort' ? await ports.knownEffort() : null,
    }

    await ports.focus(pressed.requestId, rowKey(row, currentEntry(row, entries, known) ?? entries[0]))
  } catch {
    // The ring stays where the person left it.
  }
}

/**
 * Runs what a pressed mark of the bar carries. Never throws: what goes wrong
 * is told in a toast.
 */
export const runAction = async (
  ports: PressPorts,
  action: string,
  pressed: Pressed,
  drawn: Drawn,
): Promise<void> => {
  const say = sayThrough(ports)

  try {
    const act = classify(action)

    if (act.kind === 'refused') {
      say(`Not run: ${act.reason}`)

      return
    }

    if (act.kind === 'row') {
      if ((await ports.toggleRow(act.row)) === act.row) {
        await focusRow(ports, act.row, pressed, drawn)
      }

      return
    }

    if (act.kind === 'copy') {
      let outcome: string

      try {
        const copied = await ports.copy({ text: act.text, surface: pressed.surface })
        outcome = copied.isCopied ? '' : copied.reason
      } catch (error) {
        outcome = reason(error)
      }

      // Copied: what was, so a mark cannot copy something its face hides.
      // Not copied: the text itself, so the person can still take it.
      say(outcome === '' ? `Copied: ${preview(act.text)}` : `Not copied (${outcome}): ${act.text}`)

      return
    }

    // open, vsexplorer, spawn: the plugin's own handler program does the
    // work, and keeps every refusal it makes for a clicked link. The action
    // travels as one argument, with no shell between.
    try {
      const ran = await ports.run(
        handlerArgv(drawn.platform, ports.pluginRoot, act.uri),
        handlerTimeoutMs(act.verb),
      )

      if (ran.exitCode !== 0) {
        say(`${act.verb}: not done (exit ${ran.exitCode}) ${firstLine(ran.stderr)}`.trim())
      }
    } catch (error) {
      say(`${act.verb}: did not run: ${reason(error)}`)
    }
  } catch (error) {
    say(`Not run: ${reason(error)}`)
  }
}

/**
 * Runs a Button of the mod's own row: a model, an effort level, or the
 * compaction the row asked about. `entry` is checked against the mod's own
 * lists again, whatever the row was drawn from. Never throws.
 */
export const runChoice = async (
  ports: PressPorts,
  row: RowKind,
  entry: string,
  drawn: Drawn,
): Promise<void> => {
  const say = sayThrough(ports)

  try {
    if (row === 'model') {
      if (!isModelChoice(entry)) {
        say('Not run: unknown model')

        return
      }

      // The row closes at once: the command may wait for the session to be
      // idle, or for the person to answer the engine's own "Switch model?".
      await ports.closeRow()

      const switched = await switchBy(
        () => ports.modelCommand(entry),
        () => switchByTool(ports, { model: entry }),
      )

      if (switched.route === 'none') {
        say(`Model not changed: ${switched.why}`)
      } else {
        if (switched.route === 'tool') {
          say(switched.text)
        }

        // What the session is on now: the person may have answered no.
        let current: string | null = null

        try {
          const model = await ports.sessionModel()
          current = typeof model === 'string' && model !== '' ? model : null
        } catch {
          // Not known: nothing is said, and the refresh below reads it again.
        }

        if (current !== null) {
          await ports.setModel(current)

          if (
            switched.route === 'command' &&
            entry !== 'default' &&
            !current.toLowerCase().includes(entry)
          ) {
            say('Model not changed')
          }
        }
      }

      await ports.refresh()

      return
    }

    if (row === 'effort') {
      if (!isEffort(entry)) {
        say('Not run: unknown effort level')

        return
      }

      await ports.closeRow()

      const switched = await switchBy(
        () => ports.effortCommand(entry),
        () => switchByTool(ports, { effort: entry }),
      )

      if (switched.route === 'none') {
        say(`Effort not changed: ${switched.why}`)
      } else {
        if (switched.route === 'tool') {
          say(switched.text)
        }

        // The level asked for, until a Stop hook names the one a turn ran at.
        await ports.setEffort(entry)
      }

      await ports.refresh()

      return
    }

    if (entry !== COMPACT_NOW) {
      say('Not run: unknown choice')

      return
    }

    // Nothing is queued for later: the row stays open to be pressed again.
    if (drawn.isWorking) {
      say(CANNOT_COMPACT)

      return
    }

    let compacted: SessionCompactResult

    try {
      compacted = await ports.compact()
    } catch {
      // The call rejects while a turn runs.
      say(CANNOT_COMPACT)

      return
    }

    if (typeof compacted.skip === 'string') {
      say(`Not compacted: ${compacted.skip}`)
    } else if (
      typeof compacted.tokensBefore === 'number' &&
      typeof compacted.tokensAfter === 'number'
    ) {
      say(`Compacted: ${grouped(compacted.tokensBefore)} → ${grouped(compacted.tokensAfter)} tokens`)
    } else {
      say('Compacted')
    }

    await ports.closeRow()
    await ports.refresh()
  } catch (error) {
    say(`Not run: ${reason(error)}`)
  }
}
