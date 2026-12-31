'use strict'
// THROWAWAY SPIKE. Two screen models with different rules for how many cells a
// character takes. Terminals disagree on exactly this, and the disagreement is
// where a bar's columns shift, so every width in this spike is read on both.
//
//   'unicode11'  The live harness's own model: @xterm/headless with the
//                Unicode 11 width table, ONE CODE POINT AT A TIME. A variation
//                selector or a zero-width joiner takes no cell and changes
//                nothing: "❤️" (U+2764 U+FE0F) is 1 cell, a joined emoji is the
//                sum of its parts. This is the rule of xterm.js, which the
//                VS Code terminal is built on.
//   'clusters'   The same table, but characters that belong to one grapheme
//                are joined into one cell run, as terminals that cluster do
//                (the rule a bar's author usually has in mind): U+FE0F after a
//                pictograph makes it 2 cells, a zero-width joiner glues the
//                next pictograph on without adding cells, two regional
//                indicators are one 2-cell flag, a skin tone adds none.
//                Written for this spike (the published
//                @xterm/addon-unicode-graphemes 0.4.0 was tried first and
//                gives every emoji above U+FFFF one cell on @xterm/headless
//                6.0.0, so it is not used). It is an APPROXIMATION of the
//                family of clustering terminals, not a copy of any one.
//
// Neither model is Windows Terminal, iTerm or the VS Code terminal as a person
// sees it: fonts, fallback glyphs and each product's own width rule decide
// that. The models show where the BYTES Claude Code sent would put the next
// character under two common rules, and nothing more.

const path = require('node:path')

const HARNESS = path.resolve(__dirname, '..', '..', '..', '..', 'plugins', 'claude-tui-dashboard', 'tests', 'live')
const { Terminal } = require(require.resolve('@xterm/headless', { paths: [HARNESS] }))
const { Unicode11Addon } = require(require.resolve('@xterm/addon-unicode11', { paths: [HARNESS] }))

const MODELS = ['unicode11', 'clusters']

const KIND = { other: 0, pictograph: 1, joiner: 2, flagHalf: 3, flag: 4 }

const isPictograph = codePoint => /\p{Extended_Pictographic}/u.test(String.fromCodePoint(codePoint))
const isRegionalIndicator = codePoint => codePoint >= 0x1f1e6 && codePoint <= 0x1f1ff
const isSkinTone = codePoint => codePoint >= 0x1f3fb && codePoint <= 0x1f3ff
const isTag = codePoint => codePoint >= 0xe0020 && codePoint <= 0xe007f

// xterm's packing of what it remembers about the character before (UnicodeService):
// bit 0 "joined to the one before", bits 1-2 the width, the rest a kind of our own.
const pack = (kind, width, joined) => ((kind & 0xffffff) << 3) | ((width & 3) << 1) | (joined ? 1 : 0)
const widthOf = properties => (properties >> 1) & 3
const kindOf = properties => properties >> 3

/** A width provider for xterm that joins graphemes, over another provider's table. */
function clusterProvider(table) {
  return {
    version: 'clusters',
    wcwidth: codePoint => table.wcwidth(codePoint),
    charProperties(codePoint, preceding) {
      const own = table.wcwidth(codePoint)
      if (preceding !== 0) {
        const before = kindOf(preceding)
        const width = widthOf(preceding)
        // U+FE0F asks for the emoji look: a pictograph becomes two cells.
        if (codePoint === 0xfe0f) return pack(before, before === KIND.pictograph ? 2 : width, true)
        if (codePoint === 0xfe0e) return pack(before, width, true)
        if (codePoint === 0x200d) return pack(before === KIND.pictograph ? KIND.joiner : KIND.other, width, true)
        if (before === KIND.joiner && isPictograph(codePoint)) return pack(KIND.pictograph, Math.max(width, 2), true)
        if (before === KIND.flagHalf && isRegionalIndicator(codePoint)) return pack(KIND.flag, 2, true)
        if (before === KIND.pictograph && (isSkinTone(codePoint) || isTag(codePoint))) return pack(KIND.pictograph, width, true)
        if (own === 0) return pack(before, width, true)
      }
      const kind = isRegionalIndicator(codePoint) ? KIND.flagHalf : isPictograph(codePoint) ? KIND.pictograph : KIND.other
      return pack(kind, own, false)
    },
  }
}

/**
 * A fresh screen model.
 * @param {'unicode11'|'clusters'} model
 */
function makeTerminal(model, cols = 120, rows = 40) {
  if (!MODELS.includes(model)) throw new Error(`no width model "${model}" (there are: ${MODELS.join(', ')})`)
  const term = new Terminal({ cols, rows, scrollback: 5000, allowProposedApi: true })
  term.loadAddon(new Unicode11Addon())
  term.unicode.activeVersion = '11'
  if (model === 'clusters') {
    // The Unicode 11 table is reached through the service the addon registered it with.
    const table = term._core.unicodeService._providers['11']
    term.unicode.register(clusterProvider(table))
    term.unicode.activeVersion = 'clusters'
  }
  return term
}

/**
 * The cells a text takes when its bytes are written straight to a fresh
 * model, with nothing in between: the model's own answer for that text.
 */
async function advance(model, text) {
  const term = makeTerminal(model, 200, 3)
  await new Promise(resolve => term.write(`ab=${text}|`, resolve))
  const line = term.buffer.active.getLine(0)
  let cells = null
  for (let x = 3; x < term.cols; x++) {
    const cell = line.getCell(x)
    if (cell && cell.getChars() === '|') {
      cells = x - 3
      break
    }
  }
  term.dispose()
  return cells
}

module.exports = { MODELS, makeTerminal, advance }
