// 元素的動作：決定一個元素要不要在文字後面畫按鈕、按下去要 `open` 什麼（按下時的 `open` 寫在 core.tsx 的 onPress）。
// elements.<名稱>.action: true 打開按鈕；目標寫在 url（開網址，按鈕 `↗`）或 folder（Finder 開目錄，按鈕 `📁`），兩者都有時以 url 為準。
// 哪些元素預設開著、目標是什麼都寫在 defaults.json。目標可以用 {current_dir}、{repo_root}、{remote_url}、{branch} 變數。
import type { EngineInterface } from 'claude-code'

import type { ElementOptions } from './core'
import { readGitInfo } from './elements/git'

// 動作變數：變數名稱 → 目前的值（取不到時是空字串）。
export type ActionVars = Record<string, string>

// 算好的動作。target：變數替換後要 `open` 的目標；button：按鈕字元。
export type Action = { target: string; button: string }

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

// 算出一個元素的動作：action 是 true 且有 url（優先）或 folder 時才有，再替換變數。
// 用到的變數有任何一個是空的（例如沒有 origin 卻用了 {remote_url}），或替換後目標是空的，就當作沒有動作。
// 輸入：元素設定（已合併預設設定）、變數表；回傳：Action，沒有動作時 null。
export function resolveAction(config: ElementOptions, vars: ActionVars): Action | null {
  if (config.action !== true) return null
  const isUrl = typeof config.url === 'string'
  const raw = isUrl ? config.url : config.folder
  if (typeof raw !== 'string') return null

  let isMissing = false
  // replace 的閉包：輸入整個 `{名稱}` 與名稱；回傳變數值，不認得的變數原樣回傳，值是空字串時記下 isMissing。
  const target = raw
    .replace(/\{(\w+)\}/g, (whole, key: string) => {
      const value = vars[key]
      if (value === undefined) return whole
      if (value === '') isMissing = true
      return value
    })
    .trim()
  if (isMissing || target === '') return null
  return { target, button: isUrl ? '↗' : '📁' }
}
