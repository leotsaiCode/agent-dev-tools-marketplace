// 設定的唯一入口：讀使用者共用設定檔（~/.claude/agent-dev-tools.json）的 `statusline-mod` 那一段，
// 深層合併在 plugin 內附的預設設定（defaults.ts）上（物件逐鍵合併，陣列與純量整個取代）。每次重繪都重讀。
// 壞掉或型別錯時只退回預設、寫一行 log，不會丟錯。
import type { EngineInterface } from 'claude-code'

import { DEFAULTS } from './defaults'

// 合併後的設定。型別錯的欄位（見 dropWrongFields）已退回預設；更深的值（色碼內容、thresholds、排裡的項目、
// 元素的 action／url／folder）仍可能是任何值，由用的地方檢查。
export type Settings = {
  rows: Record<string, unknown[][]>
  colors: Record<string, unknown>
  elements: Record<string, unknown>
  cache_ttl_minutes: { subscription: number; api_key: number }
  cache_warn_minutes: number
}

// 共用設定檔裡屬於本 plugin 的鍵。
const PLUGIN_KEY = 'statusline-mod'

// 已經寫過的 log 訊息；同樣的訊息只寫一次，避免每次重繪都洗版（hot reload 後重新開始）。
const logged = new Set<string>()

// 寫一行 log 到 transcript；同樣的訊息只寫第一次。
// 輸入：$ 與訊息；回傳：無。
export function logOnce($: EngineInterface, message: string) {
  if (logged.has(message)) return
  logged.add(message)
  $.ui.log(`statusline: ${message}`)
}

// 是不是一般物件（不含 null 與陣列）。輸入：值；回傳：是否為物件。
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 深層合併：兩邊都是物件時逐鍵合併，否則 over 整個取代 base（over 沒寫時保留 base）。
// 輸入：預設值、使用者的值；回傳：合併後的新值（不改動輸入）。
function deepMerge(base: unknown, over: unknown): unknown {
  if (over === undefined) return base
  if (!isObject(base) || !isObject(over)) return over
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(over)) out[key] = deepMerge(base[key], value)
  return out
}

// 檢查使用者那一段的欄位型別，型別錯的欄位刪掉（之後合併時就用預設）並寫一行 log。
// 頂層欄位要和預設同型別（物件或數字）；rows 底下每個介面要是「陣列的陣列」；快取分鐘數要是正數；
// elements.<名稱> 要是物件，其 color 要是字串、statusColors 要是值皆為字串的物件。
// 輸入：$、共用設定檔路徑、預設設定、使用者那一段（物件）；回傳：刪掉錯誤欄位後的新物件。
function dropWrongFields($: EngineInterface, path: string, defaults: Settings, section: Record<string, unknown>) {
  // 寫一行欄位型別錯的 log。輸入：欄位路徑；回傳：無。
  const wrong = (field: string) => logOnce($, `共用設定檔 ${path} 的 ${PLUGIN_KEY}.${field} 型別或值錯誤，改用預設值`)
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(section)) {
    const fallback = (defaults as Record<string, unknown>)[key]
    const isSameType = isObject(fallback) ? isObject(value) : fallback === undefined || typeof value === typeof fallback
    if (isSameType) out[key] = value
    else wrong(key)
  }
  // 只留下 isValid 通過的鍵，其他的寫 log。輸入：物件、它的欄位路徑、檢查函式；回傳：新物件。
  const keepValid = (value: Record<string, unknown>, at: string, isValid: (item: unknown, key: string) => boolean) => {
    const kept: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      if (isValid(item, key)) kept[key] = item
      else wrong(`${at}.${key}`)
    }
    return kept
  }
  // 分鐘數要是正數。輸入：值；回傳：是否為正數。
  const isMinutes = (value: unknown) => typeof value === 'number' && value > 0
  // every 的閉包：輸入一排；回傳它是不是陣列。
  if (isObject(out.rows)) out.rows = keepValid(out.rows, 'rows', value => Array.isArray(value) && value.every(row => Array.isArray(row)))
  if (isObject(out.cache_ttl_minutes)) out.cache_ttl_minutes = keepValid(out.cache_ttl_minutes, 'cache_ttl_minutes', isMinutes)
  if ('cache_warn_minutes' in out && !isMinutes(out.cache_warn_minutes)) {
    delete out.cache_warn_minutes
    wrong('cache_warn_minutes')
  }
  if (isObject(out.elements)) {
    const elements = keepValid(out.elements, 'elements', isObject)
    for (const [name, element] of Object.entries(elements)) {
      const at = `elements.${name}`
      // 元素的 color 與 statusColors 的值只認字串；其他值（例如舊的 color 物件）丟掉，留預設顏色。
      const isString = (item: unknown) => typeof item === 'string'
      const kept = keepValid(element as Record<string, unknown>, at, (item, key) =>
        key === 'color' ? isString(item) : key === 'statusColors' ? isObject(item) : true,
      )
      if (isObject(kept.statusColors)) kept.statusColors = keepValid(kept.statusColors, `${at}.statusColors`, isString)
      elements[name] = kept
    }
    out.elements = elements
  }
  return out
}

// 讀共用設定檔裡本 plugin 那一段。
// 輸入：$、預設設定（檢查欄位型別用）；回傳：那一段（已刪掉型別錯的欄位）；
// 檔案不存在、壞掉或那一段不是物件時回傳 {}（後兩者寫一行指出路徑的 log）。
async function readUserSection($: EngineInterface, defaults: Settings) {
  const home = await $.env.get('HOME')
  if (home === undefined) return {}
  const path = `${home}/.claude/agent-dev-tools.json`
  if (!(await $.fs.exists(path))) return {}
  let raw: unknown
  try {
    raw = JSON.parse(await $.fs.read(path))
  } catch (error) {
    logOnce($, `共用設定檔 ${path} 不是合法的 JSON，改用預設設定：${String(error)}`)
    return {}
  }
  if (!isObject(raw)) {
    logOnce($, `共用設定檔 ${path} 不是物件，改用預設設定`)
    return {}
  }
  const section = raw[PLUGIN_KEY]
  if (section === undefined) return {}
  if (!isObject(section)) {
    logOnce($, `共用設定檔 ${path} 的 "${PLUGIN_KEY}" 不是物件，改用預設設定`)
    return {}
  }
  return dropWrongFields($, path, defaults, section)
}

// 讀出這次重繪要用的設定：預設設定合併上使用者那一段。
// 輸入：$；回傳：合併後的設定。
export async function loadSettings($: EngineInterface): Promise<Settings> {
  return deepMerge(DEFAULTS, await readUserSection($, DEFAULTS)) as Settings
}
