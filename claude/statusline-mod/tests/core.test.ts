// Tests for the shared core: surface toggles, separator collapsing, unrecognized elements, color overrides, broken config files, re-reading the config file on every redraw.
// This ticket has only the model element group, so they are used as the elements under test.
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import {
  ALL_ON,
  everySurface,
  COLORS,
  SHARED_CONFIG_PATH,
  SURFACES,
  fakeEngine,
  mountBand,
  mountStatusline,
  rowTexts,
  sendEffort,
  textColors,
} from './helper'

test('給定 vscode 介面開啟，當畫提示框上方的狀態列，則不畫（vscode 改用 Pane）', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, { config: everySurface([['model']]) })

  const ui = await mountBand($, 'vscode')
  expect(await rowTexts(ui)).toEqual([])
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

// A model row configured for all four surfaces.
const MODEL_EVERYWHERE = {
  rows: { terminal: [['model']], desktop: [['model']], vscode: [['model']], mobile: [['model']] },
}

// Draw once on each of the four surfaces (vscode draws the Pane, the others draw above the prompt) and read the rows drawn on each surface.
// Input: the test's $; returns: surface -> each row's text.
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

  expect(await drawnOnEverySurface($)).toEqual({
    terminal: [],
    desktop: ['Opus 4.5'],
    vscode: ['Opus 4.5'],
    mobile: [],
  })
})

test(
  '給定只開 terminal 與 mobile，當各介面畫狀態列，則關閉的介面不論有沒有排都不畫',
  { options: { ...ALL_ON, show_on_desktop: false, show_on_vscode: false } },
  async ($, on) => {
    fakeEngine(on, { config: MODEL_EVERYWHERE })

    expect(await drawnOnEverySurface($)).toEqual({
      terminal: ['Opus 4.5'],
      desktop: [],
      vscode: [],
      mobile: ['Opus 4.5'],
    })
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
  fakeEngine(on, {
    config: { ...MODEL_EVERYWHERE, surfaces: { terminal: true, desktop: false, vscode: false, mobile: true } },
  })

  expect(await drawnOnEverySurface($)).toEqual({
    terminal: [],
    desktop: ['Opus 4.5'],
    vscode: ['Opus 4.5'],
    mobile: [],
  })
})

test(
  '給定排裡有隱藏的元素，當畫狀態列，則排頭排尾與連續的分隔符號收掉，整排空了就不畫',
  { options: ALL_ON },
  async ($, on) => {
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
  },
)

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

test(
  '給定元素寫了 color 覆寫，當畫狀態列，則字串改整個元素（字面文字與佔位）、color 物件不生效',
  { options: ALL_ON },
  async ($, on) => {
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
  },
)

// Usage with data only for cost and session time, so the default config's rows have something to draw.
const COST_USAGE = { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0.5 } }
// The rows the default config draws on each surface with this usage (terminal is off by default).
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

// A field of the wrong type in the statusline-mod section: only that field falls back to the default, and one log line naming the field is written.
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

test(
  '給定 model、branch、cost 的 color 寫成非字串（例如舊的 color 物件），當畫狀態列，則仍用預設顏色，每個欄位寫一行 log',
  { options: ALL_ON },
  async ($, on) => {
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
  },
)

// Config fragments with a wrongly typed nested field (or non-positive minutes): each should fall back to the default and write only one log line naming the field.
const WRONG_NESTED: Record<string, [unknown, string]> = {
  'cache_ttl_minutes.subscription 不是數字': [
    { cache_ttl_minutes: { subscription: '60' } },
    'cache_ttl_minutes.subscription',
  ],
  'cache_ttl_minutes.api_key 是 0': [{ cache_ttl_minutes: { api_key: 0 } }, 'cache_ttl_minutes.api_key'],
  'cache_warn_minutes 是負數': [{ cache_warn_minutes: -1 }, 'cache_warn_minutes'],
  'statusColors 不是物件': [
    { elements: { file_changes: { statusColors: '#ffffff' } } },
    'elements.file_changes.statusColors',
  ],
  'statusColors 的值不是字串': [
    { elements: { file_changes: { statusColors: { staged: 1 } } } },
    'elements.file_changes.statusColors.staged',
  ],
  'elements.<名稱> 不是物件': [{ elements: { model: '#ffffff' } }, 'elements.model'],
}

for (const [name, [config, field]] of Object.entries(WRONG_NESTED)) {
  test(`給定 ${name}，當畫狀態列，則該欄位用預設並只寫一行指名 ${field} 的 log`, async ($, on) => {
    const { logs } = fakeEngine(on, {
      config: { rows: { desktop: [['model', 'file_changes', 'cache_countdown']] }, ...(config as object) },
      repo: { root: '/work/app', status: '# branch.head dev\n1 M. N... 100644 100644 100644 aaa bbb a.txt\n' },
    })
    // Time is frozen at 0 and the request is also sent at 0: with an API key (no rate limit) the default cache lifetime is 5 minutes and the reminder threshold is 5 minutes -> warn color.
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
  // Filter closure: input a path; returns whether it is statusline.json or colors.json in the old plugin directory.
  expect(reads.filter(path => /\/(statusline|colors)\.json$/.test(path))).toEqual([])
})

test('給定排裡有不是字串的項目，當畫狀態列，則畫成 crit 色的 ?，每個位置只寫一行指出排與位置的 log', async ($, on) => {
  const { logs } = fakeEngine(on, { config: { rows: { desktop: [['model'], ['model', { type: 'model' }, null]] } } })

  for (let redraw = 0; redraw < 2; redraw++) {
    const ui = await mountBand($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['Opus 4.5', 'Opus 4.5 ? ?'])
    expect((await textColors(ui)).slice(-2)).toEqual([
      ['?', COLORS.crit],
      ['?', COLORS.crit],
    ])
    await ui.unmount()
  }
  expect(logs).toHaveLength(2)
  expect(logs[0]).toMatch(/rows\.desktop.*row 2 item 2/)
  expect(logs[1]).toMatch(/rows\.desktop.*row 2 item 3/)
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

test(
  'Given only USERPROFILE is set (Windows, no HOME), when the statusline draws, then it still reads the shared config',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, { config: MODEL_EVERYWHERE, homeVar: 'USERPROFILE' })

    expect((await drawnOnEverySurface($)).desktop).toEqual(['Opus 4.5'])
  },
)

test('Given the shared config file is unchanged, when the statusline redraws, then the file is read only once', async ($, on) => {
  const options = { config: { rows: { desktop: [['model']] } } as unknown }
  const { reads } = fakeEngine(on, options)
  const sharedReads = () => reads.filter(path => path === SHARED_CONFIG_PATH).length

  for (let redraw = 0; redraw < 3; redraw++) {
    const ui = await mountBand($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['Opus 4.5'])
    await ui.unmount()
  }
  expect(sharedReads()).toBe(1)

  options.config = { rows: { desktop: [['model', 'model']] } }
  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['Opus 4.5 Opus 4.5'])
  await ui.unmount()
  expect(sharedReads()).toBe(2)
})
