// THROWAWAY SPIKE. Which card the probe draws. The spike's runner OVERWRITES
// this file in the copy of the mod it hands a session (never here), and may
// overwrite it again while the session runs (the engine reloads the mod):
//   CARD       the card's name (see register.tsx)
//   ROWS       for the glyph card, the rows of samples to draw ("t": as a
//              Text, "b": as a plain Button's label)
//   EXTRA      for the colour card, one more colour spelling to try
//   PERIOD_MS  for the spinner card, how often the glyph changes
export type Sample = { n: string; text: string; form: 't' | 'b' }

export const CARD: string = 'b6'
export const ROWS: readonly (readonly Sample[])[] = []
export const EXTRA: string = ''
export const PERIOD_MS: number = 250
