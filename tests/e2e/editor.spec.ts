import fs from "node:fs";
import { expect, test, type Download, type Locator, type Page } from "@playwright/test";

async function openApp(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.locator(".engine-pill")).toHaveText(/^myog-patterns \d+\.\d+\.\d+$/);
}

function section(page: Page, name: string): Locator {
  return page.locator("details.section").filter({ has: page.locator("summary", { hasText: name }) });
}

async function openSection(page: Page, name: string): Promise<Locator> {
  const details = section(page, name);
  const isOpen = await details.evaluate((element) => element.hasAttribute("open"));
  if (!isOpen) await details.locator("summary").click();
  return details;
}

function pieceBadge(page: Page): Locator {
  return page.locator(".panel-head").filter({ hasText: "Piece inspector" }).locator(".badge");
}

async function addRectanglePoints(page: Page): Promise<void> {
  await page.getByRole("button", { name: "+ Add point" }).click();
  const overlay = page.locator("svg.overlay").first();
  const box = await overlay.boundingBox();
  if (!box) throw new Error("Overlay canvas is not visible");
  const click = async (fx: number, fy: number) => {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  };
  await click(0.28, 0.35);
  await click(0.62, 0.35);
  await click(0.62, 0.62);
  await click(0.28, 0.62);
  await page.getByRole("button", { name: /Adding points/ }).click();
  await page.waitForTimeout(250);
}

/** Build a closed four-point rectangle through the actual canvas and inspector UI. */
async function buildRectanglePiece(page: Page): Promise<void> {
  await addRectanglePoints(page);
  const points = section(page, "Points");
  await page.locator("#start-point").selectOption({ label: "A" });
  for (const index of [1, 2, 3]) {
    await page.getByLabel("Connection type").selectOption("line");
    await page.getByRole("button", { name: "Add connection" }).click();
    await points.getByRole("button", { name: "Use as target" }).nth(index).click();
  }
  await page.getByLabel("Connection type").selectOption("close");
  await page.getByRole("button", { name: "Add connection" }).click();
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
}

async function readDownload(download: Download): Promise<string> {
  const path = await download.path();
  if (!path) throw new Error("Download has no path");
  return fs.readFileSync(path, "utf8");
}

async function centerOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Element has no bounding box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height };
}

test("piece editor: variables, invalid-state resilience, annotations, holes, operations, duplicate and seams", async ({
  page,
}) => {
  await openApp(page);
  await buildRectanglePiece(page);
  await expect(page.locator(".svg-preview-layer svg text.edge-label")).toHaveCount(4);

  // Global variable drives a point coordinate.
  const leftPanel = page.locator("aside.panel").first();
  await leftPanel.getByRole("button", { name: "+ Variable" }).click();
  await leftPanel.locator('input[placeholder="name"]').fill("W");
  await leftPanel.locator('input[placeholder="expression"]').fill("8");
  const points = section(page, "Points");
  await points.locator('input[aria-label="Point x expression"]').nth(1).fill("W");
  await page.waitForTimeout(500);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Invalid expression keeps the last valid preview and reports the field path.
  const xInputs = points.locator('input[aria-label="Point x expression"]');
  await xInputs.nth(2).fill("W +");
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".error-box")).toContainText("points[2].x");
  // Invalid state shows the schematic instead of a stale SVG preview.
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(0);
  await expect(page.locator("svg.overlay .point-handle")).toHaveCount(3);
  await xInputs.nth(2).fill("W + 2");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);

  // Free annotation is rendered in the live SVG preview.
  const annotations = await openSection(page, "Free annotations");
  await annotations.getByRole("button", { name: "+ Annotation" }).click();
  await annotations.locator('input[placeholder="text"]').fill("Cut lining here");
  await expect.poll(async () => (await page.locator(".svg-preview-layer").innerHTML()).includes("Cut lining here")).toBe(true);

  // Post-build operation.
  const operations = await openSection(page, "Post-build operations");
  await operations.getByRole("button", { name: "+ Add operation" }).click();
  await page.waitForTimeout(600);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await expect(operations.locator(".card")).toHaveCount(1);

  // Polygon hole at the piece centre keeps the piece valid.
  const holes = await openSection(page, "Holes");
  await holes.getByRole("button", { name: "+ Polygon hole" }).click();
  await page.waitForTimeout(650);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await expect(holes.locator(".card")).toHaveCount(1);

  // Duplicate definition and seam matching between the two identical pieces.
  await page.getByRole("button", { name: "Duplicate", exact: true }).first().click();
  await expect(leftPanel.locator(".piece-item")).toHaveCount(2);
  await expect(pieceBadge(page)).toHaveText("valid");
  const seams = await openSection(page, "Seam matching");
  await seams.getByRole("button", { name: "+ Seam check" }).click();
  await expect(seams.locator(".badge.ok")).toHaveText("matched");
  await seams.getByRole("button", { name: "Add matching notches at this fraction" }).click();
  await page.waitForTimeout(500);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
});

test("piece canvas: grid, stable view, pan/zoom, fixed-size points, drag clamp, reveal and live removal", async ({
  page,
}) => {
  await openApp(page);
  await addRectanglePoints(page);
  const stage = page.locator(".svg-stage");
  const stageBox = await stage.boundingBox();
  if (!stageBox) throw new Error("Canvas stage is missing");

  // Grid has its own checkbox and is independent of snapping.
  await expect(page.locator(".grid-layer")).toHaveCount(1);
  expect(await page.locator(".grid-layer line").count()).toBeGreaterThan(4);
  const gridCheckbox = page.locator(".toolbar-row label.check").filter({ hasText: "grid" }).locator('input[type="checkbox"]');
  const snapCheckbox = page.locator(".toolbar-row label.check").filter({ hasText: "snap" }).locator('input[type="checkbox"]');
  await gridCheckbox.uncheck();
  await expect(page.locator(".grid-layer")).toHaveCount(0);
  await snapCheckbox.uncheck();
  await gridCheckbox.check();
  await expect(page.locator(".grid-layer")).toHaveCount(1);
  await gridCheckbox.uncheck();
  await expect(page.locator(".grid-layer")).toHaveCount(0);
  await gridCheckbox.check();
  await snapCheckbox.check();
  await expect(page.locator(".grid-layer")).toHaveCount(1);

  const handles = page.locator("svg.overlay g.point-handle");
  const visualCircles = page.locator('svg.overlay g.point-handle circle[r="6.5"]');
  await expect(handles).toHaveCount(4);
  await expect(visualCircles).toHaveCount(4);

  const aBefore = await centerOf(handles.nth(0));
  const bBefore = await centerOf(handles.nth(1));
  const sizeBefore = await centerOf(visualCircles.nth(0));

  // Adding a connection must not move, zoom or refit the canvas.
  const points = section(page, "Points");
  await page.locator("#start-point").selectOption({ label: "A" });
  await page.getByLabel("Connection type").selectOption("line");
  await page.getByRole("button", { name: "Add connection" }).click();
  await points.getByRole("button", { name: "Use as target" }).nth(1).click();
  await page.waitForTimeout(450);
  let aNow = await centerOf(handles.nth(0));
  let bNow = await centerOf(handles.nth(1));
  expect(Math.abs(aNow.x - aBefore.x)).toBeLessThan(0.75);
  expect(Math.abs(aNow.y - aBefore.y)).toBeLessThan(0.75);
  expect(Math.abs(bNow.x - bBefore.x)).toBeLessThan(0.75);
  expect(Math.abs(bNow.y - bBefore.y)).toBeLessThan(0.75);

  for (const index of [2, 3]) {
    await page.getByRole("button", { name: "Add connection" }).click();
    await points.getByRole("button", { name: "Use as target" }).nth(index).click();
  }
  await page.getByLabel("Connection type").selectOption("close");
  await page.getByRole("button", { name: "Add connection" }).click();
  await expect(pieceBadge(page)).toHaveText("valid");
  aNow = await centerOf(handles.nth(0));
  bNow = await centerOf(handles.nth(1));
  expect(Math.abs(aNow.x - aBefore.x)).toBeLessThan(0.75);
  expect(Math.abs(aNow.y - aBefore.y)).toBeLessThan(0.75);
  expect(Math.abs(bNow.x - bBefore.x)).toBeLessThan(0.75);
  expect(Math.abs(bNow.y - bBefore.y)).toBeLessThan(0.75);

  // Wheel zooms around the pointer and points keep the same on-screen size.
  const spanBefore = Math.hypot(bNow.x - aNow.x, bNow.y - aNow.y);
  await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
  await page.mouse.wheel(0, -500);
  await page.waitForTimeout(250);
  const aZoom = await centerOf(handles.nth(0));
  const bZoom = await centerOf(handles.nth(1));
  const spanAfterZoom = Math.hypot(bZoom.x - aZoom.x, bZoom.y - aZoom.y);
  expect(spanAfterZoom).toBeGreaterThan(spanBefore * 1.2);
  const sizeAfterZoom = await centerOf(visualCircles.nth(0));
  expect(Math.abs(sizeAfterZoom.width - sizeBefore.width)).toBeLessThan(0.75);
  expect(Math.abs(sizeAfterZoom.height - sizeBefore.height)).toBeLessThan(0.75);

  // Dragging empty canvas pans the view without changing the project.
  const panStart = { x: stageBox.x + stageBox.width * 0.9, y: stageBox.y + stageBox.height * 0.12 };
  await page.mouse.move(panStart.x, panStart.y);
  await page.mouse.down();
  await page.mouse.move(panStart.x + 60, panStart.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const aPan = await centerOf(handles.nth(0));
  expect(aPan.x - aZoom.x).toBeGreaterThan(48);
  expect(aPan.y - aZoom.y).toBeGreaterThan(30);

  // Dragging a point with the mouse is clamped to the visible canvas.
  const aBox = await handles.nth(0).boundingBox();
  if (!aBox) throw new Error("Point A handle missing");
  await page.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width + 500, stageBox.y + stageBox.height + 500, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const clamped = await centerOf(visualCircles.nth(0));
  expect(clamped.x).toBeGreaterThan(stageBox.x + 6);
  expect(clamped.x).toBeLessThan(stageBox.x + stageBox.width - 6);
  expect(clamped.y).toBeGreaterThan(stageBox.y + 6);
  expect(clamped.y).toBeLessThan(stageBox.y + stageBox.height - 6);
  await expect(page.locator(".error-box")).toHaveCount(0);

  // A far typed coordinate auto-zooms/pans so the point stays visible.
  await points.locator('input[aria-label="Point x expression"]').nth(1).fill("100");
  await expect
    .poll(async () => (await handles.nth(1).locator("title").textContent()) ?? "")
    .toContain("(100.00,");
  await expect
    .poll(async () => {
      const box = await visualCircles.nth(1).boundingBox();
      return (
        !!box &&
        box.x >= stageBox.x &&
        box.x + box.width <= stageBox.x + stageBox.width &&
        box.y >= stageBox.y &&
        box.y + box.height <= stageBox.y + stageBox.height
      );
    })
    .toBe(true);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Fit brings every point back into view and pixel size stays constant.
  await page.getByRole("button", { name: "Fit piece" }).click();
  await page.waitForTimeout(200);
  for (let index = 0; index < 4; index += 1) {
    const box = await visualCircles.nth(index).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(stageBox.x);
    expect(box!.x + box!.width).toBeLessThanOrEqual(stageBox.x + stageBox.width);
    expect(box!.y).toBeGreaterThanOrEqual(stageBox.y);
    expect(box!.y + box!.height).toBeLessThanOrEqual(stageBox.y + stageBox.height);
  }
  const sizeAfterFit = await centerOf(visualCircles.nth(0));
  expect(Math.abs(sizeAfterFit.width - sizeBefore.width)).toBeLessThan(0.75);

  // Removing the closing connection of a holed piece makes it invalid; the old
  // outline/connection must disappear immediately and the schematic must show
  // only the three remaining connections.
  const holes = await openSection(page, "Holes");
  await holes.getByRole("button", { name: "+ Polygon hole" }).click();
  await page.waitForTimeout(500);
  await expect(pieceBadge(page)).toHaveText("valid");
  const connections = section(page, "Connections");
  await expect(connections.locator(".card")).toHaveCount(4);
  await connections.locator(".card").last().locator('button[title="Remove connection"]').click();
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(0);
  await expect(page.locator("svg.overlay .sketch line")).toHaveCount(3);
  await expect(connections.locator(".card")).toHaveCount(3);
  await expect(page.locator(".error-box")).toContainText("Live preview paused");
});

test("piece points: start/last/active colours, cursor icons, arrow keys and global variable error placement", async ({
  page,
}) => {
  await openApp(page);
  await addRectanglePoints(page);
  const points = section(page, "Points");
  const handles = page.locator("svg.overlay g.point-handle");
  const dots = page.locator("svg.overlay g.point-handle circle.point-dot");
  const fillOf = async (index: number) => dots.nth(index).getAttribute("fill");

  // Canvas background shows a grab cursor, point handles a move cursor.
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "grab");
  await expect(handles.nth(0)).toHaveCSS("cursor", "move");

  // Start point is teal; the last connection target is amber.
  await page.locator("#start-point").selectOption({ label: "A" });
  await expect.poll(() => fillOf(0)).toBe("#1f6f5c");
  await page.getByLabel("Connection type").selectOption("line");
  await page.getByRole("button", { name: "Add connection" }).click();
  await points.getByRole("button", { name: "Use as target" }).nth(1).click();
  await expect.poll(() => fillOf(1)).toBe("#f59e0b");
  expect(await fillOf(0)).toBe("#1f6f5c");
  await page.getByRole("button", { name: "Add connection" }).click();
  await points.getByRole("button", { name: "Use as target" }).nth(2).click();
  await expect.poll(() => fillOf(2)).toBe("#f59e0b");
  expect(await fillOf(1)).toBe("#ffffff");

  // While dragging, the active point turns red and the cursor is the move icon.
  const aBox = await handles.nth(0).boundingBox();
  if (!aBox) throw new Error("Point A handle missing");
  await page.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(aBox.x + aBox.width / 2 + 28, aBox.y + aBox.height / 2 + 10, { steps: 3 });
  await expect(handles.nth(0)).toHaveClass(/active/);
  await expect.poll(() => fillOf(0)).toBe("#e11d48");
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "move");
  await page.mouse.up();
  await expect.poll(() => fillOf(0)).toBe("#1f6f5c");

  // Panning shows the grabbing cursor.
  const stageBox = await page.locator(".svg-stage").boundingBox();
  if (!stageBox) throw new Error("Stage missing");
  await page.mouse.move(stageBox.x + stageBox.width * 0.9, stageBox.y + stageBox.height * 0.12);
  await page.mouse.down();
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "grabbing");
  await page.mouse.up();
  await page.click('button[aria-label="Fit piece"]');
  await page.waitForTimeout(200);

  // Clicking a point selects it; arrow keys move it by gridStep, Ctrl+arrow by one tenth.
  const dBox = await handles.nth(3).boundingBox();
  if (!dBox) throw new Error("Point D handle missing");
  await page.mouse.click(dBox.x + dBox.width / 2, dBox.y + dBox.height / 2);
  await expect(handles.nth(3)).toHaveClass(/selected/);
  const xInput = points.locator('input[aria-label="Point x expression"]').nth(3);
  const yInput = points.locator('input[aria-label="Point y expression"]').nth(3);
  const beforeX = Number(await xInput.inputValue());
  const beforeY = Number(await yInput.inputValue());
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(beforeX + 1, 4);
  await page.keyboard.press("Control+ArrowUp");
  await expect.poll(async () => Number(await yInput.inputValue())).toBeCloseTo(beforeY - 0.1, 4);

  // ArrowUp/Down inside numeric expression cells use the same grid steps.
  await xInput.focus();
  const cellX = Number(await xInput.inputValue());
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(cellX + 1, 4);
  await page.keyboard.press("Control+ArrowUp");
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(cellX + 1.1, 4);

  // Global variable errors appear in the canvas notice area, not above the tabs.
  const leftPanel = page.locator("aside.panel").first();
  await leftPanel.getByRole("button", { name: "+ Variable" }).click();
  await expect(page.locator(".canvas-notices .error-box")).toContainText("Variable name must not be empty");
  await expect(page.locator(".app-shell > .error-box")).toHaveCount(0);
  await leftPanel.locator('input[placeholder="name"]').fill("W");
  await leftPanel.locator('input[placeholder="expression"]').fill("10");
  await expect(page.locator(".canvas-notices .error-box")).toHaveCount(0);
});

test("sheet and fabric canvas: zoom, grid, clamped dragging, arrow keys and numeric stepping", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  await page.getByRole("button", { name: /^Sheet/ }).click();
  await page.waitForTimeout(350);
  await page.getByRole("button", { name: "+ First piece" }).click();
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);
  const stage = page.locator(".svg-stage");
  let stageBox = await stage.boundingBox();
  if (!stageBox) throw new Error("Sheet stage missing");

  // Grid checkbox on Sheet is independent of snap.
  const gridCheckbox = page.locator(".toolbar-row label.check").filter({ hasText: "grid" }).locator('input[type="checkbox"]');
  await expect(page.locator(".grid-layer")).toHaveCount(1);
  await gridCheckbox.uncheck();
  await expect(page.locator(".grid-layer")).toHaveCount(0);
  await gridCheckbox.check();
  await expect(page.locator(".grid-layer")).toHaveCount(1);

  // Wheel zoom magnifies the placement; cursor changes for piece dragging.
  const pieceRect = page.locator('svg.overlay rect[style*="cursor:move"]').first();
  const initialBox = await pieceRect.boundingBox();
  if (!initialBox) throw new Error("Sheet placement rectangle missing");
  await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(250);
  const zoomedBox = await pieceRect.boundingBox();
  expect(zoomedBox!.width).toBeGreaterThan(initialBox.width * 1.1);
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "grab");
  await expect(pieceRect).toHaveCSS("cursor", "move");

  // Dragging far outside the canvas is clamped to the visible area.
  await page.mouse.move(zoomedBox!.x + zoomedBox!.width / 2, zoomedBox!.y + zoomedBox!.height / 2);
  await page.mouse.down();
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "move");
  await page.mouse.move(stageBox.x + stageBox.width + 500, stageBox.y + stageBox.height + 500, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(450);
  const clampedBox = await pieceRect.boundingBox();
  expect(clampedBox!.x).toBeGreaterThanOrEqual(stageBox.x - 2);
  expect(clampedBox!.x + clampedBox!.width).toBeLessThanOrEqual(stageBox.x + stageBox.width + 2);
  expect(clampedBox!.y).toBeGreaterThanOrEqual(stageBox.y - 2);
  expect(clampedBox!.y + clampedBox!.height).toBeLessThanOrEqual(stageBox.y + stageBox.height + 2);
  await expect(page.locator(".error-box")).toHaveCount(0);
  await page.getByRole("button", { name: "Fit sheet" }).click();
  await page.waitForTimeout(200);

  // Selected instance moves with arrow keys and numeric cells step the same way.
  const instX = page.locator('input[id^="inst-x-"]');
  const instY = page.locator('input[id^="inst-y-"]');
  const sheetX = Number(await instX.inputValue());
  const sheetY = Number(await instY.inputValue());
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Number(await instX.inputValue())).toBeCloseTo(sheetX + 1, 4);
  await page.keyboard.press("Control+ArrowDown");
  await expect.poll(async () => Number(await instY.inputValue())).toBeCloseTo(sheetY + 0.1, 4);
  await instX.focus();
  const cellSheetX = Number(await instX.inputValue());
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => Number(await instX.inputValue())).toBeCloseTo(cellSheetX + 1, 4);
  await page.keyboard.press("Control+ArrowUp");
  await expect.poll(async () => Number(await instX.inputValue())).toBeCloseTo(cellSheetX + 1.1, 4);

  // Fabric roll: auto layout, grid toggle, zoom and clamped dragging.
  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  await page.waitForTimeout(350);
  await page.getByRole("button", { name: "Auto layout" }).click();
  const placements = section(page, "Placements");
  await expect(placements.locator(".card")).toHaveCount(1);
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);
  stageBox = await stage.boundingBox();
  if (!stageBox) throw new Error("Fabric stage missing");
  const fabricGrid = page.locator(".toolbar-row label.check").filter({ hasText: "grid" }).locator('input[type="checkbox"]');
  await expect(page.locator(".grid-layer")).toHaveCount(1);
  await fabricGrid.uncheck();
  await expect(page.locator(".grid-layer")).toHaveCount(0);
  await fabricGrid.check();
  await expect(page.locator(".grid-layer")).toHaveCount(1);

  const rollRect = page.locator('svg.overlay rect[style*="cursor:move"]').first();
  const rollInitial = await rollRect.boundingBox();
  if (!rollInitial) throw new Error("Roll placement rectangle missing");
  await page.mouse.move(rollInitial.x + rollInitial.width / 2, rollInitial.y + rollInitial.height / 2);
  await page.mouse.wheel(0, -450);
  await page.waitForTimeout(250);
  const rollZoomed = await rollRect.boundingBox();
  expect(rollZoomed!.width).toBeGreaterThan(rollInitial.width * 1.1);
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "grab");
  await expect(rollRect).toHaveCSS("cursor", "move");

  await page.mouse.move(rollZoomed!.x + rollZoomed!.width / 2, rollZoomed!.y + rollZoomed!.height / 2);
  await page.mouse.down();
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "move");
  await page.mouse.move(stageBox.x + stageBox.width + 500, stageBox.y + stageBox.height + 500, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(450);
  const rollClamped = await rollRect.boundingBox();
  expect(rollClamped!.x).toBeGreaterThanOrEqual(stageBox.x - 2);
  expect(rollClamped!.x + rollClamped!.width).toBeLessThanOrEqual(stageBox.x + stageBox.width + 2);
  expect(rollClamped!.y).toBeGreaterThanOrEqual(stageBox.y - 2);
  expect(rollClamped!.y + rollClamped!.height).toBeLessThanOrEqual(stageBox.y + stageBox.height + 2);
  await expect(page.locator(".error-box")).toHaveCount(0);
  await page.getByRole("button", { name: "Fit roll" }).click();
  await page.waitForTimeout(200);

  // Selected roll placement: body arrows and numeric Y cell stepping.
  const placementCard = placements.locator(".card").first();
  await placementCard.locator("button.piece-item").click();
  const placementY = placementCard.locator('input[type="number"]').nth(1);
  const rollY = Number(await placementY.inputValue());
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(rollY - 1, 4);
  await page.keyboard.press("Control+ArrowUp");
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(rollY - 1.1, 4);
  await placementY.focus();
  const cellRollY = Number(await placementY.inputValue());
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(cellRollY + 1, 4);
  await page.keyboard.press("Control+ArrowUp");
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(cellRollY + 1.1, 4);
});

test("project files: save, new, load, validation errors and autosave restore", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  await page.locator("#piece-label").fill("Saved panel");
  const displaySelect = page.locator(".topbar label").filter({ hasText: "Display / export" }).locator("select");
  await displaySelect.selectOption("mm");
  const annotations = await openSection(page, "Free annotations");
  await annotations.getByRole("button", { name: "+ Annotation" }).click();
  await annotations.locator('input[placeholder="text"]').fill("Saved note");
  await page.waitForTimeout(650);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save", exact: true }).click(),
  ]);
  const savedPath = await download.path();
  if (!savedPath) throw new Error("Missing saved project path");
  expect(download.suggestedFilename()).toMatch(/\.myogproj$/);
  const saved = JSON.parse(fs.readFileSync(savedPath, "utf8"));
  expect(saved.format).toBe("myog-patterns-editor");
  expect(saved.version).toBe(1);
  expect(saved.unit).toBe("cm");
  expect(saved.displayUnit).toBe("mm");
  expect(saved.pieces).toHaveLength(1);
  expect(saved.pieces[0].label).toBe("Saved panel");
  expect(saved.pieces[0].connections).toHaveLength(4);
  expect(saved.pieces[0].annotations[0].text).toBe("Saved note");
  expect(saved.sheet.settings.margin).toBe(1.5);

  // New project.
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "centimetres (cm)" }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.locator("aside.panel").first().locator(".piece-item")).toHaveCount(1);
  await expect(page.locator("#piece-label")).toHaveValue("New piece");

  // Load saved file.
  await page.locator('input[type="file"]').setInputFiles(savedPath);
  await expect(page.locator("#piece-label")).toHaveValue("Saved panel");
  await expect(displaySelect).toHaveValue("mm");
  await expect(page.locator(".svg-preview-layer svg text.edge-label")).toHaveCount(4);
  await expect(pieceBadge(page)).toHaveText("valid");

  // Unsupported version is rejected clearly and leaves current work untouched.
  await page.locator('input[type="file"]').setInputFiles({
    name: "future.myogproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ format: "myog-patterns-editor", version: 99 })),
  });
  await expect(page.locator(".modal")).toContainText("Unsupported project version 99");
  await page.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(page.locator("#piece-label")).toHaveValue("Saved panel");

  // Missing references are rejected with a path.
  const badProject = JSON.parse(fs.readFileSync(savedPath, "utf8"));
  badProject.sheet.instances = [{ id: "s", pieceId: "missing", x: 0, y: 0, rotation: 0, mirror: false }];
  await page.locator('input[type="file"]').setInputFiles({
    name: "broken.myogproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(badProject)),
  });
  await expect(page.locator(".modal")).toContainText('references missing piece "missing"');
  await page.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(page.locator("#piece-label")).toHaveValue("Saved panel");

  // Autosave survives a reload.
  await page.waitForTimeout(800);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.locator("#piece-label")).toHaveValue("Saved panel");
  await expect(page.locator(".svg-preview-layer svg text.edge-label")).toHaveCount(4);
});

test("sheet: manual placement, overlap warning, rotation, exports and tiled print", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);

  await page.getByRole("button", { name: /^Sheet/ }).click();
  await expect(page.locator(".stage-empty")).toContainText("The sheet is empty");
  await page.getByRole("button", { name: "+ First piece" }).click();
  await page.getByRole("button", { name: "+ First piece" }).click();
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);
  await expect(page.locator(".svg-preview-layer svg .cut")).not.toHaveCount(0);

  const leftPanel = page.locator("aside.panel").first();
  await expect(leftPanel.locator(".card")).toHaveCount(2);
  const xInput = page.locator('input[id^="inst-x-"]');
  const yInput = page.locator('input[id^="inst-y-"]');
  await xInput.fill("0");
  await yInput.fill("0");
  await expect(page.locator(".warning-box")).toContainText("Bounding boxes overlap");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Typed coordinates and numeric rotation move the selected instance.
  await xInput.fill("2");
  await yInput.fill("1");
  await page.locator('input[id^="inst-r-"]').fill("45");
  await page.waitForTimeout(500);
  await expect(page.locator('input[id^="inst-r-"]')).toHaveValue("45");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Rotation handle snaps to 15° increments.
  await leftPanel.locator(".card").first().locator("button.piece-item").click();
  const handle = page.locator('svg.overlay circle[style*="cursor:grab"]');
  await expect(handle).toHaveCount(1);
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error("Rotation handle missing");
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 120, handleBox.y + handleBox.height / 2 + 30, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const snapped = Number(await page.locator('input[id^="inst-r-"]').inputValue());
  expect(snapped).toBeGreaterThan(0);
  expect(snapped % 15).toBe(0);

  // Display unit switch converts final stats and exported labels.
  const displaySelect = page.locator(".topbar label").filter({ hasText: "Display / export" }).locator("select");
  await displaySelect.selectOption("mm");
  await expect(page.locator(".kv").first()).toContainText("mm");

  const [svgDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "SVG sheet" }).click(),
  ]);
  const svgText = await readDownload(svgDownload);
  expect(svgText.startsWith("<svg")).toBe(true);
  expect(svgText).toContain('class="cut"');
  expect(svgText).toContain('class="stitch"');
  expect(svgText).toContain("50 x 50 mm");

  const [dxfDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "DXF", exact: true }).click(),
  ]);
  const dxfText = await readDownload(dxfDownload);
  expect(dxfText).toContain("$INSUNITS");
  expect(dxfText).toContain("EOF");

  // Tiled print pages open in a body-level portal with print CSS.
  const printDetails = await openSection(page, "Print & tiled pages");
  await printDetails.getByRole("button", { name: /Print tiled pages/ }).click();
  await expect(page.locator(".modal")).toContainText("Tiled print pages");
  await expect(page.locator(".print-page").first()).toBeVisible();
  const firstPageHtml = await page.locator(".print-page").first().innerHTML();
  expect(firstPageHtml).toContain("Print at 100%");
  expect(await page.locator(".print-page").count()).toBeGreaterThanOrEqual(1);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".app-shell")).toBeHidden();
  await expect(page.locator(".print-page").first()).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".modal")).toHaveCount(0);
});

test("fabric rolls: auto layout with quantity, manual edits, warnings, errors and exports", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  await page.locator("#piece-label").fill("Front panel");
  await page.locator("#piece-quantity").fill("2");
  await page.waitForTimeout(400);

  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  await expect(page.locator(".stage-empty")).toContainText("This roll is empty");
  await page.getByRole("button", { name: "Auto layout" }).click();
  const placements = section(page, "Placements");
  await expect(placements.locator(".card")).toHaveCount(2);
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);
  await expect(page.locator(".error-box")).toHaveCount(0);
  const stats = page.locator("aside.panel").last().locator("dl.kv").first();
  await expect(stats).toContainText("Placements");
  await expect(stats).toContainText("2");

  // Drag the first placement along the roll.
  await placements.locator(".card").first().locator("button.piece-item").click();
  const firstRect = page.locator('svg.overlay rect[style*="cursor:move"]').first();
  const rectBox = await firstRect.boundingBox();
  if (!rectBox) throw new Error("Placement rectangle missing");
  const yField = placements.locator(".card").first().locator('input[type="number"]').nth(1);
  const yBefore = Number(await yField.inputValue());
  await page.mouse.move(rectBox.x + rectBox.width / 2, rectBox.y + rectBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(rectBox.x + rectBox.width / 2, rectBox.y + rectBox.height / 2 + 45, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const yAfter = Number(await yField.inputValue());
  expect(yAfter).toBeGreaterThan(yBefore);

  // Rotation presets and arbitrary angle.
  await placements.locator(".card").first().getByRole("button", { name: "90°" }).click();
  await expect(placements.locator(".card").first().locator('input[type="number"]').nth(2)).toHaveValue("90");
  await placements.locator(".card").first().locator('input[type="number"]').nth(2).fill("30");
  await page.waitForTimeout(500);
  await expect(placements.locator(".card").first().locator('input[type="number"]').nth(2)).toHaveValue("30");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Overlap warning is non-blocking (put both placements on top of each other).
  await placements.locator(".card").first().locator("button.piece-item").click();
  await placements.locator(".card").first().locator('input[type="number"]').nth(0).fill("0");
  await placements.locator(".card").first().locator('input[type="number"]').nth(1).fill("0");
  const secondCard = placements.locator(".card").nth(1);
  await secondCard.locator("button.piece-item").click();
  await secondCard.locator('input[type="number"]').nth(0).fill("0");
  await secondCard.locator('input[type="number"]').nth(1).fill("0");
  await expect(page.locator(".warning-box")).toContainText("Bounding boxes overlap");

  // Export roll SVG.
  const [rollDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download SVG" }).click(),
  ]);
  expect(rollDownload.suggestedFilename()).toMatch(/_main_roll\.svg$/);
  const rollSvg = await readDownload(rollDownload);
  expect(rollSvg.startsWith("<svg")).toBe(true);
  expect(rollSvg).toContain("utilization");

  // A roll that is too narrow produces an error and keeps the stale preview visible.
  await page.locator("#roll-width").fill("3");
  await expect(page.locator(".error-box")).toContainText(/does not fit in the fabric width|wider than the fabric/);
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);
  await expect(page.locator(".stage-note")).toContainText("stale preview");
  await page.locator("#roll-width").fill("150");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await expect(page.locator(".stage-note")).toHaveCount(0);
  await expect(placements.locator(".card")).toHaveCount(2);

  // Multiple rolls and aggregate totals.
  await page.getByRole("button", { name: "+ Roll" }).click();
  await expect(page.locator("aside.panel").first().locator(".card")).toHaveCount(2);
  await expect(page.locator("aside.panel").last()).toContainText("All rolls totals");
  await expect(page.locator("aside.panel").last()).toContainText("Rolls\n2");

  // Switching back shows the first roll's placements again.
  await page.locator("aside.panel").first().locator(".card").first().locator("button.piece-item").click();
  await expect(placements.locator(".card")).toHaveCount(2);
});
