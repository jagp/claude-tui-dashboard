// THROWAWAY SPIKE: a band that says where it was drawn.
//
// Load it with `claude --plugin-dir <this folder>` in a terminal session, then
// hand the session off (/rc) or open it from another surface. On each surface
// the band's first line names the surface IT was drawn for, so a band you can
// read in the Desktop app that says "drawn for desktop" was sent there as a
// drawing, and one that says "drawn for terminal" is a picture of the terminal.
// The same goes for the press: the toast names the surface the press came from.
// It also pins a status text (`$.ui.status`) that counts, to see which surfaces
// show a mod's status text, and records what the session reports about
// surfaces attaching and leaving.
import { atom, read, update } from 'claude-code'
import type { Register, Timer } from 'claude-code'

const tick = atom({ plugin: 'handoff-probe', key: 'tick' } as const, 0)
const presses = atom({ plugin: 'handoff-probe', key: 'presses' } as const, [])
const events = atom({ plugin: 'handoff-probe', key: 'events' } as const, [])

const FRAMES = ['◐', '◓', '◑', '◒']

let timer: Timer | null = null

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    try {
      timer?.cancel()
      timer = $.clock.every(1000, () => {
        void update($, tick, n => n + 1)
          .then(n => $.ui.status(`status probe ${n} (a mod's pinned status text)`))
          .catch(() => undefined)
      })
      void update($, events, list =>
        [...list, `start surface=${String(e.surface)} interactive=${String(e.isInteractive)}`].slice(-20),
      ).catch(() => undefined)
    } catch {
      // The band still draws without the timer.
    }

    return next(e)
  })

  on('session.attach', ($, e, next) => {
    void update($, events, list => [...list, `attach ${JSON.stringify(e).slice(0, 160)}`].slice(-20)).catch(
      () => undefined,
    )

    return next(e)
  })

  on('session.detach', ($, e, next) => {
    void update($, events, list => [...list, `detach ${JSON.stringify(e).slice(0, 160)}`].slice(-20)).catch(
      () => undefined,
    )

    return next(e)
  })

  // The status line site: the declarations say it is raised on the terminal
  // only. If another surface ever asks, the debug log will say so.
  on('ui.render', { component: 'StatusLine' }, ($, e, next) => {
    try {
      $.ui.log(`handoff-probe: StatusLine site raised for surface ${e.surface}, text ${e.props.text === null ? 'null' : 'present'}`, {
        to: 'debug',
      })
    } catch {
      // Logging is all this hook does.
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    const { Box, Button, Link, Text } = $.ui.resolve(e)
    const n = await read($, tick)
    const pressed = await read($, presses)
    const told = await read($, events)
    let attached = 'unknown'

    try {
      attached = (await $.session.surfaces()).join(', ') || 'none'
    } catch {
      // Left as unknown.
    }

    const screen =
      e.viewport === undefined ? 'no viewport' : `${e.viewport.columns}x${e.viewport.rows} fullscreen=${String(e.viewport.isFullscreen)}`

    return (
      <Box flexDirection="column">
        <Text>
          BAND PROBE drawn for {e.surface} · band {e.props.bodyColumns} cols · {screen} · attached: {attached}
        </Text>
        <Box flexDirection="row" gap="sm">
          <Text>
            🥇◐ ▅ 42% │ {FRAMES[n % 4]} tick {n}
          </Text>
          <Text color="red">red</Text>
          <Text color="green">green</Text>
          <Text dimColor>dim</Text>
          <Link href="https://example.com/ctd-probe" label="link" />
          <Button
            key="press"
            label="press me"
            onPress={press => {
              $.ui.toast(`band probe: pressed from ${press.surface}`)

              return update($, presses, list => [...list, press.surface].slice(-10))
            }}
          />
        </Box>
        <Text dimColor>
          presses: {pressed.join(' ') || 'none'} · told: {told.slice(-3).join(' | ') || 'nothing'}
        </Text>
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
