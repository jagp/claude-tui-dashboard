// The status-line-shaped payload the Node engine reads on stdin, gathered from
// the session's readings. Every reading is taken on its own: one that fails or
// is absent is left out, and the engine draws a placeholder for what it lacks.
//
// The engine refuses a module that hands `$` to a function of its own, so the
// hook that owns `$` spells each call as a closure (`Readings`) and this file
// never sees `$`.
import type { SessionInfo, SessionUsage, SessionVersion } from 'claude-code'

const ISO =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:[.,]\d+)?(?:([Zz])|([+-])(\d{2}):?(\d{2}))$/

const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/**
 * An ISO 8601 timestamp (`2026-12-30T10:15:30.250Z`, `...+02:00`) as seconds
 * since the epoch, or undefined for anything it cannot read for certain: a
 * date with no time or no zone, a field out of range, a value that is no
 * string. Worked out by hand, so it asks nothing of the environment's `Date`.
 */
export const epochSeconds = (stamp: unknown): number | undefined => {
  const parts = typeof stamp === 'string' ? ISO.exec(stamp) : null

  if (parts === null) {
    return undefined
  }

  const [year, month, day, hour, minute, second] = parts.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const daysInMonth = month === 2 && !isLeap ? 28 : (MONTH_DAYS[month - 1] ?? 0)

  if (month < 1 || month > 12 || day < 1 || day > daysInMonth) {
    return undefined
  }

  if (hour > 23 || minute > 59 || second > 60) {
    return undefined
  }

  // Days since 1970-01-01 of a civil date, counting years from March.
  const shifted = month <= 2 ? year - 1 : year
  const era = Math.floor(shifted / 400)
  const yearOfEra = shifted - era * 400
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  const days = era * 146_097 + dayOfEra - 719_468

  const offsetHours = Number(parts[9] ?? 0)
  const offsetMinutes = Number(parts[10] ?? 0)

  if (offsetHours > 23 || offsetMinutes > 59) {
    return undefined
  }

  const offset = (parts[8] === '-' ? -1 : 1) * (offsetHours * 3600 + offsetMinutes * 60)

  return days * 86_400 + hour * 3600 + minute * 60 + second - offset
}

/** A reading, or undefined when its call fails or this build lacks it. */
const reading = async <T>(take: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await take()
  } catch {
    return undefined
  }
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export type Payload = Record<string, unknown>

/** The calls on `$` the payload is read from, each as the hook spelled it. */
export type Readings = {
  model: () => Promise<string>
  cwd: () => Promise<string>
  root: () => Promise<string>
  id: () => Promise<string>
  info: () => Promise<SessionInfo>
  version: () => Promise<SessionVersion>
  usage: () => Promise<SessionUsage>
  now: () => Promise<number>
}

export type Gathered = {
  payload: Payload
  /** The session's model as `$.session.model()` spelled it, when it answered. */
  model: string | null
}

export const gatherPayload = async (readings: Readings, effort: string | null): Promise<Gathered> => {
  const [model, cwd, root, id, info, version, usage, now] = await Promise.all([
    reading(() => readings.model()),
    reading(() => readings.cwd()),
    reading(() => readings.root()),
    reading(() => readings.id()),
    reading(() => readings.info()),
    reading(() => readings.version()),
    reading(() => readings.usage()),
    reading(() => readings.now()),
  ])
  const payload: Payload = {}

  if (isText(model)) {
    payload.model = { id: model, display_name: model }
  }

  const workspace: Payload = {}

  if (isText(cwd)) {
    workspace.current_dir = cwd
  }

  if (isText(root)) {
    workspace.project_dir = root
  }

  if (Object.keys(workspace).length > 0) {
    payload.workspace = workspace
  }

  if (isText(id)) {
    payload.session_id = id
  }

  if (isText(info?.transcriptPath)) {
    payload.transcript_path = info.transcriptPath
  }

  if (isText(version?.version)) {
    payload.version = version.version
  }

  if (isText(effort)) {
    payload.effort = { level: effort }
  }

  const context = usage?.context
  const contextWindow: Payload = {}

  if (isNumber(context?.window)) {
    contextWindow.context_window_size = context.window
  }

  if (isNumber(context?.tokens)) {
    contextWindow.total_input_tokens = context.tokens
  }

  if (isNumber(context?.percent)) {
    contextWindow.used_percentage = context.percent
    contextWindow.remaining_percentage = 100 - context.percent
  }

  if (Object.keys(contextWindow).length > 0) {
    payload.context_window = contextWindow
  }

  const cost: Payload = {}

  if (isNumber(usage?.cost?.usd)) {
    cost.total_cost_usd = usage.cost.usd
  }

  if (isNumber(now) && isNumber(usage?.startedAt) && now >= usage.startedAt) {
    cost.total_duration_ms = now - usage.startedAt
  }

  if (Object.keys(cost).length > 0) {
    payload.cost = cost
  }

  const rateLimits: Payload = {}

  for (const limit of Array.isArray(usage?.rateLimits) ? usage.rateLimits : []) {
    if (
      (limit?.kind === 'five_hour' || limit?.kind === 'seven_day') &&
      isNumber(limit.percentUsed)
    ) {
      const resetsAt = epochSeconds(limit.resetsAt)

      rateLimits[limit.kind] = {
        used_percentage: limit.percentUsed,
        ...(resetsAt === undefined ? {} : { resets_at: resetsAt }),
      }
    }
  }

  if (Object.keys(rateLimits).length > 0) {
    payload.rate_limits = rateLimits
  }

  return { payload, model: isText(model) ? model : null }
}
