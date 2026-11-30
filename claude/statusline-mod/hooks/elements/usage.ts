// 用量這組元素：context、花費、rate limit、session 時間、上一輪 token。
// 文字格式寫在 statusline.json 的 formats，顏色取自 colors.json，門檻與數字格式照經典狀態列（claude/statusline/src/statusline.rs）。
import { atom, read, update } from 'claude-code'
import type { EngineInterface, ModelUsage, On, SessionRateLimit, TurnCompleteInput } from 'claude-code'

import type { ElementTable, Value, Values } from '../core'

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

// rate limit 視窗的佔位：{percent}（依門檻變色）與 {reset}（重置倒數，label 色）。
// 規則同經典狀態列：沒有重置時間時 {reset} 是 null（模板裡那一段不畫），已經過了重置時間寫 `now`。
// 輸入：該視窗的資料（沒有就是 undefined）、現在時間（毫秒）；回傳：佔位值，沒資料回傳 null（元素隱藏）。
function rateLimitValues(limit: SessionRateLimit | undefined, now: number): Values | null {
  if (limit === undefined) return null
  const left = limit.resetsAt === undefined ? undefined : Date.parse(limit.resetsAt) - now
  const reset = left === undefined ? null : labelValue(left <= 0 ? 'now' : formatSpan(left))
  return { percent: thresholdValue(limit.percentUsed), reset }
}

// 百分比的佔位值（不含 `%`，`%` 寫在模板裡）並依門檻挑色，規則同經典狀態列的 usage_color：
// < 60 ok、60–80 warn、>= 80 crit。
// 輸入：0–100 的百分比；回傳：值（例如 `42`），color 是 ok/warn/crit，color 物件用同名 key 覆寫。
function thresholdValue(percent: number): Value {
  const text = percent.toFixed(0)
  if (percent >= 80) return { text, color: 'crit' }
  if (percent >= 60) return { text, color: 'warn' }
  return { text, color: 'ok' }
}

// 用 label 色的佔位值（token 數、時間等經典狀態列畫成灰色的數字）。
// 輸入：文字；回傳：值。
function labelValue(text: string): Value {
  return { text, color: 'label' }
}

// 快取命中率的佔位值並依反向門檻挑色（越高越好，同經典狀態列）：>= 80 ok、60–80 warn、< 60 crit。
// 公式：cache_read / (input + cache_creation + cache_read)。
// 輸入：上一輪 usage（沒有就是 null）；回傳：值（例如 `85`），分母是 0 或還沒有上一輪時 null（模板裡那一段不畫）。
function hitRateValue(turn: ModelUsage | null): Value | null {
  if (turn === null) return null
  const total = turn.input_tokens + turn.cache_creation_input_tokens + turn.cache_read_input_tokens
  if (total === 0) return null
  const percent = (turn.cache_read_input_tokens / total) * 100
  const text = percent.toFixed(0)
  if (percent >= 80) return { text, color: 'ok' }
  if (percent >= 60) return { text, color: 'warn' }
  return { text, color: 'crit' }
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

  return {
    // context 使用百分比。輸入：無；回傳：{percent}（門檻色），context 還沒有讀數時 null（隱藏）。
    context_used_percentage: () => (percent === undefined ? null : { percent: thresholdValue(percent) }),
    // context 的輸入 token 數。輸入：無；回傳：{tokens}（label 色，例如 `4.5k`），還沒有讀數時 null（隱藏）。
    // 接在 context_used_percentage 後面就是經典狀態列的寫法。
    context_tokens: () => (tokens === undefined ? null : { tokens: labelValue(formatTokens(tokens)) }),
    // session 花費。輸入：無；回傳：{usd}（cost 色，小數四位），session 沒有花費紀錄時 null（隱藏）。
    cost: () => (cost === undefined ? null : { usd: { text: cost.usd.toFixed(4), color: 'cost' } }),
    // rate limit 的 5 小時與 7 天視窗。輸入：無；回傳：{percent}、{reset}（見 rateLimitValues），
    // 沒有該視窗的資料（例如不是訂閱帳號）時 null（隱藏）。
    five_hour: () => rateLimitValues(limitOf('five_hour'), now),
    seven_day: () => rateLimitValues(limitOf('seven_day'), now),
    // session 經過的時間。輸入：無；回傳：{duration}（label 色，例如 `1h5m`），一律有值。
    session_duration: () => ({ duration: labelValue(formatElapsed(now - usage.startedAt)) }),
    // 上一輪的 token：未快取的輸入、從快取讀的輸入、輸出。
    // 輸入：無；回傳：{tokens}（label 色），還沒有任何一輪結束時 null（隱藏）。
    input_tokens: () => turnTokensValues(turn?.input_tokens),
    // cache_read_tokens 另有 {hit_rate}（快取命中率，見 hitRateValue）。
    cache_read_tokens: () => {
      const values = turnTokensValues(turn?.cache_read_input_tokens)
      return values === null ? null : { ...values, hit_rate: hitRateValue(turn) }
    },
    output_tokens: () => turnTokensValues(turn?.output_tokens),
  }
}
