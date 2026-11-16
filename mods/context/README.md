# context

A context window bar above the prompt that shows how full the window is, with a **Compact** button.

![Context window bar with the Compact button](docs/context.png)

## How to use

- The bar shows the fill as a percent and as tokens used out of the window (`188k/1M`).
- It is green, then orange from 25% and red from 50%.
- **Compact** compacts the conversation. In the desktop Code tab it runs `/compact` for you. The button hides while Claude is working.
- The same row holds the other mods' buttons: TLDR, Diagram, Agents, Rephrase (and Undo) and Blind Spots. Each one runs that mod's slash command.

## How it works

- The app draws one band row per mod, stacked. This mod hides the rows of `tldr`, `diagram`, `agent-dock`, `rephrase` and `blind-spots`, and draws their buttons in its own row, so the band is one line. A mod that is not installed has no command, so its button shows an error toast when pressed.
- It reads `agent-dock`'s runs and `rephrase`'s state for the `Agents · N`, `Rephrasing…` and Undo labels. It never writes them.

- The fill is measured against the current model's window, or its smaller compaction window, the same way `/context` does.
- It refreshes every 5 seconds, after each turn and after each compaction, so a `/model` switch shows up between turns.

## Install

```
/plugin install context --marketplace korenka/claude-harness
```
