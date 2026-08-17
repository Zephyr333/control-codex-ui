---
name: control-codex-ui
description: Inspect, control, and capture the currently running Codex or ChatGPT desktop app's own Electron renderer on Windows through a verified local Chrome DevTools Protocol endpoint. Use when Codex must screenshot itself, inspect its own DOM, computed styles, geometry, clipping, or overflow, switch visible Codex or ChatGPT modes/pages/sidebar state, click a uniquely identified Codex UI control, or verify the current Codex interface. Prefer first-party Codex task tools for task navigation. Do not use for other desktop apps, ordinary browser pages, generic OS screenshots, native window chrome, non-Windows systems, or an unverified CDP renderer.
---

# Control Codex UI

Inspect and capture the current Codex desktop renderer on Windows without using generic desktop control against Codex itself. Treat the running app as user-owned state: inspect by default, mutate only when requested, and restore reversible UI changes.

## Choose the narrowest route

1. Use first-party Codex app tools for task navigation, opening panels, task metadata, and task management when those tools cover the request.
2. Use `scripts/capture-codex.mjs` for a one-shot renderer or element screenshot.
3. Use a persistent Playwright/CDP session only for multi-step DOM inspection, reversible clicks, mode switching, visual QA, or repeated screenshots.
4. Use an OS screenshot skill only when the user explicitly needs native window borders, desktop context, or pixels outside the Electron renderer. State that this is a different capture boundary.

Never silently replace one route with another.

## Preflight

1. Confirm the target is the currently running Codex/ChatGPT desktop app.
2. Read [references/semantic-anchors.md](references/semantic-anchors.md) when locating controls or classifying a page.
3. Discover candidate loopback CDP endpoints:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "<skill-root>\scripts\find-codex-cdp.ps1"
```

4. Treat `9229`, `11711`, and every other port as a candidate only. Verify the endpoint and renderer every time.
5. If no verified endpoint exists, stop and explain that Codex is not exposing an accessible CDP endpoint. Do not restart Codex, change launch flags, edit Codex configuration, or install software without user authorization.

## Capture the renderer

When available, call the workspace dependency resolver to locate the bundled Node.js executable and Playwright module. Do not install another Playwright copy by default.

Run the capture script with an explicit output path outside the skill source directory:

```powershell
& "<node-executable>" "<skill-root>\scripts\capture-codex.mjs" `
  --playwright-module "<node-modules>\playwright\index.mjs" `
  --output "<absolute-output-path>.png"
```

For one semantic component, add `--selector '<css-selector>'`. The selector must resolve to exactly one visible element. Use `--title '<substring>'` only to disambiguate multiple verified Codex renderer pages.

If an isolated control screenshot lacks enough visual context, capture its nearest semantic container or pair it with a page overview. Do not widen the capture more than needed when the page may contain sensitive content.

After capture:

- Check the JSON result for `verified`, `coordinateSafe`, CSS size, image size, page title, and endpoint.
- Visually inspect the image before making a visual claim.
- Render or link the local image for the user.
- Do not claim that renderer capture includes native window chrome.

## Control a persistent renderer

Prefer the installed `playwright-interactive` workflow when `js_repl` is available. Keep shared handles alive and connect with `chromium.connectOverCDP(endpoint)`.

Before interaction:

1. Enumerate every context and page.
2. Reject DevTools, browser, and unrelated pages.
3. Verify Codex with multiple strong semantic signals from the reference file.
4. Prefer the focused visible verified page. If multiple pages remain equally plausible, stop or ask for a distinguishing title.
5. Snapshot each state that will change: mode label, route/task, sidebar state, window dimensions, and focused page.

During interaction:

- Prefer roles, accessible names, visible labels, stable `data-*` attributes, and partial semantic class names.
- Require a unique locator before clicking.
- Use normal Playwright input for user-visible controls.
- Use `page.evaluate()` for read-only inspection or as a documented fallback after an already-open menu fails normal clicking. Do not use it to fabricate final UI state.
- Keep mode/page switch, short settling wait, measurement, and screenshot in one focused burst because the app may return to the active task after tool output.
- Reacquire the page and locators after renderer replacement, navigation, mode switching, or user-script reload.

In `finally`, restore every reversible state changed for testing. A timeout does not waive restoration.

## Safety boundaries

- Connect only to loopback endpoints and only after verifying the Codex renderer.
- Do not scan arbitrary port ranges.
- Do not send messages, submit prompts, delete/archive tasks, change settings, or modify user data unless the user explicitly requested that exact action.
- Do not close or relaunch Codex. Never call `browser.close()` or `electronApp.close()` on a user-owned instance.
- Do not modify `config.toml`, enable `js_repl`, expose a debug port, or install dependencies without authorization.
- Do not use a one-time DOM/style injection as proof of the actual loaded runtime. Label temporary previews as previews and remove them.
- Keep screenshots local. Avoid full-renderer captures when a focused component satisfies the request.
- Save screenshots and diagnostics outside the skill directory and outside release scope.

## Signoff

For a screenshot-only request, verify renderer identity, output existence, visible content, and dimensions.

For a control or QA request, also verify:

- the intended control changed the visible state;
- the final screenshot represents the settled state;
- required regions are not clipped or obscured;
- document metrics and relevant element bounds agree with the screenshot;
- temporary mode, sidebar, window, and focus changes were restored;
- no Codex process, task data, configuration, or unrelated application was changed.

If any check is incomplete, report it as unverified rather than passed.
