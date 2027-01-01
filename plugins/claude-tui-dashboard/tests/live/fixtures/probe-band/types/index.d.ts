export type Presses = readonly string[]

declare module 'claude-code' {
  interface PluginState {
    'live-probe': { presses: Presses; note: string }
  }
}
