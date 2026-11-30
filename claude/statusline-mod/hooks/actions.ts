// 元素的動作：決定一個元素要不要在文字後面畫按鈕、按下去要 `open` 什麼（按下時的 `open` 寫在 core.tsx 的 onPress）。
// action_type：0／不寫 = 沒有動作（None）；1 = 用瀏覽器開網址（OpenUrl）；2 = 用 Finder 開目錄（OpenFolder）。兩種都是執行 `open <目標>`，
// 類型只決定預設的按鈕字元。action 可以用 {current_dir}、{repo_root}、{remote_url}、{branch} 變數。
import type { EngineInterface } from 'claude-code'

import type { ElementConfig } from './core'
import { readGitInfo } from './elements/git'

// 動作變數：變數名稱 → 目前的值（取不到時是空字串）。
export type ActionVars = Record<string, string>

// 算好的動作。target：變數替換後要 `open` 的目標；button：按鈕字元。
export type Action = { target: string; button: string }

// action_type 的具名值；設定檔裡仍寫數字 0／1／2。
// 用 as const 物件加 union 型別（同名），不用 TS enum：只靠一般物件與型別，跟本 mod 其他 `as const` 寫法一致。
const ActionType = { None: 0, OpenUrl: 1, OpenFolder: 2 } as const
type ActionType = (typeof ActionType)[keyof typeof ActionType]
// 會畫按鈕的動作類型（None 以外）。
type OpenActionType = Exclude<ActionType, typeof ActionType.None>

// 各動作類型的預設按鈕字元。
const BUTTONS: Record<OpenActionType, string> = { [ActionType.OpenUrl]: '↗', [ActionType.OpenFolder]: '📁' }

// 內建預設動作：設定檔沒寫 action／action_type 時用這裡的值（逐欄覆寫）。
const DEFAULT_ACTIONS: Record<string, { action_type: ActionType; action: string }> = {
  current_dir: { action_type: ActionType.OpenFolder, action: '{current_dir}' },
  repo_name: { action_type: ActionType.OpenFolder, action: '{repo_root}' },
  remote_repo_name: { action_type: ActionType.OpenUrl, action: '{remote_url}' },
  // branch 預設不畫按鈕；要的話在設定檔寫 action_type／action，或取消下一行註解。
  // branch: { action_type: ActionType.OpenUrl, action: '{remote_url}/tree/{branch}' },
}

// 取得四個動作變數的目前值。git 資訊用 git 元素的快取，不會多跑 git。
// 輸入：$；回傳：變數表；不在 repo 或沒有 origin 時，對應的變數是空字串。
export async function loadActionVars($: EngineInterface): Promise<ActionVars> {
  const git = await readGitInfo($)
  return {
    current_dir: await $.session.cwd(),
    repo_root: git?.repoRoot ?? '',
    remote_url: git?.remoteUrl ?? '',
    branch: git?.branch ?? '',
  }
}

// 算出一個元素的動作：設定檔的 action／action_type／button 逐欄覆寫內建預設，再替換變數。
// 用到的變數有任何一個是空的（例如沒有 origin 卻用了 {remote_url}），或替換後目標是空的，就當作沒有動作。
// 輸入：元素名稱、設定檔裡的元素、變數表；回傳：Action，沒有動作時 null。
export function resolveAction(name: string, item: ElementConfig, vars: ActionVars): Action | null {
  const config: Exclude<ElementConfig, string | null> = typeof item === 'object' && item !== null ? item : {}
  const fallback = DEFAULT_ACTIONS[name]
  const type = config.action_type ?? fallback?.action_type ?? ActionType.None
  const action = config.action ?? fallback?.action ?? ''
  if ((type !== ActionType.OpenUrl && type !== ActionType.OpenFolder) || typeof action !== 'string') return null

  let isMissing = false
  // replace 的閉包：輸入整個 `{名稱}` 與名稱；回傳變數值，不認得的變數原樣回傳，值是空字串時記下 isMissing。
  const target = action
    .replace(/\{(\w+)\}/g, (whole, key: string) => {
      const value = vars[key]
      if (value === undefined) return whole
      if (value === '') isMissing = true
      return value
    })
    .trim()
  if (isMissing || target === '') return null

  const button = typeof config.button === 'string' && config.button !== '' ? config.button : BUTTONS[type]
  return { target, button }
}
