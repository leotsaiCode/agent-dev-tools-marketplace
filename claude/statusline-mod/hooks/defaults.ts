// plugin 內附的預設設定，config.ts 把共用設定檔合併在它上面；測試也 import 這一份。
// 放成 .ts 而不是 JSON：engine 與測試 kit 只載入程式檔（.ts 等），不能 import JSON。
export const DEFAULTS = {
  rows: {
    terminal: [
      ['remote_repo_name', '|', 'branch', '|', 'file_changes', '|', 'five_hour', '|', 'seven_day'],
      ['cost', 'session_duration', 'output_tokens'],
    ],
    desktop: [
      ['remote_repo_name', '|', 'branch', '|', 'file_changes', '|', 'five_hour', '|', 'seven_day', '|', 'cache_countdown'],
      ['cost', 'session_duration', 'output_tokens'],
    ],
    vscode: [
      ['remote_repo_name', '|', 'branch', '|', 'file_changes'],
      ['context_used_percentage', 'context_tokens'],
      ['five_hour', '|', 'seven_day'],
      ['cost', 'session_duration', 'output_tokens'],
    ],
  },
  colors: {
    ok: '#93AD7E',
    warn: '#de8536',
    crit: '#d23a3a',
    label: '#8c9099',
  },
  elements: {
    model: { color: '#D97857' },
    current_dir: { action: true, folder: '{current_dir}' },
    repo_name: { action: true, folder: '{repo_root}' },
    remote_repo_name: { action: true, url: '{remote_url}' },
    branch: { color: '#00bcd4', action: false, url: '{remote_url}/tree/{branch}' },
    cost: { color: '#af5fff', action: false, url: 'https://console.anthropic.com/settings/cost' },
    file_changes: {
      statusColors: { staged: '#00a000', modified: '#c4a000', untracked: '#5fe611', added: '#00a000', deleted: '#d23a3a' },
    },
  },
  cache_ttl_minutes: { subscription: 60, api_key: 5 },
  cache_warn_minutes: 5,
}
