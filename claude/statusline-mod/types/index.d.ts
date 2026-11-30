// Values the Mod statusline keeps in $.state (the engine requires every key to be typed here).
// effort: the effort level last seen in a tool-call-type hook input; null if not seen yet.
// lastTurn: token usage when the previous (main conversation) turn ended, with the four fields using the API's original names; null if no turn has ended yet.
// lastRequestAt: when the main conversation last sent a model request ($.clock.now() in ms, the start of the cache countdown); null if never sent.
// paneClosedByPerson: whether the user closed the statusline Pane themselves in this session; once closed it is not opened automatically again.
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
