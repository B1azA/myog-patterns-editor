#!/usr/bin/env node
// Captures documentation screenshots from the real built editor.
// Usage: npm run build && npm run docs:capture
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "docs", "assets");
const base = process.env.DOCS_URL ?? "http://127.0.0.1:4173";
fs.mkdirSync(outDir, { recursive: true });

async function isUp() {
  try {
    const response = await fetch(base + "/");
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForServer(timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isUp()) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`Preview server did not start at ${base}`);
}

let server = null;
if (!(await isUp())) {
  server = spawn("npm", ["run", "preview", "--", "--host", "127.0.0.1"], {
    cwd: root,
    stdio: "ignore",
  });
  await waitForServer();
}

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1680, height: 1040 },
  acceptDownloads: true,
});
const page = await context.newPage();
page.setDefaultTimeout(60000);

async function waitReady() {
  await page.locator(".overlay-screen").waitFor({ state: "detached", timeout: 120000 });
  await page.locator(".engine-pill").waitFor({ state: "visible" });
  await page.waitForTimeout(500);
}

async function shot(name, options = {}) {
  const target = path.join(outDir, name);
  await page.screenshot({ path: target, type: "jpeg", quality: 86, ...options });
  console.log("captured", path.relative(root, target));
}

async function openExample(slug) {
  await page.goto(`${base}/?example=${slug}`, { waitUntil: "domcontentloaded" });
  await waitReady();
  await page.locator(".piece-preview svg").waitFor({ state: "visible", timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(700);
}

function section(name) {
  return page.locator("details.section").filter({ has: page.locator("summary", { hasText: name }) });
}

try {
  // Fresh interface without an example.
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await waitReady();
  await shot("getting-started.jpg");

  // Beginner stuff sack example.
  await openExample("stuff-sack");
  await shot("overview.jpg");

  // Temporary measurement overlay with straight segments and total length.
  await page.locator(".toolbar-row").getByRole("button", { name: "Measure", exact: true }).click();
  const dots = page.locator("svg.overlay g.point-handle circle.point-dot");
  for (const index of [0, 1, 2]) {
    const box = await dots.nth(index).boundingBox();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  await page.waitForTimeout(300);
  await shot("measure-tool.jpg");
  await page.keyboard.press("Escape");

  const leftPanel = page.locator("aside.panel").first();
  await leftPanel.screenshot({ path: path.join(outDir, "guide-variables.jpg"), type: "jpeg", quality: 88 });
  console.log("captured docs/assets/guide-variables.jpg");

  const settings = section("Settings & metadata");
  await settings.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await settings.screenshot({ path: path.join(outDir, "settings-metadata.jpg"), type: "jpeg", quality: 88 });
  console.log("captured docs/assets/settings-metadata.jpg");

  const points = section("Points");
  await points.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await shot("guide-points.jpg");

  const connections = section("Connections");
  const firstCard = connections.locator(".card").first();
  await firstCard.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await shot("guide-connections.jpg");

  await firstCard.locator(".hem-folds").scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await shot("guide-hem.jpg");

  // Connection type dropdown with an option hint visible.
  await page.locator(".toolbar-row button.hint-select-button").first().scrollIntoViewIfNeeded();
  await page.locator(".toolbar-row button.hint-select-button").first().click();
  await page.locator('.hint-select-option[data-value="spline"]').hover();
  await page.waitForTimeout(700);
  await shot("connections-dropdown.jpg");
  await page.keyboard.press("Escape");

  // Shortcut help modal.
  await page.keyboard.press("Shift+/");
  await page.locator(".shortcuts-modal").waitFor({ state: "visible" });
  await page.waitForTimeout(250);
  await shot("shortcuts.jpg");
  await page.keyboard.press("Escape");

  // Dark theme preview.
  await page.getByRole("button", { name: "Dark theme" }).click();
  await page.waitForTimeout(350);
  await shot("piece-dark.jpg");
  await page.getByRole("button", { name: "Light theme" }).click();

  // Sheet tab.
  await page.getByRole("button", { name: /^Sheet/ }).click();
  await page.locator(".svg-preview-layer svg").waitFor({ state: "visible", timeout: 60000 });
  await page.waitForTimeout(700);
  await shot("guide-sheet.jpg");

  // Fabric tab with auto layout.
  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Auto layout" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".panel .card").length >= 1);
  await page.waitForTimeout(900);
  await shot("guide-fabric.jpg");

  // Feature playground example.
  await openExample("feature-playground");
  await shot("feature-curved.jpg");

  await section("Internal seams").scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot("internal-seams.jpg");
  await section("Seam matching").scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot("internal-seam-matching.jpg");

  await page.locator("aside.panel").first().locator(".piece-item").filter({ hasText: "Patch pocket" }).click();
  await page.waitForTimeout(800);
  await section("Holes").scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot("feature-pocket.jpg");
} finally {
  await browser.close();
  if (server) server.kill("SIGTERM");
}
