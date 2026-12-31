// THROWAWAY SPIKE. The one value the probe mod reads: which probe to draw.
// A test answers `state.get` with it; nothing ever writes it.

/** A tree as plain data: an element's tag, its props, its children, its handlers by name. */
export type Spec =
  | string
  | { t: string; p?: Record<string, unknown>; c?: Spec[]; on?: Record<string, string> }

/** One `$.ui.status` or `$.ui.toast` call the `session.start` hook makes. */
export type Announce = {
  kind: string
  label: string
  text: string
  options?: Record<string, unknown>
}

export type Probe = {
  /** tree | keep | table | echo | pass | text | spinner | client | shader | announce | statusInRender */
  mode: string
  tree?: Spec
  text?: string | null
  everyMs?: number
  calls?: Announce[]
}

declare module 'claude-code' {
  interface PluginState {
    'surface-probe': { probe: Probe | null }
  }
}
