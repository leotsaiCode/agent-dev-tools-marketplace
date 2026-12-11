# Mod Statusline (`statusline-mod`)

A persistent statusline for Claude Code, built as a mod. It is separate from the classic statusline (`statusLine` in `settings.json`): you choose where it renders in `/config`, and you set its layout and colors in `~/.claude/agent-dev-tools.json`.

## Installation

```bash
claude plugin marketplace add leotsaiCode/agent-dev-tools-marketplace
claude plugin install statusline-mod@agent-dev-tools-marketplace --scope user
```

Start a new session to load it. In the desktop app, the statusline appears after you send the first message of a new session.

## Where it renders (`/config`)

Set these in `/config`, or with `/plugin configure statusline-mod@agent-dev-tools-marketplace`. If a change does not show up, restart the session.

| Toggle | Default | Renders |
|---|---|---|
| `show_on_desktop` | `true` | At the selected position on desktop |
| `show_on_vscode` | `true` | At the selected position in VS Code |
| `show_on_terminal` | `false` | At the selected position in the terminal (off so it doesn't duplicate the classic statusline) |
| `show_on_mobile` | `false` | Above the prompt on mobile |

| Position option | Allowed values | Default |
|---|---|---|
| `position_on_terminal` | `above_prompt`, `below_prompt`, `pane` | `below_prompt` |
| `position_on_desktop` | `above_prompt`, `pane` | `above_prompt` |
| `position_on_vscode` | `above_prompt`, `pane` | `pane` |

- A surface renders only when its toggle is on **and** it has rows under `rows.<surface>` in the shared config file. Changing a position does not turn the toggle on.
- The default config has no rows for `mobile`. If you enable `show_on_mobile`, define `rows.mobile` yourself.
- **`below_prompt`** takes the classic statusline's place and replaces the output of your `statusLine` command. If managed settings define that command, the Mod statusline renders below it instead. Up to 5 rows are shown, or fewer when space is short.
- **`pane`** opens a Pane titled `Statusline` when the surface connects. On wide screens it may sit beside the chat; in narrow terminals it may be hidden. If you close it, it stays closed for the rest of the session. The Pane is shared by every connected surface, so a surface set to another position sees a short note in it instead of a second copy of the statusline.

## Layout and colors (`~/.claude/agent-dev-tools.json`)

Put your settings under the `statusline-mod` key. The plugins in this marketplace share this file, one key per plugin. Set only what you want to change; everything else uses the defaults in [`hooks/defaults.ts`](hooks/defaults.ts), which you can copy as a template. Each redraw checks the file's modification time and re-reads it only when it changed, so saved changes show up right away.

```json
{
  "statusline-mod": {
    "rows": {
      "vscode": [
        ["model_with_effort", "|", "branch"],
        ["cost", "session_duration"]
      ]
    },
    "colors": { "warn": "#ffaa00" },
    "elements": {
      "branch": { "action": true }
    }
  }
}
```

**Merging**: objects merge key by key; arrays and plain values replace the default. To change a surface's rows, write its whole `rows.<surface>` array. To change one color, set just that color. The example above changes only `rows.vscode`; the desktop rows keep their defaults.

| Field | Meaning |
|---|---|
| `rows` | Surface name → list of rows; each row is a list of element names (see "Elements"). The terminal has default rows but is off until you enable `show_on_terminal`. |
| `colors` | Global colors `ok`, `warn`, `crit`, `label` (see "Colors"). |
| `elements` | Element name → `{"color", "thresholds", "action", "url", "folder"}`. An element placed on several rows uses the same settings everywhere. |
| `cache_ttl_minutes` | Cache lifetime for `cache_countdown`. Default `{"subscription": 60, "api_key": 5}`. |
| `cache_warn_minutes` | When `cache_countdown` turns `warn` and sends a notification. Default `5`. |

- `"|"` in a row is a separator. Separators at the ends of a row are dropped, repeated ones collapse into one, and a row with nothing left is not shown.
- An unknown element name shows as `?name` in `crit` color.
- Text templates are fixed; you can't change an element's wording.
- If the file is not valid JSON, or a field has the wrong type or value, that part falls back to its default and a line starting with `statusline:` is written to the transcript.

### Colors

All colors are `#RRGGBB`.

| What | Set with | Default |
| --- | --- | --- |
| Threshold values (`context_used_percentage`, `five_hour`, `seven_day`, `cache_hit_rate`, `cache_countdown`) | `colors.ok` / `warn` / `crit` | `#93AD7E` / `#de8536` / `#d23a3a` |
| `file_changes` counts | `elements.file_changes.statusColors`: `staged` / `modified` / `untracked` / `added` / `deleted` | `#00a000` / `#c4a000` / `#5fe611` / `#00a000` / `#d23a3a` |
| `effort` level | `low` uses `label`, `medium` uses `ok`, `high` uses `warn`, `xhigh`/`max` use `crit` | |
| `{model}` (also inside `model_with_effort`) | `elements.model.color` | `#D97857` |
| Everything else (labels and plain values) | `elements.<name>.color`, else `colors.label` | `label` `#8c9099`, `branch` `#00bcd4`, `cost` `#af5fff` |

`elements.<name>.color` changes only that element's label text and plain values. For example, `"five_hour": {"color": "#ffffff"}` recolors `5h ` and `%`, while the percentage keeps its threshold color.

### Thresholds

`elements.<name>.thresholds` sets the `warn` and `crit` cutoffs in percent. Any cutoff you leave out keeps its default.

| Element | Worse when | Default |
| --- | --- | --- |
| `context_used_percentage`, `five_hour`, `seven_day` | Higher (≥ cutoff) | `{"warn": 60, "crit": 80}` |
| `cache_hit_rate` | Lower (≤ cutoff) | `{"warn": 80, "crit": 60}` |

Example: `"five_hour": {"thresholds": {"warn": 50, "crit": 90}}`. `cache_countdown` uses `cache_ttl_minutes` and `cache_warn_minutes` instead.

### Action buttons

Set `elements.<name>.action` to `true` to show a one-character button after the element. Clicking it opens the target: URLs in your browser, folders in Finder. Below the prompt in the terminal, it is a link instead; folder links use `file://`, and whether they open depends on your terminal.

| Field | Meaning |
| --- | --- |
| `action` | `true` shows the button |
| `url` | URL to open (button `↗`); takes precedence over `folder` |
| `folder` | Folder to open (button `📁`) |

`url` and `folder` can use these variables:

| Variable | Value |
| --- | --- |
| `{current_dir}` | Session's current directory |
| `{repo_root}` | Git repository root |
| `{remote_url}` | Origin URL (SSH converted to HTTPS) |
| `{branch}` | Current branch (`HEAD` when detached) |

If a variable used in the target is empty (for example, no origin), the button is not shown.

Defaults:

| Element | `action` | Target |
| --- | --- | --- |
| `current_dir` | `true` | `folder`: `{current_dir}` |
| `repo_name` | `true` | `folder`: `{repo_root}` |
| `remote_repo_name` | `true` | `url`: `{remote_url}` |
| `branch` | `false` | `url`: `{remote_url}/tree/{branch}` |
| `cost` | `false` | `url`: `https://console.anthropic.com/settings/cost` |

Other elements have no default target; set `action: true` with a `url` or `folder`.

## Elements

In a template, `{name}` is a value and everything else is label text. When a value has no data, the part of the template that uses it is left out; if nothing is left, the element is hidden.

| Name | Template | Example | When there is no data |
| --- | --- | --- | --- |
| `model` | `"{model}"` | `Opus 4.5` | — |
| `effort` | `"[{effort}]"` | `[high]` | Hidden |
| `model_with_effort` | `["{model}", "[{effort}]"]` | `Opus 4.5 [high]` | Shows only the model |
| `current_dir` | `"{dir}"` | `claude` | — |
| `repo_name` | `"{repo}"` | `my-dotfiles` | Hidden outside a repo |
| `remote_repo_name` | `"{remote_repo}"` (last part of the origin URL) | `my-dotfiles` | Hidden without an origin |
| `branch` | `"{branch}"` | `main`; `HEAD` when detached | Hidden outside a repo |
| `no_git` | `"(no git)"` | `(no git)` | Shown only outside a repo |
| `file_changes` | `["●{staged}", "~{modified}", "?{untracked}", "+{added}", "-{deleted}"]` | `●2 ~1 ?3 +1 -2` | Zero counts are left out; hidden if all are zero. Added/deleted files are also counted in staged/modified |
| `context_used_percentage` | `"Ctx {percent}%"` | `Ctx 42%` | Hidden until context has a reading |
| `context_tokens` | `"({tokens} input tokens)"` | `(4.5k input tokens)` | Same as above |
| `cost` | `"${usd}"` | `$0.1234` | Hidden until the session has a cost |
| `five_hour` | `["5h {percent}%", "(in {reset})"]` | `5h 30% (in 2h10m)` | Hidden without rate-limit data |
| `seven_day` | `["7d {percent}%", "(in {reset})"]` | `7d 85% (in 3d5h)` | Same as above |
| `session_duration` | `"Session: {duration}"` | `Session: 1h5m` | — |
| `input_tokens` | `"Input: {tokens} tok"` | `Input: 1.2k tok` | Hidden until a turn has finished |
| `cache_read_tokens` | `"Cache: {tokens} tok"` | `Cache: 30.0k tok` | Same as above |
| `cache_hit_rate` | `"({percent}%)"` | `(95%)` | Same as above |
| `output_tokens` | `"Output: {tokens} tok"` | `Output: 4.5k tok` | Same as above |
| `cache_countdown` | `"Cache {left}"` | `Cache 45m`, `Cache 4m30s`, `Cache expired` | Hidden until the first message is sent |

- `input_tokens`, `cache_read_tokens`, `cache_hit_rate` and `output_tokens` show the last finished turn of the main conversation. `cache_hit_rate` is `cache_read / (input + cache_creation + cache_read)`.
- Put `cache_hit_rate` right after `cache_read_tokens` to get `Cache: 30.0k tok (95%)`, and `context_tokens` right after `context_used_percentage` to get `Ctx 42% (4.5k input tokens)`.
- Git elements refresh every 5 seconds and at the end of each turn. When no shown surface uses git (no git element, and no action using `{repo_root}`, `{remote_url}` or `{branch}`), git is never run. `session_duration` updates only when the statusline redraws, not every second.
- `cache_countdown` counts from when the last request was sent. When it enters `cache_warn_minutes`, you get one system notification for that request (not while a turn is running, and not when the cache lifetime is no longer than the warning time). Notifications are sent even when the statusline is not shown. Background summaries can refresh the cache without notice, so it may show `expired` early.

## Development

Ported from the dotfiles Mod statusline, keeping its look.

Run from the repo root:

```sh
claude plugin validate ./claude/statusline-mod
claude plugin test ./claude/statusline-mod
bunx -p typescript@5.6.3 tsc -p ./claude/statusline-mod
```

### Architecture

`hooks/hooks.json` → `modules: ["./register.tsx"]`.

- `register.tsx` — entry: reads `userConfig` (surface toggles, `position_on_*`), registers element hooks, Pane lifecycle and the above/below-prompt render hooks.
- `config.ts` — the only config reader: loads the `statusline-mod` key of `~/.claude/agent-dev-tools.json`, validates each field (a bad field falls back alone), deep-merges onto `DEFAULTS` from `defaults.ts`, and logs via `logOnce` (`statusline:` prefix, each message once). Defaults are TypeScript because the engine and test kit cannot import JSON. No other file holds color codes.
- `core.tsx` — fixed `TEMPLATES`, color resolution (severity / git status / element color), separator collapsing, and `drawStatusline`, shared by the above-prompt, below-prompt and Pane hooks.
- `positions.tsx` — surface → region mapping. Above-prompt and Pane actions are buttons that run `$.process.run(["open", target])`, because remote surfaces only accept `https:` links; below-prompt (`StatusLine`) only takes text and links, so folders become `file://` links. Button keys are `action-<row>-<pos>` from the config position, so hidden neighbors don't change them.
- `pane.tsx` — opens the Pane (`id: statusline`) when a `pane` surface connects; `paneClosedByPerson` in `$.state` keeps it closed after the user closes it. It always renders something (a dimmed note when there is nothing to show), because an empty Pane is closed by the engine.
- `actions.ts` — target variable substitution (`{current_dir}`, `{repo_root}`, `{remote_url}`, `{branch}`) and fixed button characters.
- `elements/` — one file per group exporting `loadXxxElements($)`, which fetches data up front and returns `name -> () => placeholder values` (values carry a color key, not a color code). `index.ts` merges groups and owns the single `turn.step` / `turn.complete` hooks and `startElements` (`session.start`): a module may register only one unmatched hook per event, or the whole module fails to load. To add a group: new file, template in `TEMPLATES`, wire it into `index.ts`; touch `types/index.d.ts` only if it stores `$.state` (`effort`, `lastTurn`, `lastRequestAt`, `paneClosedByPerson`).
- Element functions don't take `$` (it may only be passed to top-level or imported functions); calling `$` inside a closure such as a button's `onPress` is fine.
- `PostToolUse` / `Stop` are not subscribed: the desktop app's `cc-plugin-sec-default` runs first and doesn't pass them on, so the hook would never fire and would show a "hook was skipped" notice each time. Effort and the cache countdown start come from `turn.step` (main conversation only).
- Model names: the engine only gives the ID; `prettyModelName` turns `claude-opus-5-5` into `Opus 5.5` (`[1m]` → ` (1M)`).
- Git: `rev-parse --show-toplevel`, `status --porcelain=v2 --branch -uall`, `remote get-url origin`, all with `--no-optional-locks` so polling never takes `.git/index.lock`; polled every 5 s and at `turn.complete` only while a shown surface's rows need git (started or stopped on each redraw), redrawing only on change. Cache countdown redraws every 10 s while idle; before the first response there is no rate-limit data, so the account is briefly treated as an API key.

Tests reuse `tests/helper.tsx` (mock git, `open`, clock, HOME and shared config). Expected colors (`COLORS`) are hand-written on purpose, not derived from `DEFAULTS`. Name tests "Given …, when …, then …".

Not yet checked in a live session (the test kit doesn't reload a plugin when options change): whether `/config` changes apply without a restart, VS Code `above_prompt`, and mobile. To check, run `claude --plugin-dir ./claude/statusline-mod`, flip toggles and positions in `/config` (this writes `~/.claude/settings.json`), and update the README if a restart turns out to be required.
