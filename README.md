# Control Codex UI Skill

A Codex skill for inspecting, controlling, and capturing the running Codex or ChatGPT desktop app's own Electron renderer on Windows through a verified local Chrome DevTools Protocol (CDP) endpoint.

The skill is stored at [`.agents/skills/control-codex-ui`](.agents/skills/control-codex-ui). Open this repository as a Codex workspace to use the repository-scoped skill, or copy that directory to your personal Codex skills directory.

## What it does

- Discovers candidate loopback CDP endpoints without scanning arbitrary port ranges.
- Verifies the main Codex renderer from multiple semantic signals.
- Excludes auxiliary surfaces such as the avatar overlay and unrelated embedded webviews.
- Captures the full renderer or one uniquely selected element.
- Reports CSS size, PNG size, and whether image coordinates are safe to reuse.
- Provides guarded guidance for reversible Codex UI interaction and visual QA.

## Safety model

- Connects only to loopback endpoints.
- Fails closed when renderer identity is missing or ambiguous.
- Never calls `browser.close()` or relaunches the user-owned Codex instance.
- Does not enable remote debugging, modify Codex configuration, submit prompts, or change settings on its own.
- Captures renderer content only; native window borders and the surrounding desktop require an OS-level screenshot tool.

Screenshots can expose task names, paths, repository details, and conversation content. Review images before sharing them.

## Requirements

- Windows with PowerShell 5.1 or PowerShell 7.
- A running Codex or ChatGPT desktop app that already exposes an accessible loopback CDP endpoint.
- Node.js and Playwright. The skill prefers Codex's bundled workspace runtime when available and does not install another copy by default.

If no verified CDP endpoint exists, the skill stops with a diagnostic instead of changing app launch flags or configuration.

## Install

For repository-scoped use, clone the repository and open it in Codex. For personal use, copy `.agents/skills/control-codex-ui` to `$CODEX_HOME/skills/control-codex-ui` (or `~/.codex/skills/control-codex-ui` when `CODEX_HOME` is unset), then start a new Codex task.

Invoke it explicitly with:

```text
Use $control-codex-ui to capture the current Codex window.
```

## Direct capture

The skill normally resolves Codex's bundled Node.js and Playwright paths for you. The underlying command is:

```powershell
& "<node-executable>" ".agents\skills\control-codex-ui\scripts\capture-codex.mjs" `
  --playwright-module "<node-modules>\playwright\index.mjs" `
  --output "<absolute-output-path>.png"
```

Add `--selector '<css-selector>'` to capture exactly one visible element. The selector must resolve uniquely.
