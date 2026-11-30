// 快取倒數這組元素：cache_countdown（主對話的 prompt cache 還剩多久到期）。
// 從主對話最後一次送出模型請求（turn.step）的時間起算，子 agent 的請求不算；
// 快取壽命依帳號種類（有 rate limit 資料就是訂閱）取 statusline.json 的 cache_ttl_minutes。
// 文字格式寫在 statusline.json 的 formats，顏色取自 colors.json，規則同經典狀態列（claude/statusline/）。
import { atom, read, update } from 'claude-code'
import type { EngineInterface, TurnCompleteInput, TurnStepInput } from 'claude-code'

import type { ElementTable, Value } from '../core'
import { baseName, readGitInfo } from './git'

// 主對話最後一次送出模型請求的時間（$.clock.now() 的毫秒）；存在 $.state，寫入後讀它的畫面會自動重繪。
const lastRequestAt = atom({ plugin: 'statusline-mod', key: 'lastRequestAt' } as const, null)

const MINUTE = 60_000
// 閒置時多久重繪一次倒數並檢查要不要通知（毫秒），同經典狀態列的 refreshInterval。
const TICK_MS = 10_000

// 10 秒計時器是否已啟動（見 startCacheTimer）；hot reload 後模組變數重來，下次呼叫就重新啟動。
let isTimerStarted = false
// 主對話這一輪是否還在跑（送出請求後、turn.complete 前）；在跑時每一步都會刷新快取，不必通知。
let isTurnRunning = false
// 已經通知過的那次請求時間；同一次請求只通知一次，下一次請求的時間不同就自然重來。
let notifiedFor: number | null = null
// 設定檔沒寫（或寫錯）時用的預設值，同 statusline.json 裡寫好的值。
const DEFAULT_TTL_MINUTES = { subscription: 60, api_key: 5 }
const DEFAULT_WARN_MINUTES = 5

// 從設定檔取一個正數；不是正數時用預設值。
// 輸入：設定檔裡的值、預設值；回傳：分鐘數。
function minutesOr(value: unknown, fallback: number) {
  return typeof value === 'number' && value > 0 ? value : fallback
}

// 讀設定檔的快取壽命與提醒門檻（直接讀檔，不經 core 的 readConfig，以免 core ↔ elements 互相 import）。
// 輸入：$；回傳：{ subscription, apiKey, warn }（分鐘），讀不到或沒寫時是預設值。
export async function readCacheSettings($: EngineInterface) {
  let file: Record<string, unknown> = {}
  try {
    const raw: unknown = JSON.parse(await $.fs.read(`${$.plugin.root}/statusline.json`))
    if (typeof raw === 'object' && raw !== null) file = raw as Record<string, unknown>
  } catch {
    // 設定檔壞掉時 core 會寫 log，這裡只用預設值。
  }
  const ttl = typeof file.cache_ttl_minutes === 'object' && file.cache_ttl_minutes !== null
    ? (file.cache_ttl_minutes as Record<string, unknown>)
    : {}
  return {
    subscription: minutesOr(ttl.subscription, DEFAULT_TTL_MINUTES.subscription),
    apiKey: minutesOr(ttl.api_key, DEFAULT_TTL_MINUTES.api_key),
    warn: minutesOr(file.cache_warn_minutes, DEFAULT_WARN_MINUTES),
  }
}

// 剩餘時間的文字：10 分鐘以上同 rate limit 倒數（`45m`、`1h0m`），10 分鐘以內寫到秒（`4m30s`）。
// 輸入：剩餘毫秒（> 0）；回傳：文字。
export function formatLeft(ms: number) {
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  if (minutes < 10) return `${minutes}m${seconds % 60}s`
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours}h${minutes % 60}m` : `${minutes}m`
}

// 算出快取還剩多久。
// 輸入：$；回傳：{ at（請求時間）、left（毫秒，可能 ≤ 0）、ttl、warn（毫秒）}，主對話還沒送出過請求時 null。
export async function cacheLeft($: EngineInterface) {
  const at = await read($, lastRequestAt)
  if (at === null) return null
  const settings = await readCacheSettings($)
  const isSubscription = (await $.session.usage()).rateLimits.length > 0
  const ttl = (isSubscription ? settings.subscription : settings.apiKey) * MINUTE
  return { at, left: at + ttl - (await $.clock.now()), ttl, warn: settings.warn * MINUTE }
}

// 主對話送出模型請求時記下時間（寫進 $.state 就會重繪）；子 agent 的請求（有 agentId）不算。
// 由 elements/index.ts 唯一的 turn.step hook 呼叫。
// 輸入：$ 與 turn.step 的 e；回傳：無（等寫入完成）。
export async function recordRequest($: EngineInterface, e: TurnStepInput) {
  if (e.agentId !== undefined) return
  isTurnRunning = true
  const now = await $.clock.now()
  // 更新函式：輸入無（不看舊值）；回傳這次請求的時間。
  await update($, lastRequestAt, () => now)
}

// 主對話這一輪結束時記下「不在跑了」；子 agent 的那一輪不算。由 elements/index.ts 唯一的 turn.complete hook 呼叫。
// 輸入：turn.complete 的 e；回傳：無。
export function recordTurnEnd(e: TurnCompleteInput) {
  if (e.agentId === undefined) isTurnRunning = false
}

// 每 10 秒：重繪倒數（閒置時畫面不會自己更新），剩餘時間進入提醒門檻時發一則系統通知。
// 不通知的情況：還沒送出過請求、這一輪還在跑、快取壽命不比門檻長（例如 API key 的 5 分鐘，一開始就在門檻內）、
// 已經過期、這次請求已經通知過。
// 輸入：$；回傳：無。
async function tickCache($: EngineInterface) {
  const state = await cacheLeft($)
  if (state === null) return
  $.ui.invalidate('ui.render')
  const isDue = state.left > 0 && state.left <= state.warn && state.ttl > state.warn
  if (!isDue || isTurnRunning || notifiedFor === state.at) return
  notifiedFor = state.at
  const git = await readGitInfo($)
  await $.ui.notify(`快取剩 ${state.warn / MINUTE} 分鐘到期：${baseName(git?.repoRoot ?? (await $.session.cwd()))}`)
}

// 開始每 10 秒呼叫 tickCache，只啟動一次。由 elements/index.ts 的 startElements（session.start）呼叫，
// 第一次重繪（loadCacheElements）時也會呼叫，所以 mod 在 session 進行中才載入也會啟動。
// 輸入：$；回傳：無。
export function startCacheTimer($: EngineInterface) {
  if (isTimerStarted) return
  isTimerStarted = true
  // 每 10 秒觸發一次。輸入：無；回傳：tickCache 的 Promise。
  $.clock.every(TICK_MS, () => tickCache($))
}

// 取得這組元素要的資料，回傳元素名稱 → 實作的表（由 elements/index.ts 併進總表）。
// 輸入：$；回傳：cache_countdown 的佔位 {left}：剩餘比門檻多是 ok 色、門檻內 warn 色、
// 過期寫 `expired`（crit 色）；主對話還沒送出過請求時 null（隱藏）。
export async function loadCacheElements($: EngineInterface): Promise<ElementTable> {
  startCacheTimer($)
  const state = await cacheLeft($)
  // 依剩餘時間挑值與顏色。輸入：無；回傳：{left} 的值。
  const leftValue = (): Value | null => {
    if (state === null) return null
    if (state.left <= 0) return { text: 'expired', color: 'crit' }
    return { text: formatLeft(state.left), color: state.left <= state.warn ? 'warn' : 'ok' }
  }
  const left = leftValue()
  return {
    // 快取倒數。輸入：無；回傳：{left}，還沒有請求時 null（隱藏）。
    cache_countdown: () => (left === null ? null : { left }),
  }
}
