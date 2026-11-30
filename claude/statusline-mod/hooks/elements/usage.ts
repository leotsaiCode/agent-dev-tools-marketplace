// The usage elements: context, cost, rate limit, session time, last-turn tokens.
// Text templates are fixed in TEMPLATES in core.tsx; colors come from the configured colors; thresholds and number formats follow the classic statusline (claude/statusline/src/statusline.rs).
import { atom, read, update } from 'claude-code'
import type { EngineInterface, ModelUsage, On, SessionRateLimit, TurnCompleteInput } from 'claude-code'

import { type ElementTable, labelValue, type Value, type Values } from '../core'
import { loadSettings, logOnce } from '../config'

// Token usage of the last (main conversation) turn; stored in $.state, so views that read it redraw automatically after a write.
const lastTurn = atom({ plugin: 'statusline-mod', key: 'lastTurn' } as const, null)

// Abbreviate a token count in the classic statusline's format_tokens style: one decimal, always rounded down.
// Input: token count; returns: e.g. 999 → `999`, 4567 → `4.5k`, 1234567 → `1.2m`.
function formatTokens(count: number) {
  const units: [number, string][] = [
    [1e9, 'b'],
    [1e6, 'm'],
    [1e3, 'k'],
  ]
  for (const [size, suffix] of units) {
    if (count >= size) return `${(Math.floor((count / size) * 10) / 10).toFixed(1)}${suffix}`
  }
  return String(count)
}

// Write a duration in the classic statusline format: `3d5h` with days, `2h10m` with hours, otherwise `45m`.
// Input: milliseconds; returns: text.
function formatSpan(ms: number) {
  const minutes = Math.floor(ms / 60_000)
  const [days, hours, mins] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60]
  if (days > 0) return `${days}d${hours}h`
  if (hours > 0) return `${hours}h${mins}m`
  return `${mins}m`
}

// Write the elapsed session time in the classic statusline format: `26h5m` with hours (no rollover into days), otherwise `45m`.
// Input: milliseconds; returns: text.
function formatElapsed(ms: number) {
  const minutes = Math.floor(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours}h${minutes % 60}m` : `${minutes % 60}m`
}

// Thresholds: two cut points, warn and crit (percentages).
type Thresholds = { warn: number; crit: number }
// Default cut points for usage (higher is worse) and cache hit rate (lower is worse).
const USAGE_THRESHOLDS: Thresholds = { warn: 60, crit: 80 }
const HIT_RATE_THRESHOLDS: Thresholds = { warn: 80, crit: 60 }

// Read elements.<name>.thresholds; missing cut points use the default, and non-numeric ones use the default and log one line.
// Input: $, the configured elements, element name, default cut points; returns: the cut points.
function readThresholds($: EngineInterface, elements: Record<string, unknown>, name: string, fallback: Thresholds) {
  const options = elements[name]
  const raw =
    typeof options === 'object' && options !== null ? (options as { thresholds?: unknown }).thresholds : undefined
  if (raw === undefined) return fallback
  if (typeof raw !== 'object' || raw === null) {
    logOnce($, `elements.${name}.thresholds is not an object, using the default`)
    return fallback
  }
  const out = { ...fallback }
  for (const key of ['warn', 'crit'] as const) {
    const value = (raw as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (typeof value === 'number') out[key] = value
    else logOnce($, `elements.${name}.thresholds.${key} is not a number, using the default ${fallback[key]}`)
  }
  return out
}

// Placeholders for a rate limit window: {percent} (colored by threshold) and {reset} (reset countdown, label color).
// Same rule as the classic statusline: {reset} is null when there is no reset time (that part of the template is not drawn), and `now` once the reset time has passed.
// Input: the window's data (undefined if none), current time (ms), thresholds; returns: placeholder values, or null when there is no data (element hidden).
function rateLimitValues(limit: SessionRateLimit | undefined, now: number, thresholds: Thresholds): Values | null {
  if (limit === undefined) return null
  const left = limit.resetsAt === undefined ? undefined : Date.parse(limit.resetsAt) - now
  const reset = left === undefined ? null : labelValue(left <= 0 ? 'now' : formatSpan(left))
  return { percent: thresholdValue(limit.percentUsed, thresholds, true), reset }
}

// Placeholder value for a percentage (without `%`, which lives in the template), colored by threshold. The direction is set by the element and not configurable:
// when higher is worse, ≥ crit is crit and ≥ warn is warn; when lower is worse, ≤ crit is crit and ≤ warn is warn; otherwise ok.
// Input: percentage 0–100, thresholds, whether higher is worse; returns: the value (e.g. `42`), with color ok/warn/crit.
function thresholdValue(percent: number, { warn, crit }: Thresholds, isHigherWorse: boolean): Value {
  const text = percent.toFixed(0)
  // Whether this percentage has reached a cut point. Input: cut point; returns: whether it has.
  const reached = (cut: number) => (isHigherWorse ? percent >= cut : percent <= cut)
  if (reached(crit)) return { text, color: 'crit' }
  if (reached(warn)) return { text, color: 'warn' }
  return { text, color: 'ok' }
}

// Placeholder {percent} for the cache hit rate, colored by a lower-is-worse threshold. Formula: cache_read / (input + cache_creation + cache_read).
// Input: last turn's usage (null if none), thresholds; returns: placeholder values, or null when the denominator is 0 or there is no last turn yet (element hidden).
function hitRateValues(turn: ModelUsage | null, thresholds: Thresholds): Values | null {
  if (turn === null) return null
  const total = turn.input_tokens + turn.cache_creation_input_tokens + turn.cache_read_input_tokens
  if (total === 0) return null
  return { percent: thresholdValue((turn.cache_read_input_tokens / total) * 100, thresholds, false) }
}

// Placeholder {tokens} for one kind of token count from the last turn; returns null before any turn has finished (element hidden).
// Input: token count (undefined if none); returns: placeholder values or null.
function turnTokensValues(count: number | undefined): Values | null {
  return count === undefined ? null : { tokens: labelValue(formatTokens(count)) }
}

// Register usage hooks: session.measure (context, cost, rate limit changes) → redraw immediately.
// turn.complete is handled by the single hook in elements/index.ts, which calls recordTurnUsage (a module cannot register it twice).
// Input: the `on` received by trackElements in elements/index.ts; returns: nothing.
export function trackUsage(on: On) {
  // Fires when context, cost, or rate limit changes. Input: $, e (new numbers), next; returns: the result of next(e) (only requests a redraw).
  on('session.measure', ($, e, next) => {
    $.ui.invalidate('ui.render')
    return next(e)
  })
}

// When a turn ends, record the main conversation's token usage for that turn (writing to $.state triggers a redraw).
// A sub-agent's turn (with agentId) is ignored; when an interrupt or API error leaves no usage, the previous turn is kept.
// Input: $ and the e of turn.complete (with this turn's usage and agentId); returns: nothing (waits for the write to finish).
export async function recordTurnUsage($: EngineInterface, e: TurnCompleteInput) {
  const { usage } = e
  // Updater: input none (ignores the old value); returns this turn's usage.
  if (e.agentId === undefined && usage !== undefined) await update($, lastTurn, () => usage)
}

// Load the data these elements need and return a table of element name → implementation (merged into the full table by elements/index.ts).
// Input: $; returns: the usage-related elements; an element with no data returns null (hidden).
export async function loadUsageElements($: EngineInterface): Promise<ElementTable> {
  const usage = await $.session.usage()
  const { percent, tokens } = usage.context
  const { cost } = usage
  const now = await $.clock.now()
  // Find the rate limit window by kind (five_hour, seven_day).
  // Input: kind; returns: the window's data, or undefined if none. The inner find closure: input a window, returns whether its kind matches.
  const limitOf = (kind: string) => usage.rateLimits.find(limit => limit.kind === kind)
  const turn = await read($, lastTurn)
  const { elements } = await loadSettings($)
  // Thresholds for an element. Input: element name, default cut points; returns: cut points (readThresholds needs $, so it cannot live inside the element function).
  const thresholdsOf = (name: string, fallback: Thresholds) => readThresholds($, elements, name, fallback)
  const usageThresholds = {
    context: thresholdsOf('context_used_percentage', USAGE_THRESHOLDS),
    fiveHour: thresholdsOf('five_hour', USAGE_THRESHOLDS),
    sevenDay: thresholdsOf('seven_day', USAGE_THRESHOLDS),
  }
  const hitRateThresholds = thresholdsOf('cache_hit_rate', HIT_RATE_THRESHOLDS)

  return {
    // Context usage percentage. Input: none; returns: {percent} (threshold color), or null (hidden) when context has no reading yet.
    context_used_percentage: () =>
      percent === undefined ? null : { percent: thresholdValue(percent, usageThresholds.context, true) },
    // Context input token count. Input: none; returns: {tokens} (label color, e.g. `4.5k`), or null (hidden) when there is no reading yet.
    // Placed after context_used_percentage, this is the classic statusline layout.
    context_tokens: () => (tokens === undefined ? null : { tokens: labelValue(formatTokens(tokens)) }),
    // Session cost. Input: none; returns: {usd} (cost color, four decimals), or null (hidden) when the session has no cost record.
    cost: () => (cost === undefined ? null : { usd: { text: cost.usd.toFixed(4), color: 'cost' } }),
    // The rate limit 5-hour and 7-day windows. Input: none; returns: {percent}, {reset} (see rateLimitValues),
    // or null (hidden) when the window has no data (e.g. not a subscription account).
    five_hour: () => rateLimitValues(limitOf('five_hour'), now, usageThresholds.fiveHour),
    seven_day: () => rateLimitValues(limitOf('seven_day'), now, usageThresholds.sevenDay),
    // Elapsed session time. Input: none; returns: {duration} (label color, e.g. `1h5m`), always has a value.
    session_duration: () => ({ duration: labelValue(formatElapsed(now - usage.startedAt)) }),
    // Last turn's tokens: uncached input, input read from cache, output.
    // Input: none; returns: {tokens} (label color), or null (hidden) before any turn has finished.
    input_tokens: () => turnTokensValues(turn?.input_tokens),
    cache_read_tokens: () => turnTokensValues(turn?.cache_read_input_tokens),
    output_tokens: () => turnTokensValues(turn?.output_tokens),
    // Last turn's cache hit rate. Input: none; returns: {percent} (threshold color, lower is worse), or null (hidden) when there is no last turn or the denominator is 0.
    cache_hit_rate: () => hitRateValues(turn, hitRateThresholds),
  }
}
