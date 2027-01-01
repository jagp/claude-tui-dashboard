// The mod's `$.state` contract: what hooks/register.tsx keeps for the session.
// `BarLayout` is the one line of JSON `node statusline/statusline.js --layout`
// prints, after the mod checked its shape and size (hooks/bar.ts, checkLayout).

/** One atom of a widget: its cells, its color and what a press on it runs. */
export type BarPart = { text: string; color: string; action: string }

export type BarWidget = {
  kind: 'widget'
  id: string
  state: string
  tooltip: string
  parts: BarPart[]
}

export type BarSep = { kind: 'sep'; text: string }

export type BarItem = BarWidget | BarSep

export type BarRow = { items: BarItem[] }

export type BarLayout = {
  v: 1
  /** "windows" | "unix" | "other": which handler program a press starts. */
  platform: string
  /** "" | "old shape" | "invalid": why the person's own bar was passed over. */
  ignored: string
  choices: { model: string[]; effort: string[] }
  rows: BarRow[]
}

/**
 * Which row is open under the bar: the model or the effort choices, or the
 * one that asks before compacting.
 */
export type BarPicker = 'model' | 'effort' | 'compact' | null

declare module 'claude-code' {
  interface PluginState {
    'claude-tui-dashboard': {
      /** The last layout the engine printed; null before the first. */
      layout: BarLayout | null
      picker: BarPicker
      /** The last effort level seen (a Stop hook's, or the one a press set). */
      effort: string | null
      /** The session's model as `$.session.model()` last spelled it. */
      model: string | null
      /**
       * Why the last refresh kept the previous layout, in one of the mod's own
       * fixed phrases; null when it worked. Drawn while there is no layout.
       */
      notice: string | null
    }
  }
}
