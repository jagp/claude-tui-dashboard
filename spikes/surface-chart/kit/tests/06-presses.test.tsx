// THROWAWAY SPIKE, probe 6: presses, and the calls a press makes.
//
// The kit's `press` is "the person activating it on this surface": it does not
// say whether that was a key or the mouse. Each handler of the mod's makes one
// call on `$`; a hook of this test stands for the engine, records what it
// heard and answers. So a cell shows what the API lets through from a press on
// that surface, never what the real engine then does.
import { test } from 'claude-code/testing'

import {
  CONTAINERS,
  PLUGIN,
  SITE,
  SLOW,
  SURFACES,
  actsSince,
  box,
  button,
  clip,
  emit,
  leaf,
  mountProbe,
  plan,
  refusal,
  row,
  stage,
  text,
  words,
} from './harness'
import type { Row } from './harness'
import type { Spec } from '../types'

type Act =
  | { kind: 'press'; key: string; link?: { href: string } }
  | { kind: 'input'; key: string; text: string }
  | { kind: 'select'; key: string; value: string }

type PressProbe = Row & {
  tree: Spec
  act: Act
  /** The event a hook of this test hears when the handler's call goes through. */
  hears?: string
  /** True where a rejected act means the kit has no such act, not a refusal. */
  isKitGap?: true
}

const HTTPS = 'https://example.com/pr/1'
const one = (act: string): Spec => button({ key: 'go', label: 'go', plain: true }, undefined, act)

const call = (id: string, probe: string, act: string, hears: string, aspect?: string, tree: Spec = one(act)): PressProbe => ({
  id: `press.call.${id}`,
  group: 6,
  probe,
  ...(aspect === undefined ? {} : { aspect }),
  tree,
  act: { kind: 'press', key: 'go' },
  hears,
})

const PROBES: PressProbe[] = [
  { id: 'press.plain', group: 6, probe: 'press a plain Button', aspect: 'f12', tree: button({ key: 'go', label: 'go', plain: true }), act: { kind: 'press', key: 'go' } },
  { id: 'press.chrome', group: 6, probe: 'press a Button with chrome', aspect: 'f12', tree: button({ key: 'go', label: 'go' }), act: { kind: 'press', key: 'go' } },
  { id: 'press.text-child', group: 6, probe: 'press a Button with a Text child', aspect: 'f12', tree: button({ key: 'go', plain: true }, [text('opus', { color: '#d97757' })]), act: { kind: 'press', key: 'go' } },
  { id: 'press.hotkey', group: 6, probe: 'press a Button that has a hotkey (the kit presses by key name, not by the hotkey)', aspect: 'f11', tree: button({ key: 'go', label: 'go', hotkey: '1' }), act: { kind: 'press', key: 'go' } },
  { id: 'press.glyph-key', group: 6, probe: 'press a plain Button whose only address is its one-glyph label (📒)', aspect: 'f12', tree: button({ label: '📒', plain: true }), act: { kind: 'press', key: '📒' } },
  { id: 'press.dismiss', group: 6, probe: 'press a Button role="dismiss"', tree: button({ key: 'go', label: '×', role: 'dismiss' }), act: { kind: 'press', key: 'go' } },
  { id: 'press.in-hover-box', group: 6, probe: 'press a Button under a hover card (keyed Box)', aspect: 'f01', tree: box([button({ key: 'go', label: '🔋', plain: true }), box([text('context 42% used')], { position: 'absolute', top: -2, left: 2, display: 'none', hover: { display: 'flex' } })], { key: 'tip' }), act: { kind: 'press', key: 'go' } },
  { id: 'press.link', group: 6, probe: 'press a Link element (the kit has an act for Buttons and Markdown links only)', aspect: 'f05', tree: leaf('Link', { href: HTTPS, label: 'PR' }), act: { kind: 'press', key: 'PR' }, isKitGap: true },
  { id: 'press.markdown-link', group: 6, probe: 'press a link a Markdown drew (onLinkPress)', aspect: 'f05', tree: leaf('Markdown', { key: 'md', text: `[PR](${HTTPS})` }, { onLinkPress: 'link' }), act: { kind: 'press', key: 'md', link: { href: HTTPS } } },
  { id: 'press.input', group: 6, probe: 'type into an Input and press Enter (onSubmit)', tree: leaf('Input', { key: 'q', label: 'model' }, { onSubmit: 'value' }), act: { kind: 'input', key: 'q', text: 'sonnet' } },
  { id: 'press.select', group: 6, probe: 'pick an option of a Select (onSelect): a model picker', aspect: 'f08', tree: leaf('Select', { key: 'model', label: 'model', options: [{ value: 'opus' }, { value: 'sonnet' }], value: 'opus' }, { onSelect: 'value' }), act: { kind: 'select', key: 'model', value: 'sonnet' } },

  call('copy', 'from onPress: `$.ui.copy({ text, surface: press.surface })` (copy the session id)', 'copy', 'ui.copy', 'f02'),
  call('copy-no-surface', 'from onPress: `$.ui.copy({ text })` with no surface named', 'copyNoSurface', 'ui.copy', 'f02'),
  call('toast', 'from onPress: `$.ui.toast(text)`', 'toast', 'ui.toast'),
  call('toast-bar', 'from onPress: `$.ui.toast(text, { place: "bar", key })`', 'toastBar', 'ui.toast'),
  call('status', 'from onPress: `$.ui.status("x")`', 'status', 'ui.status'),
  call('model', 'from onPress: `$.command.run({ command: "model", args: "sonnet" })`', 'model', 'command.run', 'f08'),
  call('switch-model', 'from onPress: `$.tool.call({ tool: "SwitchModel", model })`', 'switchModel', 'tool.call', 'f08'),
  call('effort', 'from onPress: `$.command.run({ command: "effort", args: "high" })`', 'effort', 'command.run', 'f09'),
  call('compact', 'from onPress: `$.session.compact()`', 'compact', 'session.compact', 'f10'),
  call('open-folder', 'from onPress: `$.process.run([opener, folder])` (open a folder)', 'openFolder', 'process.run', 'f03'),
  call('open-vscode', 'from onPress: `$.process.run(["code", folder])` (open in VS Code)', 'openVsCode', 'process.run', 'f04'),
  call('new-session', 'from onPress: `$.process.run([terminal, "-e", "claude"])` (start a new session)', 'newSession', 'process.run', 'f06'),
  call('open-logs', 'from onPress: `$.process.run([opener, transcript])` (show the transcript or logs)', 'openLogs', 'process.run', 'f07'),
  call('focus', 'from onPress: `$.ui.focus({ requestId, key })` onto another Button of the site', 'focus', 'ui.focus', 'f11',
    row([button({ key: 'go', label: 'go', plain: true }, undefined, 'focus'), button({ key: 'target', label: 'target', plain: true })])),
]

/** An id the kit mints afresh for each call says nothing: its place is kept, its value is not. */
const scrub = (json: string): string => json.replace(/"tool_use_id":"[^"]*"/g, '"tool_use_id":"(minted)"')

const TOGETHER: Row = {
  id: 'press.all-mounted',
  group: 6,
  probe: 'all four surfaces mounted at once: a press on this one carries its own surface',
}

test('probe 6: presses and the calls they make', SLOW, async ($, on) => {
  const world = stage(on)
  const heard: { event: string; e: unknown }[] = []
  const hear = (event: string, e: unknown): void => {
    heard.push({ event, e })
  }
  const ran = { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }

  // Each of these stands for the engine: it records the call and answers.
  on('ui.copy', (_, e) => (hear('ui.copy', e), { value: { isCopied: true } }) as any)
  on('ui.toast', (_, e) => (hear('ui.toast', e), { value: undefined }) as any)
  on('ui.status', (_, e) => (hear('ui.status', e), { value: undefined }) as any)
  on('command.run', (_, e) => (hear('command.run', e), {}) as any)
  on('tool.call', (_, e) => (hear('tool.call', e), { result: { isSwitched: true, message: 'ok' } }) as any)
  on('session.compact', (_, e) => (hear('session.compact', e), { messages: [{ role: 'user', text: 'summary', toolUses: [] }], tokensBefore: 84_600, tokensAfter: 12_000 }) as any)
  on('process.run', (_, e) => (hear('process.run', e), { value: ran }) as any)
  on('ui.focus', { plugin: '*' }, (_, e) => (hear('ui.focus', e), {}) as any)

  plan(PROBES)
  plan([TOGETHER], ['band'])

  for (const probe of PROBES) {
    for (const container of CONTAINERS) {
      for (const surface of SURFACES) {
        const { tree, act, hears, isKitGap, ...rowOf } = probe
        const base = { ...rowOf, container, surface }

        try {
          const out = await mountProbe($, world, { mode: 'tree', tree }, container, surface, {
            requestId: 'probe-site',
          })

          if (out.result === 'refused') {
            emit(refusal(base, out, 'the tree did not stand, so nothing could be pressed: '))
            continue
          }

          const logsFrom = world.logs.length
          const heardFrom = heard.length
          let settled: unknown

          try {
            settled =
              act.kind === 'press'
                ? await out.ui.press(act.link === undefined ? { key: act.key } : { key: act.key, link: act.link })
                : act.kind === 'input'
                  ? await out.ui.input({ key: act.key, text: act.text })
                  : await out.ui.select({ key: act.key, value: act.value })
          } catch (err) {
            await out.ui.unmount()
            emit({
              ...base,
              result: isKitGap ? 'kit cannot show' : 'refused',
              detail: `the tree stands, but the kit's ${act.kind} rejected: ${words(err)}`,
              ...(isKitGap ? {} : { reason: words(err) }),
            })
            continue
          }

          await out.ui.unmount()

          const [did] = actsSince(world, logsFrom)
          const calls = heard.slice(heardFrom)

          if (did === undefined) {
            emit({ ...base, result: 'refused', detail: `the kit's ${act.kind} resolved to ${JSON.stringify(settled)} but the mod's handler never ran` })
            continue
          }

          const where = `the handler ran with surface="${did.surface}"${did.surface === surface ? '' : ` (MOUNTED ON ${surface})`}, component="${did.component}", element="${did.element}"`

          if (!did.ok) {
            emit({ ...base, result: 'refused', detail: `${where}; its call threw: ${did.error}`, reason: String(did.error) })
            continue
          }

          const through =
            hears === undefined
              ? `it answered ${JSON.stringify(did.value)}`
              : calls.some(one_ => one_.event === hears)
                ? `its call reached this test's ${hears} hook as ${clip(scrub(JSON.stringify(calls.find(one_ => one_.event === hears)!.e)), 260)}, and the mod got back ${JSON.stringify(did.value)}`
                : `ITS CALL NEVER REACHED this test's ${hears} hook, yet the mod got back ${JSON.stringify(did.value)}`

          emit({ ...base, result: 'accepted', detail: `${where}; ${through}; the kit's ${act.kind} settled on ${JSON.stringify(settled)}` })
        } catch (err) {
          emit({ ...base, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
        }
      }
    }
  }

  // One band on each surface, all at once, as a session several surfaces are
  // attached to would have them.
  try {
    world.probe = { mode: 'tree', tree: button({ key: 'go', label: 'go', plain: true }) }
    world.version += 1

    const mounted: Record<string, any> = {}

    for (const surface of SURFACES) {
      mounted[surface] = await ($.ui.mount as any)({
        plugin: PLUGIN,
        surface,
        component: SITE.band.component,
        props: SITE.band.props,
        requestId: `together-${surface}`,
      })
    }

    for (const surface of SURFACES) {
      const from = world.logs.length

      await mounted[surface].press({ key: 'go' })

      const [did] = actsSince(world, from)

      emit({
        ...TOGETHER,
        container: 'band',
        surface,
        result: did?.surface === surface ? 'accepted' : 'refused',
        detail: `with bands mounted on ${SURFACES.join(', ')} together, the press on this one reached the handler with surface="${did?.surface}" and requestId="${did?.requestId}"`,
      })
    }

    for (const surface of SURFACES) {
      await mounted[surface].unmount()
    }
  } catch (err) {
    for (const surface of SURFACES) {
      emit({ ...TOGETHER, container: 'band', surface, result: 'kit cannot show', detail: `the probe itself failed: ${words(err)}` })
    }
  }
})
