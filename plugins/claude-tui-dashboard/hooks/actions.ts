// What a pressed mark may run. The engine already filtered every action
// through its allowlist; a bar can come from a stranger, so the mod checks
// each one again here, with its own strict shapes, before anything is drawn
// as a Button and again before anything runs:
//   claudectl://model/pick      opens the model choices
//   claudectl://effort/pick     opens the effort choices
//   claudectl://compact/        opens the row that asks before compacting
//   claudectl://copy/<encoded text>            one line, onto the clipboard
//   claudectl://(open|vsexplorer|spawn)/<rest>   the plugin's handler program
// Scheme and verb in any letter case, and nothing may follow the first three.
// Anything else is refused. In particular no mark sets a model, sets an
// effort level or compacts by itself: only the mod's own row of choices does,
// which the person opened and reads before pressing (./press, runChoice), and
// the `tip` verb is refused whole, since its `/do/<encoded action>` form
// carries another action where this check cannot read it.

/** The models the choices row may set, as `/model` names them. */
export const MODEL_CHOICES: readonly string[] = ['default', 'haiku', 'sonnet', 'opus', 'fable']

/** The effort levels the choices row may set. */
export const EFFORT_CHOICES = ['low', 'medium', 'high', 'xhigh', 'max'] as const

export type Effort = (typeof EFFORT_CHOICES)[number]

export const isModelChoice = (name: string): boolean => MODEL_CHOICES.includes(name)

export const isEffort = (level: string): level is Effort =>
  (EFFORT_CHOICES as readonly string[]).includes(level)

const PROGRAM_VERBS = ['open', 'vsexplorer', 'spawn'] as const

export type ProgramVerb = (typeof PROGRAM_VERBS)[number]

/** A row the band opens under the bar: two of choices, one that confirms. */
export type RowKind = 'model' | 'effort' | 'compact'

/** Decoded characters a copy may put on the clipboard (the handlers' own cap). */
export const COPY_MAX = 4096
/** Characters of an action handed to the handler program. */
export const URI_MAX = 8192
// No action is longer: 4096 characters of clipboard text, each at most nine
// characters once percent-encoded, behind the scheme and verb.
const ACTION_MAX = 40_000

export type Act =
  | { kind: 'row'; row: RowKind }
  | { kind: 'copy'; text: string }
  | { kind: 'program'; verb: ProgramVerb; uri: string }
  | { kind: 'refused'; reason: string }

const refused = (reason: string): Act => ({ kind: 'refused', reason })

const SHAPE = /^([A-Za-z]+):\/\/([A-Za-z]+)\/([\s\S]*)$/

// A double quote, any white space, or a C0 or C1 control character: none can
// be in an argument a program is started with (the Windows handler is reached
// through powershell.exe, whose command line a quote could break out of).
const UNSAFE_IN_ARGUMENT = /["\s\u0000-\u001f\u007f-\u009f]/

// Clipboard text is one line: no control character (so no tab, no line break:
// a command with its Enter on the clipboard runs where it is pasted), no line
// or paragraph separator, and no character that reorders what is shown.
const UNSAFE_IN_CLIPBOARD = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/

// Characters that take no cell and can hide or reorder what a text shows:
// zero-width spaces and joiners, direction marks, embeddings, overrides and
// isolates, the word joiner and its invisible neighbours, the byte order mark.
const HIDDEN = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/
const EVERY_HIDDEN = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

/** `text` without the characters that hide or reorder what it shows. */
export const stripHidden = (text: string): string => text.replace(EVERY_HIDDEN, '')

const isProgramVerb = (verb: string): verb is ProgramVerb =>
  (PROGRAM_VERBS as readonly string[]).includes(verb)

export const classify = (action: string): Act => {
  if (typeof action !== 'string' || action === '') {
    return refused('no action')
  }

  if (action.length > ACTION_MAX) {
    return refused('too long')
  }

  const shape = SHAPE.exec(action)

  if (shape === null || (shape[1] ?? '').toLowerCase() !== 'claudectl') {
    return refused('not a claudectl action')
  }

  const verb = (shape[2] ?? '').toLowerCase()
  const rest = shape[3] ?? ''

  if (verb === 'model' || verb === 'effort') {
    return rest === 'pick'
      ? { kind: 'row', row: verb }
      : refused(`only the choices row sets the ${verb}`)
  }

  if (verb === 'compact') {
    return rest === '' ? { kind: 'row', row: 'compact' } : refused('compact takes nothing')
  }

  if (verb === 'copy') {
    let text: string

    try {
      text = decodeURIComponent(rest)
    } catch {
      return refused('bad escape')
    }

    if (text === '') {
      return refused('nothing to copy')
    }

    if (text.length > COPY_MAX) {
      return refused('too long')
    }

    if (UNSAFE_IN_CLIPBOARD.test(text)) {
      return refused('more than one line, or hidden characters')
    }

    return { kind: 'copy', text }
  }

  if (isProgramVerb(verb)) {
    if (rest === '') {
      return refused('nothing to act on')
    }

    if (action.length > URI_MAX) {
      return refused('too long')
    }

    if (UNSAFE_IN_ARGUMENT.test(action)) {
      return refused('unsafe characters')
    }

    return { kind: 'program', verb, uri: action }
  }

  return refused('unknown verb')
}

/**
 * The argument vector that starts the plugin's handler program with `uri` as
 * one element: PowerShell's on Windows, Node's everywhere else. No shell.
 */
export const handlerArgv = (platform: string, pluginRoot: string, uri: string): string[] =>
  platform === 'windows'
    ? [
        'powershell.exe',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        `${pluginRoot}/statusline/claudectl-handler.ps1`,
        uri,
      ]
    : ['node', `${pluginRoot}/statusline/claudectl-handler.js`, uri]

/** How long the handler may run: spawn waits on a dialog the person answers. */
export const handlerTimeoutMs = (verb: ProgramVerb): number =>
  verb === 'spawn' ? 300_000 : 30_000

// The handlers' and the engine's test switches, blanked for every real run: a
// variable left in the person's environment must not turn a press into a dry
// run, or make the bar's links those of another system.
export const HANDLER_ENV: Readonly<Record<string, string>> = {
  CLAUDECTL_DRYRUN: '',
  CLAUDECTL_LAUNCHER: '',
  CLAUDECTL_CODE: '',
  CLAUDECTL_OS: '',
}

export const ENGINE_ENV: Readonly<Record<string, string>> = { CLAUDECTL_PLATFORM: '' }

// https, a plain host (letters, digits, dots, hyphens; an optional port), then
// a path, query or fragment with no white space or control character. No
// user:password, and no more than a Link's 2048 characters.
const WEB_ADDRESS =
  /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::[0-9]{1,5})?(?:[/?#][^\s\u0000-\u001f\u007f-\u009f]*)?$/

/** Whether an `https://` action is a web address the band may draw as a Link. */
export const isWebAddress = (action: string): boolean =>
  typeof action === 'string' &&
  action.length <= 2048 &&
  !HIDDEN.test(action) &&
  WEB_ADDRESS.test(action)

/** Whether a part with this action is drawn as a Link or a Button at all. */
export const isDrawable = (action: string): boolean =>
  isWebAddress(action) || classify(action).kind !== 'refused'
