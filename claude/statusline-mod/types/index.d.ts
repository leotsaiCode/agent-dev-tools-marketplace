// Mod 狀態列放在 $.state 的值（engine 要求每個 key 都在這裡宣告型別）。
// effort：最後一次在工具呼叫類 hook 輸入裡看到的 effort 等級；還沒看過時是 null。
// lastTurn：上一輪（主對話）結束時的 token 用量，四個欄位用 API 原名；還沒有任何一輪結束時是 null。
// lastRequestAt：主對話最後一次送出模型請求的時間（$.clock.now() 的毫秒，快取倒數的起點）；還沒送出過時是 null。
// paneClosedByPerson：使用者是否在這個 session 自己關掉過 VS Code 的 Pane；關過就不再自動打開。
declare module 'claude-code' {
  interface PluginState {
    'statusline-mod': {
      effort: string | null
      lastTurn: ModelUsage | null
      lastRequestAt: number | null
      paneClosedByPerson: boolean
    }
  }
}
