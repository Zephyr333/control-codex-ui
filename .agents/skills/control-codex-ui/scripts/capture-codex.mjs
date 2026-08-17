#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function fail(code, message, details = {}) {
  process.stdout.write(`${JSON.stringify({
    schemaVersion: 1,
    status: "error",
    code,
    message,
    ...details,
  })}\n`);
  process.exit(Number.isInteger(details.exitCode) ? details.exitCode : 1);
}

function parseArgs(argv) {
  const result = {
    endpoints: [],
    output: "",
    selector: "",
    title: "",
    playwrightModule: "",
    discoveryScript: path.join(SCRIPT_DIR, "find-codex-cdp.ps1"),
    timeoutMs: 4000,
    fullPage: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (key === "--full-page") {
      result.fullPage = true;
      continue;
    }
    const value = argv[index + 1];
    if (!value) fail("invalid_arguments", `Missing value for ${key}`, { exitCode: 64 });
    index += 1;
    if (key === "--endpoint") result.endpoints.push(value);
    else if (key === "--output") result.output = value;
    else if (key === "--selector") result.selector = value;
    else if (key === "--title") result.title = value;
    else if (key === "--playwright-module") result.playwrightModule = value;
    else if (key === "--discovery-script") result.discoveryScript = value;
    else if (key === "--timeout-ms") result.timeoutMs = Number.parseInt(value, 10);
    else fail("invalid_arguments", `Unknown argument: ${key}`, { exitCode: 64 });
  }

  if (!result.output) fail("invalid_arguments", "--output is required", { exitCode: 64 });
  if (!Number.isFinite(result.timeoutMs) || result.timeoutMs < 250 || result.timeoutMs > 30000) {
    fail("invalid_arguments", "--timeout-ms must be between 250 and 30000", { exitCode: 64 });
  }
  return result;
}

function normalizeEndpoint(raw) {
  const withScheme = /^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`;
  const url = new URL(withScheme);
  if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(url.hostname)) {
    fail("non_loopback_endpoint", "Only loopback CDP endpoints are allowed", {
      endpoint: raw,
      exitCode: 65,
    });
  }
  url.pathname = "";
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}

function discoverEndpoints(discoveryScript, timeoutMs) {
  const result = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      discoveryScript,
      "-TimeoutMs",
      String(Math.min(timeoutMs, 5000)),
    ],
    { encoding: "utf8", windowsHide: true }
  );

  const stdout = (result.stdout || "").replace(/^\uFEFF/, "").trim();
  if (!stdout) {
    fail("cdp_not_found", "The discovery script returned no CDP candidates", {
      discoveryScript,
      exitCode: 2,
    });
  }

  let payload;
  try {
    payload = JSON.parse(stdout);
  } catch (error) {
    fail("discovery_output_invalid", "Could not parse CDP discovery output", {
      discoveryScript,
      parseError: error.message,
      exitCode: 2,
    });
  }

  return (payload.candidates || []).map((item) => normalizeEndpoint(item.endpoint));
}

async function importPlaywright(explicitModule) {
  const candidates = [];
  if (explicitModule) candidates.push(explicitModule);
  if (process.env.CODEX_PLAYWRIGHT_MODULE) candidates.push(process.env.CODEX_PLAYWRIGHT_MODULE);
  candidates.push("playwright");
  if (process.env.USERPROFILE) {
    candidates.push(path.join(
      process.env.USERPROFILE,
      ".cache",
      "codex-runtimes",
      "codex-primary-runtime",
      "dependencies",
      "node",
      "node_modules",
      "playwright",
      "index.mjs"
    ));
  }

  const errors = [];
  for (const candidate of [...new Set(candidates.filter(Boolean))]) {
    try {
      const specifier = path.isAbsolute(candidate) ? pathToFileURL(candidate).href : candidate;
      const module = await import(specifier);
      if (module.chromium) return module;
      errors.push(`${candidate}: chromium export missing`);
    } catch (error) {
      errors.push(`${candidate}: ${error.message}`);
    }
  }

  fail("playwright_unavailable", "Could not load Playwright", {
    attempts: errors,
    exitCode: 3,
  });
}

async function inspectPage(page) {
  try {
    return await page.evaluate(() => {
      const url = location.href;
      const modeControl = document.querySelector(
        'button[aria-label*="切换模式，当前模式"], button[aria-label*="Switch mode"]'
      );
      const codexComposer = document.querySelector("[data-codex-composer-root]");
      const labelledEditor = document.querySelector(
        '[role="textbox"][aria-label*="ChatGPT"], [role="textbox"][aria-label*="Codex"], [role="textbox"][aria-label*="发消息"]'
      );
      const placedComposer = document.querySelector("[data-composer-placement]");
      const appShellSidebar = document.querySelector('[data-app-shell-sidebar-trigger="true"]');
      const settingsPanel = document.querySelector("[data-settings-panel-slug]");
      const appShellHeader = document.querySelector(
        '[data-testid="app-shell-header-context-menu-surface"]'
      );
      const appMenubar = document.querySelector('[role="menubar"]');
      const avatarMascot = document.querySelector('[data-avatar-mascot="true"]');
      const semanticComposer = Array.from(document.querySelectorAll('[role="textbox"], textarea')).some((node) => {
        let current = node;
        for (let depth = 0; current && depth < 8; depth += 1, current = current.parentElement) {
          if (/ComposerLayout(?:Root|Body|Footer)/.test(String(current.className || ""))) return true;
        }
        return false;
      });
      const forbiddenScheme = /^(devtools|chrome|edge):/i.test(url);
      const titleProductSignal = /Codex|ChatGPT|OpenAI/i.test(document.title);
      const appUrlSignal = /^app:\/\/-\//i.test(url);
      const auxiliarySurface = /[?&]initialRoute=(?:%2F|\/)avatar-overlay(?:&|$)/i.test(url) || Boolean(avatarMascot);

      const strongSignals = [
        Boolean(modeControl),
        Boolean(codexComposer),
        Boolean(labelledEditor),
        Boolean(appShellSidebar),
        Boolean(settingsPanel),
        Boolean(appShellHeader),
        Boolean(appMenubar && appUrlSignal && titleProductSignal),
      ].filter(Boolean).length;

      let score = 0;
      if (modeControl) score += 70;
      if (codexComposer) score += 70;
      if (labelledEditor) score += 60;
      if (placedComposer && (codexComposer || labelledEditor || semanticComposer)) score += 20;
      if (semanticComposer) score += 20;
      if (appShellSidebar) score += 80;
      if (settingsPanel) score += 60;
      if (appShellHeader) score += 50;
      if (appMenubar && appUrlSignal && titleProductSignal) score += 40;
      if (titleProductSignal) score += 10;
      if (appUrlSignal) score += 15;
      if (document.visibilityState === "visible") score += 10;
      if (document.hasFocus()) score += 25;
      if (auxiliarySurface) score -= 200;
      if (forbiddenScheme) score -= 200;

      return {
        title: document.title,
        url,
        score,
        strongSignals,
        visible: document.visibilityState === "visible",
        focused: document.hasFocus(),
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        signals: {
          modeControl: Boolean(modeControl),
          codexComposer: Boolean(codexComposer),
          labelledEditor: Boolean(labelledEditor),
          placedComposer: Boolean(placedComposer),
          semanticComposer,
          appShellSidebar: Boolean(appShellSidebar),
          settingsPanel: Boolean(settingsPanel),
          appShellHeader: Boolean(appShellHeader),
          appMenubar: Boolean(appMenubar),
          avatarMascot: Boolean(avatarMascot),
          titleProductSignal,
          appUrlSignal,
          auxiliarySurface,
        },
      };
    });
  } catch (error) {
    return {
      title: "",
      url: page.url(),
      score: -500,
      strongSignals: 0,
      visible: false,
      focused: false,
      innerWidth: 0,
      innerHeight: 0,
      signals: {},
      inspectionError: error.message,
    };
  }
}

async function findVerifiedRenderer(chromium, endpoints, titleFilter, timeoutMs) {
  const inspected = [];
  for (const endpoint of endpoints) {
    let browser;
    try {
      browser = await chromium.connectOverCDP(endpoint, { timeout: timeoutMs });
    } catch (error) {
      inspected.push({ endpoint, connectionError: error.message });
      continue;
    }

    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        const identity = await inspectPage(page);
        inspected.push({ endpoint, page, identity });
      }
    }
    // Do not call browser.close(): this browser is the user's running Codex instance.
  }

  let verified = inspected.filter((item) =>
    item.page &&
    item.identity.strongSignals >= 1 &&
    item.identity.score >= 60 &&
    !item.identity.signals.auxiliarySurface &&
    !/^(devtools|chrome|edge):/i.test(item.identity.url)
  );

  if (titleFilter) {
    const lower = titleFilter.toLocaleLowerCase();
    verified = verified.filter((item) => item.identity.title.toLocaleLowerCase().includes(lower));
  }

  verified.sort((left, right) => {
    if (left.identity.focused !== right.identity.focused) return left.identity.focused ? -1 : 1;
    if (left.identity.visible !== right.identity.visible) return left.identity.visible ? -1 : 1;
    return right.identity.score - left.identity.score;
  });

  if (verified.length === 0) {
    fail("renderer_not_verified", "No CDP page could be verified as the Codex renderer", {
      inspected: inspected.map((item) => ({
        endpoint: item.endpoint,
        connectionError: item.connectionError,
        identity: item.identity,
      })),
      exitCode: 4,
    });
  }

  const first = verified[0];
  const second = verified[1];
  if (
    second &&
    first.identity.focused === second.identity.focused &&
    first.identity.visible === second.identity.visible &&
    first.identity.score - second.identity.score < 20
  ) {
    fail("renderer_ambiguous", "Multiple Codex renderer pages are equally plausible", {
      candidates: verified.slice(0, 5).map((item) => ({ endpoint: item.endpoint, ...item.identity })),
      hint: "Use --title with a unique page-title substring.",
      exitCode: 5,
    });
  }

  return first;
}

function readPngSize(buffer) {
  const pngSignature = "89504e470d0a1a0a";
  if (buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== pngSignature) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = await importPlaywright(args.playwrightModule);
  const endpoints = [...new Set(
    (args.endpoints.length ? args.endpoints : discoverEndpoints(args.discoveryScript, args.timeoutMs))
      .map(normalizeEndpoint)
  )];

  if (endpoints.length === 0) {
    fail("cdp_not_found", "No local CDP endpoints were discovered", { exitCode: 2 });
  }

  const verified = await findVerifiedRenderer(chromium, endpoints, args.title, args.timeoutMs);
  const outputPath = path.resolve(args.output);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  let cssSize;
  let buffer;
  if (args.selector) {
    const locator = verified.page.locator(args.selector);
    const count = await locator.count();
    if (count !== 1) {
      fail("selector_not_unique", "The selector must resolve to exactly one element", {
        selector: args.selector,
        count,
        exitCode: 6,
      });
    }
    const box = await locator.boundingBox();
    if (!box || box.width <= 0 || box.height <= 0) {
      fail("selector_not_visible", "The selected element has no visible bounding box", {
        selector: args.selector,
        exitCode: 6,
      });
    }
    cssSize = { width: Math.round(box.width), height: Math.round(box.height) };
    buffer = await locator.screenshot({ path: outputPath, type: "png", animations: "disabled", scale: "css" });
  } else {
    cssSize = {
      width: verified.identity.innerWidth,
      height: args.fullPage
        ? await verified.page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0))
        : verified.identity.innerHeight,
    };
    buffer = await verified.page.screenshot({
      path: outputPath,
      type: "png",
      animations: "disabled",
      scale: "css",
      fullPage: args.fullPage,
    });
  }

  const imageSize = readPngSize(buffer);
  const coordinateSafe = Boolean(
    imageSize &&
    Math.abs(imageSize.width - cssSize.width) <= 1 &&
    Math.abs(imageSize.height - cssSize.height) <= 1
  );

  const payload = `${JSON.stringify({
    schemaVersion: 1,
    status: "ok",
    verified: true,
    endpoint: verified.endpoint,
    title: verified.identity.title,
    url: verified.identity.url,
    signals: verified.identity.signals,
    selector: args.selector || null,
    fullPage: args.fullPage,
    outputPath,
    cssSize,
    imageSize,
    coordinateSafe,
  })}\n`;
  await new Promise((resolve, reject) => {
    process.stdout.write(payload, (error) => (error ? reject(error) : resolve()));
  });

  // Disconnect this short-lived CDP client without sending Browser.close to Codex.
  process.exit(0);
}

await main();
