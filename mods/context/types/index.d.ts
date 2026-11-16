// State contract of context: the context window fill shown above the prompt,
// plus the agent-dock and rephrase values the toolbar reads.

/** The context window's fill as the status line reads it. */
export type ContextFill = { tokens: number; window: number; percent: number }

declare module 'claude-code' {
  interface PluginState {
    // Read-only views of other mods' state for the toolbar's labels.
    // Their owners declare the full shapes in their own contracts.
    'agent-dock': { runs: Record<string, { status: string }> }
    rephrase: { busy: boolean; original: string }
    context: {
      fill: ContextFill | null
    }
  }
}
