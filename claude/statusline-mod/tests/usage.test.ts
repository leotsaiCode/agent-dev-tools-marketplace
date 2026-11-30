// 用量這組元素（context、花費、rate limit、session 時間、上一輪 token）的測試。
// session 用量由 fakeEngine 的 usage 選項提供，每輪結束事件由測試自己送出。
import type { ModelUsage, SessionUsage } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { ALL_ON, everySurface, COLORS, fakeEngine, mountBand, mountStatusline, PLAIN_COST, rowTexts, SURFACES, textColors } from './helper'

// 只有 context 讀數的用量，方便各測試覆寫其中幾欄。
// 輸入：context 的 tokens 與 percent；回傳：SessionUsage。
function contextUsage(tokens: number, percent: number): SessionUsage {
  return { startedAt: 0, context: { tokens, window: 200_000, percent }, rateLimits: [] }
}

test('給定不同的 context 使用率，當畫 context_used_percentage，則數值依 60/80 門檻變色、字面文字用 label 色', async ($, on) => {
  const options = {
    config: { surfaces: ALL_ON, ...everySurface([['context_used_percentage']]) },
    usage: contextUsage(0, 0),
  }
  fakeEngine(on, options)
  const cases = [
    { percent: 42, color: '#93AD7E' },
    { percent: 60, color: '#de8536' },
    { percent: 79, color: '#de8536' },
    { percent: 80, color: '#d23a3a' },
  ]

  for (const { percent, color } of cases) {
    options.usage = contextUsage(1000, percent)
    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual([`Ctx ${percent}%`])
      expect(await textColors(ui)).toEqual([
        ['Ctx ', COLORS.label],
        [String(percent), color],
        ['%', COLORS.label],
      ])
      await ui.unmount()
    }
  }
})

test('給定門檻元素寫了 color 覆寫，當畫狀態列，則物件覆寫 ok/warn/crit/label，字串只改標籤、數值仍依門檻', async ($, on) => {
  // 每個元素只能有一份設定，所以物件與字串兩種 color 逐一換上重畫。
  const withColor = (color: unknown) => ({
    surfaces: ALL_ON,
    ...everySurface([['context_used_percentage']]),
    elements: { context_used_percentage: { color } },
  })
  const options = { config: withColor({ warn: '#ffff00', label: '#ffffff' }), usage: contextUsage(1000, 70) }
  fakeEngine(on, options)

  const byPart = await mountBand($, 'desktop')
  expect(await textColors(byPart)).toEqual([
    ['Ctx ', '#ffffff'],
    ['70', '#ffff00'],
    ['%', '#ffffff'],
  ])
  await byPart.unmount()

  options.config = withColor('#0000ff')
  const single = await mountBand($, 'desktop')
  expect(await textColors(single)).toEqual([
    ['Ctx ', '#0000ff'],
    ['70', COLORS.warn],
    ['%', '#0000ff'],
  ])
  await single.unmount()
})

test('給定 context 讀數與花費，當畫 context_tokens 與 cost，則 token 用經典狀態列的格式、cost 顯示到小數四位', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['context_tokens', '|', 'cost']]), elements: PLAIN_COST },
    usage: { ...contextUsage(45_678, 23), cost: { usd: 1.5 } },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['(45.6k input tokens) | $1.5000'])
    expect(await textColors(ui)).toContainEqual(['1.5000', '#af5fff'])
    expect(await textColors(ui)).toContainEqual(['$', COLORS.label])
    await ui.unmount()
  }
})

// 測試用的「現在」與時間單位（毫秒）。
const NOW = Date.UTC(2026, 9, 24, 12, 0, 0)
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// 把「現在之後多久」轉成 rate limit 的 resetsAt（ISO 8601）。
// 輸入：毫秒；回傳：ISO 字串。
function resetsIn(ms: number) {
  return new Date(NOW + ms).toISOString()
}

test('給定 five_hour、seven_day 的 rate limit，當畫狀態列，則顯示使用率與重置倒數並依門檻變色', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['five_hour', '|', 'seven_day']]) },
    now: NOW,
    usage: {
      startedAt: 0,
      context: { window: 200_000 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 30, resetsAt: resetsIn(2 * HOUR + 10 * MINUTE + 30_000) },
        { kind: 'seven_day', percentUsed: 85, resetsAt: resetsIn(3 * DAY + 5 * HOUR) },
      ],
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['5h 30% (in 2h10m) | 7d 85% (in 3d5h)'])
    const colors = await textColors(ui)
    expect(colors.slice(0, 7)).toEqual([
      ['5h ', COLORS.label],
      ['30', '#93AD7E'],
      ['%', COLORS.label],
      [' ', COLORS.label],
      ['(in ', COLORS.label],
      ['2h10m', COLORS.label],
      [')', COLORS.label],
    ])
    expect(colors).toContainEqual(['85', '#d23a3a'])
    await ui.unmount()
  }
})

test('給定 rate limit 沒有重置時間、已過重置時間或沒有該視窗的資料，當畫狀態列，則分別不畫倒數、顯示 now、隱藏', async ($, on) => {
  const options = {
    config: { surfaces: ALL_ON, ...everySurface([['five_hour', '|', 'seven_day']]) },
    now: NOW,
    usage: {
      startedAt: 0,
      context: { window: 200_000 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 61, resetsAt: resetsIn(-MINUTE) },
        { kind: 'seven_day', percentUsed: 7 },
      ],
    } as SessionUsage,
  }
  fakeEngine(on, options)

  let ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['5h 61% (in now) | 7d 7%'])
  await ui.unmount()

  options.usage = { ...options.usage, rateLimits: [{ kind: 'seven_day', percentUsed: 45, resetsAt: resetsIn(45 * MINUTE) }] }
  ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['7d 45% (in 45m)'])
  await ui.unmount()
})

test('給定 session 已開始一段時間，當畫 session_duration，則顯示 session 開始到現在多久', async ($, on) => {
  const options = {
    config: { surfaces: ALL_ON, ...everySurface([['session_duration']]) },
    now: NOW,
    usage: { startedAt: NOW - (HOUR + 5 * MINUTE + 30_000), context: { window: 200_000 }, rateLimits: [] },
  }
  fakeEngine(on, options)

  let ui = await mountBand($, 'terminal')
  expect(await rowTexts(ui)).toEqual(['Session: 1h5m'])
  expect(await textColors(ui)).toEqual([
    ['Session: ', COLORS.label],
    ['1h5m', COLORS.label],
  ])
  await ui.unmount()

  options.usage = { ...options.usage, startedAt: NOW - 5 * MINUTE }
  ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Session: 5m'])
  await ui.unmount()

  // 超過一天時照經典狀態列，小時不進位成天。
  options.usage = { ...options.usage, startedAt: NOW - (26 * HOUR + 5 * MINUTE) }
  const pane = await mountStatusline($, 'vscode')
  expect(await rowTexts(pane)).toEqual(['Session: 26h5m'])
  await pane.unmount()
})

// 送一次「一輪對話結束」事件，帶著這一輪的 token 用量。
// 輸入：測試的 $、四個 token 欄位（API 原名）、agentId（子 agent 的那一輪才給）；回傳：無。
async function sendTurn($: Engine, usage: ModelUsage, agentId?: string) {
  await $.turn.complete({
    answer: '',
    durationMs: 1000,
    isAborted: false,
    turnId: 'turn-1',
    reason: 'answer',
    usage: { ...usage, model: 'claude-opus-4-5' },
    ...(agentId === undefined ? {} : { agentId }),
  })
}

test('給定上一輪 token 元素，當還沒有任何一輪結束或一輪剛結束，則先隱藏、結束後立即更新，子 agent 的那一輪不算', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['input_tokens', '|', 'cache_read_tokens', 'cache_hit_rate', '|', 'output_tokens', '|', 'model']]) },
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Opus 4.5'])

  await sendTurn($, {
    input_tokens: 1234,
    cache_read_input_tokens: 30_000,
    cache_creation_input_tokens: 500,
    output_tokens: 4567,
  })
  expect(await rowTexts(ui)).toEqual(['Input: 1.2k tok | Cache: 30.0k tok (95%) | Output: 4.5k tok | Opus 4.5'])
  expect(await textColors(ui)).toContainEqual(['4.5k', COLORS.label])

  await sendTurn($, { input_tokens: 1, cache_read_input_tokens: 1, cache_creation_input_tokens: 1, output_tokens: 1 }, 'agent-1')
  expect(await rowTexts(ui)).toEqual(['Input: 1.2k tok | Cache: 30.0k tok (95%) | Output: 4.5k tok | Opus 4.5'])
  await ui.unmount()
})

test('給定狀態列已畫出，當 session.measure（context、花費、rate limit 變動），則立即重繪', async ($, on) => {
  const options = {
    config: { surfaces: ALL_ON, ...everySurface([['context_used_percentage', '|', 'cost']]), elements: PLAIN_COST },
    usage: { ...contextUsage(1000, 10), cost: { usd: 0.01 } } as SessionUsage,
  }
  fakeEngine(on, options)
  on('session.measure', (_, e) => ({ changed: e.changed }))

  const ui = await mountBand($, 'terminal')
  expect(await rowTexts(ui)).toEqual(['Ctx 10% | $0.0100'])

  options.usage = { ...contextUsage(150_000, 75), cost: { usd: 0.5 } }
  await $.session.measure({
    context: options.usage.context,
    rateLimits: [],
    cost: { usd: 0.5 },
    changed: ['context', 'cost'],
  })
  expect(await rowTexts(ui)).toEqual(['Ctx 75% | $0.5000'])
  await ui.unmount()
})

test('給定 context 還沒有讀數、沒有花費，當畫狀態列，則這些元素隱藏、分隔符號跟著收掉', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['context_used_percentage', '|', 'context_tokens', '|', 'cost', '|', 'model']]),
    },
  })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Opus 4.5'])
  await ui.unmount()
})

test('給定上一輪的快取用量，當畫 cache_read_tokens 與 cache_hit_rate，則前者只顯示 token 數、後者依反向門檻（預設 80/60）變色、分母是 0 時隱藏', async ($, on) => {
  fakeEngine(on, { config: { surfaces: ALL_ON, ...everySurface([['cache_read_tokens', '|', 'cache_hit_rate']]) } })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const ui = await mountBand($, 'desktop')
  const cases = [
    { read: 850, color: COLORS.ok },
    { read: 800, color: COLORS.warn },
    { read: 700, color: COLORS.warn },
    { read: 600, color: COLORS.crit },
    { read: 400, color: COLORS.crit },
  ]

  for (const { read, color } of cases) {
    await sendTurn($, { input_tokens: 1000 - read, cache_read_input_tokens: read, cache_creation_input_tokens: 0, output_tokens: 1 })
    const percent = String(read / 10)
    expect(await rowTexts(ui)).toEqual([`Cache: ${read} tok | (${percent}%)`])
    expect(await textColors(ui)).toContainEqual([percent, color])
  }

  await sendTurn($, { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 1 })
  expect(await rowTexts(ui)).toEqual(['Cache: 0 tok'])
  await ui.unmount()
})

test('給定 elements.<名稱>.thresholds，當畫門檻元素，則用量類 ≥ crit 為 crit、≥ warn 為 warn，cache_hit_rate ≤ crit 為 crit、≤ warn 為 warn', async ($, on) => {
  const options = {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['context_used_percentage', 'five_hour', 'seven_day', 'cache_hit_rate']]),
      elements: {
        context_used_percentage: { thresholds: { warn: 30, crit: 50 } },
        five_hour: { thresholds: { warn: 30, crit: 50 } },
        seven_day: { thresholds: { warn: 30, crit: 50 } },
        cache_hit_rate: { thresholds: { warn: 50, crit: 30 } },
      },
    },
    usage: contextUsage(0, 0),
  }
  fakeEngine(on, options)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const ui = await mountBand($, 'desktop')
  const cases = [
    { percent: 20, used: COLORS.ok, hit: COLORS.crit },
    { percent: 30, used: COLORS.warn, hit: COLORS.crit },
    { percent: 40, used: COLORS.warn, hit: COLORS.warn },
    { percent: 50, used: COLORS.crit, hit: COLORS.warn },
    { percent: 60, used: COLORS.crit, hit: COLORS.ok },
  ]

  for (const { percent, used, hit } of cases) {
    options.usage = {
      ...contextUsage(1000, percent),
      rateLimits: [
        { kind: 'five_hour', percentUsed: percent },
        { kind: 'seven_day', percentUsed: percent },
      ],
    }
    await sendTurn($, { input_tokens: 100 - percent, cache_read_input_tokens: percent, cache_creation_input_tokens: 0, output_tokens: 1 })
    const text = String(percent)
    expect(await rowTexts(ui)).toEqual([`Ctx ${text}% 5h ${text}% 7d ${text}% (${text}%)`])
    // filter 的閉包：輸入 [文字, 顏色]；回傳是不是數值那段。
    const numbers = (await textColors(ui)).filter(([part]) => part === text)
    expect(numbers).toEqual([[text, used], [text, used], [text, used], [text, hit]])
  }
  await ui.unmount()
})

test('給定門檻值不是數字，當畫門檻元素，則該切點退回預設並寫一行 log', async ($, on) => {
  const { logs } = fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['context_used_percentage']]),
      elements: { context_used_percentage: { thresholds: { warn: '30', crit: 50 } } },
    },
    usage: contextUsage(1000, 40),
  })

  const ui = await mountBand($, 'desktop')
  expect(await textColors(ui)).toContainEqual(['40', COLORS.ok])
  expect(logs).toHaveLength(1)
  expect(logs[0]).toContain('elements.context_used_percentage.thresholds.warn')
  await ui.unmount()
})
