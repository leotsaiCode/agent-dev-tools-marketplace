// Tests for the cache countdown (cache_countdown): counted from the last model request of the main conversation, with cache lifetime set by account type.
// Requests are sent by turn.step (sendEffort), and time is controlled by mock.clock (the countdown's 10-second redraw timer also fires through it).
import type { On, SessionUsage } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import {
  ALL_ON,
  COLORS,
  everySurface,
  fakeEngine,
  mountStatusline,
  rowTexts,
  sendEffort,
  SURFACES,
  textColors,
} from './helper'

const NOW = Date.UTC(2026, 10, 22, 12, 0, 0)
const SECOND = 1000
const MINUTE = 60 * SECOND

// Usage of a subscription account (has rate limit data); API key usage has no rate limit.
const SUBSCRIPTION: SessionUsage = {
  startedAt: 0,
  context: { window: 200_000 },
  rateLimits: [{ kind: 'five_hour', percentUsed: 10 }],
}
const API_KEY: SessionUsage = { startedAt: 0, context: { window: 200_000 }, rateLimits: [] }

test(
  '給定訂閱帳號，當時間經過，則倒數 60 分鐘，剩 5 分鐘內變 warn 色並顯示到秒，過期顯示 expired（crit 色）',
  // The mock clock runs every 5 s git poll and 10 s redraw over an hour; CI runners need more than the 5 s default.
  { options: ALL_ON, timeoutMs: 20_000 },
  async ($, on) => {
    const clock = mock.clock(on)
    fakeEngine(on, {
      ownsClock: true,
      config: everySurface([['cache_countdown', '|', 'model']]),
      usage: SUBSCRIPTION,
    })
    await clock.set(NOW)

    // No request sent yet: hidden.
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
  },
)

test(
  '給定 API key（沒有 rate limit），當主對話送出請求，則倒數 5 分鐘、一開始就在門檻內（warn 色），子 agent 的請求不重新起算',
  { options: ALL_ON },
  async ($, on) => {
    const clock = mock.clock(on)
    fakeEngine(on, {
      ownsClock: true,
      config: everySurface([['cache_countdown']]),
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

    // The main conversation sending another request restarts the countdown.
    await sendEffort($, 'high')
    ui = await mountStatusline($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['Cache 5m0s'])
    await ui.unmount()
  },
)

test(
  '給定設定檔最上層寫了 cache_ttl_minutes 與 cache_warn_minutes，當畫 cache_countdown，則覆寫預設的 60/5/5 分鐘',
  { options: ALL_ON },
  async ($, on) => {
    const clock = mock.clock(on)
    fakeEngine(on, {
      ownsClock: true,
      config: {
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
  },
)

// Collect the system notifications ($.ui.notify) the mod sends and report that they were sent.
// Input: the test's on; returns: an array of each notification's text (read mid-test to see how many have arrived).
function collectNotifications(on: On) {
  const texts: string[] = []
  // Input: $ (unused), e (notification content); returns: { value: sent }.
  on('ui.notify', (_, e) => {
    texts.push(e.text)
    return { value: { isSent: true, channel: 'client' } }
  })
  return texts
}

// Send the "main conversation turn ended" event (give agentId only for a sub-agent's turn). Input: the test's $; returns: nothing.
async function endTurn($: Engine) {
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
}

test(
  '給定閒置中，當時間經過，則每 10 秒重繪倒數，剩 5 分鐘時發一則系統通知（每次請求只發一次），內容寫 repo 或目錄名稱',
  // The mock clock runs every 5 s git poll and 10 s redraw over an hour; CI runners need more than the 5 s default.
  { options: ALL_ON, timeoutMs: 20_000 },
  async ($, on) => {
    const clock = mock.clock(on)
    on('turn.complete', (_, e) => ({ text: e.answer }))
    fakeEngine(on, {
      ownsClock: true,
      config: everySurface([['cache_countdown']]),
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
    expect(notes).toEqual(['Cache expires in 5 minutes: project'])
    await clock.advance(4 * MINUTE)
    expect(notes).toHaveLength(1)

    // The next request restarts the count; notify once more when the threshold is reached.
    await sendEffort($, 'high')
    await endTurn($)
    await clock.advance(55 * MINUTE)
    expect(notes).toHaveLength(2)
    await ui.unmount()
  },
)

test(
  '給定這一輪還在跑（還沒 turn.complete）或快取壽命不比門檻長（API key 5 分鐘），當進入提醒時間，則不發通知',
  { options: ALL_ON },
  async ($, on) => {
    const clock = mock.clock(on)
    on('turn.complete', (_, e) => ({ text: e.answer }))
    const options = {
      ownsClock: true,
      config: everySurface([['cache_countdown']]),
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
  },
)
