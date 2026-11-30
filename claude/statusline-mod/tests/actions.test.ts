// 動作與按鈕的測試：有動作的元素文字後面多一個按鈕，按下後 `open` 收到替換好變數的目標。
// `open` 與 git 都由 helper 的假 engine 回答，opened 記下每次 `open` 的 argv。
import { expect, test } from 'claude-code/testing'

import { ALL_ON, everySurface, fakeEngine, rowTexts, mountStatusline, SURFACES } from './helper'

const REPO = {
  root: '/work/my-dotfiles',
  remote: 'git@github.com:leotsaiCode/my-dotfiles.git',
  status: '# branch.head feature/x\n',
}

test('給定內建預設動作，當畫狀態列並按下按鈕，則三個元素各有按鈕（branch 預設沒有），open 收到對應目標', async ($, on) => {
  const { opened } = fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['current_dir', 'repo_name', 'remote_repo_name', 'branch', 'model']]) },
    cwd: '/work/my-dotfiles/claude',
    repo: REPO,
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual([
      'claude 📁 my-dotfiles 📁 my-dotfiles ↗ feature/x Opus 4.5',
    ])
    for (const button of await ui.findAll({ type: 'Button' })) {
      await ui.press({ key: button.key ?? '' })
    }
    expect(opened).toEqual([
      ['open', '/work/my-dotfiles/claude'],
      ['open', '/work/my-dotfiles'],
      ['open', 'https://github.com/leotsaiCode/my-dotfiles'],
    ])
    opened.length = 0
    await ui.unmount()
  }
})

test('給定設定檔寫了 action、action_type、button，當畫狀態列並按下按鈕，則覆寫內建預設、換掉按鈕字元並替換變數', async ($, on) => {
  const { opened } = fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['branch', 'repo_name', 'current_dir', 'cost', 'model']]),
      elements: {
        branch: { action_type: 1, action: '{remote_url}/pulls' },
        repo_name: { action_type: 1, button: '*' },
        current_dir: { action_type: 0 },
        cost: { action_type: 1, action: 'https://console.anthropic.com/settings/cost' },
        model: { action_type: 2, action: '{repo_root}/docs/{branch}' },
      },
    },
    usage: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0.5 } },
    cwd: '/work/my-dotfiles/claude',
    repo: REPO,
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['feature/x ↗ my-dotfiles * claude $0.5000 ↗ Opus 4.5 📁'])
    for (const button of await ui.findAll({ type: 'Button' })) {
      await ui.press({ key: button.key ?? '' })
    }
    expect(opened).toEqual([
      ['open', 'https://github.com/leotsaiCode/my-dotfiles/pulls'],
      ['open', '/work/my-dotfiles'],
      ['open', 'https://console.anthropic.com/settings/cost'],
      ['open', '/work/my-dotfiles/docs/feature/x'],
    ])
    opened.length = 0
    await ui.unmount()
  }
})

test('給定沒有動作、類型不認得、目標空白、用到的變數是空的（沒有 origin）或元素不認得，當畫狀態列，則不畫按鈕', async ($, on) => {
  const options = { config: {} as unknown, repo: { root: '/work/app', status: '# branch.head main\n' } }
  fakeEngine(on, options)

  // model 的三種無效動作：沒有類型、類型不認得、目標空白（每個元素只能有一份設定，所以逐一換掉重畫）。
  for (const model of [
    { action: 'https://example.com' },
    { action_type: 3, action: 'https://example.com' },
    { action_type: 1, action: '  ' },
  ]) {
    options.config = {
      surfaces: ALL_ON,
      ...everySurface([['branch', 'repo_name', 'model', 'model', 'model', 'no_such']]),
      elements: {
        repo_name: { action: '{remote_url}/pulls' },
        model,
        no_such: { action_type: 1, action: 'https://example.com' },
      },
    }
    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['main app Opus 4.5 Opus 4.5 Opus 4.5 ?no_such'])
      expect(await ui.findAll({ type: 'Button' })).toEqual([])
      await ui.unmount()
    }
  }
})

test('給定前面的元素隱藏，當重繪，則按鈕 key 仍以設定檔的排與位置編號、唯一不換號，按得到同一個', async ($, on) => {
  const { opened } = fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([
        ['file_changes', '|', 'current_dir'],
        ['repo_name', '|', 'current_dir'],
      ]),
    },
    cwd: '/work/app/src',
    repo: { root: '/work/app', status: '# branch.head main\n' },
  })

  for (const surface of SURFACES) {
    for (let draw = 0; draw < 2; draw++) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['src 📁', 'app 📁 | src 📁'])
      const keys = (await ui.findAll({ type: 'Button' })).map(button => button.key)
      expect(keys).toEqual(['action-0-2', 'action-1-0', 'action-1-2'])
      await ui.press({ key: 'action-1-0' })
      await ui.unmount()
    }
  }
  expect(opened).toEqual(Array(SURFACES.length * 2).fill(['open', '/work/app']))
})
