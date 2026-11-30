// 用量這組元素：context、花費、rate limit、session 時間、上一輪 token。
// 文字模板固定在 core.tsx 的 TEMPLATES，顏色取自設定的 colors，門檻與數字格式照經典狀態列（claude/statusline/src/statusline.rs）。
import { atom, read, update } from 'claude-code'
import type { EngineInterface, ModelUsage, On, SessionRateLimit, TurnCompleteInput } from 'claude-code'

import type { ElementTable, Value, Values } from '../core'
import { loadSettings, logOnce } from '../config'

// 上一輪（主對話）結束時的 token 用量；存在 $.state，寫入後讀它的畫面會自動重繪。
const lastTurn = atom({ plugin: 'statusline-mod', key: 'lastTurn' } as const, null)

// 把 token 數縮寫成經典狀態列的 format_tokens 格式：小數一位、無條件捨去。
// 輸入：token 數；回傳：例如 999 → `999`、4567 → `4.5k`、1234567 → `1.2m`。
function formatTokens(count: number) {
  const units: [number, string][] = [[1e9, 'b'], [1e6, 'm'], [1e3, 'k']]
  for (const [size, suffix] of units) {
    if (count >= size) return `${(Math.floor((count / size) * 10) / 10).toFixed(1)}${suffix}`
  }
  return String(count)
}

// 把一段時間寫成經典狀態列的格式：有天寫 `3d5h`、有小時寫 `2h10m`，否則 `45m`。
// 輸入：毫秒；回傳：文字。
function formatSpan(ms: number) {
  const minutes = Math.floor(ms / 60_000)
  const [days, hours, mins] = [Math.floor(minutes / 1440), Math.floor((minutes % 1440) / 60), minutes % 60]
  if (days > 0) return `${days}d${hours}h`
  if (hours > 0) return `${hours}h${mins}m`
  return `${mins}m`
}

// 把 session 經過的時間寫成經典狀態列的格式：有小時寫 `26h5m`（不進位成天），否則 `45m`。
// 輸入：毫秒；回傳：文字。
function formatElapsed(ms: number) {
  const minutes = Math.floor(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours}h${minutes % 60}m` : `${minutes % 60}m`
}

// 門檻：warn、crit 兩個切點（百分比）。
type Thresholds = { warn: number; crit: number }
// 用量類（越高越糟）與快取命中率（越低越糟）的預設切點。
const USAGE_THRESHOLDS: Thresholds = { warn: 60, crit: 80 }
const HIT_RATE_THRESHOLDS: Thresholds = { warn: 80, crit: 60 }

// 讀 elements.<名稱>.thresholds；沒寫的切點用預設，寫了但不是數字的切點用預設並寫一行 log。
// 輸入：$、設定的 elements、元素名稱、預設切點；回傳：切點。
function readThresholds($: EngineInterface, elements: Record<string, unknown>, name: string, fallback: Thresholds) {
  const options = elements[name]
  const raw = typeof options === 'object' && options !== null ? (options as { thresholds?: unknown }).thresholds : undefined
  if (raw === undefined) return fallback
  if (typeof raw !== 'object' || raw === null) {
    logOnce($, `elements.${name}.thresholds 不是物件，改用預設值`)
    return fallback
  }
  const out = { ...fallback }
  for (const key of ['warn', 'crit'] as const) {
    const value = (raw as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (typeof value === 'number') out[key] = value
    else logOnce($, `elements.${name}.thresholds.${key} 不是數字，改用預設值 ${fallback[key]}`)
  }
  return out
}

// rate limit 視窗的佔位：{percent}（依門檻變色）與 {reset}（重置倒數，label 色）。
// 規則同經典狀態列：沒有重置時間時 {reset} 是 null（模板裡那一段不畫），已經過了重置時間寫 `now`。
// 輸入：該視窗的資料（沒有就是 undefined）、現在時間（毫秒）、門檻；回傳：佔位值，沒資料回傳 null（元素隱藏）。
function rateLimitValues(limit: SessionRateLimit | undefined, now: number, thresholds: Thresholds): Values | null {
  if (limit === undefined) return null
  const left = limit.resetsAt === undefined ? undefined : Date.parse(limit.resetsAt) - now
  const reset = left === undefined ? null : labelValue(left <= 0 ? 'now' : formatSpan(left))
  return { percent: thresholdValue(limit.percentUsed, thresholds, true), reset }
}

// 百分比的佔位值（不含 `%`，`%` 寫在模板裡）並依門檻挑色。方向由元素決定、不可設定：
// 越高越糟時 ≥ crit 為 crit、≥ warn 為 warn；越低越糟時 ≤ crit 為 crit、≤ warn 為 warn；其餘 ok。
// 輸入：0–100 的百分比、門檻、是否越高越糟；回傳：值（例如 `42`），color 是 ok/warn/crit，color 物件用同名 key 覆寫。
function thresholdValue(percent: number, { warn, crit }: Thresholds, isHigherWorse: boolean): Value {
  const text = percent.toFixed(0)
  // 這個百分比是否已到某個切點。輸入：切點；回傳：是否到了。
  const reached = (cut: number) => (isHigherWorse ? percent >= cut : percent <= cut)
  if (reached(crit)) return { text, color: 'crit' }
  if (reached(warn)) return { text, color: 'warn' }
  return { text, color: 'ok' }
}

// 用 label 色的佔位值（token 數、時間等經典狀態列畫成灰色的數字）。
// 輸入：文字；回傳：值。
function labelValue(text: string): Value {
  return { text, color: 'label' }
}

// 快取命中率的佔位 {percent}，依越低越糟的門檻挑色。公式：cache_read / (input + cache_creation + cache_read)。
// 輸入：上一輪 usage（沒有就是 null）、門檻；回傳：佔位值，分母是 0 或還沒有上一輪時 null（元素隱藏）。
function hitRateValues(turn: ModelUsage | null, thresholds: Thresholds): Values | null {
  if (turn === null) return null
  const total = turn.input_tokens + turn.cache_creation_input_tokens + turn.cache_read_input_tokens
  if (total === 0) return null
  return { percent: thresholdValue((turn.cache_read_input_tokens / total) * 100, thresholds, false) }
}

// 上一輪某一種 token 數的佔位 {tokens}；還沒有任何一輪結束時回傳 null（元素隱藏）。
// 輸入：token 數（沒有就是 undefined）；回傳：佔位值或 null。
function turnTokensValues(count: number | undefined): Values | null {
  return count === undefined ? null : { tokens: labelValue(formatTokens(count)) }
}

// 註冊用量相關的 hook：session.measure（context、花費、rate limit 變動）→ 立即重繪。
// turn.complete 由 elements/index.ts 唯一的那個 hook 呼叫 recordTurnUsage（同一個 module 不能對它註冊兩次）。
// 輸入：elements/index.ts 的 trackElements 收到的 on；回傳：無。
export function trackUsage(on: On) {
  // context、花費、rate limit 有變動時觸發。輸入：$、e（新的數字）、next；回傳：next(e) 的結果（只要求重繪）。
  on('session.measure', ($, e, next) => {
    $.ui.invalidate('ui.render')
    return next(e)
  })
}

// 一輪對話結束時記下主對話這一輪的 token 用量（寫進 $.state 就會重繪）。
// 子 agent 的那一輪（有 agentId）不算；被中斷或 API 錯誤沒有 usage 時保留上一輪。
// 輸入：$ 與 turn.complete 的 e（含這一輪的 usage 與 agentId）；回傳：無（等寫入完成）。
export async function recordTurnUsage($: EngineInterface, e: TurnCompleteInput) {
  const { usage } = e
  // 更新函式：輸入無（不看舊值）；回傳這一輪的 usage。
  if (e.agentId === undefined && usage !== undefined) await update($, lastTurn, () => usage)
}

// 取得這組元素要的資料，回傳元素名稱 → 實作的表（由 elements/index.ts 併進總表）。
// 輸入：$；回傳：用量相關的各元素，沒資料的元素回傳 null（隱藏）。
export async function loadUsageElements($: EngineInterface): Promise<ElementTable> {
  const usage = await $.session.usage()
  const { percent, tokens } = usage.context
  const { cost } = usage
  const now = await $.clock.now()
  // 依 kind（five_hour、seven_day）找出那個 rate limit 視窗。
  // 輸入：kind；回傳：該視窗的資料，沒有就是 undefined。內層 find 的閉包：輸入一個視窗，回傳 kind 是否相符。
  const limitOf = (kind: string) => usage.rateLimits.find(limit => limit.kind === kind)
  const turn = await read($, lastTurn)
  const { elements } = await loadSettings($)
  // 某元素的門檻。輸入：元素名稱、預設切點；回傳：切點（readThresholds 要 $，所以不能放進元素函式裡）。
  const thresholdsOf = (name: string, fallback: Thresholds) => readThresholds($, elements, name, fallback)
  const usageThresholds = {
    context: thresholdsOf('context_used_percentage', USAGE_THRESHOLDS),
    fiveHour: thresholdsOf('five_hour', USAGE_THRESHOLDS),
    sevenDay: thresholdsOf('seven_day', USAGE_THRESHOLDS),
  }
  const hitRateThresholds = thresholdsOf('cache_hit_rate', HIT_RATE_THRESHOLDS)

  return {
    // context 使用百分比。輸入：無；回傳：{percent}（門檻色），context 還沒有讀數時 null（隱藏）。
    context_used_percentage: () => (percent === undefined ? null : { percent: thresholdValue(percent, usageThresholds.context, true) }),
    // context 的輸入 token 數。輸入：無；回傳：{tokens}（label 色，例如 `4.5k`），還沒有讀數時 null（隱藏）。
    // 接在 context_used_percentage 後面就是經典狀態列的寫法。
    context_tokens: () => (tokens === undefined ? null : { tokens: labelValue(formatTokens(tokens)) }),
    // session 花費。輸入：無；回傳：{usd}（cost 色，小數四位），session 沒有花費紀錄時 null（隱藏）。
    cost: () => (cost === undefined ? null : { usd: { text: cost.usd.toFixed(4), color: 'cost' } }),
    // rate limit 的 5 小時與 7 天視窗。輸入：無；回傳：{percent}、{reset}（見 rateLimitValues），
    // 沒有該視窗的資料（例如不是訂閱帳號）時 null（隱藏）。
    five_hour: () => rateLimitValues(limitOf('five_hour'), now, usageThresholds.fiveHour),
    seven_day: () => rateLimitValues(limitOf('seven_day'), now, usageThresholds.sevenDay),
    // session 經過的時間。輸入：無；回傳：{duration}（label 色，例如 `1h5m`），一律有值。
    session_duration: () => ({ duration: labelValue(formatElapsed(now - usage.startedAt)) }),
    // 上一輪的 token：未快取的輸入、從快取讀的輸入、輸出。
    // 輸入：無；回傳：{tokens}（label 色），還沒有任何一輪結束時 null（隱藏）。
    input_tokens: () => turnTokensValues(turn?.input_tokens),
    cache_read_tokens: () => turnTokensValues(turn?.cache_read_input_tokens),
    output_tokens: () => turnTokensValues(turn?.output_tokens),
    // 上一輪的快取命中率。輸入：無；回傳：{percent}（門檻色，越低越糟），還沒有上一輪或分母是 0 時 null（隱藏）。
    cache_hit_rate: () => hitRateValues(turn, hitRateThresholds),
  }
}
