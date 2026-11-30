// 所有元素組的集合點：元素表（設定檔裡的元素名稱 → 實作）與各組的 hook，register.tsx 只透過這裡接觸元素。
//
// 新增一組元素要動的地方：
// 1. elements/ 底下加一個檔案，匯出 loadXxxElements($)（先取好資料，回傳「名稱 → 回傳佔位值的函式」的表；佔位值只帶 colors.json 的 key），
//    並在 statusline.json 的 formats 加上預設模板；
//    要跟著 engine 事件更新資料時，再匯出 trackXxx(on) 或給下面共用 hook 呼叫的函式。
// 2. 本檔：loadElements 加一行展開 loadXxxElements；有 trackXxx 就在 trackElements 加一行；
//    要在 turn.step、turn.complete 或 session.start 做事，把呼叫加進下面唯一的那個 hook／startElements，
//    不要在新檔案裡再註冊一次（同一個 module 對同一事件只能註冊一次沒有 matcher 的 hook，否則整個 module 載入失敗）。
// 3. 要存 $.state 時，才在 types/index.d.ts 宣告那個 key 的型別。
// 測試另開 tests/xxx.test.ts，重用 tests/helper.tsx。register.tsx 不用改。
import type { EngineInterface, On } from 'claude-code'

import type { ElementTable } from '../core'
import { loadGitElements, refreshGitAndRedraw, startGitPolling } from './git'
import { loadCacheElements, recordRequest, recordTurnEnd, startCacheTimer } from './cache'
import { loadModelElements, recordEffort } from './model'
import { loadUsageElements, recordTurnUsage, trackUsage } from './usage'

// 每次重繪時呼叫：輸入 $；回傳：所有組的元素合併成的一張表。
export async function loadElements($: EngineInterface): Promise<ElementTable> {
  return {
    ...(await loadModelElements($)),
    ...(await loadUsageElements($)),
    ...(await loadGitElements($)),
    ...(await loadCacheElements($)),
  }
}

// 註冊各組元素的 hook，由 register.tsx 呼叫一次。
// 輸入：register 收到的 on；回傳：無。
export function trackElements(on: On) {
  trackUsage(on)
  // 主對話（與子 agent）每次送出模型請求前觸發（串流事件，所以是 async generator）：
  // 記下 effort 等級與快取倒數的起算時間（兩者都不算子 agent），再照常把請求交給 engine。
  // 全部集中在這一個 hook，因為同一個 module 不能對 turn.step 註冊兩次。
  // 輸入：$、e（這次請求）、next；回傳：engine 的結果原樣傳回（不改變請求）。
  on('turn.step', async function* ($, e, next) {
    await recordEffort($, e)
    await recordRequest($, e)
    return yield* next(e)
  })
  // 一輪對話結束時觸發：記下上一輪 token、這一輪不在跑了（快取倒數的通知用），並立即重取 git（使用者可能在這一輪結束時切了分支）。
  // 全部集中在這一個 hook，因為同一個 module 不能對 turn.complete 註冊兩次。
  // 輸入：$、e（含這一輪的 usage 與 agentId）、next；回傳：next(e) 的結果。
  on('turn.complete', async ($, e, next) => {
    await recordTurnUsage($, e)
    recordTurnEnd(e)
    await refreshGitAndRedraw($)
    return next(e)
  })
}

// session 開始時各組要做的事（開始 git 輪詢與快取倒數的 10 秒計時器），由 register.tsx 唯一的 session.start hook 呼叫。
// 輸入：$；回傳：無。
export function startElements($: EngineInterface) {
  startGitPolling($)
  startCacheTimer($)
}
