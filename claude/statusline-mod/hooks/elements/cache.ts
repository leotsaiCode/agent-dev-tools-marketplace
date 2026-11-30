// The cache countdown element group: cache_countdown (how long until the main conversation's prompt cache expires).
// Counted from the time of the main conversation's last model request (turn.step); sub-agent requests do not count.
// The cache lifetime uses the configured cache_ttl_minutes by account type (rate limit data present means a subscription).
// Text templates are fixed in TEMPLATES in core.tsx, colors come from the configured colors, and the rules match the classic statusline (claude/statusline/).
import { atom, read, update } from 'claude-code'
import type { EngineInterface, TurnCompleteInput, TurnStepInput } from 'claude-code'

import type { ElementTable, Value } from '../core'
import { loadSettings } from '../config'
import { baseName, readGitInfo } from './git'

// Time of the main conversation's last model request (milliseconds from $.clock.now()); stored in $.state, so any view that reads it redraws automatically after a write.
const lastRequestAt = atom({ plugin: 'statusline-mod', key: 'lastRequestAt' } as const, null)

const MINUTE = 60_000
// How often to redraw the countdown and check whether to notify while idle (milliseconds); same as the classic statusline's refreshInterval.
const TICK_MS = 10_000

// Whether the 10-second timer has started (see startCacheTimer); after hot reload module variables start over, so the next call starts it again.
let isTimerStarted = false
// Whether the main conversation's current turn is still running (after a request is sent, before turn.complete); while running, every step refreshes the cache, so no notification is needed.
let isTurnRunning = false
// Time of the request already notified about; one request notifies only once, and the next request has a different time, so it naturally starts over.
let notifiedFor: number | null = null
// Read the configured cache lifetime and warning threshold (default settings merged with the shared settings file; non-positive values already fall back to defaults in config.ts).
// Input: $; returns: { subscription, apiKey, warn } (minutes).
export async function readCacheSettings($: EngineInterface) {
  const settings = await loadSettings($)
  const ttl = settings.cache_ttl_minutes
  return { subscription: ttl.subscription, apiKey: ttl.api_key, warn: settings.cache_warn_minutes }
}

// Text for the remaining time: 10 minutes or more matches the rate limit countdown (`45m`, `1h0m`); under 10 minutes it goes down to seconds (`4m30s`).
// Input: remaining milliseconds (> 0); returns: text.
export function formatLeft(ms: number) {
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  if (minutes < 10) return `${minutes}m${seconds % 60}s`
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours}h${minutes % 60}m` : `${minutes}m`
}

// Work out how much cache time is left.
// Input: $; returns: { at (request time), left (milliseconds, may be <= 0), ttl, warn (milliseconds) }, or null if the main conversation has not sent a request yet.
export async function cacheLeft($: EngineInterface) {
  const at = await read($, lastRequestAt)
  if (at === null) return null
  const settings = await readCacheSettings($)
  const isSubscription = (await $.session.usage()).rateLimits.length > 0
  const ttl = (isSubscription ? settings.subscription : settings.apiKey) * MINUTE
  return { at, left: at + ttl - (await $.clock.now()), ttl, warn: settings.warn * MINUTE }
}

// Record the time when the main conversation sends a model request (writing to $.state triggers a redraw); sub-agent requests (with an agentId) do not count.
// Called by the single turn.step hook in elements/index.ts.
// Input: $ and the turn.step e; returns: nothing (waits for the write to finish).
export async function recordRequest($: EngineInterface, e: TurnStepInput) {
  if (e.agentId !== undefined) return
  isTurnRunning = true
  const now = await $.clock.now()
  // Updater function: input: none (ignores the old value); returns the time of this request.
  await update($, lastRequestAt, () => now)
}

// Record "not running" when the main conversation's turn ends; a sub-agent's turn does not count. Called by the single turn.complete hook in elements/index.ts.
// Input: the turn.complete e; returns: nothing.
export function recordTurnEnd(e: TurnCompleteInput) {
  if (e.agentId === undefined) isTurnRunning = false
}

// Every 10 seconds: redraw the countdown (the view does not update by itself while idle), and send a system notification when the remaining time enters the warning threshold.
// No notification when: no request has been sent yet, the turn is still running, the cache lifetime is not longer than the threshold (e.g. an API key's 5 minutes is inside the threshold from the start),
// it has already expired, or this request has already been notified.
// Input: $; returns: nothing.
async function tickCache($: EngineInterface) {
  const state = await cacheLeft($)
  if (state === null) return
  $.ui.invalidate('ui.render')
  const isDue = state.left > 0 && state.left <= state.warn && state.ttl > state.warn
  if (!isDue || isTurnRunning || notifiedFor === state.at) return
  notifiedFor = state.at
  const git = await readGitInfo($)
  await $.ui.notify(
    `Cache expires in ${state.warn / MINUTE} minutes: ${baseName(git?.repoRoot ?? (await $.session.cwd()))}`,
  )
}

// Start calling tickCache every 10 seconds, only once. Called by startElements (session.start) in elements/index.ts,
// and also on the first redraw (loadCacheElements), so it starts even if the mod is loaded mid-session.
// Input: $; returns: nothing.
export function startCacheTimer($: EngineInterface) {
  if (isTimerStarted) return
  isTimerStarted = true
  // Fires every 10 seconds. Input: none; returns: the Promise from tickCache.
  $.clock.every(TICK_MS, () => tickCache($))
}

// Get the data this element group needs and return a table of element name -> implementation (merged into the full table by elements/index.ts).
// Input: $; returns: the cache_countdown placeholder {left}: ok color when the remaining time is above the threshold, warn color within the threshold,
// `expired` (crit color) once expired; null (hidden) when the main conversation has not sent a request yet.
export async function loadCacheElements($: EngineInterface): Promise<ElementTable> {
  startCacheTimer($)
  const state = await cacheLeft($)
  // Pick the value and color by remaining time. Input: none; returns: the value of {left}.
  const leftValue = (): Value | null => {
    if (state === null) return null
    if (state.left <= 0) return { text: 'expired', color: 'crit' }
    return { text: formatLeft(state.left), color: state.left <= state.warn ? 'warn' : 'ok' }
  }
  const left = leftValue()
  return {
    // Cache countdown. Input: none; returns: {left}, or null (hidden) when there is no request yet.
    cache_countdown: () => (left === null ? null : { left }),
  }
}
