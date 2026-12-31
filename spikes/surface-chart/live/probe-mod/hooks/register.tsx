// THROWAWAY SPIKE. A probe mod: one test card in the band above the prompt.
// Which card is drawn is the constant CARD in ./card.ts, which the spike's
// runner rewrites in the copy it loads; every card is read back from the
// terminal by machine (spikes/surface-chart/live/run.js).
//
//   b1  glyph samples, each as a Text and as a plain Button label, each
//       between an ASCII tag and a "|" marker
//   b2  Text colours: raw names, hex, theme keys, other spellings, dim and
//       the text styles
//   b3  the tooltip substitute: keyed Boxes with a hover-revealed card
//   b4  Links: https, file and claudectl addresses
//   b5  a glyph that changes every 250 ms ($.clock.every and a state write)
//   b6  one Button that counts its presses
//   b7  Buttons that call $.ui.status and $.ui.toast
//   c   the glyph card again, for the "both at once" run
//   none  nothing in the band (only the StatusLine site's props are logged)
//
// `$` never leaves the hook it was handed to: every call is spelled inline.
import { atom, read, update } from 'claude-code'
import type { Register, RenderNode } from 'claude-code'

import { CARD, EXTRA, PERIOD_MS, ROWS } from './card'

const tick = atom({ plugin: 'surface-probe', key: 'tick' } as const, 0)
const presses = atom({ plugin: 'surface-probe', key: 'presses' } as const, 0)
const note = atom({ plugin: 'surface-probe', key: 'note' } as const, '')

const FRAMES = ['◐', '◓', '◑', '◒']
const ESC = String.fromCharCode(27)

// What the status and toast card sends: a plain text, and one that carries a
// colour (SGR) and a link (OSC 8) as a status line command's output may.
const STATUS_PLAIN = 'probe status PLAIN'
const STATUS_STYLED = `probe status ${ESC}[31mREDPART${ESC}[39m ${ESC}]8;;https://example.com/status-link${ESC}\\LINKPART${ESC}]8;;${ESC}\\ end`

export const register: Register = on => {
  on('session.start', ($, e, next) => {
    if (CARD === 'b5') {
      $.clock.every(PERIOD_MS, () => {
        void update($, tick, n => n + 1).catch(() => undefined)
      })
    }
    $.ui.log(`surface-probe start ${JSON.stringify({ card: CARD, surface: e.surface, isInteractive: e.isInteractive })}`, { to: 'debug' })

    return next(e)
  })

  // The status line's own site: nothing is changed, its props are written down.
  on('ui.render', { component: 'StatusLine' }, ($, e, next) => {
    const text = e.props.text
    $.ui.log(
      `surface-probe statusline ${JSON.stringify({
        maxRows: e.props.maxRows,
        columns: e.props.columns,
        isManaged: e.props.isManaged,
        textRows: text === null ? null : text.split('\n').length,
        viewport: e.viewport ?? null,
      })}`,
      { to: 'debug' },
    )

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || CARD === 'none') {
      return next(e)
    }

    const { Box, Button, Link, Text } = $.ui.resolve(e)

    $.ui.log(
      `surface-probe band ${JSON.stringify({
        card: CARD,
        maxRows: e.props.maxRows,
        bodyColumns: e.props.bodyColumns,
        isFocused: e.props.isFocused ?? null,
        isCollapsed: e.props.isCollapsed,
        viewport: e.viewport ?? null,
      })}`,
      { to: 'debug' },
    )

    const nothing = () => undefined

    if (CARD === 'b1' || CARD === 'c') {
      const entry = (sample: { n: string; text: string; form: string }): RenderNode =>
        sample.form === 'b' ? (
          <Box>
            <Text>{`b${sample.n}=`}</Text>
            <Button key={`g${sample.n}`} plain label={sample.text} onPress={nothing} />
            <Text>{'| '}</Text>
          </Box>
        ) : (
          <Box>
            <Text>{`t${sample.n}=`}</Text>
            <Text>{sample.text}</Text>
            <Text>{'| '}</Text>
          </Box>
        )

      return <Box flexDirection="column">{ROWS.map(row => <Box flexDirection="row">{row.map(entry)}</Box>)}</Box>
    }

    if (CARD === 'b2') {
      const colours = ['red', 'green', 'yellow', 'magenta', 'cyan', 'blue', 'white', 'gray']
      // A spelling the engine does not take refuses the WHOLE tree, so the
      // doubtful ones are drawn one at a time (EXTRA, set by the runner).
      const spelled = ['#d97757', '#00ff00', ...(EXTRA === '' ? [] : [EXTRA])]
      const keys = ['text', 'claude', 'success', 'error', 'warning', 'suggestion', 'subtle', 'inactive', 'permission', 'promptBorder']

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" gap={1}>
            <Text>cPLAIN</Text>
            {colours.map(name => (
              <Text color={name}>{`n:${name}`}</Text>
            ))}
          </Box>
          <Box flexDirection="row" gap={1}>
            {spelled.map(name => (
              <Text color={name}>{`s:${name}`}</Text>
            ))}
          </Box>
          <Box flexDirection="row" gap={1}>
            {keys.map(name => (
              <Text color={name}>{`k:${name}`}</Text>
            ))}
          </Box>
          <Box flexDirection="row" gap={1}>
            <Text dimColor>a:dim</Text>
            <Text weight="bold">a:bold</Text>
            <Text italic>a:italic</Text>
            <Text underline>a:underline</Text>
            <Text strikethrough>a:strike</Text>
            <Text inverse>a:inverse</Text>
            <Text backgroundColor="blue">a:bgblue</Text>
            <Text backgroundColor="#d97757">a:bghex</Text>
            <Text color="red" dimColor>
              a:reddim
            </Text>
            <Button key="plainbutton" plain label="a:button" onPress={nothing} />
            <Button key="dimbutton" plain dimColor label="a:dimbutton" onPress={nothing} />
            <Button key="colourbutton" plain onPress={nothing}>
              <Text color="red">a:redbutton</Text>
            </Button>
          </Box>
        </Box>
      )
    }

    if (CARD === 'b3') {
      // Each target stands clear of the others' cards: a pointer on a revealed
      // card counts as on the card's own target, and would keep it open.
      return (
        <Box flexDirection="column">
          <Text dimColor>hover row one: a card placed above a glyph of the next row covers this text ....................</Text>
          <Box flexDirection="row" gap={16}>
            <Box key="tip-above">
              <Text>HA◆</Text>
              <Box position="absolute" top={-1} left={0} display="none" hover={{ display: 'flex' }}>
                <Text inverse>CARD-ABOVE</Text>
              </Box>
            </Box>
            <Box key="tip-below">
              <Text>HB◆</Text>
              <Box position="absolute" top={1} left={0} display="none" hover={{ display: 'flex' }}>
                <Text inverse>CARD-BELOW</Text>
              </Box>
            </Box>
            <Box key="tip-beside">
              <Text>HC◆</Text>
              <Box position="absolute" top={0} left={4} display="none" hover={{ display: 'flex' }}>
                <Text inverse>CARD-BESIDE</Text>
              </Box>
            </Box>
            <Box key="tip-far-above">
              <Text>HF◆</Text>
              <Box position="absolute" top={-4} left={0} display="none" hover={{ display: 'flex' }}>
                <Text inverse>CARD-FAR-ABOVE</Text>
              </Box>
            </Box>
          </Box>
          <Text dimColor>row three</Text>
          <Box flexDirection="row" gap={16}>
            <Box key="tip-style">
              <Text hover={{ inverse: true, underline: true }}>HD◆style</Text>
            </Box>
            <Box key="tip-button-box">
              <Button key="tip-button" plain label="HE◆button" hover={{ underline: true }} onPress={nothing} />
            </Box>
            <Box key="tip-colour">
              <Text hover={{ color: 'red' }}>HG◆colour</Text>
            </Box>
            <Text>HN◆neutral</Text>
          </Box>
        </Box>
      )
    }

    if (CARD === 'b4') {
      return (
        <Box flexDirection="row" gap={2}>
          <Text dimColor>links</Text>
          <Link href="https://example.com/band-link?x=1" label="LWEB" />
          <Link href="http://example.com/band-http" label="LHTTP" />
          <Link href="file:///tmp/surface-probe-file.txt" label="LFILE" />
          <Link href="claudectl://open//tmp" label="LCTL" />
          <Link href="https://example.com/no-label" />
          <Text>after</Text>
        </Box>
      )
    }

    if (CARD === 'b5') {
      const n = await read($, tick)

      return (
        <Box flexDirection="row" gap={1}>
          <Text dimColor>spin</Text>
          <Text>{`SPIN${FRAMES[n % FRAMES.length] ?? '?'}`}</Text>
          <Text>{`TICK${String(n).padStart(5, '0')}`}</Text>
        </Box>
      )
    }

    if (CARD === 'b6') {
      const n = await read($, presses)

      return (
        <Box flexDirection="row" gap={1}>
          <Text dimColor>press</Text>
          <Button key="press" label="Press" onPress={() => update($, presses, count => count + 1)} />
          <Text>{`PRESSED${n}`}</Text>
        </Box>
      )
    }

    if (CARD === 'b7') {
      const said = await read($, note)
      const say = (what: string, act: () => void) => async () => {
        act()
        await update($, note, () => what)
      }

      return (
        <Box flexDirection="row" gap={2}>
          <Text dimColor>say</Text>
          <Button key="status-plain" plain hotkey="s" label="status" onPress={say('S', () => $.ui.status(STATUS_PLAIN))} />
          <Button key="status-styled" plain hotkey="c" label="colour" onPress={say('C', () => $.ui.status(STATUS_STYLED))} />
          <Button key="status-clear" plain hotkey="u" label="unset" onPress={say('U', () => $.ui.status(undefined))} />
          <Button key="toast" plain hotkey="t" label="toast" onPress={say('T', () => $.ui.toast('probe toast FLOAT', { timeoutMs: 3000 }))} />
          <Button
            key="toast-bar"
            plain
            hotkey="b"
            label="bar"
            onPress={say('B', () => $.ui.toast('probe toast BAR', { place: 'bar', timeoutMs: 3000 }))}
          />
          <Text>{`SAID${said === '' ? '-' : said}`}</Text>
        </Box>
      )
    }

    return (
      <Box>
        <Text>{`surface-probe: no card "${CARD}"`}</Text>
      </Box>
    )
  })
}
