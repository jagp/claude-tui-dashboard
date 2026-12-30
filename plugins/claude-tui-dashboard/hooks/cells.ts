// How many terminal cells a text takes: an approximation of the contract's
// cellWidth (statusline/statusline-contract.js), which needs Intl.Segmenter
// and Unicode property tables this environment may not have.
//   - U+FE0F and the zero-width joiner are left out of the count
//   - a combining mark, a variation selector, a zero-width space or a control
//     character takes no cell
//   - a code point above U+2E7F takes two cells (CJK, most emoji)
//   - anything else takes one
// Known differences: an emoji at or below U+2E7F that the contract counts as
// two cells (⚡, ✅, or any glyph followed by U+FE0F) counts as one here, and
// an emoji built of several (a joined family, a skin tone, a flag) counts
// each of its parts. The count only decides where a line of the band wraps.

const VS16 = 0xfe0f
const ZWJ = 0x200d

const ZERO_WIDTH: readonly (readonly [number, number])[] = [
  [0x0300, 0x036f], // combining diacritical marks
  [0x0483, 0x0489],
  [0x0591, 0x05bd],
  [0x0610, 0x061a],
  [0x064b, 0x065f],
  [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff],
  [0x200b, 0x200f], // zero-width space, non-joiner, joiner, direction marks
  [0x2060, 0x2064],
  [0x20d0, 0x20ff], // combining marks for symbols
  [0x3099, 0x309a], // combining kana voicing marks
  [0xfe00, 0xfe0f], // variation selectors
  [0xfe20, 0xfe2f], // combining half marks
  [0xfeff, 0xfeff],
  [0xe0100, 0xe01ef], // variation selectors supplement
]

const isControl = (codePoint: number): boolean =>
  codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f)

const isZeroWidth = (codePoint: number): boolean =>
  ZERO_WIDTH.some(([first, last]) => codePoint >= first && codePoint <= last)

export const cellWidth = (text: string): number => {
  let cells = 0

  for (const character of String(text)) {
    const codePoint = character.codePointAt(0) ?? 0

    if (codePoint === VS16 || codePoint === ZWJ) {
      continue
    }

    if (isControl(codePoint) || isZeroWidth(codePoint)) {
      continue
    }

    cells += codePoint > 0x2e7f ? 2 : 1
  }

  return cells
}
