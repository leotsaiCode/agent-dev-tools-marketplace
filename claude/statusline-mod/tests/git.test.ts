// Tests for the git elements (current_dir, repo_name, remote_repo_name, branch, file_changes).
// git commands are always answered by the helper's fake engine based on options.repo; the real repo is never touched.
// current_dir, repo_name, remote_repo_name have built-in default actions (#30), with a button character 📁 or ↗ after the text.
import { expect, mock, test } from 'claude-code/testing'

import {
  ALL_ON,
  everySurface,
  COLORS,
  fakeEngine,
  mountBand,
  mountStatusline,
  rowTexts,
  SURFACES,
  textColors,
} from './helper'

// Branch main, staged 2, modified 1 (one file has both), untracked 3.
const DIRTY_STATUS = [
  '# branch.oid 1234567',
  '# branch.head main',
  '1 M. N... 100644 100644 100644 aaa bbb staged.txt',
  '1 MM N... 100644 100644 100644 aaa bbb both.txt',
  '? new1.txt',
  '? new2.txt',
  '? dir/new3.txt',
  '',
].join('\n')

const ALL_GIT = ['current_dir', 'repo_name', 'remote_repo_name', 'branch', 'file_changes']

test('給定在 repo 裡，當畫五個 git 元素，則以經典狀態列的格式與顏色畫出', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: everySurface(ALL_GIT.map(name => [name])),
    cwd: '/work/my-dotfiles/claude',
    repo: {
      root: '/work/my-dotfiles',
      remote: 'git@github.com:leotsaiCode/my-dotfiles.git',
      status: DIRTY_STATUS,
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['claude 📁', 'my-dotfiles 📁', 'my-dotfiles ↗', 'main', '●2 ~1 ?3'])
    // Literal text (●, staged, spaces between segments...) uses the label color, counts use their own colors; buttons are not Text and are not covered here.
    expect(await textColors(ui)).toEqual([
      ['claude', '#8c9099'],
      ['my-dotfiles', '#8c9099'],
      ['my-dotfiles', '#8c9099'],
      ['main', '#00bcd4'],
      ['●', COLORS.label],
      ['2', '#00a000'],
      [' ', COLORS.label],
      ['~', COLORS.label],
      ['1', '#c4a000'],
      [' ', COLORS.label],
      ['?', COLORS.label],
      ['3', '#5fe611'],
    ])
    await ui.unmount()
  }
})

test(
  '給定部分檔案狀態數量為 0，當畫 file_changes，則不畫數量為 0 的部分、statusColors 可分別覆寫',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, {
      config: {
        ...everySurface([['branch', '|', 'file_changes']]),
        elements: { file_changes: { statusColors: { staged: '#111111', untracked: '#333333' } } },
      },
      repo: {
        root: '/work/app',
        status: '# branch.head dev\n1 .M N... 100644 100644 100644 aaa bbb a.txt\n? b.txt\n',
      },
    })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['dev | ~1 ?1'])
      expect(await textColors(ui)).toEqual([
        ['dev', '#00bcd4'],
        ['|', undefined],
        ['~', COLORS.label],
        ['1', '#c4a000'],
        [' ', COLORS.label],
        ['?', COLORS.label],
        ['1', '#333333'],
      ])
      await ui.unmount()
    }
  },
)

test(
  '給定沒有變更且是 detached HEAD，當畫狀態列，則 file_changes 隱藏、排尾分隔符號收掉，分支顯示 HEAD',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, {
      config: everySurface([['branch', '|', 'file_changes']]),
      repo: { root: '/work/app', status: '# branch.oid 1234567\n# branch.head (detached)\n' },
    })

    const ui = await mountBand($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['HEAD'])
    await ui.unmount()
  },
)

test(
  '給定 HTTPS remote，當畫 remote_repo_name 與 repo_name 並按下 remote 按鈕，則顯示去掉 .git 的 repo、按鈕打開 owner/repo 網址，repo_name 是 toplevel 目錄名稱',
  { options: ALL_ON },
  async ($, on) => {
    const { opened } = fakeEngine(on, {
      config: everySurface([['repo_name', '|', 'remote_repo_name']]),
      repo: {
        root: '/work/local-name',
        remote: 'https://gitlab.com/team/project.git',
        status: '# branch.head main\n',
      },
    })

    const ui = await mountBand($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['local-name 📁 | project ↗'])
    const buttons = await ui.findAll({ type: 'Button' })
    await ui.press({ key: buttons.at(-1)?.key ?? '' })
    expect(opened).toEqual([['open', 'https://gitlab.com/team/project']])
    await ui.unmount()
  },
)

test('給定 repo 沒有 origin，當畫 remote_repo_name，則隱藏', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: everySurface([['repo_name', '|', 'remote_repo_name']]),
    repo: { root: '/work/local-name', status: '# branch.head main\n' },
  })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['local-name 📁'])
  await ui.unmount()
})

test('給定切換分支或改檔案，當重繪，則 5 秒內反映到畫面、5 秒前仍用快取', { options: ALL_ON }, async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const repo = { root: '/work/app', status: '# branch.head main\n' }
  fakeEngine(on, {
    ownsClock: true,
    config: everySurface([['branch', '|', 'file_changes']]),
    repo,
  })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['main'])

  repo.status = '# branch.head feature\n? new.txt\n'
  await clock.advance(4999)
  expect(await rowTexts(ui)).toEqual(['main'])
  await clock.advance(1)
  expect(await rowTexts(ui)).toEqual(['feature | ?1'])
  await ui.unmount()
})

test(
  '給定 repo 已改變，當一輪對話結束（turn.complete），則立即重取 git、不必等 5 秒',
  { options: ALL_ON },
  async ($, on) => {
    mock.clock(on)
    on('turn.complete', (_, e) => ({ text: e.answer }))
    const repo = { root: '/work/app', status: '# branch.head main\n' }
    fakeEngine(on, { ownsClock: true, config: everySurface([['branch']]), repo })

    const ui = await mountBand($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['main'])

    repo.status = '# branch.head feature\n'
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'turn-1', reason: 'answer' })
    expect(await rowTexts(ui)).toEqual(['feature'])
    await ui.unmount()
  },
)

test(
  '給定沒有 session.start（例如 mod 在 session 進行中才載入），當第一次重繪，則開始每 5 秒輪詢',
  { options: ALL_ON },
  async ($, on) => {
    const clock = mock.clock(on)
    const repo = { root: '/work/app', status: '# branch.head main\n' }
    fakeEngine(on, { ownsClock: true, config: everySurface([['branch']]), repo })

    const ui = await mountBand($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['main'])

    repo.status = '# branch.head feature\n'
    await clock.advance(5000)
    expect(await rowTexts(ui)).toEqual(['feature'])
    await ui.unmount()
  },
)

test(
  '給定不在 repo，當畫狀態列，則 git 元素隱藏、分隔符號收合，current_dir 照常顯示',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, {
      config: {
        ...everySurface([
          ['current_dir', '|', 'repo_name', '|', 'remote_repo_name', '|', 'branch', '|', 'file_changes'],
          ['repo_name', '|', 'branch'],
        ]),
      },
      cwd: '/tmp/scratch',
    })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['scratch 📁'])
      await ui.unmount()
    }
  },
)

test(
  '給定有新增（A）與刪除（D）的檔案，當畫 file_changes，則另外計數，statusColors 可用 added／deleted 覆寫',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, {
      config: {
        ...everySurface([['file_changes']]),
        elements: { file_changes: { statusColors: { deleted: '#222222' } } },
      },
      repo: {
        root: '/work/app',
        // a.txt added and staged, b.txt staged deletion, c.txt deleted in the working directory, d.txt only modified.
        status: [
          '# branch.head dev',
          '1 A. N... 000000 100644 100644 000 aaa a.txt',
          '1 D. N... 100644 000000 000000 bbb 000 b.txt',
          '1 .D N... 100644 100644 000000 ccc ccc c.txt',
          '1 .M N... 100644 100644 100644 ddd ddd d.txt',
          '',
        ].join('\n'),
      },
    })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['●2 ~2 +1 -2'])
      const colors = await textColors(ui)
      expect(colors).toContainEqual(['+', COLORS.label])
      expect(colors.slice(-4)).toEqual([
        ['1', COLORS.staged],
        [' ', COLORS.label],
        ['-', COLORS.label],
        ['2', '#222222'],
      ])
      await ui.unmount()
    }
  },
)

test(
  '給定改了 staged、crit 與 file_changes 的 color，當畫 file_changes，則 added／deleted 不跟著變、計數不吃元素 color、只有標籤換色',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, {
      config: {
        ...everySurface([['file_changes']]),
        colors: { crit: '#222222' },
        elements: { file_changes: { color: '#0000ff', statusColors: { staged: '#111111' } } },
      },
      repo: {
        root: '/work/app',
        status: [
          '# branch.head dev',
          '1 A. N... 000000 100644 100644 000 aaa a.txt',
          '1 .D N... 100644 100644 000000 ccc ccc c.txt',
          '',
        ].join('\n'),
      },
    })

    const ui = await mountStatusline($, 'desktop')
    expect(await rowTexts(ui)).toEqual(['●1 ~1 +1 -1'])
    expect(await textColors(ui)).toEqual([
      ['●', '#0000ff'],
      ['1', '#111111'],
      [' ', '#0000ff'],
      ['~', '#0000ff'],
      ['1', COLORS.modified],
      [' ', '#0000ff'],
      ['+', '#0000ff'],
      ['1', COLORS.staged],
      [' ', '#0000ff'],
      ['-', '#0000ff'],
      ['1', COLORS.crit],
    ])
    await ui.unmount()
  },
)

test('給定不在 repo，當畫 no_git，則顯示經典狀態列的 (no git)', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: everySurface([['current_dir', 'branch', 'no_git']]),
    cwd: '/tmp/scratch',
  })
  const ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['scratch 📁 (no git)'])
  expect(await textColors(ui)).toContainEqual(['(no git)', COLORS.label])
  await ui.unmount()
})

test('給定在 repo 裡，當畫 no_git，則隱藏', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: everySurface([['branch', 'no_git']]),
    repo: { root: '/work/app', status: DIRTY_STATUS },
  })
  const ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['main'])
  await ui.unmount()
})

// A fake repo that counts how many times `git status` ran (fakeGit reads `status` only for that command).
// Input: the status text; returns: { repo, runs } where runs() is the count so far.
function countingRepo(status: string) {
  let count = 0
  const repo = {
    root: '/work/app',
    get status() {
      count++
      return status
    },
  }
  return { repo, runs: () => count }
}

test(
  'Given rows with no git element, when the statusline draws and time passes, then git never runs',
  { options: ALL_ON },
  async ($, on) => {
    const clock = mock.clock(on)
    on('turn.complete', (_, e) => ({ text: e.answer }))
    const { repo, runs } = countingRepo('# branch.head main\n')
    fakeEngine(on, { ownsClock: true, config: everySurface([['model', 'current_dir']]), repo })

    const ui = await mountBand($, 'desktop')
    await clock.advance(15000)
    await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'turn-1', reason: 'answer' })
    expect(runs()).toBe(0)
    await ui.unmount()
  },
)

test(
  'Given a non-git element whose action url uses {remote_url}, when the statusline draws, then git is polled',
  { options: ALL_ON },
  async ($, on) => {
    const clock = mock.clock(on)
    const { repo, runs } = countingRepo('# branch.head main\n')
    fakeEngine(on, {
      ownsClock: true,
      config: { ...everySurface([['cost']]), elements: { cost: { action: true, url: '{remote_url}/settings' } } },
      repo,
    })

    const ui = await mountBand($, 'desktop')
    expect(runs()).toBe(1)
    await clock.advance(5000)
    expect(runs()).toBe(2)
    await ui.unmount()
  },
)

test(
  'Given the rows stop using git, when the statusline redraws, then polling stops',
  { options: ALL_ON },
  async ($, on) => {
    const clock = mock.clock(on)
    const { repo, runs } = countingRepo('# branch.head main\n')
    const options = { ownsClock: true, config: everySurface([['branch']]) as unknown, repo }
    fakeEngine(on, options)

    const first = await mountBand($, 'desktop')
    expect(await rowTexts(first)).toEqual(['main'])
    await first.unmount()

    options.config = everySurface([['model']])
    const second = await mountBand($, 'desktop')
    const before = runs()
    await clock.advance(15000)
    expect(runs()).toBe(before)
    await second.unmount()
  },
)
