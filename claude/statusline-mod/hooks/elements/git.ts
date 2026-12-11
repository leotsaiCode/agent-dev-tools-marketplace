// The git element group: current_dir, repo_name, remote_repo_name, branch, no_git, file_changes.
// Text templates are fixed in TEMPLATES in core.tsx, colors come from the configured colors, and the rules follow the classic statusline (claude/statusline/src/statusline.rs), without Nerd Font icons.
// Git info is fetched with $.process.run and cached in a module variable, refetched every 5 seconds and at the end of every conversation turn while a shown surface needs it (see setGitNeeded), and redrawn only when it changes.
import type { EngineInterface, Timer } from 'claude-code'

import { type ElementTable, labelValue, type Value } from '../core'

// One snapshot of git info; null when not inside a repo. The action buttons' (#30) variables also come from here:
// repoRoot → {repo_root}、remoteUrl → {remote_url}、branch → {branch}
// ({current_dir} is not git info; it is fetched with $.session.cwd().)
// repoRoot: the toplevel path; remoteUrl: the origin URL (SSH converted to HTTPS, empty string when there is no origin);
// branch: the current branch (HEAD when detached); staged/modified/untracked: the three file counts;
// added/deleted: the number of added (status code A) and deleted (status code D) files; a file counts once if either the staged or the working directory side is A / D.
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

// How often to refetch git info (milliseconds); same as the classic statusline's cache time.
const REFRESH_MS = 5000

// Cache: undefined if never fetched; null if fetched but not inside a repo.
let cached: GitInfo | null | undefined
// The running 5-second poll, or null when no shown surface needs git (see setGitNeeded).
let poll: Timer | null = null
// Surfaces whose rows currently need git info; git runs only while this is not empty.
const surfacesNeedingGit = new Set<string>()

// Elements that draw git info. An element whose action target uses a git variable also needs git (see usesGit).
const GIT_ELEMENTS = new Set(['repo_name', 'remote_repo_name', 'branch', 'no_git', 'file_changes'])
const GIT_VARIABLES = /\{(repo_root|remote_url|branch)\}/

// Run one git command (in the session's current directory).
// Input: $ and the arguments after git; returns: the stdout with leading and trailing whitespace trimmed on success, or null on failure or if git cannot run.
async function runGit($: EngineInterface, args: string[]): Promise<string | null> {
  try {
    // --no-optional-locks: background polling must not take .git/index.lock and break the user's own git commands.
    const result = await $.process.run(['git', '--no-optional-locks', ...args])
    return result.exitCode === 0 ? result.stdout.trim() : null
  } catch {
    return null
  }
}

// Convert an SSH-format remote to an HTTPS URL, same rules as the classic statusline's ssh_to_https:
// `git@host:owner/repo.git` → `https://host/owner/repo`; other formats only have the trailing `.git` removed.
// Input: remote URL; returns: the converted URL.
function sshToHttps(url: string) {
  return url.replace(/^git@([^:]+):/, 'https://$1/').replace(/\.git$/, '')
}

// Fetch a fresh snapshot of git info from git (three commands: toplevel, status, origin).
// Input: $; returns: GitInfo, or null when not inside a repo.
async function fetchGitInfo($: EngineInterface): Promise<GitInfo | null> {
  const repoRoot = await runGit($, ['rev-parse', '--show-toplevel'])
  if (repoRoot === null) return null
  // porcelain v2: `# branch.head name`; `1 XY ...` / `2 XY ...` are changes (X is staged, Y is modified);
  // `u ...` is a conflict, `? path` is untracked (-uall counts every file inside an untracked directory separately, same as the classic version's ls-files).
  const status = (await runGit($, ['status', '--porcelain=v2', '--branch', '-uall'])) ?? ''
  const info: GitInfo = {
    repoRoot,
    remoteUrl: '',
    branch: 'HEAD',
    staged: 0,
    modified: 0,
    untracked: 0,
    added: 0,
    deleted: 0,
  }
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

// Refetch git info and update the cache.
// Input: $; returns: whether it changed compared with the previous snapshot.
async function refreshGitInfo($: EngineInterface): Promise<boolean> {
  const info = await fetchGitInfo($)
  const changed = JSON.stringify(info) !== JSON.stringify(cached)
  cached = info
  return changed
}

// Get the current git info (shared by the elements and the #30 action buttons): use the cache if present, and only run git the first time.
// While nothing needs git it never runs git and returns null (the cache notification then falls back to the current directory's name).
// Input: $; returns: GitInfo, or null when not inside a repo or git is not needed.
export async function readGitInfo($: EngineInterface): Promise<GitInfo | null> {
  if (cached === undefined && poll !== null) await refreshGitInfo($)
  return cached ?? null
}

// Refetch git info immediately and redraw the statusline if it changed. Shared by the 5-second polling and the turn.complete hook in elements/index.ts
// (the user may have switched branches when a turn ended). Does nothing while git is not needed.
// Input: $; returns: nothing (waits for git to finish).
export async function refreshGitAndRedraw($: EngineInterface) {
  if (poll === null) return
  if (await refreshGitInfo($)) $.ui.invalidate('ui.render')
}

// Whether a surface's rows need git: a git element, or an element whose action target uses {repo_root}, {remote_url} or {branch}.
// Input: the surface's rows, the merged elements config; returns: whether git info is needed.
export function usesGit(rows: unknown[][], elements: Record<string, unknown>) {
  // Whether one row item needs git. Input: item; returns: whether it does.
  const needsGit = (item: unknown) => {
    if (typeof item !== 'string') return false
    if (GIT_ELEMENTS.has(item)) return true
    const options = elements[item] as { action?: unknown; url?: unknown; folder?: unknown } | undefined
    const target = typeof options?.url === 'string' ? options.url : options?.folder
    return options?.action === true && typeof target === 'string' && GIT_VARIABLES.test(target)
  }
  return rows.some(row => row.some(needsGit))
}

// Record whether a surface needs git, then start or stop the 5-second polling. Called by drawStatusline on every redraw,
// so polling follows config changes and also starts when the mod is loaded mid-session (no session.start).
// Stopping clears the cache, so the first redraw that needs git again fetches fresh info.
// On hot reload the engine stops the old timers and these module variables start over, so the next redraw starts polling again.
// Input: $, surface name, whether its rows need git; returns: nothing.
export function setGitNeeded($: EngineInterface, surface: string, isNeeded: boolean) {
  if (isNeeded) surfacesNeedingGit.add(surface)
  else surfacesNeedingGit.delete(surface)
  if (surfacesNeedingGit.size > 0 && poll === null) {
    // Fires every 5 seconds. Input: none; returns: the Promise from refreshGitAndRedraw.
    poll = $.clock.every(REFRESH_MS, () => refreshGitAndRedraw($))
  } else if (surfacesNeedingGit.size === 0 && poll !== null) {
    poll.cancel()
    poll = null
    cached = undefined
  }
}

// Take the last path segment (the directory name). Input: path; returns: name (the root `/` is returned unchanged).
export function baseName(path: string) {
  return path.replace(/\/+$/, '').split('/').pop() || path
}

// Placeholder value for a file count: null when 0 (that segment of the template is not drawn).
// Input: count, key of the git status color (staged / modified / untracked / added / deleted); returns: the value or null.
function countValue(count: number, color: string): Value | null {
  return count > 0 ? { text: String(count), color } : null
}

// Get the data this element group needs and return a table of element name -> implementation (merged into the full table by elements/index.ts).
// Input: $; returns: the five elements current_dir ({dir}), repo_name ({repo}), remote_repo_name ({remote_repo}), branch ({branch}),
// file_changes ({staged}, {modified}, {untracked}).
// Outside a repo, everything except current_dir is hidden.
export async function loadGitElements($: EngineInterface): Promise<ElementTable> {
  const cwd = await $.session.cwd()
  const git = await readGitInfo($)

  return {
    // Name of the session's current directory. Input: none; returns: {dir} (label color), always has a value.
    current_dir: () => ({ dir: labelValue(baseName(cwd)) }),
    // Name of the repo toplevel directory. Input: none; returns: {repo} (label color), or null (hidden) outside a repo.
    repo_name: () => (git === null ? null : { repo: labelValue(baseName(git.repoRoot)) }),
    // The last segment of the origin URL (the repo name, without the owner).
    // Input: none; returns: {remote_repo} (label color), or null (hidden) outside a repo or without an origin.
    remote_repo_name: () =>
      git?.remoteUrl ? { remote_repo: labelValue(git.remoteUrl.split('/').at(-1) ?? '') } : null,
    // Current branch. Input: none; returns: {branch} (branch color, HEAD when detached), or null (hidden) outside a repo.
    branch: () => (git === null ? null : { branch: { text: git.branch, color: 'branch' } }),
    // Hint for outside a repo (the classic statusline's `(no git)`). Input: none; returns: an empty value table with no placeholders (the template is literal text only), or null (hidden) inside a repo.
    no_git: () => (git === null ? {} : null),
    // File counts. Input: none; returns: {staged}, {modified}, {untracked}, {added} (added files),
    // {deleted} (deleted files), each using the same-named color in statusColors. null (hidden) outside a repo.
    // A placeholder with count 0 is null and the segment that uses it is not drawn; when all of them are 0 every segment is skipped, so the element is hidden.
    file_changes: () =>
      git === null
        ? null
        : {
            staged: countValue(git.staged, 'staged'),
            modified: countValue(git.modified, 'modified'),
            untracked: countValue(git.untracked, 'untracked'),
            added: countValue(git.added, 'added'),
            deleted: countValue(git.deleted, 'deleted'),
          },
  }
}
