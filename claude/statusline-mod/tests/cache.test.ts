// 快取倒數（cache_countdown）的測試：從主對話最後一次送出模型請求起算，依帳號種類決定快取壽命。
// 請求由 turn.step 送出（sendEffort），時間由 mock.clock 控制（倒數的 10 秒重繪計時器也靠它觸發）。
import type { On, SessionUsage } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { ALL_ON, COLORS, everySurface, fakeEngine, mountStatusline, rowTexts, sendEffort, SURFACES, textColors } from './helper'

const NOW = Date.UTC(2026, 10, 22, 12, 0, 0)
const SECOND = 1000
const MINUTE = 60 * SECOND

// 訂閱帳號的用量（有 rate limit 資料）；API key 的用量沒有 rate limit。
const SUBSCRIPTION: SessionUsage = {
  startedAt: 0,
  context: { window: 200_000 },
  rateLimits: [{ kind: 'five_hour', percentUsed: 10 }],
}
const API_KEY: SessionUsage = { startedAt: 0, context: { window: 200_000 }, rateLimits: [] }

test('給定訂閱帳號，當時間經過，則倒數 60 分鐘，剩 5 分鐘內變 warn 色並顯示到秒，過期顯示 expired（crit 色）', async ($, on) => {
  const clock = mock.clock(on)
  fakeEngine(on, {
    ownsClock: true,
    config: { surfaces: ALL_ON, ...everySurface([['cache_countdown', '|', 'model']]) },
    usage: SUBSCRIPTION,
  })
  await clock.set(NOW)

  // 還沒送出任何請求：隱藏。
  let ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Opus 4.5'])
  await ui.unmount()

  await sendEffort($, 'high')
  const cases = [
    { after: 15 * MINUTE, text: 'Cache 45m', value: '45m', color: COLORS.ok },
    { after: 49 * MINUTE + 30 * SECOND, text: 'Cache 10m', value: '10m', color: COLORS.ok },
    { after: 50 * MINUTE + 30 * SECOND, text: 'Cache 9m30s', value: '9m30s', color: COLORS.ok },
    { after: 55 * MINUTE + 30 * SECOND, text: 'Cache 4m30s', value: '4m30s', color: COLORS.warn },
    { after: 61 * MINUTE, text: 'Cache expired', value: 'expired', color: COLORS.crit },
  ]
  for (const { after, text, value, color } of cases) {
    await clock.set(NOW + after)
    for (const surface of SURFACES) {
      ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual([`${text} | Opus 4.5`])
      expect(await textColors(ui)).toContainEqual([value, color])
      expect(await textColors(ui)).toContainEqual(['Cache ', COLORS.label])
      await ui.unmount()
    }
  }
})

test('給定 API key（沒有 rate limit），當主對話送出請求，則倒數 5 分鐘、一開始就在門檻內（warn 色），子 agent 的請求不重新起算', async ($, on) => {
  const clock = mock.clock(on)
  fakeEngine(on, {
    ownsClock: true,
    config: { surfaces: ALL_ON, ...everySurface([['cache_countdown']]) },
    usage: API_KEY,
  })
  await clock.set(NOW)
  await sendEffort($, 'high')

  await clock.set(NOW + 1 * MINUTE)
  let ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Cache 4m0s'])
  expect(await textColors(ui)).toContainEqual(['4m0s', COLORS.warn])
  await ui.unmount()

  await sendEffort($, 'high', 'agent-1')
  await clock.set(NOW + 5 * MINUTE + 1 * SECOND)
  ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Cache expired'])
  await ui.unmount()

  // 主對話再送一次請求就重新起算。
  await sendEffort($, 'high')
  ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Cache 5m0s'])
  await ui.unmount()
})

test('給定設定檔最上層寫了 cache_ttl_minutes 與 cache_warn_minutes，當畫 cache_countdown，則覆寫預設的 60/5/5 分鐘', async ($, on) => {
  const clock = mock.clock(on)
  fakeEngine(on, {
    ownsClock: true,
    config: {
      surfaces: ALL_ON,
      ...everySurface([['cache_countdown']]),
      cache_ttl_minutes: { subscription: 30, api_key: 15 },
      cache_warn_minutes: 2,
    },
    usage: SUBSCRIPTION,
  })
  await clock.set(NOW)
  await sendEffort($, 'high')

  await clock.set(NOW + 27 * MINUTE)
  const ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Cache 3m0s'])
  expect(await textColors(ui)).toContainEqual(['3m0s', COLORS.ok])
  await ui.unmount()
})

// 收集 mod 發出的系統通知（$.ui.notify），回報已送出。
// 輸入：測試的 on；回傳：每則通知的文字陣列（測試中途讀它看目前收到幾則）。
function collectNotifications(on: On) {
  const texts: string[] = []
  // 輸入：$（不用）、e（通知內容）；回傳：{ value: 已送出 }。
  on('ui.notify', (_, e) => {
    texts.push(e.text)
    return { value: { isSent: true, channel: 'client' } }
  })
  return texts
}

// 送出「主對話這一輪結束」事件（子 agent 的那一輪才給 agentId）。輸入：測試的 $；回傳：無。
async function endTurn($: Engine) {
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
}

test('給定閒置中，當時間經過，則每 10 秒重繪倒數，剩 5 分鐘時發一則系統通知（每次請求只發一次），內容寫 repo 或目錄名稱', async ($, on) => {
  const clock = mock.clock(on)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  fakeEngine(on, {
    ownsClock: true,
    config: { surfaces: ALL_ON, ...everySurface([['cache_countdown']]) },
    usage: SUBSCRIPTION,
  })
  const notes = collectNotifications(on)
  await clock.set(NOW)
  await sendEffort($, 'high')
  await endTurn($)

  const ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Cache 1h0m'])
  await clock.advance(54 * MINUTE + 50 * SECOND)
  expect(await rowTexts(ui)).toEqual(['Cache 5m10s'])
  expect(notes).toEqual([])

  await clock.advance(10 * SECOND)
  expect(await rowTexts(ui)).toEqual(['Cache 5m0s'])
  expect(notes).toEqual(['快取剩 5 分鐘到期：project'])
  await clock.advance(4 * MINUTE)
  expect(notes).toHaveLength(1)

  // 下一次請求重新起算，到門檻時再通知一次。
  await sendEffort($, 'high')
  await endTurn($)
  await clock.advance(55 * MINUTE)
  expect(notes).toHaveLength(2)
  await ui.unmount()
})

test('給定這一輪還在跑（還沒 turn.complete）或快取壽命不比門檻長（API key 5 分鐘），當進入提醒時間，則不發通知', async ($, on) => {
  const clock = mock.clock(on)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const options = {
    ownsClock: true,
    config: { surfaces: ALL_ON, ...everySurface([['cache_countdown']]) },
    usage: SUBSCRIPTION,
  }
  fakeEngine(on, options)
  const notes = collectNotifications(on)
  await clock.set(NOW)

  await sendEffort($, 'high')
  await clock.advance(56 * MINUTE)
  expect(notes).toEqual([])

  options.usage = API_KEY
  await endTurn($)
  await sendEffort($, 'high')
  await endTurn($)
  await clock.advance(5 * MINUTE)
  expect(notes).toEqual([])
})
