// 共用核心的測試：介面開關、分隔符號收合、不認得的元素、color 覆寫、設定檔壞掉、每次重繪重讀設定檔。
// 這張 ticket 只有 model 那組元素，所以拿它們當受測元素。
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { ALL_ON, everySurface, COLORS, SHARED_CONFIG_PATH, SURFACES, fakeEngine, mountBand, mountStatusline, rowTexts, sendEffort, textColors } from './helper'

test('給定 vscode 介面開啟，當畫提示框上方的狀態列，則不畫（vscode 改用 Pane）', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, { config: everySurface([['model']]) })

  const ui = await mountBand($, 'vscode')
  expect(await rowTexts(ui)).toEqual([])
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

// 四個介面都有一排 model 的設定。
const MODEL_EVERYWHERE = { rows: { terminal: [['model']], desktop: [['model']], vscode: [['model']], mobile: [['model']] } }

// 在四個介面各畫一次（vscode 畫 Pane，其他畫提示框上方），讀出每個介面畫出的排。
// 輸入：測試的 $；回傳：介面 → 每排文字。
async function drawnOnEverySurface($: Engine) {
  const drawn: Record<string, string[]> = {}
  for (const surface of [...SURFACES, 'mobile'] as const) {
    const ui = surface === 'mobile' ? await mountBand($, surface) : await mountStatusline($, surface)
    drawn[surface] = await rowTexts(ui)
    await ui.unmount()
  }
  return drawn
}

test('給定沒有設定介面開關，當各介面畫狀態列，則用預設值：desktop、vscode 畫，terminal、mobile 不畫', async ($, on) => {
  fakeEngine(on, { config: MODEL_EVERYWHERE })

  expect(await drawnOnEverySurface($)).toEqual({ terminal: [], desktop: ['Opus 4.5'], vscode: ['Opus 4.5'], mobile: [] })
})

test(
  '給定只開 terminal 與 mobile，當各介面畫狀態列，則關閉的介面不論有沒有排都不畫',
  { options: { show_on_desktop: false, show_on_vscode: false, show_on_terminal: true, show_on_mobile: true } },
  async ($, on) => {
    fakeEngine(on, { config: MODEL_EVERYWHERE })

    expect(await drawnOnEverySurface($)).toEqual({ terminal: ['Opus 4.5'], desktop: [], vscode: [], mobile: ['Opus 4.5'] })
  },
)

test('給定介面開關開著但該介面沒有排，當畫狀態列，則不畫、不寫 log', { options: ALL_ON }, async ($, on) => {
  const { logs } = fakeEngine(on, { config: { rows: { desktop: [['model']] } } })

  const ui = await mountBand($, 'mobile')
  expect(await rowTexts(ui)).toEqual([])
  await ui.unmount()
  expect(logs).toEqual([])
})

test('給定共用設定檔寫了舊的 surfaces 物件，當各介面畫狀態列，則不認得它、照介面開關畫', async ($, on) => {
  fakeEngine(on, { config: { ...MODEL_EVERYWHERE, surfaces: { terminal: true, desktop: false, vscode: false, mobile: true } } })

  expect(await drawnOnEverySurface($)).toEqual({ terminal: [], desktop: ['Opus 4.5'], vscode: ['Opus 4.5'], mobile: [] })
})

test('給定排裡有隱藏的元素，當畫狀態列，則排頭排尾與連續的分隔符號收掉，整排空了就不畫', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: {
      ...everySurface([
        ['|', 'effort', '|', 'model', '|', 'effort', '|', '|', 'model', '|'],
        ['effort', '|', 'effort'],
        ['|'],
        ['model', 'model'],
      ]),
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountBand($, surface)
    const expected = surface === 'vscode' ? [] : ['Opus 4.5 | Opus 4.5', 'Opus 4.5 Opus 4.5']
    expect(await rowTexts(ui)).toEqual(expected)
    await ui.unmount()
  }
})

test('給定排裡有不認得的元素名稱，當畫狀態列，則顯示成 ?名稱', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: everySurface([['model', '|', 'no_such', 'typo_x']]),
  })

  for (const surface of SURFACES) {
    const ui = await mountBand($, surface)
    const expected = surface === 'vscode' ? [] : ['Opus 4.5 | ?no_such ?typo_x']
    expect(await rowTexts(ui)).toEqual(expected)
    await ui.unmount()
  }
})

test('給定元素寫了 color 覆寫，當畫狀態列，則字串改整個元素（字面文字與佔位）、color 物件不生效', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: {
      ...everySurface([['model'], ['effort'], ['model_with_effort']]),
      elements: {
        model: { color: '#111111' },
        effort: { color: { high: '#222222', low: '#999999' } },
        model_with_effort: { color: '#333333' },
      },
    },
  })
  await sendEffort($, 'high')

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await textColors(ui)).toEqual([
      ['Opus 4.5', '#111111'],
      ['[', COLORS.label],
      ['high', COLORS.warn],
      [']', COLORS.label],
      ...['Opus 4.5', ' ', '[', 'high', ']'].map(text => [text, '#333333']),
    ])
    await ui.unmount()
  }
})

// 只有花費與 session 時間有資料的用量，讓預設設定的排畫得出東西。
const COST_USAGE = { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0.5 } }
// 這份用量下，預設設定在各介面畫出的排（terminal 預設關閉）。
const DEFAULT_DRAWN = { terminal: [], desktop: ['$0.5000 Session: 0m'], vscode: ['$0.5000 Session: 0m'] }

test('給定共用設定檔不存在，當各介面畫狀態列，則照預設設定畫、不寫 log', async ($, on) => {
  const { logs } = fakeEngine(on, { usage: COST_USAGE })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(DEFAULT_DRAWN[surface])
    await ui.unmount()
  }
  expect(logs).toEqual([])
})

const BROKEN_FILES = {
  JSON語法錯誤: '{ not json',
  不是物件: '[]',
  'statusline-mod 段不是物件': { 'statusline-mod': [['model']] },
}

for (const [name, sharedFile] of Object.entries(BROKEN_FILES)) {
  test(`給定共用設定檔壞掉（${name}），當各介面畫狀態列，則照預設設定畫，只寫一行指出路徑的 log`, async ($, on) => {
    const { logs } = fakeEngine(on, { sharedFile, usage: COST_USAGE })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(DEFAULT_DRAWN[surface])
      await ui.unmount()
    }
    expect(logs).toHaveLength(1)
    expect(logs[0]).toContain(SHARED_CONFIG_PATH)
  })
}

test('給定共用設定檔裡其他 plugin 的鍵壞掉，當畫狀態列，則照 statusline-mod 那段畫、不寫 log', async ($, on) => {
  const { logs } = fakeEngine(on, {
    sharedFile: { 'blast-radius-whitelist-mod': 'garbage', 'statusline-mod': { rows: { desktop: [['model']] } } },
  })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Opus 4.5'])
  await ui.unmount()
  expect(logs).toEqual([])
})

test('給定只覆寫 rows.vscode，當各介面畫狀態列，則 vscode 整個換成新的排、desktop 保留預設的排', async ($, on) => {
  fakeEngine(on, { config: { rows: { vscode: [['model']] } }, usage: COST_USAGE })

  const band = await mountBand($, 'desktop')
  expect(await rowTexts(band)).toEqual(DEFAULT_DRAWN.desktop)
  await band.unmount()

  const pane = await mountStatusline($, 'vscode')
  expect(await rowTexts(pane)).toEqual(['Opus 4.5'])
  await pane.unmount()
})

test('給定只覆寫一個顏色，當畫狀態列，則只有那個顏色改變、其他顏色保留預設', async ($, on) => {
  fakeEngine(on, { config: { rows: { desktop: [['model', 'effort']] }, colors: { warn: '#123456' } } })
  await sendEffort($, 'high')

  const ui = await mountBand($, 'desktop')
  expect(await textColors(ui)).toEqual([
    ['Opus 4.5', COLORS.model],
    ['[', COLORS.label],
    ['high', '#123456'],
    [']', COLORS.label],
  ])
  await ui.unmount()
})

// statusline-mod 段裡某個欄位型別錯：只有那個欄位退回預設，並寫一行指名欄位的 log。
const WRONG_FIELDS = {
  'rows 不是物件': { rows: [['model']] },
  'rows.desktop 不是陣列': { rows: { desktop: 'model' } },
  'rows.desktop 的排不是陣列': { rows: { desktop: ['model'] } },
}

for (const [name, config] of Object.entries(WRONG_FIELDS)) {
  test(`給定 ${name}，當畫狀態列，則該欄位用預設、其他欄位照常，並寫一行指名欄位的 log`, async ($, on) => {
    const { logs } = fakeEngine(on, { config: { ...config, colors: { label: '#123456' } }, usage: COST_USAGE })

    const ui = await mountBand($, 'desktop')
    expect(await rowTexts(ui)).toEqual(DEFAULT_DRAWN.desktop)
    expect(await textColors(ui)).toContainEqual(['Session: ', '#123456'])
    await ui.unmount()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatch(/rows/)
  })
}

test('給定 model、branch、cost 的 color 寫成非字串（例如舊的 color 物件），當畫狀態列，則仍用預設顏色，每個欄位寫一行 log', { options: ALL_ON }, async ($, on) => {
  const oldColor = { label: '#ffffff' }
  const { logs } = fakeEngine(on, {
    config: {
      ...everySurface([['model', 'branch', 'cost']]),
      elements: { model: { color: oldColor }, branch: { color: oldColor }, cost: { color: 42 } },
    },
    usage: COST_USAGE,
    repo: { root: '/work/app', status: '# branch.head dev\n' },
  })

  for (let redraw = 0; redraw < 2; redraw++) {
    const ui = await mountBand($, 'desktop')
    expect(await textColors(ui)).toEqual([
      ['Opus 4.5', COLORS.model],
      ['dev', COLORS.branch],
      ['$', COLORS.cost],
      ['0.5000', COLORS.cost],
    ])
    await ui.unmount()
  }
  expect(logs).toHaveLength(3)
  expect(logs[0]).toContain('elements.model.color')
  expect(logs[1]).toContain('elements.branch.color')
  expect(logs[2]).toContain('elements.cost.color')
})

// 巢狀欄位型別錯（或分鐘數不是正數）的設定片段：每個都該退回預設、只寫一行指名欄位的 log。
const WRONG_NESTED: Record<string, [unknown, string]> = {
  'cache_ttl_minutes.subscription 不是數字': [{ cache_ttl_minutes: { subscription: '60' } }, 'cache_ttl_minutes.subscription'],
  'cache_ttl_minutes.api_key 是 0': [{ cache_ttl_minutes: { api_key: 0 } }, 'cache_ttl_minutes.api_key'],
  'cache_warn_minutes 是負數': [{ cache_warn_minutes: -1 }, 'cache_warn_minutes'],
  'statusColors 不是物件': [{ elements: { file_changes: { statusColors: '#ffffff' } } }, 'elements.file_changes.statusColors'],
  'statusColors 的值不是字串': [{ elements: { file_changes: { statusColors: { staged: 1 } } } }, 'elements.file_changes.statusColors.staged'],
  'elements.<名稱> 不是物件': [{ elements: { model: '#ffffff' } }, 'elements.model'],
}

for (const [name, [config, field]] of Object.entries(WRONG_NESTED)) {
  test(`給定 ${name}，當畫狀態列，則該欄位用預設並只寫一行指名 ${field} 的 log`, async ($, on) => {
    const { logs } = fakeEngine(on, {
      config: { rows: { desktop: [['model', 'file_changes', 'cache_countdown']] }, ...(config as object) },
      repo: { root: '/work/app', status: '# branch.head dev\n1 M. N... 100644 100644 100644 aaa bbb a.txt\n' },
    })
    // 時間停在 0，請求也在 0 送出：API key（沒有 rate limit）的預設快取壽命 5 分鐘、提醒門檻 5 分鐘 → warn 色。
    await sendEffort($, 'high')

    for (let redraw = 0; redraw < 2; redraw++) {
      const ui = await mountBand($, 'desktop')
      expect(await textColors(ui)).toEqual([
        ['Opus 4.5', COLORS.model],
        ['●', COLORS.label],
        ['1', COLORS.staged],
        ['Cache ', COLORS.label],
        ['5m0s', COLORS.warn],
      ])
      await ui.unmount()
    }
    expect(logs).toHaveLength(1)
    expect(logs[0]).toContain(`statusline-mod.${field} `)
  })
}

test('給定 cache_warn_minutes 不是數字、colors 不是物件，當畫狀態列，則這兩個欄位用預設，各寫一行 log', async ($, on) => {
  const { logs } = fakeEngine(on, {
    config: { rows: { desktop: [['model']] }, colors: '#ffffff', cache_warn_minutes: 'soon' },
  })

  const ui = await mountBand($, 'desktop')
  expect(await textColors(ui)).toEqual([['Opus 4.5', COLORS.model]])
  await ui.unmount()
  expect(logs).toHaveLength(2)
  expect(logs.join('\n')).toMatch(/colors/)
  expect(logs.join('\n')).toMatch(/cache_warn_minutes/)
})

test('給定舊格式的 <介面>_rows，當畫狀態列，則不再讀取、照預設設定畫', async ($, on) => {
  const { reads } = fakeEngine(on, { config: { desktop_rows: [['model']] }, usage: COST_USAGE })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(DEFAULT_DRAWN.desktop)
  await ui.unmount()
  // filter 的閉包：輸入路徑；回傳它是不是舊版 plugin 目錄的 statusline.json 或 colors.json。
  expect(reads.filter(path => /\/(statusline|colors)\.json$/.test(path))).toEqual([])
})

test('給定排裡有不是字串的項目，當畫狀態列，則畫成 crit 色的 ?，每個位置只寫一行指出排與位置的 log', async ($, on) => {
  const { logs } = fakeEngine(on, { config: { rows: { desktop: [['model'], ['model', { type: 'model' }, null]] } } })

  for (let redraw = 0; redraw < 2; redraw++) {
    const ui = await mountBand($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['Opus 4.5', 'Opus 4.5 ? ?'])
    expect((await textColors(ui)).slice(-2)).toEqual([['?', COLORS.crit], ['?', COLORS.crit]])
    await ui.unmount()
  }
  expect(logs).toHaveLength(2)
  expect(logs[0]).toMatch(/rows\.desktop.*第 2 排第 2 個/)
  expect(logs[1]).toMatch(/rows\.desktop.*第 2 排第 3 個/)
})

test('給定設定檔在兩次重繪之間被改，當再次重繪，則重新讀設定檔並畫出新內容', { options: ALL_ON }, async ($, on) => {
  const options = { config: everySurface([['model']]) as unknown }
  fakeEngine(on, options)

  const before = await mountBand($, 'desktop')
  expect(await rowTexts(before)).toEqual(['Opus 4.5'])
  await before.unmount()

  options.config = everySurface([['model', '|', 'oops']])
  const after = await mountBand($, 'desktop')
  expect(await rowTexts(after)).toEqual(['Opus 4.5 | ?oops'])
  await after.unmount()
})
