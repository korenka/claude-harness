// State contract of context: the context window fill shown above the prompt.

/** The context window's fill as the status line reads it. */
export type ContextFill = { tokens: number; window: number; percent: number }

declare module 'claude-code' {
  interface PluginState {
    context: {
      fill: ContextFill | null
    }
  }
}
