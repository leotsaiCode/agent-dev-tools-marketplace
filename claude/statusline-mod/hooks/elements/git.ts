// git 這組元素：current_dir、repo_name、remote_repo_name、branch、no_git、file_changes。
// 文字格式寫在 statusline.json 的 formats，顏色取自 colors.json，規則照經典狀態列（claude/statusline/src/statusline.rs），不用 Nerd Font 圖示。
// git 資訊用 $.process.run 取得並快取在模組變數裡，每 5 秒與每一輪對話結束時重新取一次，有變動才重繪。
import type { EngineInterface } from 'claude-code'

import type { ElementTable, Value } from '../core'

// 一份 git 資訊；不在 repo 裡時以 null 表示。動作按鈕（#30）的變數也從這裡取：
// repoRoot → {repo_root}、remoteUrl → {remote_url}、branch → {branch}
// （{current_dir} 不是 git 資訊，用 $.session.cwd() 取）。
// repoRoot：toplevel 路徑；remoteUrl：origin 網址（SSH 已轉 HTTPS，沒有 origin 時是空字串）；
// branch：目前分支（detached 時是 HEAD）；staged/modified/untracked：三種檔案數量；
// added/deleted：新增（狀態碼 A）與刪除（狀態碼 D）的檔案數，staged 或工作目錄任一邊是 A／D 就算一個。
export type GitInfo = {
  repoRoot: string
  remoteUrl: string
  branch: string
  staged: number
  modified: number
  untracked: number
  added: number
  deleted: number
}

// 多久重新取一次 git 資訊（毫秒），同經典狀態列的快取時間。
const REFRESH_MS = 5000

// 快取：還沒取過是 undefined；取過但不在 repo 裡是 null。
let cached: GitInfo | null | undefined
// 5 秒輪詢是否已啟動（見 startGitPolling）。
let isPolling = false

// 執行一個 git 指令（在 session 的目前目錄）。
// 輸入：$ 與 git 之後的參數；回傳：成功時去掉頭尾空白的 stdout，失敗或 git 跑不起來時 null。
async function runGit($: EngineInterface, args: string[]): Promise<string | null> {
  try {
    const result = await $.process.run(['git', ...args])
    return result.exitCode === 0 ? result.stdout.trim() : null
  } catch {
    return null
  }
}

// SSH 格式的 remote 轉成 HTTPS 網址，規則同經典狀態列的 ssh_to_https：
// `git@host:owner/repo.git` → `https://host/owner/repo`；其他格式只去掉結尾的 `.git`。
// 輸入：remote 網址；回傳：轉換後的網址。
function sshToHttps(url: string) {
  return url.replace(/^git@([^:]+):/, 'https://$1/').replace(/\.git$/, '')
}

// 從 git 取一份新的 git 資訊（三個指令：toplevel、status、origin）。
// 輸入：$；回傳：GitInfo，不在 repo 裡時 null。
async function fetchGitInfo($: EngineInterface): Promise<GitInfo | null> {
  const repoRoot = await runGit($, ['rev-parse', '--show-toplevel'])
  if (repoRoot === null) return null
  // porcelain v2：`# branch.head 名稱`、`1 XY ...`／`2 XY ...` 是變更（X 是 staged、Y 是 modified）、
  // `u ...` 是衝突、`? 路徑` 是 untracked（-uall 讓 untracked 目錄裡的每個檔案各算一個，同經典版的 ls-files）。
  const status = (await runGit($, ['status', '--porcelain=v2', '--branch', '-uall'])) ?? ''
  const info: GitInfo = { repoRoot, remoteUrl: '', branch: 'HEAD', staged: 0, modified: 0, untracked: 0, added: 0, deleted: 0 }
  for (const line of status.split('\n')) {
    if (line.startsWith('# branch.head ') && line !== '# branch.head (detached)') {
      info.branch = line.slice('# branch.head '.length)
    }
    if (line.startsWith('? ')) info.untracked++
    if (/^[12u] /.test(line)) {
      if (line[2] !== '.') info.staged++
      if (line[3] !== '.') info.modified++
      if (line[2] === 'A' || line[3] === 'A') info.added++
      if (line[2] === 'D' || line[3] === 'D') info.deleted++
    }
  }
  const remote = await runGit($, ['remote', 'get-url', 'origin'])
  if (remote) info.remoteUrl = sshToHttps(remote)
  return info
}

// 重新取 git 資訊並更新快取。
// 輸入：$；回傳：跟上一份比較是否有變動。
async function refreshGitInfo($: EngineInterface): Promise<boolean> {
  const info = await fetchGitInfo($)
  const changed = JSON.stringify(info) !== JSON.stringify(cached)
  cached = info
  return changed
}

// 取得目前的 git 資訊（給元素與 #30 的動作按鈕共用）：有快取就用快取，第一次才真的跑 git。
// 輸入：$；回傳：GitInfo，不在 repo 裡時 null。
export async function readGitInfo($: EngineInterface): Promise<GitInfo | null> {
  if (cached === undefined) await refreshGitInfo($)
  return cached ?? null
}

// 立即重新取 git 資訊，有變動就重繪狀態列。給 5 秒輪詢與 elements/index.ts 的 turn.complete hook
// （使用者可能在一輪對話結束時切了分支）共用。
// 輸入：$；回傳：無（等 git 跑完）。
export async function refreshGitAndRedraw($: EngineInterface) {
  if (await refreshGitInfo($)) $.ui.invalidate('ui.render')
}

// 開始每 5 秒呼叫 refreshGitAndRedraw，只啟動一次。
// 由 elements/index.ts 的 startElements（session.start）呼叫，第一次重繪（loadGitElements）時也會呼叫，
// 所以 mod 在 session 進行中才載入、沒跑到 session.start 時也會開始輪詢。
// hot reload 時 engine 丟掉舊環境的計時器，模組變數 isPolling 也重新從 false 開始，下次呼叫就重新啟動。
// 輸入：$；回傳：無。
export function startGitPolling($: EngineInterface) {
  if (isPolling) return
  isPolling = true
  // 每 5 秒觸發一次。輸入：無；回傳：refreshGitAndRedraw 的 Promise。
  $.clock.every(REFRESH_MS, () => refreshGitAndRedraw($))
}

// 取路徑最後一段（目錄名稱）。輸入：路徑；回傳：名稱（根目錄 `/` 原樣回傳）。
export function baseName(path: string) {
  return path.replace(/\/+$/, '').split('/').pop() || path
}

// 檔案數量的佔位值：0 時是 null（模板裡那一段不畫）。
// 輸入：數量、colors.json 的 key、color 物件的覆寫 key（不給時同 colors.json 的 key）；回傳：值或 null。
function countValue(count: number, color: string, key?: string): Value | null {
  return count > 0 ? { text: String(count), color, key } : null
}

// 名稱類佔位值：目錄與 repo 名稱在經典版是 DIM，這裡用 colors.json 的 label 色代替。
// 輸入：文字；回傳：值。
function labelValue(text: string): Value {
  return { text, color: 'label' }
}

// 取得這組元素要的資料，回傳元素名稱 → 實作的表（由 elements/index.ts 併進總表）。
// 輸入：$；回傳：current_dir（{dir}）、repo_name（{repo}）、remote_repo_name（{remote}）、branch（{branch}）、
// file_changes（{staged}、{modified}、{untracked}）五個元素。
// 不在 repo 裡時，除了 current_dir 以外都隱藏。第一次呼叫時順便啟動 5 秒輪詢（見 startGitPolling）。
export async function loadGitElements($: EngineInterface): Promise<ElementTable> {
  startGitPolling($)
  const cwd = await $.session.cwd()
  const git = await readGitInfo($)

  return {
    // session 目前目錄的名稱。輸入：無；回傳：{dir}（label 色），一律有值。
    current_dir: () => ({ dir: labelValue(baseName(cwd)) }),
    // repo toplevel 目錄的名稱。輸入：無；回傳：{repo}（label 色），不在 repo 時 null（隱藏）。
    repo_name: () => (git === null ? null : { repo: labelValue(baseName(git.repoRoot)) }),
    // origin 網址的最後兩段，例如 `leotsaiCode/my-dotfiles`；{owner}、{remote_repo} 是這兩段各自的值，
    // 模板寫 "{remote_repo}" 就不顯示 owner。
    // 輸入：無；回傳：{remote}、{owner}、{remote_repo}（label 色），不在 repo 或沒有 origin 時 null（隱藏）。
    remote_repo_name: () => {
      if (!git?.remoteUrl) return null
      const parts = git.remoteUrl.split('/').slice(-2)
      return {
        remote: labelValue(parts.join('/')),
        owner: parts.length === 2 ? labelValue(parts[0] ?? '') : null,
        remote_repo: labelValue(parts.at(-1) ?? ''),
      }
    },
    // 目前分支。輸入：無；回傳：{branch}（branch 色，detached 時是 HEAD），不在 repo 時 null（隱藏）。
    branch: () => (git === null ? null : { branch: { text: git.branch, color: 'branch' } }),
    // 不在 repo 的提示（經典狀態列的 `(no git)`）。輸入：無；回傳：沒有佔位的空值表（模板只有字面文字），在 repo 裡時 null（隱藏）。
    no_git: () => (git === null ? {} : null),
    // 檔案數量。輸入：無；回傳：{staged}、{modified}、{untracked}、{added}（新增檔，staged 綠）、
    // {deleted}（刪除檔，crit 紅）；color 物件用 staged／modified／untracked／added／deleted 覆寫。不在 repo 時 null（隱藏）。
    // 數量為 0 的佔位是 null，用到它的那一段不畫；三種都是 0 時所有段都不畫，元素就隱藏。
    file_changes: () =>
      git === null
        ? null
        : {
            staged: countValue(git.staged, 'staged'),
            modified: countValue(git.modified, 'modified'),
            untracked: countValue(git.untracked, 'untracked'),
            added: countValue(git.added, 'staged', 'added'),
            deleted: countValue(git.deleted, 'crit', 'deleted'),
          },
  }
}
