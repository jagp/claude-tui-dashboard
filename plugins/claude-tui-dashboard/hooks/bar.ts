// The engine's layout, checked and laid into the lines the band draws.
import type { BarItem, BarLayout, BarPart, BarRow, BarSep, BarWidget } from '../types'

import { EFFORT_CHOICES, MODEL_CHOICES, isDrawable, stripHidden } from './actions'
import { cellWidth } from './cells'

// A layout is the engine's, and a bar can come from a stranger. A band row
// past the engine's limits for a tree (20,000 nodes, 100,000 characters) is
// refused whole and draws nothing, so a layout is declined as too large,
// before it is ever drawn, when it has more pieces than MAX_PIECES (parts and
// separators together, each at least one element) or when the tree it would
// make, weighed below, comes near that many characters.
export const MAX_PIECES = 600
export const MAX_WEIGHT = 90_000

// About the characters one piece adds to the tree: a Text and its words; for
// a Link its address too; for a Button its key, its label and its handler.
const weigh = (id: string, one: { text: string; action: string }): number =>
  60 +
  2 * one.text.length +
  (one.action === ''
    ? 0
    : one.action.startsWith('https://')
      ? one.action.length
      : 150 + id.length + one.text.length)
const MAX_ROWS = 16
const MAX_TEXT = 512
const MAX_ACTION = 40_000

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A text to draw or to key by: no control character, none that hides or reorders. */
const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? stripHidden(value.replace(CONTROL, '')).slice(0, max) : ''

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

// Never cut an action: a cut one would be another action. One the mod would
// refuse to run, or to link to, is dropped here, so its part is plain text.
const action = (value: unknown): string =>
  typeof value === 'string' && value.length <= MAX_ACTION && isDrawable(value) ? value : ''

// The names a row of choices may offer: the ones a press would run, each once
// (a choice's Button is keyed by its name).
const choices = (value: unknown, known: readonly string[]): string[] => [
  ...new Set(
    list(value)
      .slice(0, 16)
      .filter((entry): entry is string => typeof entry === 'string' && known.includes(entry)),
  ),
]

export type Checked = { layout: BarLayout } | { problem: 'not a layout' | 'too large' }

/**
 * The engine's printed JSON as a layout: `v` 1 and an array of rows. Inside,
 * what is not the contract's shape is dropped or blanked, so the drawing never
 * meets a value it has to doubt; a layout of more than MAX_PIECES pieces is
 * too large, and nothing of it is kept.
 */
export const checkLayout = (raw: unknown): Checked => {
  if (!isRecord(raw) || raw.v !== 1 || !Array.isArray(raw.rows)) {
    return { problem: 'not a layout' }
  }

  if (raw.rows.length > MAX_ROWS) {
    return { problem: 'too large' }
  }

  const ids = new Set<string>()
  const rows: BarRow[] = []
  let pieces = 0
  let weight = 0

  for (const rawRow of raw.rows) {
    const items: BarItem[] = []

    for (const [index, rawItem] of list(isRecord(rawRow) ? rawRow.items : []).entries()) {
      if (!isRecord(rawItem)) {
        continue
      }

      if (rawItem.kind === 'sep') {
        const sep = { kind: 'sep' as const, text: text(rawItem.text, MAX_TEXT) }

        pieces += 1
        weight += weigh('', { text: sep.text, action: '' })
        items.push(sep)
      } else if (rawItem.kind === 'widget') {
        // A Button's key starts with its widget's id: no two may share one.
        const named = text(rawItem.id, 64) || `w${index}`
        let id = named

        for (let copy = 2; ids.has(id); copy += 1) {
          id = `${named}~${copy}`
        }

        const parts: BarPart[] = []

        for (const rawPart of list(rawItem.parts)) {
          if (isRecord(rawPart)) {
            pieces += 1

            if (pieces <= MAX_PIECES) {
              const one = {
                text: text(rawPart.text, MAX_TEXT),
                color: text(rawPart.color, 32),
                action: action(rawPart.action),
              }

              weight += weigh(id, one)
              parts.push(one)
            }
          }
        }

        // A widget with no part draws nothing: it is not kept.
        if (parts.length > 0) {
          ids.add(id)
          items.push({
            kind: 'widget',
            id,
            state: text(rawItem.state, 32),
            tooltip: text(rawItem.tooltip, 256),
            parts,
          })
        }
      }

      if (pieces > MAX_PIECES || weight > MAX_WEIGHT) {
        return { problem: 'too large' }
      }
    }

    if (items.length > 0) {
      rows.push({ items })
    }
  }

  const rawChoices = isRecord(raw.choices) ? raw.choices : {}

  return {
    layout: {
      v: 1,
      platform: raw.platform === 'windows' || raw.platform === 'unix' ? raw.platform : 'other',
      ignored: text(raw.ignored, 40),
      choices: {
        model: choices(rawChoices.model, MODEL_CHOICES),
        effort: choices(rawChoices.effort, EFFORT_CHOICES),
      },
      rows,
    },
  }
}

/** The layout `checkLayout` found, or null for anything it declined. */
export const normalizeLayout = (raw: unknown): BarLayout | null => {
  const checked = checkLayout(raw)

  return 'layout' in checked ? checked.layout : null
}

/** Whether a text shows anything: at least one cell that is not a blank. */
export const shows = (value: string): boolean => cellWidth(value.trim()) > 0

export const isBlankWidget = (widget: BarWidget): boolean =>
  widget.parts.every(one => !shows(one.text))

const widthOf = (item: BarItem): number =>
  cellWidth(item.kind === 'sep' ? item.text : item.parts.map(one => one.text).join(''))

export type WrapOptions = {
  /** Cells a line may take; missing or under 20, 80. */
  columns: number
  /** Cells the first line gives up at its start (the warning mark). */
  indent: number
}

/** The widget with the blank parts at one end emptied; their indexes stay. */
const withoutBlanksAt = (widget: BarWidget, end: 'start' | 'end'): BarWidget => {
  const parts = [...widget.parts]
  const step = end === 'start' ? 1 : -1

  for (let index = end === 'start' ? 0 : parts.length - 1; ; index += step) {
    const one = parts[index]

    if (one === undefined || shows(one.text)) {
      break
    }

    parts[index] = { ...one, text: '' }
  }

  return { ...widget, parts }
}

/**
 * The rows as lines no wider than `columns`: a row's items in order, a new
 * line where the next widget does not fit. A separator never begins or ends a
 * line, and neither does a widget, or a part of one, that shows nothing;
 * inside a line such a widget keeps its cells, so what follows it stays where
 * the bar put it.
 */
export const wrapRows = (rows: readonly BarRow[], options: WrapOptions): BarItem[][] => {
  const columns =
    Number.isFinite(options.columns) && options.columns >= 20 ? Math.floor(options.columns) : 80
  const lines: BarItem[][] = []

  const close = (line: BarItem[]): void => {
    let end = line.length

    for (; end > 0; end -= 1) {
      const last = line[end - 1]

      if (last !== undefined && last.kind === 'widget' && !isBlankWidget(last)) {
        break
      }
    }

    if (end > 0) {
      // The blank parts at the two ends of the line take no cells either.
      lines.push(
        line.slice(0, end).map((item, index) => {
          if (item.kind !== 'widget') {
            return item
          }

          const fromStart = index === 0 ? withoutBlanksAt(item, 'start') : item

          return index === end - 1 ? withoutBlanksAt(fromStart, 'end') : fromStart
        }),
      )
    }
  }

  for (const row of rows) {
    let line: BarItem[] = []
    let used = 0
    let separator: BarSep | null = null

    for (const item of row.items) {
      if (item.kind === 'sep') {
        separator = item
        continue
      }

      const room = columns - (lines.length === 0 ? Math.max(0, options.indent) : 0)
      const width = widthOf(item)
      const gap = separator !== null && line.length > 0 ? widthOf(separator) : 0

      if (line.length > 0 && used + gap + width > room) {
        close(line)
        line = []
        used = 0
      }

      if (line.length === 0) {
        if (!isBlankWidget(item)) {
          line.push(item)
          used = width
        }
      } else {
        if (separator !== null) {
          line.push(separator)
          used += widthOf(separator)
        }

        line.push(item)
        used += width
      }

      separator = null
    }

    close(line)
  }

  return lines
}

/**
 * The lines the band may show: all of them, or with a positive `maxRows` the
 * first that fit once `reserved` rows are set aside (the choices row).
 */
export const keepRows = <T>(lines: readonly T[], maxRows: number, reserved: number): T[] =>
  typeof maxRows === 'number' && maxRows > 0
    ? lines.slice(0, Math.max(0, Math.floor(maxRows) - Math.max(0, reserved)))
    : [...lines]

export type PartGroup = {
  /** Index of the first part the group covers: what a Button's key ends with. */
  index: number
  /** The action its parts share; "" for parts that are plain text. */
  action: string
  /** Blanks before and after the mark, drawn outside the Button or Link. */
  lead: string
  trail: string
  /** The parts between them, the blanks at the two ends cut off. */
  parts: BarPart[]
}

/**
 * A widget's parts as the elements to draw. Neighbours that share an action
 * are one group, and so are parts of one action with only blank parts between
 * them (a gauge's glyph, a blank, its percentage): one mark is one Button, so
 * the keyboard stops on it once. A group that shows nothing has no action.
 */
export const groupParts = (parts: readonly BarPart[]): PartGroup[] => {
  const groups: PartGroup[] = []

  for (let index = 0; index < parts.length; ) {
    const shared = parts[index]?.action ?? ''
    let end = index + 1

    for (;;) {
      while (end < parts.length && parts[end]?.action === shared) {
        end += 1
      }

      // Past the blanks that follow: more of the same action joins the group.
      let past = end

      while (shared !== '' && past < parts.length && !shows(parts[past]?.text ?? '')) {
        past += 1
      }

      if (past === end || past >= parts.length || parts[past]?.action !== shared) {
        break
      }

      end = past + 1
    }

    const members = parts.slice(index, end)
    const joined = members.map(one => one.text).join('')

    if (shared === '' || !shows(joined)) {
      groups.push({ index, action: '', lead: '', trail: '', parts: members })
    } else {
      const from = joined.length - joined.trimStart().length
      const to = joined.trimEnd().length
      const kept: BarPart[] = []
      let offset = 0

      for (const one of members) {
        const start = Math.max(from, offset)
        const stop = Math.min(to, offset + one.text.length)

        if (stop > start) {
          kept.push({ ...one, text: joined.slice(start, stop) })
        }

        offset += one.text.length
      }

      groups.push({ index, action: shared, lead: joined.slice(0, from), trail: joined.slice(to), parts: kept })
    }

    index = end
  }

  return groups
}
