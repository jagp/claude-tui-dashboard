// THROWAWAY SPIKE, probe 10: what the kit cannot be asked, written into the
// chart so a blank is not read as a yes; and the one thing it can say about
// the terminal's two modes.
import { test } from 'claude-code/testing'

import { CONTAINERS, SLOW, SURFACES, clip, emit, mountProbe, plan, refusal, stage, text, treeCell, words } from './harness'
import type { Row } from './harness'
import { ALL_TREE_PROBES } from './trees'

const ECHO: Row = {
  id: 'site.echo',
  group: 10,
  probe: 'what the band\'s hook is handed (`e.surface`, `e.viewport`, `e.props`), with a viewport the test gave',
}
const KEEP: Row = {
  id: 'site.keep',
  group: 10,
  probe: 'answer a column Box holding `await next(e)` and a Text of the mod\'s (keep what is beneath)',
}
const MODES: Row = {
  id: 'site.terminal-modes',
  group: 10,
  probe: 'terminal fullscreen against the main screen (classic): every tree probe of 1, 2, 4 and 5 drawn under `viewport.isFullscreen` true and false',
}

const FULL = { columns: 120, rows: 40, isFullscreen: true }
const MAIN = { columns: 120, rows: 40, isFullscreen: false }

test('probe 10: what a hook is handed, and the terminal\'s two modes', SLOW, async ($, on) => {
  const world = stage(on)

  plan([ECHO, KEEP], ['band'])
  plan([MODES], CONTAINERS, ['terminal'])

  for (const surface of SURFACES) {
    try {
      const out = await mountProbe($, world, { mode: 'echo' }, 'band', surface, { viewport: surface === 'terminal' ? MAIN : { columns: 120, rows: 40 } })

      if (out.result === 'refused') {
        emit(refusal({ ...ECHO, container: 'band', surface }, out))
      } else {
        const handed = (await out.ui.find({ type: 'Text' }))?.text

        await out.ui.unmount()
        emit({ ...ECHO, container: 'band', surface, result: 'accepted', detail: clip(`the hook was handed ${handed}`) })
      }
    } catch (err) {
      emit({ ...ECHO, container: 'band', surface, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
    }

    try {
      const out = await mountProbe($, world, { mode: 'keep', tree: text('a row of the mod') }, 'band', surface)

      if (out.result === 'refused') {
        emit(refusal({ ...KEEP, container: 'band', surface }, out))
      } else {
        const keeps = await out.ui.keepsBeneath()

        await out.ui.unmount()
        emit({ ...KEEP, container: 'band', surface, result: 'accepted', detail: clip(`the kit holds ${JSON.stringify(out.drawn)}; keepsBeneath() says ${keeps}`) })
      }
    } catch (err) {
      emit({ ...KEEP, container: 'band', surface, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
    }
  }

  for (const container of CONTAINERS) {
    try {
      const unlike: string[] = []

      for (const probe of ALL_TREE_PROBES) {
        const full = await treeCell($, world, probe, container, 'terminal', { viewport: FULL })
        const main = await treeCell($, world, probe, container, 'terminal', { viewport: MAIN })

        if (full.result !== main.result || full.detail !== main.detail) {
          unlike.push(`${probe.probe}: fullscreen ${full.result} (${clip(full.detail, 120)}), main screen ${main.result} (${clip(main.detail, 120)})`)
        }
      }

      emit({
        ...MODES,
        container,
        surface: 'terminal',
        result: unlike.length === 0 ? 'kit cannot show' : 'accepted',
        detail:
          unlike.length === 0
            ? `${ALL_TREE_PROBES.length} tree probes gave the same answer under both: the kit hands the hook the viewport it is given and validates the same either way, so what differs between the two terminal modes (mouse clicks, hover, where the band sits) is not the kit's to show`
            : clip(`${unlike.length} of ${ALL_TREE_PROBES.length} tree probes differ: ${unlike.join(' | ')}`, 1500),
      })
    } catch (err) {
      emit({ ...MODES, container, surface: 'terminal', result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
    }
  }
})

// Questions the chart has rows for and the kit has no act, read or clock for.
const GAPS: (Row & { why: string; containers: readonly string[] })[] = [
  { id: 'gap.raised', group: 10, probe: 'is this site raised at all on this surface in a real session?', containers: CONTAINERS, why: 'the kit mounts whatever site a test names on whatever surface it names; it models no session, so it cannot say which sites a surface asks for (the types: AbovePrompt "Raised on every attached surface", StatusLine "Raised on the terminal surface only")' },
  { id: 'gap.handoff', group: 10, probe: 'a session handed to another surface (/rc, dispatch, a resume elsewhere): which surface draws the bar then, and is the status line command\'s output shown there?', containers: ['none'], why: 'the kit has no session, no attach or detach and no statusLine command: `mount` draws one named surface at a time. A status line seen inside the desktop app after a handoff can only be settled in a live session' },
  { id: 'gap.cells', group: 10, probe: 'paint: how many cells each glyph takes, and whether the row keeps its columns', aspect: 'g13', containers: CONTAINERS, why: 'the kit never paints: it holds the tree as data and measures nothing (a Raster is the one place the engine itself refuses a glyph by width)' },
  { id: 'gap.look', group: 10, probe: 'paint: whether a glyph shows as the picture meant (emoji or text presentation, a joined emoji as one picture, the font)', aspect: 'g02', containers: CONTAINERS, why: 'the kit never paints; the strings arrive whole, and what a terminal font or an app\'s web view then shows is theirs' },
  { id: 'gap.cut', group: 10, probe: 'paint: text cut with … where the cell is too narrow, rows past maxRows scrolled or cut', aspect: 'g14', containers: CONTAINERS, why: 'the kit takes `wrap` and `maxLines` as props and lays nothing out, so no cut is ever made' },
  { id: 'gap.colour', group: 10, probe: 'paint: what a surface draws for a colour string it was sent', aspect: 'g11', containers: CONTAINERS, why: 'the kit checks the string\'s spelling only; "What a surface draws for one it does not know is its own"' },
  { id: 'gap.link', group: 10, probe: 'what a click on a Link opens (a browser, a folder, a custom scheme\'s handler)', aspect: 'f05', containers: CONTAINERS, why: 'opening a Link is the surface\'s act, not the mod\'s: no event reaches the mod and the kit has no act that clicks one' },
  { id: 'gap.hover', group: 10, probe: 'pointer: does resting on the glyph show the hover card or restyle the text?', aspect: 'f01', containers: CONTAINERS, why: 'hover runs on the surface with no hook; the kit\'s `pointer` act reaches a Client\'s region only' },
  { id: 'gap.keyboard', group: 10, probe: 'input: does the keyboard reach the Button (focus chord, Tab, Enter, its hotkey)?', aspect: 'f11', containers: CONTAINERS, why: 'the kit\'s `press` names a Button by key and stands for "the person activating it"; its `key` act reaches a Client only, so no chord, focus ring or hotkey is exercised' },
  { id: 'gap.mouse', group: 10, probe: 'input: does a mouse click reach the Button?', aspect: 'f12', containers: CONTAINERS, why: 'the same `press` stands for a click; whether a surface reports clicks at all (the types name the fullscreen terminal) is outside the kit' },
  { id: 'gap.effect', group: 10, probe: 'what a call does once the API let it through (the clipboard written, the model switched, the conversation compacted, the program started)', aspect: 'f02', containers: ['none'], why: 'beneath the mod there is only the test\'s own hook, which answers whatever the test wrote: the engine\'s real answer on each surface (`$.ui.copy` off the terminal, `$.process.run` in a session a desktop or an editor hosts) is not in the kit' },
  { id: 'gap.mobile-draws', group: 10, probe: 'which elements this surface\'s app really draws (a mobile app is sent an Input, Select or Progress only if it said it draws one)', containers: ['band'], why: '"A hook cannot tell which the app got", and neither can the kit: it validates against the table and stops' },
]

test('probe 10: what the kit cannot be asked', async () => {
  for (const gap of GAPS) {
    const { why, containers, ...rowOf } = gap

    plan([rowOf], containers)

    for (const container of containers) {
      for (const surface of SURFACES) {
        emit({ ...rowOf, container, surface, result: 'kit cannot show', detail: why })
      }
    }
  }
})
