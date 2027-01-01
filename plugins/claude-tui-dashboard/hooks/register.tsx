// The dashboard bar as a band above the prompt, its marks real buttons.
//
// The bar itself is laid out by the Node engine the status line already runs
// (`node statusline/statusline.js --layout`, one line of JSON): this module
// gathers the session's figures from `$`, asks the engine, keeps the answer in
// `$.state` and draws it. A mark that carries an action the mod accepts is a
// Button (./actions); what a press may do is in ./press.
//
// The status line command is untouched: this module hooks no `StatusLine`
// site, and on a Claude Code with no mods it is simply never loaded.
//
// `$` never leaves the hook it was handed to (the engine refuses a module
// that passes it on): a hook spells each call it needs as a closure, and the
// helpers in ./refresh and ./press take those closures.
import { atom, read, update } from 'claude-code'
import type { Register, RenderNode, Timer } from 'claude-code'

import type { BarItem, BarPart, BarWidget } from '../types'

import { ENGINE_ENV, HANDLER_ENV, isWebAddress } from './actions'
import { groupParts, keepRows, wrapRows } from './bar'
import { paint } from './colors'
import { COMPACT_NOW, currentEntry, rowEntries, rowKey, runAction, runChoice } from './press'
import type { Drawn, PressPorts } from './press'
import { refresh } from './refresh'
import type { EnginePorts } from './refresh'

const layoutAtom = atom({ plugin: 'claude-tui-dashboard', key: 'layout' } as const, null)
const pickerAtom = atom({ plugin: 'claude-tui-dashboard', key: 'picker' } as const, null)
const effortAtom = atom({ plugin: 'claude-tui-dashboard', key: 'effort' } as const, null)
const modelAtom = atom({ plugin: 'claude-tui-dashboard', key: 'model' } as const, null)
const noticeAtom = atom({ plugin: 'claude-tui-dashboard', key: 'notice' } as const, null)

// The timer ticks every five seconds. The engine runs at every tick for a
// minute after the last thing that happened (a turn, a measurement, a Stop, a
// press, the first drawing), then at one tick in six: every thirty seconds
// for as long as the session sits idle.
const TICK_MS = 5000
const BUSY_TICKS = 12
const QUIET_EVERY = 6

// The refresh the `session.start` hook built over its own `$`, the one whose
// work may outlive a dispatch: the timer, the other events and a press all
// ask through it. Null until that hook has run.
let refreshBar: (() => Promise<void>) | null = null
let timer: Timer | null = null
let quietTicks = 0

// Whether anyone can see the band. A session with nobody at the prompt (a
// `claude -p` run, an SDK host) starts no timer and never runs the engine,
// until a surface asks for the band's row: `wake`, built by `session.start`
// over its own `$`, starts both then.
let isLive = false
let wake: (() => void) | null = null

/** Starts a refresh nothing waits on; it settles by itself and never rejects. */
const refreshUnwatched = (): void => {
  try {
    void refreshBar?.().catch(() => undefined)
  } catch {
    // An observing hook passes its event on whatever happens here.
  }
}

/** Something happened: the bar is asked for now, and often for the next minute. */
const kick = (): void => {
  if (isLive) {
    quietTicks = 0
    refreshUnwatched()
  }
}

/** A press is something happening too, whatever it runs. */
const touch = (): void => {
  quietTicks = 0
}

const tick = (): void => {
  quietTicks += 1

  if (quietTicks <= BUSY_TICKS || (quietTicks - BUSY_TICKS) % QUIET_EVERY === 0) {
    refreshUnwatched()
  }
}

export const register: Register = on => {
  // Every hook but the drawing only observes: it passes the event on as it
  // came, and nothing it does of its own can fail the event.

  on('session.start', ($, e, next) => {
    try {
      const ports: EnginePorts = {
        readings: {
          model: () => $.session.model(),
          cwd: () => $.session.cwd(),
          root: () => $.session.root(),
          id: () => $.session.id(),
          info: () => $.session.info(),
          version: () => $.session.version(),
          usage: () => $.session.usage(),
          now: () => $.clock.now(),
        },
        // From the plugin's own folder, the engine's test switch blanked.
        run: (argv, stdin, timeoutMs) =>
          $.process.run(argv, { stdin, timeoutMs, cwd: $.plugin.root, env: { ...ENGINE_ENV } }),
        pluginRoot: $.plugin.root,
        layout: {
          get: () => read($, layoutAtom),
          set: value => update($, layoutAtom, () => value),
        },
        effort: {
          get: () => read($, effortAtom),
          set: value => update($, effortAtom, () => value),
        },
        model: {
          get: () => read($, modelAtom),
          set: value => update($, modelAtom, () => value),
        },
        notice: {
          get: () => read($, noticeAtom),
          set: value => update($, noticeAtom, () => value),
        },
        log: text => $.ui.log(text, { to: 'debug' }),
      }

      refreshBar = () => refresh(ports)

      const startTimer = (): void => {
        isLive = true
        timer?.cancel()
        timer = $.clock.every(TICK_MS, tick)
      }

      // Called while a band is being drawn: the first layout is asked for by
      // a timer of this hook's, outside that drawing.
      wake = () => {
        if (!isLive) {
          startTimer()
          $.clock.after(1, kick)
        }
      }

      if (e.isInteractive) {
        startTimer()
      }
    } catch {
      // No timer: the events below still refresh the bar.
    }

    // The session does not wait for the first layout.
    kick()

    return next(e)
  })

  on('turn.complete', ($, e, next) => {
    kick()

    return next(e)
  })

  on('session.measure', ($, e, next) => {
    kick()

    return next(e)
  })

  // The effort level has no read of its own: a Stop hook's input names the
  // one the turn ran at, and the next payload carries it to the engine. This
  // is the module's one `classic.*` hook (`claude plugin validate` lists each
  // of those as a gating hook): it only observes, and its `.catch` passes the
  // Stop on. A model switched outside the band (`/model`) shows at the next
  // timer tick.
  on('classic.Stop', async ($, e, next) => {
    try {
      const level = e.effort?.level

      if (typeof level === 'string' && level !== '') {
        if (level !== (await read($, effortAtom))) {
          await update($, effortAtom, () => level)
        }

        kick()
      }
    } catch {
      // The Stop goes on as it came.
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // A surface asks for the band: someone can see it.
    if (!isLive) {
      try {
        wake?.()
      } catch {
        // Asked again at the next drawing.
      }
    }

    if (e.props.hasSurvey) {
      return next(e)
    }

    const layout = await read($, layoutAtom)

    if (layout === null) {
      // No bar has ever arrived: say why, in the mod's own words, or nothing.
      const notice = await read($, noticeAtom)

      if (notice === null) {
        return next(e)
      }

      const { Box, Text } = $.ui.resolve(e)

      return (
        <Box>
          <Text dimColor>{`dashboard: ${notice}`}</Text>
        </Box>
      )
    }

    const row = await read($, pickerAtom)
    const hasWarning = layout.ignored !== ''
    const lines = keepRows(
      wrapRows(layout.rows, { columns: e.props.bodyColumns, indent: hasWarning ? 2 : 0 }),
      e.props.maxRows,
      row === null ? 0 : 1,
    )

    if (lines.length === 0 && row === null) {
      return next(e)
    }

    const { Box, Button, Link, Text } = $.ui.resolve(e)
    const drawn: Drawn = {
      isWorking: e.props.isWorking === true,
      platform: layout.platform,
      choices: layout.choices,
    }
    const ports: PressPorts = {
      toast: text => $.ui.toast(text),
      modelCommand: name => $.command.run({ command: 'model', args: name }),
      effortCommand: level => $.command.run({ command: 'effort', args: level }),
      switchModel: input => $.tool.call({ tool: 'SwitchModel', ...input }),
      sessionModel: () => $.session.model(),
      compact: () => $.session.compact(),
      copy: args => $.ui.copy(args),
      // From the plugin's own folder, the handlers' test switches blanked.
      run: (argv, timeoutMs) =>
        $.process.run(argv, { timeoutMs, cwd: $.plugin.root, env: { ...HANDLER_ENV } }),
      pluginRoot: $.plugin.root,
      toggleRow: kind => update($, pickerAtom, open => (open === kind ? null : kind)),
      closeRow: () => update($, pickerAtom, () => null),
      setEffort: level => update($, effortAtom, () => level),
      setModel: model => update($, modelAtom, () => model),
      knownModel: () => read($, modelAtom),
      knownEffort: () => read($, effortAtom),
      focus: (requestId, key) => $.ui.focus({ requestId, key }),
      refresh: () => refreshBar?.() ?? Promise.resolve(),
    }

    const plain = (part: BarPart): RenderNode[] =>
      part.text === '' ? [] : [<Text {...paint(part.color)}>{part.text}</Text>]
    const blank = (text: string): RenderNode[] => (text === '' ? [] : [<Text>{text}</Text>])

    const widget = (item: BarWidget): RenderNode[] =>
      groupParts(item.parts).flatMap(group => {
        const text = [...blank(group.lead), ...group.parts.flatMap(plain), ...blank(group.trail)]

        if (group.action === '') {
          return text
        }

        if (group.action.startsWith('https://')) {
          // A web address the mod itself would not vouch for is drawn as text.
          return isWebAddress(group.action)
            ? [
                ...blank(group.lead),
                <Link href={group.action} label={group.parts.map(part => part.text).join('')} />,
                ...blank(group.trail),
              ]
            : text
        }

        // One Button for the whole mark; the blanks around it stay outside,
        // so the cells hold.
        return [
          ...blank(group.lead),
          <Button
            key={`${item.id}:${group.index}`}
            plain
            onPress={press => {
              touch()

              return runAction(
                ports,
                group.action,
                { surface: press.surface, requestId: press.requestId },
                drawn,
              )
            }}
          >
            {group.parts.flatMap(plain)}
          </Button>,
          ...blank(group.trail),
        ]
      })

    const line = (items: readonly BarItem[], index: number): RenderNode => {
      const marks = [
        ...(hasWarning && index === 0 ? [<Text color="yellow">⚠ </Text>] : []),
        ...items.flatMap(item => (item.kind === 'sep' ? blank(item.text) : widget(item))),
      ]

      // Off the terminal a row is set in a proportional face unless it asks
      // for a fixed-width one, which the bar's columns need.
      return e.surface === 'terminal' ? (
        <Box flexDirection="row">{marks}</Box>
      ) : (
        <Box mono flexDirection="row">
          {marks}
        </Box>
      )
    }

    // The row a mark opened: the model or effort choices, or the one step
    // that asks before compacting. Only its Buttons set or compact anything.
    const entries = row === null ? [] : rowEntries(row, layout.choices)
    const current =
      row === null
        ? undefined
        : currentEntry(row, entries, {
            model: row === 'model' ? await read($, modelAtom) : null,
            effort: row === 'effort' ? await read($, effortAtom) : null,
          })

    return (
      <Box flexDirection="column">
        {lines.map(line)}
        {row !== null && (
          <Box flexDirection="row" flexWrap="wrap" gap="sm">
            <Text dimColor>{`${row}:`}</Text>
            {entries.map(entry => (
              <Button
                key={rowKey(row, entry)}
                label={row === 'compact' && entry === COMPACT_NOW ? 'compact now' : entry}
                {...(entry === current ? { variant: 'primary' as const } : {})}
                onPress={() => {
                  touch()

                  return runChoice(ports, row, entry, drawn)
                }}
              />
            ))}
            <Button
              key="pick:close"
              label="×"
              role="dismiss"
              onPress={() => ports.closeRow().catch(() => undefined)}
            />
          </Box>
        )}
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
