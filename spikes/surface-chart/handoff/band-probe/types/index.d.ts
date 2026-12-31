// THROWAWAY SPIKE: what the hand-off probe keeps for the session.
declare module 'claude-code' {
  interface PluginState {
    'handoff-probe': {
      /** Seconds since the session started (the timer's count). */
      tick: number
      /** The surface of each press, oldest first, the last ten. */
      presses: string[]
      /** What the session told the mod: starts, attaches, detaches; the last twenty. */
      events: string[]
    }
  }
}
