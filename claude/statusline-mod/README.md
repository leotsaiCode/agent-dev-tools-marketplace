# Mod 狀態列（statusline-mod）

以 Claude Code mod 形式常駐在 session 裡的狀態列，用 TypeScript 寫。與 `settings.json` 的 `statusLine`
指定的經典狀態列互不相干，各有各的設定，也不讀 plugin 資料夾以外的檔案。
本文的 row 就是排（Row）。

## 安裝

```bash
claude plugin marketplace add leotsaiCode/agent-dev-tools-marketplace
claude plugin install statusline-mod@agent-dev-tools-marketplace --scope user
```

裝好後開新的 session 才會載入。

desktop app 開新 session 時，送出第一則訊息之前背後還沒有 Claude Code 程序，mod 沒有載入，
所以狀態列要等送出第一則訊息、session 初始化完才會出現。這是 desktop 的啟動方式，mod 這邊改不了。

## 設定檔 `statusline.json`

放在 plugin 目錄（`$.plugin.root`；marketplace 安裝後在 `~/.claude/plugins/cache/` 底下，`claude plugin update`
會覆蓋它）。每次重繪都會重新讀取，改完不用 reload。寫法範例：

```json
{
  "surfaces": { "terminal": false, "desktop": true, "vscode": true },
  "desktop_rows": [
    ["model_with_effort", "|", {"type": "model", "color": "#ffffff", "format": "<{model}>"}]
  ],
  "vscode_rows": [
    ["model"]
  ],
  "formats": {
    "model": "{model}",
    "model_with_effort": ["{model}", "[{effort}]"]
  }
}
```

- `surfaces`：各介面的開關。沒寫到的介面（包括 mobile）視為關閉。terminal 與 desktop 畫在提示框上方；
  vscode 畫在 Pane 裡（見〈VS Code 的 Pane〉）。預設只開 desktop 與 vscode，terminal 交給經典狀態列。
- `<介面>_rows`（`desktop_rows`、`vscode_rows`）：該介面每個 row 依序列出的元素。一個 row 是一個陣列。
  畫在哪個介面就用那個介面的排（看的是這次畫在哪裡，不是 session 從哪裡開的）。內附的預設檔已寫好 `terminal_rows`
  （內容同 `desktop_rows`），但 `surfaces.terminal` 是 `false`，所以 terminal 不畫；要畫就把它打開。
  - 開關開著、但那個介面的排缺少或不是「陣列的陣列」時，只有那個介面不畫（vscode 的 Pane 畫一行說明）並寫一行 log，
    其他介面照常。
  - 舊的 `rows` 已改成各介面分開，檔案裡還寫著 `rows` 時整份設定檔當成格式錯誤。（更早的 `lines` 已經不認。）
- `cache_ttl_minutes`（`{"subscription": 60, "api_key": 5}`）與 `cache_warn_minutes`（`5`）：`cache_countdown` 的快取壽命與提醒門檻（分鐘）。
  沒寫或不是正數時用括號裡的預設值。有 rate limit 資料就當成訂閱帳號。
- `formats`：元素名稱 → 文字模板（見〈文字模板〉），所有介面共用一份。repo 裡的 `statusline.json` 已寫好每個元素的預設模板。
- 元素寫法：名稱字串（`"model"`），或物件
  `{"type": "model", "color": ..., "format": ..., "action_type": 1, "action": "...", "button": "..."}`
  （`color` 見〈color 覆寫〉，`format` 見〈文字模板〉，`action_type`／`action`／`button` 見〈動作與按鈕〉）。
- `"|"` 就是分隔符號，不寫就沒有。元素隱藏後，row 頭、row 尾的分隔符號會刪掉，連續的只留一個；
  整個 row 都空了就不畫。
- 不認得的元素名稱會顯示成 crit 色的 `?名稱`。
- 設定檔讀不到或格式錯誤時，不畫任何東西、session 照常，並在 transcript 寫一行
  `statusline: ...` log（同樣的訊息只寫一次）。

### 文字模板（`formats` 與 `format`）

- 模板裡的 `{名稱}` 是佔位，換成元素的值；其餘是字面文字。
  字面文字用 `label` 色，佔位用它自己的值色（門檻元素的數值是門檻色）。
- 模板可以是一個字串，或字串陣列（每個字串是一段）。某段用到的佔位沒有資料時，整段不畫；
  留下來的段落之間補一個空白；所有段都不畫時元素隱藏。「有條件才出現的部分」都用這個寫法，例如
  `["5h {percent}%", "(in {reset})"]` 在沒有重置時間時只畫 `5h 30%`；
  `file_changes` 的各段各自在數量為 0 時不畫。
- 元素物件的 `format` 優先於 `formats` 裡的模板。
- 不認得的佔位（例如 `{foo}`）原樣當字面文字顯示。
- `formats` 沒有該元素（`format` 也沒寫）或寫法不是字串／字串陣列時，退回把每個佔位各當一段
  （只顯示數值，例如 `85 45m`），並寫一行 log（每個元素只寫一次）。預設模板只放在 `statusline.json`，程式裡沒有寫死。

### color 覆寫

每一段（字面文字或佔位）都有一個部位名稱：字面文字是 `label`，佔位是它的 colors.json key
（例如 `model`、`branch`、`staged`），門檻數值是 `ok`／`warn`／`crit`，effort 是等級名稱（`low`／`medium`／`high`／`xhigh`／`max`）。

| 寫法 | 例子 | 效果 |
| --- | --- | --- |
| 字串 | `{"type": "model", "color": "#ffffff"}` | 整個元素（字面文字與佔位）都改成這個顏色 |
| 字串（門檻元素） | `{"type": "five_hour", "color": "#ffffff"}` | 只改字面文字（標籤），數值仍依門檻變色 |
| 物件 | `{"type": "context_used_percentage", "color": {"warn": "#ffff00", "label": "#ffffff"}}` | 只改寫到的部位，其餘保留預設色 |

門檻元素是 `context_used_percentage`、`five_hour`、`seven_day`、`cache_countdown`。

### 顏色來源（`colors.json`）

預設色一律從 plugin 內附的 `colors.json`（與 `statusline.json` 同目錄）讀，程式裡沒有寫死色碼。每次重繪都重新讀。

| key | 用在 |
| --- | --- |
| `ok`／`warn`／`crit` | 門檻數值的三個等級；`crit` 也用在 `?名稱`、`expired`、`file_changes` 的 `{deleted}` |
| `label` | 字面文字與名稱類佔位 |
| `model` | `{model}` |
| `branch` | `{branch}` |
| `cost` | `{usd}` |
| `staged`／`modified`／`untracked` | `file_changes` 的計數（`{added}` 用 `staged`） |

- 顏色檔讀不到、不是 JSON 或不是物件：照常畫文字但整個狀態列不上色，寫一行 log。
- 缺某個 key：只有用到它的那段不上色，寫一行 log（同一個 key 只寫一次）。
- 元素的 `color` 覆寫不受影響，照樣生效。

### 動作與按鈕

設了動作的元素，文字後面會多一個單一字元的按鈕；按下去執行 `open <目標>`（網址用預設瀏覽器、
目錄用 Finder 打開）。沒有動作的元素不畫按鈕。

| 欄位 | 說明 |
| --- | --- |
| `action_type` | `0` 或不寫：沒有動作；`1`：開網址（預設按鈕 `↗`）；`2`：用 Finder 開目錄（預設按鈕 `📁`）。其他值視為沒有動作 |
| `action` | 要開的網址或目錄，可以用下列變數 |
| `button` | 換掉按鈕字元，例如 `"*"` |

| 變數 | 值 |
| --- | --- |
| `{current_dir}` | session 的目前目錄 |
| `{repo_root}` | git toplevel 路徑 |
| `{remote_url}` | origin 網址（SSH 已轉成 HTTPS） |
| `{branch}` | 目前分支（detached 時是 `HEAD`） |

內建預設動作（設定檔寫的 `action`、`action_type`、`button` 逐欄覆寫；寫 `"action_type": 0` 就關掉）：

| 元素 | 類型 | 目標 |
| --- | --- | --- |
| `current_dir` | 2 | `{current_dir}` |
| `repo_name` | 2 | `{repo_root}` |
| `remote_repo_name` | 1 | `{remote_url}` |

```json
{"type": "branch", "action_type": 1, "action": "{remote_url}/pulls"}
{"type": "cost", "action_type": 1, "action": "https://console.anthropic.com/settings/cost"}
```

- `action` 用到的變數只要有一個是空的（例如沒有 origin 卻用了 `{remote_url}`、不在 repo 裡卻用了
  `{repo_root}`），或替換後目標是空白，就不畫按鈕。所以沒有 origin 時 `remote_repo_name` 沒有按鈕。
- `branch` 預設沒有動作（`actions.ts` 裡的預設已註解掉），要按鈕就自己寫 `action_type` 與 `action`。
- 不認得的變數（例如 `{foo}`）原樣保留；不認得的元素（`?名稱`）不畫按鈕。
- 開目錄不能用 `file://` 連結（遠端介面只接受 `https:`），所以一律是按鈕加 `open`。
- 每個按鈕的 key 是 `action-row-位置`（設定檔裡的 row 號與在該 row 的位置，從 0 起算），
  前面的元素隱藏或重繪後都不會換號。desktop 一律畫成原生按鈕。

### VS Code 的 Pane

- vscode 接上時（session 開始時已經接著，或之後才接上），若 `surfaces.vscode` 為 `true`，
  自動打開標題為 `Statusline` 的 Pane（id `statusline`），內容與提示框上方的狀態列相同。
- 使用者自己關掉 Pane 之後，這個 session 不再自動打開（記在 `$.state` 的 `paneClosedByPerson`）。
- Pane 是整個 session 共用的一個，同時接著 desktop 與 vscode 時 desktop 也會看到它。
  只有 vscode 在 Pane 裡畫狀態列；其他介面（desktop、terminal 已畫在提示框上方），或 vscode
  沒有內容可畫（開關關閉、設定檔壞掉、所有 row 都空）時，Pane 只畫一行暗色說明。
  不交給 engine 畫，因為 engine 底下沒有這個 Pane 的畫面，畫不出東西時 engine 會關掉 Pane。

## 元素清單

預設模板是本目錄 `statusline.json` 的 `formats`，不用 Nerd Font 圖示。

| 名稱 | 佔位（值色） | 預設模板 | 例子 | 沒資料時 |
| --- | --- | --- | --- | --- |
| `model` | `{model}`（`model`，粗體） | `"{model}"` | `Opus 4.5` | — |
| `effort` | `{effort}`（依等級） | `"[{effort}]"` | `[high]` | 隱藏 |
| `model_with_effort` | `{model}`、`{effort}` | `["{model}", "[{effort}]"]` | `Opus 4.5 [high]` | 沒有 effort 時只畫 `Opus 4.5` |
| `current_dir` | `{dir}`（`label`） | `"{dir}"` | `claude` | — |
| `repo_name` | `{repo}`（`label`） | `"{repo}"` | `my-dotfiles` | 不在 repo 時隱藏 |
| `remote_repo_name` | `{remote}`、`{owner}`、`{remote_repo}`（`label`）：origin 網址最後兩段、其中的倒數第二段、最後一段 | `"{remote}"` | `leotsaiCode/my-dotfiles`；模板寫 `"{remote_repo}"` 時只顯示 `my-dotfiles` | 沒有 origin 時隱藏 |
| `branch` | `{branch}`（`branch`） | `"{branch}"` | `main`；detached 時 `HEAD` | 不在 repo 時隱藏 |
| `no_git` | 無 | `"(no git)"` | `(no git)` | 在 repo 裡時隱藏（只在不在 repo 時出現，經典狀態列的 `(no git)`） |
| `file_changes` | `{staged}`、`{modified}`、`{untracked}`（各自同名色）、`{added}`（新增檔，staged 色）、`{deleted}`（刪除檔，crit 色）；color 物件的 key 用佔位名稱 | `["●{staged}", "~{modified}", "?{untracked}", "+{added}", "-{deleted}"]` | `●2 ~1 ?3 +1 -2` | 數量 0 的段不畫，全是 0 就隱藏。新增／刪除依 git 狀態碼 A／D 計數，staged 或工作目錄任一邊是就算一個；這些檔案同時也算在 staged／modified 裡 |
| `context_used_percentage` | `{percent}`（門檻色） | `"Ctx {percent}%"` | `Ctx 42%` | context 還沒有讀數時隱藏 |
| `context_tokens` | `{tokens}`（`label`） | `"({tokens} input tokens)"` | `(4.5k input tokens)` | 同上 |
| `cost` | `{usd}`（`cost`，小數四位） | `"${usd}"` | `$0.1234` | session 沒有花費紀錄時隱藏 |
| `five_hour` | `{percent}`（門檻色）、`{reset}`（`label`） | `["5h {percent}%", "(in {reset})"]` | `5h 30% (in 2h10m)` | 沒有該視窗時隱藏；沒有重置時間時不畫 `(in ...)` |
| `seven_day` | 同上 | `["7d {percent}%", "(in {reset})"]` | `7d 85% (in 3d5h)` | 同上 |
| `session_duration` | `{duration}`（`label`） | `"Session: {duration}"` | `Session: 1h5m` | — |
| `input_tokens` | `{tokens}`（`label`） | `"Input: {tokens} tok"` | `Input: 1.2k tok`（上一輪未快取的輸入） | 還沒有任何一輪結束時隱藏 |
| `cache_read_tokens` | `{tokens}`（`label`）、`{hit_rate}`（快取命中率，反向門檻色：≥80 ok、60–80 warn、<60 crit） | `["Cache: {tokens} tok", "({hit_rate}%)"]` | `Cache: 30.0k tok (95%)`（上一輪從快取讀的輸入；命中率 = cache_read / (input + cache_creation + cache_read)） | 同上；分母是 0 時不畫 `({hit_rate}%)` |
| `output_tokens` | 同上 | `"Output: {tokens} tok"` | `Output: 4.5k tok`（上一輪的輸出） | 同上 |
| `cache_countdown` | `{left}`（剩餘比門檻多 ok、門檻內 warn、過期寫 `expired` 用 crit） | `"Cache {left}"` | `Cache 45m`、`Cache 4m30s`（10 分鐘內寫到秒）、`Cache expired` | 主對話還沒送出過請求時隱藏 |

### 資料來源與更新時機

effort 取自 `turn.step`（主對話每次送出模型請求前觸發，子 agent 的請求不算），所以第一則訊息送出後就有；
session 剛開始、還沒送出任何請求時沒有資料。不訂閱 classic hook 事件 `PostToolUse`、`Stop`：
desktop app 內建的 `cc-plugin-sec-default` 排在前面且不往下傳，訂了收不到，還會每次跳出「hook was skipped」通知。

模型名稱：engine 只提供模型 ID（`$.session.model()`，例如 `claude-opus-5-5`），沒有顯示名稱的 API，
所以由 `prettyModelName` 轉成 `Opus 5.5`（去掉日期後綴，`[1m]` 轉成 ` (1M)`）；不是 `claude-*` 的字串原樣顯示。

用量元素：

- context、花費、rate limit、session 開始時間：`$.session.usage()`。這些數字一變動，engine 就送
  `session.measure`，mod 立即重繪。
- rate limit 的倒數規則同經典狀態列：沒有重置時間就不畫 `(in ...)`，已經過了寫 `(in now)`。
- `context_used_percentage` 與 `context_tokens` 相鄰、中間不放 `"|"`，就是經典狀態列的
  `Ctx 42% (4.5k input tokens)`。
- 門檻（`< 60` ok、`60–80` warn、`>= 80` crit）同經典狀態列的 `threshold_color`；effort 等級色同 `effort_color`。
- 上一輪 token：主對話每一輪結束（`turn.complete`）時記下它的 `usage`（存在 `$.state`），寫入就重繪；
  子 agent 的那一輪不算，被中斷或 API 錯誤而沒有 usage 的那一輪保留上一輪的數字。
- `session_duration` 只在重繪時更新（每一輪結束、用量變動、git 有變動），session 閒置時不會自己跳秒。
- 快取倒數（`cache_countdown`）：主對話每次送出模型請求（`turn.step`，子 agent 的不算）時記下時間（`$.state` 的 `lastRequestAt`），
  從這個時間起算 `cache_ttl_minutes`。快取壽命從請求送出時起算，不是回答完的時候。閒置時每 10 秒重繪一次。
  剩餘時間進入 `cache_warn_minutes` 時發一則系統通知（`$.ui.notify`，例如 `快取剩 5 分鐘到期：my-dotfiles`，名稱是 repo 或目前目錄）：
  每次請求最多一則；這一輪還在跑（還沒 `turn.complete`）、或快取壽命不比門檻長（API key 的 5 分鐘）時不發。
  通知和畫不畫無關，`surfaces.terminal` 關著時 terminal 的 session 一樣會收到。
  限制：session 第一個請求還沒有回應前沒有 rate limit 資料，會短暫當成 API key（5 分鐘）；背景的進度摘要可能讀同一段 prompt、在看不到的情況下刷新快取，這時倒數會比實際早顯示過期。

git 元素：不在 git repo 裡時，除了 `current_dir` 與 `no_git` 都隱藏。git 資訊用 `git` 指令取得
（`rev-parse --show-toplevel`、`status --porcelain=v2 --branch -uall`、`remote get-url origin`），
快取起來、每 5 秒與每一輪對話結束（`turn.complete`，例如這一輪切了分支）時重新取一次，有變動才重繪。
5 秒輪詢在 `session.start`（hot reload 後也會再跑）或第一次重繪時啟動，只啟動一次，
所以 mod 在 session 進行中才載入也會輪詢。SSH 格式的 origin（`git@host:owner/repo.git`）
轉成 `https://host/owner/repo`，規則同經典狀態列。

## 程式結構

```
.claude-plugin/plugin.json   manifest
statusline.json              設定檔（排、介面開關、文字模板、快取倒數）
colors.json                  預設色
hooks/hooks.json             指向 register.tsx
hooks/register.tsx           進入點：呼叫 trackElements、trackPane，唯一的 session.start hook 與提示框上方的狀態列的 ui.render hook
hooks/core.tsx               共用核心：讀設定檔與 colors.json、套用文字模板、color 覆寫、分隔符號收合、取這個介面的排（`<介面>_rows`）畫成 tree（含動作按鈕，按下時直接 $.process.run open；drawStatusline 供兩處共用）
hooks/actions.ts             動作：ActionType（None/OpenUrl/OpenFolder = 0/1/2）、內建預設動作、變數替換、按鈕字元
hooks/pane.tsx               VS Code 的 Pane：何時自動打開、使用者關掉後不再打開、Pane 裡畫什麼
hooks/elements/index.ts      元素組的集合點：loadElements（併成一張元素表）、trackElements（各組 hook 與唯一的 turn.step、turn.complete hook）、startElements（session.start 時各組要做的事）
hooks/elements/model.ts      model 這組元素
hooks/elements/usage.ts      用量這組元素（context、花費、rate limit、session 時間、上一輪 token）
hooks/elements/cache.ts      快取倒數（cache_countdown）：記下主對話最後一次請求的時間、10 秒重繪計時器與到期提醒
hooks/elements/git.ts        git 這組元素；也匯出 readGitInfo($)／GitInfo 給動作按鈕取 {repo_root} 等變數
types/index.d.ts             $.state 的型別宣告
tsconfig.json                strict 型別檢查設定（含 engine 產生的 .claude-plugin/types/）
tests/helper.tsx             測試共用：假的 engine（含假 git、open、clock、colors.json，設定檔沒寫 formats 時補上 FORMATS）、掛載提示框上方的狀態列與 Pane、讀出每個 row 的文字（rowTexts）與每段的顏色（textColors）
tests/actions.test.ts        動作與按鈕的測試
tests/cache.test.ts          快取倒數的測試
tests/core.test.ts           共用核心的測試
tests/format.test.ts         colors.json 取色、文字模板、門檻元素的 color、`<介面>_rows` key 的測試
tests/model.test.ts          model 這組元素的測試
tests/usage.test.ts          用量這組元素的測試
tests/git.test.ts            git 這組元素的測試
tests/pane.test.ts           VS Code Pane 的測試
```

新增一組元素只要「新檔案 + `elements/index.ts`」（`register.tsx` 不用改）：

1. 在 `hooks/elements/` 加一個檔案，匯出 `loadXxxElements($)`（先取好資料，回傳
   「名稱 → 回傳佔位值的函式」的表；佔位值帶 colors.json 的 key，不寫色碼），並在 `statusline.json` 的
   `formats` 加上它的預設模板，再把同一段複製到 `tests/helper.tsx` 的 `FORMATS`；要跟著 engine 事件更新資料時，再匯出 `trackXxx(on)`
   或給共用 hook 呼叫的函式。
2. `elements/index.ts`：`loadElements` 加一行展開它；有 `trackXxx` 就在 `trackElements` 加一行；
   要在 `turn.complete`／`session.start` 做事，把呼叫加進 index.ts 唯一的 `turn.complete` hook
   或 `startElements`，不要自己再註冊一次（同一個 module 對同一事件只能註冊一次沒有 matcher 的
   hook，否則整個 module 載入失敗）。
3. 要存 `$.state` 時，才在 `types/index.d.ts` 宣告型別。

測試另開 `tests/xxx.test.ts`，重用 `tests/helper.tsx`。測試名稱寫成「給定…，當…，則…」。

engine 規定 `$` 只能當參數傳給檔案頂層宣告或 import 進來的函式，所以元素函式本身不拿 `$`，
資料由各組的 `loadXxxElements($)` 先取好。閉包裡直接呼叫 `$` 的方法不受這條限制（例如按鈕的
`onPress` 直接 `$.process.run`）。

## 驗證

從 repo root 執行：

```sh
claude plugin validate ./claude/statusline-mod
claude plugin test ./claude/statusline-mod
bunx -p typescript@5.6.3 tsc -p ./claude/statusline-mod
```

`tsc` 需要 `.claude-plugin/types/`：mod 被 engine 載入（例如 `claude --plugin-dir ./claude/statusline-mod`）後才會產生，
已列入 `.gitignore`。

測試 kit 只能 import mod 目錄內的程式檔，不能讀 JSON 或真的檔案，所以 `tests/helper.tsx` 放著
`colors.json`（`COLORS`）與 `statusline.json` 的 `formats`（`FORMATS`）的副本；改了正式檔案要跟著改副本。

## 來源

從 dotfiles 的 Mod 狀態列（`claude/claude-mod/plugins/statusline/`）照搬，畫面不變；只把顏色檔改成 plugin 內附的
`colors.json`（預設值等於經典狀態列當時的 `colors.json`），不再往上讀經典狀態列的目錄。
