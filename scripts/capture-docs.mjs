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

  // Tiled print preview with trim guides and scissors.
  const printSection = section("Print & tiled pages");
  await printSection.locator("summary").click();
  await printSection.locator("select").first().selectOption("A6");
  await printSection.getByRole("button", { name: /Print tiled pages/ }).click();
  await page.locator(".print-page").first().waitFor({ state: "visible", timeout: 60000 });
  await page.waitForTimeout(350);
  await shot("tiled-trim-guides.jpg");
  await page.locator(".modal-foot").getByRole("button", { name: "Close" }).click();

  // Notes tab: create a named checklist and place it on the sheet.
  await page.getByRole("button", { name: /^Notes/ }).click();
  await page.getByRole("button", { name: "+ New", exact: true }).click();
  await page.locator("#note-title").fill("Packing list");
  const noteItems = page.locator('input[aria-label="Note item text"]');
  await noteItems.first().fill("Tent body");
  for (const [index, text] of ["Stakes", "Stove", "Repair tape"].entries()) {
    await page.getByRole("button", { name: "+ Item", exact: true }).click();
    await noteItems.nth(index + 1).fill(text);
  }
  await page.locator("#note-list-style").selectOption("checklist");
  await page.locator('input[aria-label="Check item"]').nth(2).check();
  await page.waitForTimeout(300);
  await shot("notes-tab.jpg");

  await page.getByRole("button", { name: /^Sheets/ }).click();
  await page.waitForTimeout(500);
  await page.locator('select[aria-label="Add note to sheet"]').selectOption({ label: "Packing list" });
  await page.waitForTimeout(5000);
  await shot("sheet-notes.jpg");

  // Multiple sheets with a fixed landscape paper format.
  await page.locator("aside.panel").first().locator(".panel-scroll").getByRole("button", { name: "+ Sheet", exact: true }).click();
  await page.waitForTimeout(300);
  await page.locator("#sheet-size-mode").selectOption("fixed");
  await page.locator("#sheet-orientation").selectOption("landscape");
  await page.getByRole("button", { name: "+ First piece" }).click();
  await page.waitForTimeout(5000);
  await shot("sheet-multiple.jpg");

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

  // Friendly error with location, suggestion and Go to field.
  await page.locator("aside.panel").first().locator(".piece-item").filter({ hasText: "Curved tarp panel" }).click();
  await page.waitForTimeout(700);
  const errorPanel = page.locator("aside.panel").first();
  await errorPanel.getByRole("button", { name: "+ Variable", exact: true }).click();
  await errorPanel.locator('input[placeholder="name"]').fill("Width");
  await errorPanel.locator('input[placeholder="expression"]').fill("10");
  await section("Points").locator('input[aria-label="Point x expression"]').nth(1).fill("Widht + 1");
  await page.locator(".canvas-notices .error-box").first().waitFor({ state: "visible", timeout: 60000 });
  await page.waitForTimeout(500);
  await shot("errors-friendly.jpg");
} finally {
  await browser.close();
  if (server) server.kill("SIGTERM");
}
