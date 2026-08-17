# Codex renderer semantic anchors

Use these as evidence-backed hints, not a stable public API. Combine multiple signals and fail closed when the current app no longer matches them.

## Renderer identity

Strong signals include:

- Codex application-shell controls such as `[data-app-shell-sidebar-trigger="true"]` and `[data-testid="app-shell-header-context-menu-surface"]`.
- Settings navigation entries carrying `[data-settings-panel-slug]`.
- An application menubar (`[role="menubar"]`) combined with an `app://-/` URL and a Codex/ChatGPT product title.
- A visible mode control whose accessible name contains `切换模式，当前模式` or the equivalent English wording `Switch mode` and `current mode`.
- `[data-codex-composer-root]` on Codex composer surfaces.
- A textbox with an accessible label containing `给 ChatGPT 发消息`, `给 Codex 发消息`, `Message ChatGPT`, or `Message Codex`.
- A visible textbox under ancestors whose class names contain `ComposerLayoutRoot`, `ComposerLayoutBody`, or `ComposerLayoutFooter`.
- Codex-specific `data-composer-placement` values such as `home` or `thread` together with a composer signal.

Reject targets whose URL starts with `devtools:`, `chrome:`, or `edge:`. Treat `initialRoute=/avatar-overlay` and `[data-avatar-mascot="true"]` as an auxiliary Codex surface rather than the main window. A title or URL containing `Codex`, `ChatGPT`, or `OpenAI` is supporting evidence, not sufficient identity by itself.

## Known control anchors

- Mode control: `button[aria-label*="切换模式，当前模式"]`.
- Main shell sidebar control: `[data-app-shell-sidebar-trigger="true"]`.
- Main shell header menu surface: `[data-testid="app-shell-header-context-menu-surface"]`.
- Settings destinations: `[data-settings-panel-slug]`.
- ChatGPT editor: `[role="textbox"][aria-label="给 ChatGPT 发消息"]`.
- Codex/ChatGPT composer placement: `[data-composer-placement="home"]` and `[data-composer-placement="thread"]`.
- New ChatGPT conversation title observed in Chinese builds: `我们从哪里开始？`.
- Composer semantic class fragments: `ComposerLayoutRoot`, `ComposerLayoutBody`, `ComposerLayoutFooter`.

Accessible names and visible wording may change with locale or product updates. Prefer a role plus a partial accessible name over exact visible text. Prefer stable `data-*` attributes over class names.

## Locator priority

1. First-party Codex app tool with an exact task or panel identifier.
2. Playwright role plus accessible name.
3. Stable `data-*` attribute.
4. Visible text scoped to a semantic container.
5. Partial semantic class name combined with a role or textbox.
6. Geometry only as a final disambiguator after semantic identity is already established.

Do not depend on full generated class names, deep descendant chains, `first-child`, `nth-child`, or fixed screen coordinates.

## Page and state changes

- Mode or page switches can replace the renderer or cause user scripts to reload. Reacquire the page and re-check version/state markers after switching.
- Tool output can cause the app to return to the active Codex task. Combine `switch -> settle -> measure -> screenshot` in one short call.
- Electron pages may not report a conventional Playwright viewport. Use `window.innerWidth`, `window.innerHeight`, and target `getBoundingClientRect()` values.
- For a changed window size or sidebar state, record the original state and restore it in `finally`.

## Screenshot interpretation

- `page.screenshot()` captures renderer content, not guaranteed native window borders or the surrounding desktop.
- `locator.screenshot()` is preferred for an exact component.
- Compare PNG pixel size with CSS capture size before using returned image coordinates. If they differ, treat coordinates as unsafe unless normalized.
- Screenshot review is primary evidence for visible clipping; scroll metrics only support it.
