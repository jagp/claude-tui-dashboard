export type ProbeState = { tick: number; presses: number; note: string }

declare module 'claude-code' {
  interface PluginState {
    'surface-probe': { tick: number; presses: number; note: string }
  }
}
