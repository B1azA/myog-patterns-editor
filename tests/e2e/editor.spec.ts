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
  await page.locator("#start-point").selectOption({ label: "1" });
  await chooseConnectionType(page, "line");
  await page.getByRole("button", { name: "Add connection", exact: true }).click();
  for (const index of [1, 2, 3]) {
    await points.getByRole("button", { name: "Use as target" }).nth(index).click();
  }
  await chooseConnectionType(page, "close");
  await points.getByRole("button", { name: "Close here" }).first().click();
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Add connection", exact: true })).toBeVisible();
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

function connectionTypeButton(page: Page): Locator {
  return page.locator('.toolbar-row button.hint-select-button[aria-label="Connection type"]');
}

async function chooseConnectionType(page: Page, value: string): Promise<void> {
  await connectionTypeButton(page).click();
  await page.locator(`.hint-select-option[data-value="${value}"]`).click();
}

async function chooseHintSelect(scope: Locator, label: string, value: string): Promise<void> {
  await scope.getByRole("button", { name: label, exact: true }).click();
  await scope.locator(`.hint-select-option[data-value="${value}"]`).click();
}

async function stubSavePicker(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as any).__savedFiles = [];
    (window as any).showSaveFilePicker = async (options: { suggestedName?: string }) => ({
      createWritable: async () => {
        let text = "";
        return {
          write: async (data: string | Blob) => {
            text += typeof data === "string" ? data : await data.text();
          },
          close: async () => {
            (window as any).__savedFiles.push({ name: options?.suggestedName ?? "", text });
          },
        };
      },
    });
  });
}

async function rapidKeys(
  page: Page,
  key: string,
  count: number,
  options: { ctrlKey?: boolean } = {},
): Promise<void> {
  await page.evaluate(
    ({ key, count, ctrlKey }) => {
      for (let index = 0; index < count; index += 1) {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key, ctrlKey, bubbles: true, cancelable: true }),
        );
      }
    },
    { key, count, ctrlKey: options.ctrlKey ?? false },
  );
}

test("piece editor: variables, invalid-state resilience, annotations, holes, operations, duplicate and seams", async ({
  page,
}) => {
  await openApp(page);
  const brandLogo = page.locator(".brand-logo");
  await expect(brandLogo).toBeVisible();
  await expect
    .poll(async () => brandLogo.evaluate((element) => (element as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "./logo.svg");
  await buildRectanglePiece(page);
  await expect(page.locator(".svg-preview-layer svg text.edge-label")).toHaveCount(4);
  // Piece preview stays transparent so the canvas theme/grid shows through.
  await expect(page.locator(".svg-preview-layer.world")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");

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

  // Adding connections must not move, zoom or refit the canvas.
  const points = section(page, "Points");
  await page.locator("#start-point").selectOption({ label: "1" });
  await chooseConnectionType(page, "line");
  const addConnection = page.getByRole("button", { name: "Add connection", exact: true });
  await addConnection.click();
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");
  for (const index of [1, 2, 3]) {
    await points.getByRole("button", { name: "Use as target" }).nth(index).click();
  }
  await page.waitForTimeout(300);
  let aNow = await centerOf(handles.nth(0));
  let bNow = await centerOf(handles.nth(1));
  expect(Math.abs(aNow.x - aBefore.x)).toBeLessThan(0.75);
  expect(Math.abs(aNow.y - aBefore.y)).toBeLessThan(0.75);
  expect(Math.abs(bNow.x - bBefore.x)).toBeLessThan(0.75);
  expect(Math.abs(bNow.y - bBefore.y)).toBeLessThan(0.75);

  await chooseConnectionType(page, "close");
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");
  await points.getByRole("button", { name: "Close here" }).first().click();
  await expect(pieceBadge(page)).toHaveText("valid");
  await page.keyboard.press("Escape");
  await expect(addConnection).toHaveAttribute("aria-pressed", "false");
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

  // Plain left-drag on empty canvas no longer pans; Ctrl/Cmd + left-drag does.
  const panStart = { x: stageBox.x + stageBox.width * 0.9, y: stageBox.y + stageBox.height * 0.12 };
  await page.mouse.move(panStart.x, panStart.y);
  await page.mouse.down();
  await page.mouse.move(panStart.x + 60, panStart.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  const aPlain = await centerOf(handles.nth(0));
  expect(Math.abs(aPlain.x - aZoom.x)).toBeLessThan(1.5);
  expect(Math.abs(aPlain.y - aZoom.y)).toBeLessThan(1.5);
  await page.keyboard.down("Control");
  await page.mouse.move(panStart.x, panStart.y);
  await page.mouse.down();
  await page.mouse.move(panStart.x + 60, panStart.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Control");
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

  // Restore a clean rectangle before creating the hole: the clamped drag above
  // intentionally left a degenerate outline whose bounding-box centre depends
  // on stage size and could fall outside the polygon on some runners.
  const pointXs = points.locator('input[aria-label="Point x expression"]');
  const pointYs = points.locator('input[aria-label="Point y expression"]');
  const cleanRectangle = [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ] as const;
  for (const [index, [x, y]] of cleanRectangle.entries()) {
    await pointXs.nth(index).fill(String(x));
    await pointYs.nth(index).fill(String(y));
  }
  await page.waitForTimeout(650);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Removing the closing connection of a holed piece makes it invalid; the old
  // outline/connection must disappear immediately and the schematic must show
  // only the three remaining connections.
  const holes = await openSection(page, "Holes");
  await holes.getByRole("button", { name: "+ Polygon hole" }).click();
  await page.waitForTimeout(650);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  const connections = section(page, "Connections");
  await expect(connections.locator(".card")).toHaveCount(4);
  await connections.locator(".card").last().locator('button[title="Remove connection"]').click();
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(0);
  await expect(page.locator("svg.overlay .sketch line")).toHaveCount(3);
  await expect(connections.locator(".card")).toHaveCount(3);
  await expect(page.locator(".error-box")).toContainText("This piece can’t be drawn yet");
  await expect(page.locator(".error-box")).toContainText("Holes can only be added to a closed piece");
});

test("piece points: start/last/active colours, cursor icons, arrow keys and global variable error placement", async ({
  page,
}) => {
  await openApp(page);
  await addRectanglePoints(page);
  const points = section(page, "Points");
  const handles = page.locator("svg.overlay g.point-handle");
  const dots = page.locator("svg.overlay g.point-handle circle.point-dot");
  const fillOf = async (index: number) => dots.nth(index).evaluate((element) => getComputedStyle(element).fill);

  // Canvas background shows a grab cursor, point handles a move cursor.
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "grab");
  await expect(handles.nth(0)).toHaveCSS("cursor", "move");

  // Start point is teal; the last connection target is amber. Connection mode
  // stays active so several targets can be clicked in a row.
  await page.locator("#start-point").selectOption({ label: "1" });
  await expect.poll(() => fillOf(0)).toBe("rgb(31, 111, 92)");
  await chooseConnectionType(page, "line");
  await page.getByRole("button", { name: "Add connection", exact: true }).click();
  await points.getByRole("button", { name: "Use as target" }).nth(1).click();
  await expect.poll(() => fillOf(1)).toBe("rgb(245, 158, 11)");
  expect(await fillOf(0)).toBe("rgb(31, 111, 92)");
  await points.getByRole("button", { name: "Use as target" }).nth(2).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => fillOf(2)).toBe("rgb(245, 158, 11)");
  expect(await fillOf(1)).toBe("rgb(255, 255, 255)");

  // While dragging, the red ghost follows the pointer, the original point is
  // dimmed and the cursor is the move icon.
  const aBox = await handles.nth(0).boundingBox();
  if (!aBox) throw new Error("Point A handle missing");
  const ghost = page.locator("svg.overlay .ghost-point");
  await page.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(aBox.x + aBox.width / 2 + 28, aBox.y + aBox.height / 2 + 10, { steps: 3 });
  await expect(ghost).toHaveCount(1);
  await expect(ghost).toHaveClass(/active/);
  await expect
    .poll(() => ghost.locator("circle.point-dot").evaluate((element) => getComputedStyle(element).fill))
    .toBe("rgb(225, 29, 72)");
  await expect(handles.nth(0)).toHaveClass(/ghosted/);
  await expect.poll(() => fillOf(0)).toBe("rgb(229, 231, 235)");
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "move");
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  await expect.poll(() => fillOf(0)).toBe("rgb(31, 111, 92)");

  // Ctrl + left drag pans and shows the grabbing cursor.
  const stageBox = await page.locator(".svg-stage").boundingBox();
  if (!stageBox) throw new Error("Stage missing");
  await page.keyboard.down("Control");
  await page.mouse.move(stageBox.x + stageBox.width * 0.9, stageBox.y + stageBox.height * 0.12);
  await page.mouse.down();
  await expect(page.locator("svg.overlay")).toHaveCSS("cursor", "grabbing");
  await page.mouse.up();
  await page.keyboard.up("Control");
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
  const sheetPaper = page.locator(".svg-preview-layer.world");
  await expect(sheetPaper).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const sheetBorder = page.locator("rect.paper-border");
  await expect(sheetBorder).toHaveCount(1);
  await expect(sheetBorder).toHaveAttribute("stroke-width", "2");
  expect(await sheetBorder.evaluate((element) => getComputedStyle(element).stroke)).toBe("rgb(17, 17, 17)");
  const stage = page.locator(".svg-stage");
  let stageBox = await stage.boundingBox();
  if (!stageBox) throw new Error("Sheet stage missing");

  // Grid is on by default on Sheet and Fabric; snap is off by default.
  const gridCheckbox = page.locator(".toolbar-row label.check").filter({ hasText: "grid" }).locator('input[type="checkbox"]');
  const sheetSnap = page.locator(".toolbar-row label.check").filter({ hasText: "snap" }).locator('input[type="checkbox"]');
  await expect(gridCheckbox).toBeChecked();
  await expect(sheetSnap).not.toBeChecked();
  await expect(page.locator(".grid-layer")).toHaveCount(1);
  await gridCheckbox.uncheck();
  await expect(page.locator(".grid-layer")).toHaveCount(0);
  await gridCheckbox.check();
  await expect(page.locator(".grid-layer")).toHaveCount(1);

  // Wheel zoom magnifies the placement; cursor changes for piece dragging.
  // The paper border thickness stays constant while zooming.
  const pieceRect = page.locator('svg.overlay rect[style*="cursor:move"]').first();
  const initialBox = await pieceRect.boundingBox();
  if (!initialBox) throw new Error("Sheet placement rectangle missing");
  await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(250);
  expect(await sheetBorder.evaluate((element) => getComputedStyle(element).strokeWidth)).toBe("2px");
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
  const fabricSnap = page.locator(".toolbar-row label.check").filter({ hasText: "snap" }).locator('input[type="checkbox"]');
  await expect(fabricGrid).toBeChecked();
  await expect(fabricSnap).not.toBeChecked();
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
  const rollOutlineBox = await page.locator("rect.roll-outline").boundingBox();
  if (!rollOutlineBox) throw new Error("Roll outline missing");
  expect(rollClamped!.x).toBeGreaterThanOrEqual(rollOutlineBox.x - 2);
  expect(rollClamped!.x + rollClamped!.width).toBeLessThanOrEqual(rollOutlineBox.x + rollOutlineBox.width + 2);
  expect(rollClamped!.y).toBeGreaterThanOrEqual(rollOutlineBox.y - 2);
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


test("piece connection mode is sticky, survives type changes and Escape stops modes", async ({ page }) => {
  await openApp(page);
  await addRectanglePoints(page);
  const points = section(page, "Points");
  const connections = section(page, "Connections");
  const handles = page.locator("svg.overlay g.point-handle");
  const overlay = page.locator("svg.overlay").first();
  const box = await overlay.boundingBox();
  if (!box) throw new Error("Overlay canvas is not visible");

  // Add point mode toggles on and Escape switches it off.
  const addPoint = page.getByRole("button", { name: "+ Add point" });
  await addPoint.click();
  await expect(page.getByRole("button", { name: /Adding points/ })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "+ Add point" })).toHaveAttribute("aria-pressed", "false");

  await page.locator("#start-point").selectOption({ label: "1" });
  await chooseConnectionType(page, "line");
  const addConnection = page.getByRole("button", { name: "Add connection", exact: true });
  await addConnection.click();
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");

  // Clicking a point handle on the canvas adds a connection and keeps the mode active.
  const bBox = await handles.nth(1).boundingBox();
  if (!bBox) throw new Error("Point B handle missing");
  await page.mouse.click(bBox.x + bBox.width / 2, bBox.y + bBox.height / 2);
  await expect(connections.locator(".card")).toHaveCount(1);
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");

  // Changing the connection type does not cancel the mode.
  await chooseConnectionType(page, "close");
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");
  await expect(points.getByRole("button", { name: "Close here" }).first()).toBeVisible();
  await chooseConnectionType(page, "line");

  // Empty canvas creates a new point plus its connection while the mode stays active.
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.5);
  await expect(handles).toHaveCount(5);
  await expect(connections.locator(".card")).toHaveCount(2);
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");

  // Continue clicking existing targets in the same mode, then close the loop.
  const cBox = await handles.nth(2).boundingBox();
  const dBox = await handles.nth(3).boundingBox();
  if (!cBox || !dBox) throw new Error("Rectangle handles missing");
  await page.mouse.click(cBox.x + cBox.width / 2, cBox.y + cBox.height / 2);
  await page.mouse.click(dBox.x + dBox.width / 2, dBox.y + dBox.height / 2);
  await expect(connections.locator(".card")).toHaveCount(4);
  await chooseConnectionType(page, "close");
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");
  const aBox = await handles.nth(0).boundingBox();
  if (!aBox) throw new Error("Point A handle missing");
  await page.mouse.click(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2);
  await expect(connections.locator(".card")).toHaveCount(5);
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");
  await expect(pieceBadge(page)).toHaveText("valid");

  // Clicking the toggle again, or pressing Escape, leaves the mode.
  await addConnection.click();
  await expect(addConnection).toHaveAttribute("aria-pressed", "false");
  await addConnection.click();
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(addConnection).toHaveAttribute("aria-pressed", "false");
  await expect(points.getByRole("button", { name: "Use as target" })).toHaveCount(0);
});

test("piece ghost: drag and rapid nudges are optimistic, single undo step and Escape cancels", async ({ page }) => {
  await openApp(page);
  await addRectanglePoints(page);
  const points = section(page, "Points");
  const handles = page.locator("svg.overlay g.point-handle");
  const ghost = page.locator("svg.overlay .ghost-point");
  const xInput = points.locator('input[aria-label="Point x expression"]').nth(3);
  const yInput = points.locator('input[aria-label="Point y expression"]').nth(3);

  const dBox = await handles.nth(3).boundingBox();
  if (!dBox) throw new Error("Point D handle missing");
  const startX = Number(await xInput.inputValue());
  const startY = Number(await yInput.inputValue());

  // Escape cancels an in-flight drag without committing anything.
  await page.mouse.move(dBox.x + dBox.width / 2, dBox.y + dBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dBox.x + dBox.width / 2 + 32, dBox.y + dBox.height / 2 + 16, { steps: 4 });
  await expect(ghost).toHaveCount(1);
  await expect(handles.nth(3)).toHaveClass(/ghosted/);
  expect(Number(await xInput.inputValue())).toBeCloseTo(startX, 4);
  await page.keyboard.press("Escape");
  await expect(ghost).toHaveCount(0);
  await page.mouse.up();
  await page.waitForTimeout(250);
  expect(Number(await xInput.inputValue())).toBeCloseTo(startX, 4);

  // Dragging shows the ghost immediately, edits the project only on release and
  // records a single undo step for the whole gesture.
  await page.mouse.move(dBox.x + dBox.width / 2, dBox.y + dBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dBox.x + dBox.width / 2 + 42, dBox.y + dBox.height / 2 + 18, { steps: 4 });
  await expect(ghost).toHaveCount(1);
  expect(Number(await xInput.inputValue())).toBeCloseTo(startX, 4);
  await page.mouse.up();
  await expect
    .poll(async () => Number(await xInput.inputValue()))
    .toBeGreaterThan(startX);
  await expect(ghost).toHaveCount(0);
  const draggedX = Number(await xInput.inputValue());
  const draggedY = Number(await yInput.inputValue());
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(startX, 4);
  await expect.poll(async () => Number(await yInput.inputValue())).toBeCloseTo(startY, 4);
  await expect
    .poll(async () => (await handles.nth(3).locator("title").textContent()) ?? "")
    .toContain(`(${startX.toFixed(2)}, ${startY.toFixed(2)})`);

  // Rapid arrow presses accumulate steps in the ghost before one coalesced commit.
  await handles.nth(3).click();
  await expect(handles.nth(3)).toHaveClass(/selected/);
  await rapidKeys(page, "ArrowRight", 4);
  await expect(ghost).toHaveCount(1);
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(startX + 4, 4);
  await expect(ghost).toHaveCount(0);
  await rapidKeys(page, "ArrowUp", 3, { ctrlKey: true });
  await expect(ghost).toHaveCount(1);
  await expect.poll(async () => Number(await yInput.inputValue())).toBeCloseTo(startY - 0.3, 4);
  // Both nudge bursts are coalesced into one history step.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(startX, 4);
  await expect.poll(async () => Number(await yInput.inputValue())).toBeCloseTo(startY, 4);

  // Escape cancels a pending nudge commit before the pause elapses.
  await rapidKeys(page, "ArrowRight", 1);
  await expect(ghost).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(ghost).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(Number(await xInput.inputValue())).toBeCloseTo(startX, 4);

  // Numeric cells read the live DOM value and step with the grid / Ctrl tenths.
  await xInput.fill("2");
  await xInput.focus();
  for (let index = 0; index < 3; index += 1) await page.keyboard.press("ArrowUp");
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(5, 4);
  await page.keyboard.press("Control+ArrowDown");
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(4.9, 4);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(startX, 4);
  expect(draggedX).not.toBeCloseTo(startX, 4);
  expect(draggedY).not.toBeCloseTo(startY, 4);
});

test("sheet: ghost movement and rotation, negative coordinates and all-side growth", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  // Add a hole so the rotation ghost must show the real cut shape, not just a rectangle.
  const holes = await openSection(page, "Holes");
  await holes.getByRole("button", { name: "+ Polygon hole" }).click();
  await expect(pieceBadge(page)).toHaveText("valid");
  await page.getByRole("button", { name: /^Sheet/ }).click();
  await page.getByRole("button", { name: "+ First piece" }).click();
  await page.getByRole("button", { name: "+ First piece" }).click();
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);
  await page.waitForTimeout(250);

  const leftPanel = page.locator("aside.panel").first();
  const cards = leftPanel.locator(".card");
  await expect(cards).toHaveCount(2);
  const sheetSize = page
    .locator("dl.kv")
    .filter({ has: page.locator("dt", { hasText: "Sheet size" }) })
    .locator("dd")
    .first();
  const parseSize = async (): Promise<[number, number]> => {
    const text = await sheetSize.innerText();
    const numbers = [...text.matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
    return [numbers[0], numbers[1]];
  };
  // Stack both pieces at the origin first so moving one to negative X/Y grows
  // the sheet in every direction (width and height both increase).
  const secondCard = cards.nth(1);
  await secondCard.locator("button.piece-item").click();
  const xInput = page.locator('input[id^="inst-x-"]');
  const yInput = page.locator('input[id^="inst-y-"]');
  await xInput.fill("0");
  await yInput.fill("0");
  // Sheet width = 9 cm piece + 2 * 1.5 cm margin; height also includes the
  // 2 cm gap and the 5 cm calibration footer.
  await expect.poll(async () => (await parseSize())[0]).toBeCloseTo(12, 1);
  await expect.poll(async () => (await parseSize())[1]).toBeCloseTo(17, 1);
  const beforeSize = await parseSize();

  // Negative X and Y are accepted and grow the sheet left/up as well as right/down.
  await xInput.fill("-2");
  await yInput.fill("-1");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await expect.poll(async () => (await parseSize())[0]).toBeCloseTo(14, 1);
  await expect.poll(async () => (await parseSize())[1]).toBeCloseTo(18, 1);
  expect((await parseSize())[0]).toBeGreaterThan(beforeSize[0]);
  expect((await parseSize())[1]).toBeGreaterThan(beforeSize[1]);

  // Fit and verify the overlay rectangles align with the SVG sheet content
  // shifted by the logical content origin (margin 15 mm, logical min -20/-10 mm).
  await page.getByRole("button", { name: "Fit sheet" }).click();
  await page.waitForTimeout(200);
  const previewBox = await page.locator(".svg-preview-layer.world").boundingBox();
  if (!previewBox) throw new Error("Sheet preview missing");
  const pieces = page.locator('svg.overlay rect[style*="cursor:move"]');
  await expect(pieces).toHaveCount(2);
  const rectBoxes = await Promise.all([0, 1].map(async (index) => (await pieces.nth(index).boundingBox())!));
  const zoom = previewBox.width / 140; // sheet width is 140 mm with the negative placement
  const sortedByLeft = [...rectBoxes].sort((a, b) => a.x - b.x);
  // SVG stroke extends the DOM bounding box by about half a stroke width.
  expect(Math.abs(sortedByLeft[0].x - previewBox.x - 15 * zoom)).toBeLessThan(1.5);
  expect(Math.abs(sortedByLeft[1].x - previewBox.x - 35 * zoom)).toBeLessThan(1.5);
  const sortedByTop = [...rectBoxes].sort((a, b) => a.y - b.y);
  expect(Math.abs(sortedByTop[0].y - previewBox.y - 15 * zoom)).toBeLessThan(1.5);
  expect(Math.abs(sortedByTop[1].y - previewBox.y - 25 * zoom)).toBeLessThan(1.5);

  // Ghost drag: only the ghost outline moves before release, then one commit.
  const ghostRect = page.locator('svg.overlay rect[stroke="var(--ghost-stroke)"]');
  const preview = page.locator(".svg-preview-layer");
  const targetBox = sortedByLeft[0];
  const xBeforeDrag = Number(await xInput.inputValue());
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2 + 45, targetBox.y + targetBox.height / 2 + 25, { steps: 5 });
  await expect(ghostRect).toHaveCount(1);
  await expect(preview).toHaveClass(/stale/);
  expect(Number(await xInput.inputValue())).toBeCloseTo(xBeforeDrag, 4);
  await page.keyboard.press("Escape");
  await expect(ghostRect).toHaveCount(0);
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(Number(await xInput.inputValue())).toBeCloseTo(xBeforeDrag, 4);

  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2 + 60, targetBox.y + targetBox.height / 2 + 30, { steps: 6 });
  await expect(ghostRect).toHaveCount(1);
  expect(Number(await xInput.inputValue())).toBeCloseTo(xBeforeDrag, 4);
  await page.mouse.up();
  await expect.poll(async () => Number(await xInput.inputValue())).not.toBeCloseTo(xBeforeDrag, 4);
  await expect(ghostRect).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(-2, 4);
  await page.waitForTimeout(350);

  // Rapid nudges accumulate in the ghost and coalesce into one undo step.
  await secondCard.locator("button.piece-item").click();
  await rapidKeys(page, "ArrowRight", 3);
  await expect(ghostRect).toHaveCount(1);
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(1, 4);
  await rapidKeys(page, "ArrowDown", 3, { ctrlKey: true });
  await expect(ghostRect).toHaveCount(1);
  await expect.poll(async () => Number(await yInput.inputValue())).toBeCloseTo(-0.7, 4);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Number(await xInput.inputValue())).toBeCloseTo(-2, 4);
  await expect.poll(async () => Number(await yInput.inputValue())).toBeCloseTo(-1, 4);
  await page.waitForTimeout(350);

  // Escape cancels a pending sheet nudge.
  await rapidKeys(page, "ArrowRight", 1);
  await expect(ghostRect).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(ghostRect).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(Number(await xInput.inputValue())).toBeCloseTo(-2, 4);

  // Rotation gesture uses a ghost outline and commits once on release.
  await page.getByRole("button", { name: "Fit sheet" }).click();
  await page.waitForTimeout(150);
  await secondCard.locator("button.piece-item").click();
  const handle = page.locator("svg.overlay .rotation-handle-hit");
  await expect(handle).toHaveCount(1);
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error("Sheet rotation handle missing");
  const rotationInput = page.locator('input[id^="inst-r-"]');
  const rotationBefore = Number(await rotationInput.inputValue());
  await expect(handle).toHaveAttribute("r", "18");
  await expect(handle).toHaveCSS("cursor", "grab");
  const visibleHandle = page.locator("svg.overlay .rotation-handle-visible");
  const handleStrokeBefore = await visibleHandle.evaluate((element) => getComputedStyle(element).stroke);
  await handle.hover();
  const handleStrokeHover = await visibleHandle.evaluate((element) => getComputedStyle(element).stroke);
  expect(handleStrokeHover).not.toBe(handleStrokeBefore);
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 90, handleBox.y + handleBox.height / 2 + 30, { steps: 6 });
  const rotationGhost = page.locator("svg.overlay path.rotation-ghost-shape");
  await expect(rotationGhost).toHaveCount(1);
  await expect(rotationGhost).toHaveAttribute("fill-rule", "evenodd");
  await expect(rotationGhost).toHaveAttribute("stroke", "var(--ghost-stroke)");
  // Outer contour + hole = two closed subpaths in the real piece shape.
  expect(((await rotationGhost.getAttribute("d")) ?? "").match(/M/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  await expect(preview).toHaveClass(/stale/);
  expect(Number(await rotationInput.inputValue())).toBeCloseTo(rotationBefore, 4);
  await page.mouse.up();
  await expect.poll(async () => Number(await rotationInput.inputValue())).not.toBeCloseTo(rotationBefore, 4);
  await expect(rotationGhost).toHaveCount(0);
  await expect(page.locator(".error-box")).toHaveCount(0);
});

test("fabric roll: ghost drag and nudge, Escape cancel, clamping and rapid steps", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  await page.getByRole("button", { name: "Auto layout" }).click();
  const placements = section(page, "Placements");
  await expect(placements.locator(".card")).toHaveCount(1);
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);
  await page.waitForTimeout(200);

  const card = placements.locator(".card").first();
  await card.locator("button.piece-item").click();
  const inputs = card.locator('input[type="number"]');
  const placementX = inputs.nth(0);
  const placementY = inputs.nth(1);
  const startX = Number(await placementX.inputValue());
  const startY = Number(await placementY.inputValue());

  const preview = page.locator(".svg-preview-layer");
  const ghostRect = page.locator('svg.overlay rect[stroke="var(--ghost-stroke)"]');
  const pieceRect = page.locator('svg.overlay rect[style*="cursor:move"]').first();
  const initial = await pieceRect.boundingBox();
  if (!initial) throw new Error("Roll placement rectangle missing");

  // Ghost drag does not change the stored placement until release.
  await page.mouse.move(initial.x + initial.width / 2, initial.y + initial.height / 2);
  await page.mouse.down();
  await page.mouse.move(initial.x + initial.width / 2 + 40, initial.y + initial.height / 2 + 30, { steps: 5 });
  await expect(ghostRect).toHaveCount(1);
  await expect(preview).toHaveClass(/stale/);
  expect(Number(await placementY.inputValue())).toBeCloseTo(startY, 4);
  await page.mouse.up();
  await expect.poll(async () => Number(await placementY.inputValue())).not.toBeCloseTo(startY, 4);
  await expect(ghostRect).toHaveCount(0);
  await expect.poll(async () => Number(await placementX.inputValue())).not.toBeCloseTo(startX, 4);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(startY, 4);
  await expect.poll(async () => Number(await placementX.inputValue())).toBeCloseTo(startX, 4);
  await page.waitForTimeout(350);

  // Escape cancels an in-flight roll drag.
  const reset = await pieceRect.boundingBox();
  if (!reset) throw new Error("Roll placement rectangle missing after undo");
  await page.mouse.move(reset.x + reset.width / 2, reset.y + reset.height / 2);
  await page.mouse.down();
  await page.mouse.move(reset.x + reset.width / 2 + 30, reset.y + reset.height / 2 + 20, { steps: 4 });
  await expect(ghostRect).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(ghostRect).toHaveCount(0);
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(Number(await placementY.inputValue())).toBeCloseTo(startY, 4);

  // Rapid body nudges accumulate in the ghost and coalesce into one undo entry.
  await card.locator("button.piece-item").click();
  await rapidKeys(page, "ArrowDown", 3);
  await expect(ghostRect).toHaveCount(1);
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(startY + 3, 4);
  await rapidKeys(page, "ArrowRight", 2, { ctrlKey: true });
  await expect(ghostRect).toHaveCount(1);
  await expect.poll(async () => Number(await placementX.inputValue())).toBeCloseTo(startX + 0.2, 4);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(startY, 4);
  await expect.poll(async () => Number(await placementX.inputValue())).toBeCloseTo(startX, 4);
  await page.waitForTimeout(350);

  // Escape cancels a pending nudge.
  await rapidKeys(page, "ArrowDown", 1);
  await expect(ghostRect).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(ghostRect).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(Number(await placementY.inputValue())).toBeCloseTo(startY, 4);

  // Rotation handle also previews with a ghost and commits once on release.
  await card.locator("button.piece-item").click();
  const rotationInput = inputs.nth(2);
  const rotationStart = Number(await rotationInput.inputValue());
  const handle = page.locator("svg.overlay .rotation-handle-hit");
  await expect(handle).toHaveCount(1);
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error("Roll rotation handle missing");
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 90, handleBox.y + handleBox.height / 2 + 30, { steps: 6 });
  const rotationGhost = page.locator("svg.overlay path.rotation-ghost-shape");
  await expect(rotationGhost).toHaveCount(1);
  await expect(rotationGhost).toHaveAttribute("fill-rule", "evenodd");
  await expect(preview).toHaveClass(/stale/);
  expect(Number(await rotationInput.inputValue())).toBeCloseTo(rotationStart, 4);
  await page.mouse.up();
  await expect.poll(async () => Number(await rotationInput.inputValue())).not.toBeCloseTo(rotationStart, 4);
  await expect(rotationGhost).toHaveCount(0);

  // Numeric cells step from the live DOM value.
  await placementY.focus();
  const cellStart = Number(await placementY.inputValue());
  for (let index = 0; index < 3; index += 1) await page.keyboard.press("ArrowUp");
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(cellStart + 3, 4);
  await page.keyboard.press("Control+ArrowUp");
  await expect.poll(async () => Number(await placementY.inputValue())).toBeCloseTo(cellStart + 3.1, 4);
  await expect(page.locator(".error-box")).toHaveCount(0);
});

test("piece point numbering, connection titles and double-click connection editor", async ({ page }) => {
  await openApp(page);
  await addRectanglePoints(page);
  const points = section(page, "Points");
  const names = await points
    .locator('input[aria-label="Point name"]')
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  expect(names).toEqual(["1", "2", "3", "4"]);
  // The first inserted point is preselected as the start point.
  const startSelect = page.locator("#start-point");
  expect(await startSelect.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.textContent)).toBe("1");

  const connections = section(page, "Connections");
  await page.locator("#start-point").selectOption({ label: "1" });
  await chooseConnectionType(page, "line");
  await page.getByRole("button", { name: "Add connection", exact: true }).click();
  for (const index of [1, 2, 3]) {
    await points.getByRole("button", { name: "Use as target" }).nth(index).click();
  }
  await chooseConnectionType(page, "close");
  await points.getByRole("button", { name: "Close here" }).first().click();
  await page.keyboard.press("Escape");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(connections.locator(".card-title")).toHaveText([
    "#1 A · line → 2",
    "#2 B · line → 3",
    "#3 C · line → 4",
    "#4 D · close",
  ]);

  // Double-click the midpoint of the first rendered edge (between points 1 and 2).
  const dots = page.locator("svg.overlay g.point-handle circle.point-dot");
  const first = await centerOf(dots.nth(0));
  const second = await centerOf(dots.nth(1));
  await page.mouse.dblclick((first.x + second.x) / 2, (first.y + second.y) / 2);
  const dialog = page.locator(".connection-modal");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".modal-head h2")).toHaveText("#1 A · line → 2");

  // Editing in the dialog updates the connection live.
  await chooseHintSelect(dialog, "Connection type", "parabola");
  await expect(dialog.locator(".modal-head h2")).toHaveText("#1 A · parabola → 2");
  await expect(connections.locator(".card-title").first()).toHaveText("#1 A · parabola → 2");

  // Escape closes the dialog and leaves the editor untouched.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Another edge opens its own dialog; clicking the backdrop closes it.
  const third = await centerOf(dots.nth(2));
  await page.mouse.dblclick((second.x + third.x) / 2, (second.y + third.y) / 2);
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".modal-head h2")).toHaveText("#2 B · line → 3");
  await page.locator(".modal-backdrop").click({ position: { x: 5, y: 5 } });
  await expect(dialog).toHaveCount(0);

  // A corner radius creates an extra fillet_arc edge in evaluation; connection
  // hit paths must still map to the right connections (including the last two).
  const secondCard = connections.locator(".card").nth(1);
  await secondCard.locator(".grid3 input.mono").nth(1).fill("1");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".connection-hit")).toHaveCount(4);
  await page.locator(".connection-hit").nth(3).dispatchEvent("dblclick");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".modal-head h2")).toContainText("#4");
  await expect(dialog.locator(".modal-head h2")).toContainText("close");
  await page.keyboard.press("Escape");
  await page.locator(".connection-hit").nth(2).dispatchEvent("dblclick");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".modal-head h2")).toContainText("#3");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("keyboard shortcuts, shortcut help modal and input guards", async ({ page }) => {
  await openApp(page);

  // Help modal opens with ? (Shift+/) and lists the shortcut groups.
  await page.keyboard.press("Shift+/");
  const shortcuts = page.locator(".shortcuts-modal");
  await expect(shortcuts).toBeVisible();
  await expect(shortcuts).toContainText("Save project");
  await expect(shortcuts).toContainText("Open project");
  await expect(shortcuts).toContainText("New project");
  await expect(shortcuts).toContainText("Toggle Add point mode");
  await expect(shortcuts).toContainText("Toggle Add connection mode");
  await expect(shortcuts).toContainText("Next connection type");
  await expect(shortcuts).toContainText("Double-click");
  await expect(shortcuts).toContainText("Pan canvas");
  await expect(shortcuts).toContainText("Ctrl/Cmd");
  await expect(shortcuts).toContainText("Left drag");
  await expect(shortcuts).toContainText("Delete selected object");
  await page.keyboard.press("Escape");
  await expect(shortcuts).toHaveCount(0);

  // Typing in an input must not trigger single-letter shortcuts.
  const nameInput = page.getByLabel("Project name");
  await nameInput.fill("");
  await nameInput.click();
  await nameInput.press("g");
  await page.keyboard.press("Shift+/");
  await expect(page.locator(".shortcuts-modal")).toHaveCount(0);
  await expect(page.locator(".grid-layer")).toHaveCount(1);
  expect(await nameInput.inputValue()).toMatch(/^g[?/]$/);
  await nameInput.fill("Untitled project");
  await nameInput.evaluate((element) => (element as HTMLInputElement).blur());

  // Piece modes and connection type shortcuts.
  await page.keyboard.press("p");
  await expect(page.getByRole("button", { name: /Adding points/ })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "+ Add point" })).toHaveAttribute("aria-pressed", "false");

  await addRectanglePoints(page);
  await page.locator("#start-point").selectOption({ label: "1" });
  const typeSelect = connectionTypeButton(page);
  await expect(typeSelect).toHaveAttribute("data-value", "line");
  await page.keyboard.press("t");
  await expect(typeSelect).toHaveAttribute("data-value", "parabola");
  await page.keyboard.press("Shift+t");
  await expect(typeSelect).toHaveAttribute("data-value", "line");
  await page.keyboard.press("4");
  await expect(typeSelect).toHaveAttribute("data-value", "tangent_arc");
  await page.keyboard.press("1");
  await expect(typeSelect).toHaveAttribute("data-value", "line");
  // Czech layouts produce the digit with Shift held; the physical Digit code must still work.
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "3", code: "Digit3", shiftKey: true, bubbles: true, cancelable: true }),
    );
  });
  await expect(typeSelect).toHaveAttribute("data-value", "catenary");
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "1", code: "Digit1", shiftKey: true, bubbles: true, cancelable: true }),
    );
  });
  await expect(typeSelect).toHaveAttribute("data-value", "line");
  await page.keyboard.press("c");
  const addConnection = page.getByRole("button", { name: "Add connection", exact: true });
  await expect(addConnection).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(addConnection).toHaveAttribute("aria-pressed", "false");

  // Grid, snap and selection cycling.
  await page.keyboard.press("g");
  await expect(page.locator(".grid-layer")).toHaveCount(0);
  await page.keyboard.press("g");
  await expect(page.locator(".grid-layer")).toHaveCount(1);
  const snapCheckbox = page.locator(".toolbar-row label.check").filter({ hasText: "snap" }).locator('input[type="checkbox"]');
  await page.keyboard.press("s");
  await expect(snapCheckbox).not.toBeChecked();
  await page.keyboard.press("s");
  await expect(snapCheckbox).toBeChecked();

  const handles = page.locator("svg.overlay g.point-handle");
  await page.keyboard.press("]");
  await expect(handles.nth(0)).toHaveClass(/selected/);
  await page.keyboard.press("]");
  await expect(handles.nth(1)).toHaveClass(/selected/);
  await page.keyboard.press("[");
  await expect(handles.nth(0)).toHaveClass(/selected/);

  // Shift+P adds a point at the origin; Delete removes an unused selected point.
  await page.keyboard.press("Shift+p");
  await expect(handles).toHaveCount(5);
  await page.keyboard.press("Delete");
  await expect(handles).toHaveCount(4);
  // Start point is referenced, so Delete keeps it and reports why.
  await handles.nth(0).click();
  await page.keyboard.press("Delete");
  await expect(handles).toHaveCount(4);
  await expect(page.locator(".toast.error")).toContainText("used as the start or a connection target");
  const annotations = await openSection(page, "Free annotations");
  await page.keyboard.press("Shift+a");
  await expect(annotations.locator(".card")).toHaveCount(1);

  // Tab switching, New modal, Save download and Open file chooser.
  await page.keyboard.press("Control+Shift+2");
  await expect(page.locator("button.tab.active")).toContainText("Sheet");
  await page.keyboard.press("Control+Shift+3");
  await expect(page.locator("button.tab.active")).toContainText("Fabric rolls");
  await page.keyboard.press("Control+Shift+1");
  await expect(page.locator("button.tab.active")).toContainText("Piece editor");

  await page.keyboard.press("Control+Alt+n");
  await expect(page.getByRole("dialog", { name: "New project" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "New project" })).toHaveCount(0);

  await stubSavePicker(page);
  await page.keyboard.press("Control+s");
  await expect
    .poll(async () => await page.evaluate(() => ((window as any).__savedFiles ?? []).length))
    .toBe(1);
  expect(
    await page.evaluate(() => (window as any).__savedFiles[0].name as string),
  ).toMatch(/\.myogproj$/);

  const chooserPromise = page.waitForEvent("filechooser");
  await page.keyboard.press("Control+o");
  const chooser = await chooserPromise;
  expect(chooser).toBeTruthy();
});

test("sheet shortcuts and Sheet instances panel fits long labels without horizontal scrolling", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  await page.locator("#piece-label").fill("Toto je popisek který se ukáže na plátně a je opravdu velmi velmi dlouhý");
  await page.keyboard.press("Control+Shift+2");
  await expect(page.locator("button.tab.active")).toContainText("Sheet");
  await page.waitForTimeout(200);

  const panel = page.locator("aside.panel").first();
  await page.keyboard.press("a");
  await expect(panel.locator(".card")).toHaveCount(1);
  await page.keyboard.press("Shift+d");
  await expect(panel.locator(".card")).toHaveCount(2);
  await page.keyboard.press("a");
  await expect(panel.locator(".card")).toHaveCount(3);

  const rotation = page.locator('input[id^="inst-r-"]');
  await page.keyboard.press("r");
  await expect(rotation).toHaveValue("90");
  await page.keyboard.press("Shift+r");
  await expect(rotation).toHaveValue("0");

  const selectedBefore = await panel.locator(".card.selected").getAttribute("id");
  await page.keyboard.press("[");
  await expect(panel.locator(".card.selected")).toHaveCount(1);
  await page.keyboard.press("]");
  await expect(panel.locator(".card.selected")).toHaveCount(1);
  void selectedBefore;

  await page.keyboard.press("g");
  await expect(page.locator(".grid-layer")).toHaveCount(0);
  await page.keyboard.press("g");
  await expect(page.locator(".grid-layer")).toHaveCount(1);
  const snapCheckbox = page.locator(".toolbar-row label.check").filter({ hasText: "snap" }).locator('input[type="checkbox"]');
  await expect(snapCheckbox).not.toBeChecked();
  await page.keyboard.press("s");
  await expect(snapCheckbox).toBeChecked();
  await page.keyboard.press("s");
  await expect(snapCheckbox).not.toBeChecked();

  // Long labels must not widen cards or push the remove buttons out of view.
  const panelBox = await panel.boundingBox();
  if (!panelBox) throw new Error("Sheet instances panel missing");
  const scroll = panel.locator(".panel-scroll");
  const metrics = await scroll.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  const headMetrics = await panel.locator(".panel-head").evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(headMetrics.scrollWidth).toBeLessThanOrEqual(headMetrics.clientWidth + 1);
  await expect(panel.locator(".panel-head button")).toHaveCount(2);
  for (const button of await panel.locator(".panel-head button").all()) {
    await expect(button).toBeInViewport();
  }
  const removeButtons = panel.locator(".card-head button.danger");
  await expect(removeButtons).toHaveCount(3);
  for (const button of await removeButtons.all()) {
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual(panelBox.x + panelBox.width + 0.5);
    expect(box!.x).toBeGreaterThanOrEqual(panelBox.x);
  }

  // Fabric shortcut smoke test: Ctrl+Shift+3 and A run auto layout.
  await page.keyboard.press("Control+Shift+3");
  await expect(page.locator("button.tab.active")).toContainText("Fabric rolls");
  await page.waitForTimeout(200);
  await page.keyboard.press("a");
  await expect(section(page, "Placements").locator(".card")).toHaveCount(1);
});

test("theme toggles between light and dark and persists across reload", async ({ page }) => {
  await openApp(page);
  const darkButton = page.getByRole("button", { name: "Dark theme" });
  await expect(darkButton).toBeVisible();
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()),
  ).toBe("#f2efe7");
  await buildRectanglePiece(page);
  await darkButton.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Light theme" })).toBeVisible();
  // Piece preview cut lines and texts become light in dark theme.
  const cutStroke = await page
    .locator(".piece-preview svg .cut")
    .first()
    .evaluate((element) => getComputedStyle(element).stroke);
  expect(cutStroke).toBe("rgb(241, 245, 243)");
  const textFill = await page
    .locator(".piece-preview svg text")
    .first()
    .evaluate((element) => getComputedStyle(element).fill);
  expect(textFill).toBe("rgb(230, 239, 233)");
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()),
  ).toBe("#0f1613");
  expect(
    await page.locator("aside.panel").first().evaluate((element) => getComputedStyle(element).backgroundColor),
  ).toBe("rgb(22, 33, 29)");
  expect(await page.evaluate(() => localStorage.getItem("myog-patterns-editor/theme"))).toBe("dark");

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()),
  ).toBe("#f2efe7");
});

test("fabric roll: fixed 150 cm outline and piece-to-piece snapping with guides", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  await page.locator("#piece-quantity").fill("2");
  await page.waitForTimeout(350);
  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "Auto layout" }).click();
  const placements = section(page, "Placements");
  await expect(placements.locator(".card")).toHaveCount(2);
  await expect(page.locator(".svg-preview-layer svg")).toHaveCount(1);
  await page.waitForTimeout(250);

  const gridCheckbox = page.locator(".toolbar-row label.check").filter({ hasText: "grid" }).locator('input[type="checkbox"]');
  const snapCheckbox = page.locator(".toolbar-row label.check").filter({ hasText: "snap" }).locator('input[type="checkbox"]');
  await expect(gridCheckbox).toBeChecked();
  await expect(snapCheckbox).not.toBeChecked();
  await expect(page.locator(".stage-help")).toContainText("roll 150.0 cm wide");

  // The white preview paper and the drawn roll outline both start at (0, 0)
  // and match the configured 150 cm width exactly.
  const preview = page.locator(".svg-preview-layer.world");
  await expect(preview).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const paperBorder = page.locator("rect.paper-border");
  await expect(paperBorder).toHaveCount(1);
  await expect(paperBorder).toHaveAttribute("stroke-width", "2");
  expect(await paperBorder.evaluate((element) => getComputedStyle(element).stroke)).toBe("rgb(17, 17, 17)");
  const previewBox = await preview.boundingBox();
  const outline = page.locator("rect.roll-outline");
  const outlineBox = await outline.boundingBox();
  if (!previewBox || !outlineBox) throw new Error("Roll preview or outline missing");
  expect(Math.abs(previewBox.width - outlineBox.width)).toBeLessThan(1.5);
  expect(Math.abs(previewBox.x - outlineBox.x)).toBeLessThan(1.5);
  expect(Math.abs(previewBox.y - outlineBox.y)).toBeLessThan(1.5);
  expect(Math.abs(previewBox.height - outlineBox.height)).toBeLessThan(1.5);

  // Place the two pieces at known coordinates without grid snapping.
  const cards = placements.locator(".card");
  const setPlacement = async (cardIndex: number, x: string, y: string) => {
    const card = cards.nth(cardIndex);
    await card.locator("button.piece-item").click();
    const inputs = card.locator('input[type="number"]');
    await inputs.nth(0).fill(x);
    await inputs.nth(1).fill(y);
  };
  await setPlacement(0, "0", "0");
  await setPlacement(1, "30", "10");
  await page.waitForTimeout(450);
  await page.getByRole("button", { name: "Fit roll" }).click();
  await page.waitForTimeout(200);

  const outlineAfterMove = await outline.boundingBox();
  expect(Math.abs(outlineAfterMove!.width - outlineBox.width)).toBeLessThan(1);

  const pieceRects = page.locator('svg.overlay rect[style*="cursor:move"]');
  await expect(pieceRects).toHaveCount(2);
  const boxes = await Promise.all([0, 1].map(async (index) => (await pieceRects.nth(index).boundingBox())!));
  const byX = [...boxes].sort((a, b) => a.x - b.x);
  const first = byX[0];
  const second = byX[1];

  // Drag the second piece to the first piece's centre (with a few pixels offset):
  // guides appear and the position snaps exactly to the other piece's edges/centre,
  // even though grid snapping is off.
  const secondCenter = { x: second.x + second.width / 2, y: second.y + second.height / 2 };
  const firstCenter = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
  await page.mouse.move(secondCenter.x, secondCenter.y);
  await page.mouse.down();
  await page.mouse.move(firstCenter.x + 3, firstCenter.y + 3, { steps: 6 });
  expect(await page.locator("svg.overlay .guide-line").count()).toBeGreaterThan(0);
  await page.mouse.up();
  await expect
    .poll(async () => Number(await cards.nth(1).locator('input[type="number"]').nth(0).inputValue()))
    .toBeCloseTo(0, 4);
  await expect
    .poll(async () => Number(await cards.nth(1).locator('input[type="number"]').nth(1).inputValue()))
    .toBeCloseTo(0, 4);
  await expect(page.locator(".warning-box").first()).toContainText("overlap");
  const outlineAfterDrag = await outline.boundingBox();
  expect(Math.abs(outlineAfterDrag!.width - outlineBox.width)).toBeLessThan(1);

  // Even when zoomed in (roll edges outside the viewport), dragging clamps to
  // the roll edges themselves: X = 0 and X = roll width - piece width.
  await setPlacement(1, "30", "10");
  await page.waitForTimeout(350);
  await page.getByRole("button", { name: "Fit roll" }).click();
  await page.waitForTimeout(200);
  const stage = page.locator(".svg-stage");
  const stageBox = await stage.boundingBox();
  if (!stageBox) throw new Error("Fabric stage missing");
  const rectsForEdge = page.locator('svg.overlay rect[style*="cursor:move"]');
  const selectedBox = await rectsForEdge.nth(1).boundingBox();
  if (!selectedBox) throw new Error("Selected fabric piece missing");
  // Zoom around the piece so the full 150 cm roll no longer fits in the viewport.
  await page.mouse.move(selectedBox.x + selectedBox.width / 2, selectedBox.y + selectedBox.height / 2);
  await page.mouse.wheel(0, -900);
  await page.waitForTimeout(200);
  const zoomedPiece = await rectsForEdge.nth(1).boundingBox();
  if (!zoomedPiece) throw new Error("Zoomed fabric piece missing");
  await page.mouse.move(zoomedPiece.x + zoomedPiece.width / 2, zoomedPiece.y + zoomedPiece.height / 2);
  await page.mouse.down();
  await page.mouse.move(stageBox.x + stageBox.width + 4000, zoomedPiece.y + zoomedPiece.height / 2, { steps: 6 });
  await page.mouse.up();
  const subText = await cards.nth(1).locator(".sub").innerText();
  const widthMatch = subText.match(/(\d+(?:\.\d+)?) cm ×/);
  if (!widthMatch) throw new Error(`Cannot parse piece width from: ${subText}`);
  const pieceWidthCm = Number(widthMatch[1]);
  const maxX = 150 - pieceWidthCm;
  await expect
    .poll(async () => Number(await cards.nth(1).locator('input[type="number"]').nth(0).inputValue()))
    .toBeCloseTo(maxX, 2);

  await page.getByRole("button", { name: "Fit roll" }).click();
  await page.waitForTimeout(200);
  const resetBoxes = await Promise.all([0, 1].map(async (index) => (await rectsForEdge.nth(index).boundingBox())!));
  const rightmost = [...resetBoxes].sort((a, b) => b.x - a.x)[0];
  await page.mouse.move(rightmost.x + rightmost.width / 2, rightmost.y + rightmost.height / 2);
  await page.mouse.down();
  await page.mouse.move(stageBox.x - 500, rightmost.y + rightmost.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => Number(await cards.nth(1).locator('input[type="number"]').nth(0).inputValue()))
    .toBeCloseTo(0, 4);
});

test("piece spline keeps multiple clicked points in one connection and edits waypoints in the dialog", async ({ page }) => {
  await openApp(page);
  await addRectanglePoints(page);
  const points = section(page, "Points");
  const connections = section(page, "Connections");
  const handles = page.locator("svg.overlay g.point-handle");
  await page.locator("#start-point").selectOption({ label: "1" });
  await chooseConnectionType(page, "spline");
  await page.getByRole("button", { name: "Add connection", exact: true }).click();
  for (const index of [1, 2, 3]) {
    const box = await handles.nth(index).boundingBox();
    if (!box) throw new Error("Point handle missing");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  await expect(connections.locator(".card")).toHaveCount(1);
  await expect(connections.locator(".card-title").first()).toHaveText("#1 A · spline → 2, 3, 4");
  await expect(connections.locator(".card").first()).toContainText("2 → 3 → 4");
  // Enter finishes the current curve while staying in connection mode.
  await page.keyboard.press("Enter");
  await chooseConnectionType(page, "close");
  const startBox = await handles.nth(0).boundingBox();
  if (!startBox) throw new Error("Start handle missing");
  await page.mouse.click(startBox.x + startBox.width / 2, startBox.y + startBox.height / 2);
  await expect(connections.locator(".card")).toHaveCount(2);
  await expect(connections.locator(".card-title").nth(1)).toHaveText("#2 B · close");
  await expect(pieceBadge(page)).toHaveText("valid");
  await page.keyboard.press("Escape");

  // Double-click the spline edge to edit its waypoints and tension.
  await page.locator(".connection-hit").first().dispatchEvent("dblclick");
  const dialog = page.locator(".connection-modal");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".modal-head h2")).toHaveText("#1 A · spline → 2, 3, 4");
  await dialog.locator('button[title="Remove waypoint"]').last().click();
  await expect(dialog.locator(".modal-head h2")).toHaveText("#1 A · spline → 2, 3");
  await expect(connections.locator(".card-title").first()).toHaveText("#1 A · spline → 2, 3");
  const tension = dialog.locator(".grid3 input.mono").nth(1);
  await expect(tension).toHaveValue("0.5");
  await tension.fill("0.8");
  await expect(tension).toHaveValue("0.8");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("piece polyline uses rounded internal bends and remains one connection", async ({ page }) => {
  await openApp(page);
  await addRectanglePoints(page);
  const connections = section(page, "Connections");
  const handles = page.locator("svg.overlay g.point-handle");
  await page.locator("#start-point").selectOption({ label: "1" });
  await chooseConnectionType(page, "polyline");
  await page.getByRole("button", { name: "Add connection", exact: true }).click();
  for (const index of [1, 2, 3]) {
    const box = await handles.nth(index).boundingBox();
    if (!box) throw new Error("Point handle missing");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
  await expect(connections.locator(".card")).toHaveCount(1);
  await expect(connections.locator(".card-title").first()).toHaveText("#1 A · polyline → 2, 3, 4");
  const firstCard = connections.locator(".card").first();
  const bendRadius = firstCard.locator(".grid3 input.mono").nth(1);
  await expect(bendRadius).toHaveValue("0");
  await bendRadius.fill("2");
  await expect(bendRadius).toHaveValue("2");
  await page.keyboard.press("Enter");
  await chooseConnectionType(page, "close");
  const startBox = await handles.nth(0).boundingBox();
  if (!startBox) throw new Error("Start handle missing");
  await page.mouse.click(startBox.x + startBox.width / 2, startBox.y + startBox.height / 2);
  await expect(connections.locator(".card")).toHaveCount(2);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
});

test("piece arc3 accumulates exactly two waypoints and arc uses an auto or explicit radius", async ({ page }) => {
  await openApp(page);
  await addRectanglePoints(page);
  const connections = section(page, "Connections");
  const handles = page.locator("svg.overlay g.point-handle");
  await page.locator("#start-point").selectOption({ label: "1" });
  await chooseConnectionType(page, "arc3");
  await page.getByRole("button", { name: "Add connection", exact: true }).click();
  const clickHandle = async (index: number) => {
    const box = await handles.nth(index).boundingBox();
    if (!box) throw new Error("Point handle missing");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  await clickHandle(1);
  await expect(connections.locator(".card")).toHaveCount(1);
  await expect(connections.locator(".card-title").first()).toHaveText("#1 A · arc3 → 2");
  await clickHandle(2);
  await expect(connections.locator(".card-title").first()).toHaveText("#1 A · arc3 → 2, 3");
  // arc3 auto-finishes after the second waypoint, so the next click starts a new connection.
  await clickHandle(3);
  await expect(connections.locator(".card")).toHaveCount(2);
  await expect(connections.locator(".card-title").nth(1)).toHaveText("#2 B · arc3 → 4");
  await clickHandle(0);
  await expect(connections.locator(".card-title").nth(1)).toHaveText("#2 B · arc3 → 4, 1");
  await expect(pieceBadge(page)).toHaveText("valid");
  await page.keyboard.press("Escape");

  // Start a fresh piece for radius-controlled arcs.
  await page.locator("aside.panel").first().getByRole("button", { name: "+ New", exact: true }).click();
  await addRectanglePoints(page);
  await page.locator("#start-point").selectOption({ label: "1" });
  await chooseConnectionType(page, "arc");
  await page.getByRole("button", { name: "Add connection", exact: true }).click();
  await clickHandle(1);
  await clickHandle(2);
  await clickHandle(3);
  await chooseConnectionType(page, "close");
  await clickHandle(0);
  await expect(connections.locator(".card-title")).toHaveText([
    "#1 A · arc → 2",
    "#2 B · arc → 3",
    "#3 C · arc → 4",
    "#4 D · close",
  ]);
  await expect(pieceBadge(page)).toHaveText("valid");
  await page.keyboard.press("Escape");

  const firstCard = connections.locator(".card").first();
  const arcRadius = firstCard.locator(".grid3 input.mono").nth(1);
  await expect(arcRadius).toHaveAttribute("placeholder", "auto (half distance)");
  await expect(arcRadius).toHaveValue("");
  await arcRadius.fill("0.1");
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".error-box").first()).toContainText(/radius|half/i);
  await arcRadius.fill("");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  // Explicit radius and side are accepted.
  await arcRadius.fill("20");
  await chooseHintSelect(firstCard, "Arc side", "right");
  await expect(pieceBadge(page)).toHaveText("valid");
});

test("settings, connection parameters and dropdown options show delayed hints", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  const tooltip = page.locator(".hint-tooltip");

  // Hovering a settings label shows its hint after the hover delay.
  const joinLabel = page.locator('label[for="piece-join"]');
  await joinLabel.hover();
  await expect(tooltip).toBeHidden();
  await page.waitForTimeout(650);
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("How sharp corners");

  // Moving away hides it immediately.
  await page.mouse.move(5, 5);
  await expect(tooltip).toBeHidden();

  // Hovering the associated input shows the same field hint.
  const miterInput = page.locator("#piece-miter");
  await miterInput.hover();
  await page.waitForTimeout(650);
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Maximum miter length");

  // Escape dismisses the hint.
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();

  // Keyboard focus also reveals the hint (with a shorter delay).
  await page.locator("#piece-name").focus();
  await expect(tooltip).toBeVisible({ timeout: 1500 });
  await expect(tooltip).toContainText("Internal technical name");
  await page.locator("#piece-name").blur();
  await expect(tooltip).toBeHidden();

  // A connection parameter label has its own hint.
  const connections = section(page, "Connections");
  const allowanceLabel = connections.locator(".card").first().locator("label").filter({ hasText: /^Allowance \(/ });
  await allowanceLabel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await allowanceLabel.hover();
  await page.waitForTimeout(650);
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Seam allowance outside the stitch line");
  await page.mouse.move(5, 5);
  await expect(tooltip).toBeHidden();

  // Hovering an option in the connection type dropdown shows that type's hint.
  await connectionTypeButton(page).click();
  const splineOption = page.locator('.hint-select-option[data-value="spline"]');
  await splineOption.hover();
  await page.waitForTimeout(650);
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Smooth Catmull-Rom spline");
  await page.keyboard.press("Escape");
  await expect(page.locator(".hint-select-menu")).toHaveCount(0);
  await expect(tooltip).toBeHidden();

  // Selecting an option works and the hint is available in dark theme too.
  await page.getByRole("button", { name: "Dark theme" }).click();
  const card = section(page, "Connections").locator(".card").first();
  await chooseHintSelect(card, "Connection type", "parabola");
  await expect(card.locator('button[aria-label="Connection type"]')).toHaveAttribute("data-value", "parabola");
  const sagLabel = card.locator("label", { hasText: "Sag" });
  await sagLabel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await sagLabel.hover();
  await page.waitForTimeout(650);
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Curvature depth at the middle");
  await expect(tooltip).toHaveCSS("color", "rgb(16, 23, 19)");
});

test("sheet and fabric settings show hints on hover", async ({ page }) => {
  await openApp(page);
  const tooltip = page.locator(".hint-tooltip");
  await page.getByRole("button", { name: /^Sheet/ }).click();
  const marginLabel = page.locator("label").filter({ hasText: /^Margin \(/ });
  await marginLabel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await marginLabel.hover();
  await page.waitForTimeout(650);
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Empty border around the sheet content");
  await page.mouse.move(5, 5);
  await expect(tooltip).toBeHidden();

  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  const widthLabel = page.locator('label[for="roll-width"]');
  await widthLabel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await widthLabel.hover();
  await page.waitForTimeout(650);
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText("Usable width of the fabric roll");
  await page.mouse.move(5, 5);
  await expect(tooltip).toBeHidden();
});

test("hem folds mark double-fold edges in piece and sheet previews", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  const connections = section(page, "Connections");
  const cards = connections.locator(".card");
  await expect(cards).toHaveCount(4);
  const firstCard = cards.first();

  // The double-fold preset derives the cut allowance from the fold widths.
  await firstCard.getByRole("button", { name: "Double fold", exact: true }).click();
  const allowanceInput = firstCard.locator('input[aria-label="Allowance calculated from hem folds"]');
  await expect(allowanceInput).toHaveValue("1 + 1");
  await expect(allowanceInput).toBeDisabled();
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".piece-preview svg polyline.hem-fold")).toHaveCount(1);
  await expect(page.locator(".piece-preview svg .hem-fold-label")).toHaveText("fold");

  // Fold widths remain editable expressions and update the derived allowance.
  await firstCard.locator('input[aria-label="Hem fold width 1"]').fill("2");
  await expect(allowanceInput).toHaveValue("2 + 1");
  await expect(pieceBadge(page)).toHaveText("valid");

  // Hemming every edge joins the fold line into a closed loop.
  for (const index of [1, 2, 3]) {
    await cards.nth(index).getByRole("button", { name: "Double fold", exact: true }).click();
  }
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".piece-preview svg polygon.hem-fold")).toHaveCount(1);

  // Sheet preview renders hem fold lines and the appearance toggle controls them.
  await page.getByRole("button", { name: /^Sheet/ }).click();
  await page.getByRole("button", { name: "+ First piece" }).click();
  await expect(page.locator(".svg-preview-layer svg polygon.hem-fold")).toHaveCount(1);
  const hemToggle = section(page, "Sheet appearance")
    .locator("label")
    .filter({ hasText: "hem folds" })
    .locator('input[type="checkbox"]');
  await hemToggle.uncheck();
  await expect(page.locator(".svg-preview-layer svg .hem-fold")).toHaveCount(0);
  await hemToggle.check();
  await expect(page.locator(".svg-preview-layer svg polygon.hem-fold")).toHaveCount(1);
});

test("piece preview text and lines keep constant screen size across zoom", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  await page.locator("#piece-material").fill("Denim");
  await page.waitForTimeout(200);
  const preview = page.locator(".piece-preview svg");
  const text = preview.locator("text.edge-label").first();
  const cut = preview.locator(".cut").first();
  await expect(cut).toHaveCSS("vector-effect", "non-scaling-stroke");
  await expect(cut).toHaveCSS("stroke-width", "1.6px");
  const textBoxBefore = await text.boundingBox();
  if (!textBoxBefore) throw new Error("Preview text missing");
  const metadata = preview.locator("text.piece-label");
  await expect(metadata).toHaveCount(3);
  const stage = page.locator(".svg-stage");
  const stageBox = await stage.boundingBox();
  if (!stageBox) throw new Error("Stage missing");
  await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
  // Zoom far out: text used to shrink to unreadable size.
  await page.mouse.wheel(0, 1200);
  await page.waitForTimeout(250);
  const textBoxFar = await text.boundingBox();
  if (!textBoxFar) throw new Error("Preview text missing after zoom out");
  expect(Math.abs(textBoxFar.height - textBoxBefore.height)).toBeLessThan(1.5);
  // Metadata lines stay separated and readable when zoomed far out.
  const metadataBoxes = await Promise.all(
    [0, 1, 2].map(async (index) => (await metadata.nth(index).boundingBox())!),
  );
  for (let index = 1; index < metadataBoxes.length; index += 1) {
    expect(metadataBoxes[index].y).toBeGreaterThanOrEqual(
      metadataBoxes[index - 1].y + metadataBoxes[index - 1].height - 1,
    );
  }
  // And zooming in keeps the same screen size instead of growing.
  await page.mouse.wheel(0, -1800);
  await page.waitForTimeout(250);
  const textBoxNear = await text.boundingBox();
  if (!textBoxNear) throw new Error("Preview text missing after zoom in");
  expect(Math.abs(textBoxNear.height - textBoxBefore.height)).toBeLessThan(1.5);
});

test("piece point coordinates can reference other points and variables", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  const leftPanel = page.locator("aside.panel").first();
  await leftPanel.getByRole("button", { name: "+ Variable" }).click();
  await leftPanel.locator('input[placeholder="name"]').fill("width");
  await leftPanel.locator('input[placeholder="expression"]').fill("2");
  const points = section(page, "Points");
  const xInputs = points.locator('input[aria-label="Point x expression"]');
  const yInputs = points.locator('input[aria-label="Point y expression"]');
  const original3x = await xInputs.nth(2).inputValue();
  const handles = page.locator("svg.overlay g.point-handle");

  await xInputs.nth(0).fill("0");
  await yInputs.nth(0).fill("0");
  await xInputs.nth(1).fill("[1].x + width");
  await yInputs.nth(1).fill("[1].y + 1");
  await expect
    .poll(async () => (await handles.nth(1).locator("title").textContent()) ?? "")
    .toContain("(2.00, 1.00)");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Unknown point reference reports a clear error and keeps valid points visible.
  await xInputs.nth(2).fill("[missing].x");
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".error-box").first()).toContainText("Unknown point 'missing'");
  await expect(handles).toHaveCount(3);
  await xInputs.nth(2).fill(original3x);
  await expect(pieceBadge(page)).toHaveText("valid");

  // Circular references are rejected with a descriptive error.
  await xInputs.nth(0).fill("[2].x");
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".error-box").first()).toContainText("Circular point reference");
  await xInputs.nth(0).fill("0");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await expect
    .poll(async () => (await handles.nth(1).locator("title").textContent()) ?? "")
    .toContain("(2.00, 1.00)");

  // Invalid reference axis is rejected too.
  await yInputs.nth(3).fill("[1].z");
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".error-box").first()).toContainText("must use .x or .y");
});

test("errors use friendly locations, hints, suggestions and Go to field actions", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  const leftPanel = page.locator("aside.panel").first();
  await leftPanel.getByRole("button", { name: "+ Variable" }).click();
  await leftPanel.locator('input[placeholder="name"]').fill("Width");
  await leftPanel.locator('input[placeholder="expression"]').fill("2");
  const points = section(page, "Points");
  const xInputs = points.locator('input[aria-label="Point x expression"]');
  await xInputs.nth(1).fill("Widht + 1");
  await expect(pieceBadge(page)).toHaveText("invalid");
  const errorBox = page.locator(".canvas-notices .error-box").first();
  await expect(errorBox).toContainText("This piece can’t be drawn yet");
  await expect(errorBox).toContainText("Point 2 · X coordinate");
  await expect(errorBox).toContainText("There is no variable called “Widht”.");
  await expect(errorBox).toContainText("Did you mean “Width”?");
  await expect(errorBox.locator("details.issue-details")).toContainText("points[1].x");
  await errorBox.locator("button.issue-go").click();
  await expect(xInputs.nth(1)).toBeFocused();
  await page.waitForTimeout(150);
  await xInputs.nth(1).fill("Width + 1");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Circular reference explains the loop in plain language.
  await xInputs.nth(0).fill("[2].x");
  await xInputs.nth(1).fill("[1].x");
  await expect(pieceBadge(page)).toHaveText("invalid");
  const circularBox = page.locator(".canvas-notices .error-box").first();
  await expect(circularBox).toContainText("depends on itself");
  await expect(circularBox).toContainText("break the loop");
  await expect(circularBox).toContainText("Point 1 · X coordinate");
  await expect(circularBox.locator("details.issue-details")).toContainText("Circular point reference");
});

test("piece expressions support cross-piece point references and path lengths", async ({ page }) => {
  await page.goto("/?example=feature-playground", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  const leftPanel = page.locator("aside.panel").first();
  await leftPanel.locator(".piece-item").filter({ hasText: "Strap" }).click();
  await expect(pieceBadge(page)).toHaveText("valid");

  const points = section(page, "Points");
  const xInputs = points.locator('input[aria-label="Point x expression"]');
  const yInputs = points.locator('input[aria-label="Point y expression"]');
  const handles = page.locator("svg.overlay g.point-handle");
  await xInputs.nth(1).fill("'patch_pocket'[2].x + 2");
  await yInputs.nth(1).fill("'patch_pocket'(1, 2, A) / 10");
  await expect
    .poll(async () => (await handles.nth(1).locator("title").textContent()) ?? "")
    .toContain("(16.00, 1.40)");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Implicit current-piece length works in non-outline fields like annotations.
  const annotations = await openSection(page, "Free annotations");
  const annotationInputs = annotations.locator(".card").first().locator("input.mono");
  await annotationInputs.nth(0).fill("(1, 2, A)");
  await annotationInputs.nth(1).fill("'patch_pocket'[4].y + 1");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);

  // Self length in outline geometry would be circular and reports clearly.
  await yInputs.nth(1).fill("(1, 2, A)");
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".error-box").first()).toContainText("Circular piece length reference");
  await yInputs.nth(1).fill("'patch_pocket'(1, 2, A) / 10");
  await expect(pieceBadge(page)).toHaveText("valid");

  // Internal seam node coordinates accept local and cross-piece references.
  await leftPanel.locator(".piece-item").filter({ hasText: "Curved tarp panel" }).click();
  await expect(pieceBadge(page)).toHaveText("valid");
  const internal = await openSection(page, "Internal seams");
  const card = internal.locator(".internal-seam-card").first();
  await card.locator('input[aria-label="Seam node 1 x"]').fill("[2].x - 10");
  await card.locator('input[aria-label="Seam node 1 y"]').fill("[1].y + 5");
  await card.locator('input[aria-label="Seam node 2 x"]').fill("'patch_pocket'[2].x - 4");
  await card.locator('input[aria-label="Seam node 2 y"]').fill("'patch_pocket'(2, 3, B) / 2 + [1].y");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await expect(page.locator(".piece-preview svg .internal-seam")).toHaveCount(1);

  // Unknown piece names report the offending field.
  await card.locator('input[aria-label="Seam node 2 x"]').fill("'missing'[1].x");
  await expect(pieceBadge(page)).toHaveText("invalid");
  await expect(page.locator(".error-box").first()).toContainText("Unknown piece 'missing'");
  await expect(page.locator(".error-box").first()).toContainText("internalSeams[0].nodes[1].x");
});

test("canvas objects can be dragged and double-clicked to edit annotations, points, seams and holes", async ({ page }) => {
  await page.goto("/?example=feature-playground", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  await expect(pieceBadge(page)).toHaveText("valid");

  // Free annotation: select, drag, then double-click for the editor dialog.
  const annotationInputs = section(page, "Free annotations").locator(".card").first().locator("input.mono");
  const annXBefore = Number(await annotationInputs.nth(0).inputValue());
  const annYBefore = Number(await annotationInputs.nth(1).inputValue());
  const annotationBox = await page.locator(".annotation-hit").first().boundingBox();
  if (!annotationBox) throw new Error("Annotation hit box missing");
  const annX = annotationBox.x + annotationBox.width / 2;
  const annY = annotationBox.y + annotationBox.height / 2;
  await page.mouse.move(annX, annY);
  await page.mouse.down();
  await page.mouse.move(annX + 45, annY + 24, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".annotation-object.selected")).toHaveCount(1);
  await expect.poll(async () => Number(await annotationInputs.nth(0).inputValue())).not.toBeCloseTo(annXBefore, 3);
  await expect.poll(async () => Number(await annotationInputs.nth(1).inputValue())).not.toBeCloseTo(annYBefore, 3);
  await page.waitForTimeout(450);
  const movedAnnotationBox = await page.locator(".annotation-hit").first().boundingBox();
  if (!movedAnnotationBox) throw new Error("Moved annotation hit box missing");
  await page.mouse.dblclick(
    movedAnnotationBox.x + movedAnnotationBox.width / 2,
    movedAnnotationBox.y + movedAnnotationBox.height / 2,
  );
  const annotationDialog = page.locator('[aria-label="Edit annotation"]');
  await expect(annotationDialog).toBeVisible();
  await annotationDialog.locator('input[aria-label="Dialog annotation text"]').fill("Moved note");
  await expect.poll(async () => (await page.locator(".svg-preview-layer").innerHTML()).includes("Moved note")).toBe(true);
  await annotationDialog.locator('button[aria-label="Close"]').click();
  await expect(annotationDialog).toHaveCount(0);

  // Moving an annotation far right/up expands the preview instead of clipping it.
  await annotationInputs.nth(0).fill("80");
  await annotationInputs.nth(1).fill("-60");
  await page.waitForTimeout(700);
  const previewBox = await page.locator(".piece-preview svg").boundingBox();
  const annotationTextBox = await page.locator(".piece-preview svg text.annotation").first().boundingBox();
  if (!previewBox || !annotationTextBox) throw new Error("Annotation preview missing after moving");
  expect(annotationTextBox.x).toBeGreaterThanOrEqual(previewBox.x - 1);
  expect(annotationTextBox.y).toBeGreaterThanOrEqual(previewBox.y - 1);
  expect(annotationTextBox.x + annotationTextBox.width).toBeLessThanOrEqual(previewBox.x + previewBox.width + 1);
  expect(annotationTextBox.y + annotationTextBox.height).toBeLessThanOrEqual(previewBox.y + previewBox.height + 1);

  // Point double-click opens a point editor; dragging still works.
  const pointHandle = page.locator("svg.overlay g.point-handle").first();
  const pointBox = await pointHandle.boundingBox();
  if (!pointBox) throw new Error("Point handle missing");
  await page.mouse.dblclick(pointBox.x + pointBox.width / 2, pointBox.y + pointBox.height / 2);
  const pointDialog = page.locator('[aria-label^="Edit point"]');
  await expect(pointDialog).toBeVisible();
  await pointDialog.locator('button[aria-label="Close"]').click();
  await expect(pointDialog).toHaveCount(0);

  // Internal seam: node handles can be dragged and double-clicked.
  await expect(page.locator(".seam-node-handle")).toHaveCount(2);
  const seamInputs = section(page, "Internal seams")
    .locator(".internal-seam-card")
    .first()
    .locator('input[aria-label^="Seam node"]');
  const seamXBefore = Number(await seamInputs.nth(0).inputValue());
  const seamYBefore = Number(await seamInputs.nth(1).inputValue());
  const seamNodeBox = await page.locator(".seam-node-handle").first().boundingBox();
  if (!seamNodeBox) throw new Error("Seam node handle missing");
  await page.mouse.move(seamNodeBox.x + seamNodeBox.width / 2, seamNodeBox.y + seamNodeBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(seamNodeBox.x + seamNodeBox.width / 2 + 30, seamNodeBox.y + seamNodeBox.height / 2 + 18, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Number(await seamInputs.nth(0).inputValue())).not.toBeCloseTo(seamXBefore, 3);
  await expect.poll(async () => Number(await seamInputs.nth(1).inputValue())).not.toBeCloseTo(seamYBefore, 3);
  await page.waitForTimeout(450);
  const seamNodeMoved = await page.locator(".seam-node-handle").first().boundingBox();
  if (!seamNodeMoved) throw new Error("Moved seam node missing");
  await page.mouse.dblclick(
    seamNodeMoved.x + seamNodeMoved.width / 2,
    seamNodeMoved.y + seamNodeMoved.height / 2,
  );
  const seamDialog = page.locator('[aria-label="Edit internal seam"]');
  await expect(seamDialog).toBeVisible();
  await seamDialog.locator('button[aria-label="Close"]').first().click();
  await expect(seamDialog).toHaveCount(0);

  // Polygon hole nodes on the patch pocket can be dragged and double-clicked.
  await page.locator("aside.panel").first().locator(".piece-item").filter({ hasText: "Patch pocket" }).click();
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".hole-node-handle")).toHaveCount(4);
  const holeInputs = section(page, "Holes").locator('input[aria-label="Hole point x"]');
  const holeXBefore = Number(await holeInputs.first().inputValue());
  const holeNodeBox = await page.locator(".hole-node-handle").first().boundingBox();
  if (!holeNodeBox) throw new Error("Hole node handle missing");
  await page.mouse.move(holeNodeBox.x + holeNodeBox.width / 2, holeNodeBox.y + holeNodeBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(holeNodeBox.x + holeNodeBox.width / 2 + 90, holeNodeBox.y + holeNodeBox.height / 2 + 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Number(await holeInputs.first().inputValue())).not.toBeCloseTo(holeXBefore, 3);
  await page.waitForTimeout(450);
  const holeNodeMoved = await page.locator(".hole-node-handle").first().boundingBox();
  if (!holeNodeMoved) throw new Error("Moved hole node missing");
  await page.mouse.dblclick(
    holeNodeMoved.x + holeNodeMoved.width / 2,
    holeNodeMoved.y + holeNodeMoved.height / 2,
  );
  const holeDialog = page.locator('[aria-label="Edit hole"]');
  await expect(holeDialog).toBeVisible();
  await holeDialog.locator('button[aria-label="Close"]').click();
  await expect(holeDialog).toHaveCount(0);
  await expect(page.locator(".error-box")).toHaveCount(0);
});

test("double-click opens instance and roll placement action menus", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);

  await page.getByRole("button", { name: /^Sheet/ }).click();
  await page.getByRole("button", { name: "+ First piece" }).click();
  const instanceRect = page.locator('svg.overlay rect[style*="cursor:move"]').first();
  await expect(instanceRect).toBeVisible();
  const instanceBox = await instanceRect.boundingBox();
  if (!instanceBox) throw new Error("Sheet instance rectangle missing");
  await page.mouse.dblclick(
    instanceBox.x + instanceBox.width / 2,
    instanceBox.y + instanceBox.height / 2,
  );
  const instanceDialog = page.locator('[aria-label="Edit sheet instance"]');
  await expect(instanceDialog).toBeVisible();
  await instanceDialog.locator('input[aria-label="Dialog instance rotation"]').fill("90");
  await instanceDialog.locator('button.btn.primary', { hasText: "Close" }).click();
  await expect(instanceDialog).toHaveCount(0);
  await expect(page.locator('input[id^="inst-r-"]')).toHaveValue("90");

  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  await page.getByRole("button", { name: "Auto layout" }).click();
  const placementRect = page.locator('svg.overlay rect[style*="cursor:move"]').first();
  await expect(placementRect).toBeVisible();
  const placementBox = await placementRect.boundingBox();
  if (!placementBox) throw new Error("Roll placement rectangle missing");
  await page.mouse.dblclick(
    placementBox.x + placementBox.width / 2,
    placementBox.y + placementBox.height / 2,
  );
  const placementDialog = page.locator('[aria-label="Edit roll placement"]');
  await expect(placementDialog).toBeVisible();
  await placementDialog.locator('button[aria-label="Close"]').click();
  await expect(placementDialog).toHaveCount(0);
});

test("piece edge selection highlights the connection and Delete removes it", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  const connections = section(page, "Connections");
  const dots = page.locator("svg.overlay g.point-handle circle.point-dot");
  const first = await centerOf(dots.nth(0));
  const second = await centerOf(dots.nth(1));
  await page.mouse.click((first.x + second.x) / 2, (first.y + second.y) / 2);
  await expect(page.locator(".connection-hit.selected")).toHaveCount(1);
  await page.keyboard.press("Delete");
  await expect(connections.locator(".card")).toHaveCount(3);
  await expect(page.locator(".connection-hit.selected")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(connections.locator(".card")).toHaveCount(4);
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

  await stubSavePicker(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(async () => await page.evaluate(() => ((window as any).__savedFiles ?? []).length))
    .toBe(1);
  const savedFiles = await page.evaluate(() => (window as any).__savedFiles as { name: string; text: string }[]);
  expect(savedFiles[0].name).toMatch(/\.myogproj$/);
  const saved = JSON.parse(savedFiles[0].text);
  expect(saved.format).toBe("myog-patterns-editor");
  expect(saved.version).toBe(1);
  expect(saved.unit).toBe("cm");
  expect(saved.displayUnit).toBe("mm");
  expect(saved.pieces).toHaveLength(1);
  expect(saved.pieces[0].label).toBe("Saved panel");
  expect(saved.pieces[0].connections).toHaveLength(4);
  expect(saved.pieces[0].annotations[0].text).toBe("Saved note");
  expect(saved.sheets).toHaveLength(1);
  expect(saved.sheets[0].settings.margin).toBe(1.5);
  expect(saved.sheets[0].size.mode).toBe("auto");

  // New project.
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "centimetres (cm)" }).click();
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.locator("aside.panel").first().locator(".piece-item")).toHaveCount(1);
  await expect(page.locator("#piece-label")).toHaveValue("New piece");

  // Load saved file.
  await page.locator('input[type="file"]').setInputFiles({
    name: savedFiles[0].name,
    mimeType: "application/json",
    buffer: Buffer.from(savedFiles[0].text, "utf8"),
  });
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
  const badProject = JSON.parse(savedFiles[0].text);
  badProject.sheets[0].instances = [{ id: "s", pieceId: "missing", x: 0, y: 0, rotation: 0, mirror: false }];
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

test("renaming variables updates all references and variables can be reordered", async ({ page }) => {
  await page.goto("/?example=stuff-sack", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  const leftPanel = page.locator("aside.panel").first();
  const varRows = leftPanel
    .locator("div.row")
    .filter({ has: page.locator('input[aria-label="Variable name"]') });
  const names = async () =>
    varRows.locator('input[aria-label="Variable name"]').evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
  const rowByName = async (name: string) => {
    const count = await varRows.count();
    for (let index = 0; index < count; index += 1) {
      const row = varRows.nth(index);
      if ((await row.locator('input[aria-label="Variable name"]').inputValue()) === name) return row;
    }
    throw new Error(`Variable row not found: ${name}`);
  };

  expect(await names()).toEqual(["W", "H", "seam", "hem"]);
  // Move hem to the top, then down one position.
  for (let step = 0; step < 3; step += 1) {
    await (await rowByName("hem")).locator('button[title="Move variable up"]').click();
    await page.waitForTimeout(40);
  }
  expect(await names()).toEqual(["hem", "W", "H", "seam"]);
  await (await rowByName("hem")).locator('button[title="Move variable down"]').click();
  await page.waitForTimeout(40);
  expect(await names()).toEqual(["W", "hem", "H", "seam"]);

  // Renaming a global variable rewrites expressions across the project.
  const points = section(page, "Points");
  const pointXs = points.locator('input[aria-label="Point x expression"]');
  await (await rowByName("W")).locator('input[aria-label="Variable name"]').fill("Width");
  await expect(pointXs.nth(1)).toHaveValue("Width");
  await expect(pointXs.nth(2)).toHaveValue("Width");

  await (await rowByName("hem")).locator('input[aria-label="Variable name"]').fill("foldWidth");
  const firstConnection = section(page, "Connections").locator(".card").first();
  const foldInputs = firstConnection.locator('input[aria-label^="Hem fold width"]');
  await expect(foldInputs).toHaveCount(2);
  await expect(foldInputs.nth(0)).toHaveValue("foldWidth");
  await expect(foldInputs.nth(1)).toHaveValue("foldWidth");
  await expect(firstConnection.locator('input[aria-label="Allowance calculated from hem folds"]')).toHaveValue(
    "foldWidth + foldWidth",
  );
  await page.waitForTimeout(500);
  await expect(pieceBadge(page)).toHaveText("valid");

  // Renaming a local variable only rewrites references inside that piece.
  const localSection = await openSection(page, "Local variables");
  await localSection.getByRole("button", { name: "+ Variable" }).click();
  const localRows = localSection
    .locator("div.row")
    .filter({ has: page.locator('input[aria-label="Variable name"]') });
  await localRows.first().locator('input[aria-label="Variable name"]').fill("pad");
  await localRows.first().locator('input[aria-label="Variable expression"]').fill("2");
  await pointXs.nth(0).fill("pad + 1");
  await page.waitForTimeout(600);
  await expect(pieceBadge(page)).toHaveText("valid");

  await localRows.first().locator('input[aria-label="Variable name"]').fill("margin");
  await expect(pointXs.nth(0)).toHaveValue("margin + 1");
  await expect(pointXs.nth(1)).toHaveValue("Width");
  await page.waitForTimeout(400);
  await expect(pieceBadge(page)).toHaveText("valid");

  // Local variables can be reordered too.
  await localSection.getByRole("button", { name: "+ Variable" }).click();
  await localRows.nth(1).locator('input[aria-label="Variable name"]').fill("extra");
  await localRows.nth(1).locator('button[title="Move variable up"]').click();
  const localNames = await localRows
    .locator('input[aria-label="Variable name"]')
    .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
  expect(localNames).toEqual(["extra", "margin"]);
});

test("miter unequal allowances option changes the cut corner geometry", async ({ page }) => {
  await page.goto("/?example=stuff-sack", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  const checkbox = page.locator("#piece-miter-unequal");
  await expect(checkbox).not.toBeChecked();
  const cut = page.locator(".piece-preview svg .cut").first();
  const before = await cut.getAttribute("points");
  expect(before).toBeTruthy();
  await checkbox.check();
  await page.waitForTimeout(700);
  await expect(pieceBadge(page)).toHaveText("valid");
  const after = await cut.getAttribute("points");
  expect(after).not.toBe(before);
  await checkbox.uncheck();
  await page.waitForTimeout(700);
  await expect(pieceBadge(page)).toHaveText("valid");
  expect(await cut.getAttribute("points")).toBe(before);
});

test("every numeric cell steps with arrows and Ctrl+arrows for finer values", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);

  // Text expression cells: plain arrow uses the grid step, Ctrl uses one tenth.
  const miter = page.locator("#piece-miter");
  await expect(miter).toHaveValue("4");
  await miter.focus();
  await page.keyboard.press("ArrowUp");
  await expect(miter).toHaveValue("4.1");
  await page.keyboard.press("Control+ArrowUp");
  await expect(miter).toHaveValue("4.11");
  await page.keyboard.press("ArrowDown");
  await expect(miter).toHaveValue("4.01");

  const tolerance = page.locator("#piece-tolerance");
  await tolerance.focus();
  await page.keyboard.press("ArrowUp");
  await expect(tolerance).toHaveValue("0.03");
  await page.keyboard.press("Control+ArrowDown");
  await expect(tolerance).toHaveValue("0.029");

  const quantity = page.locator("#piece-quantity");
  await quantity.focus();
  await page.keyboard.press("ArrowUp");
  await expect(quantity).toHaveValue("2");
  await page.keyboard.press("Control+ArrowUp");
  await expect(quantity).toHaveValue("3");
  await page.keyboard.press("Control+ArrowDown");
  await expect(quantity).toHaveValue("2");

  // Connection allowance is a base-unit expression using the grid step.
  const connections = section(page, "Connections");
  const allowance = connections.locator(".card").first().locator(".grid3 input.mono").first();
  await allowance.focus();
  await page.keyboard.press("ArrowUp");
  await expect(allowance).toHaveValue("1");
  await page.keyboard.press("Control+ArrowUp");
  await expect(allowance).toHaveValue("1.1");

  // Variable expression accepts a number and steps the same way.
  const leftPanel = page.locator("aside.panel").first();
  await leftPanel.getByRole("button", { name: "+ Variable" }).click();
  await leftPanel.locator('input[placeholder="name"]').fill("N");
  const expression = leftPanel.locator('input[placeholder="expression"]');
  await expression.fill("10");
  await expression.focus();
  await page.keyboard.press("ArrowUp");
  await expect(expression).toHaveValue("11");
  await page.keyboard.press("Control+ArrowDown");
  await expect(expression).toHaveValue("10.9");
  // Non-numeric expressions are left alone by arrow keys.
  await expression.fill("N + 1");
  await page.keyboard.press("ArrowUp");
  await expect(expression).toHaveValue("N + 1");

  // Sheet number fields (step 0.1 -> Ctrl 0.01; rotation step 1 -> Ctrl 0.1).
  await page.getByRole("button", { name: /^Sheet/ }).click();
  await page.getByRole("button", { name: "+ First piece" }).click();
  const sheetAppearance = await openSection(page, "Sheet appearance");
  const margin = sheetAppearance.locator('input[type="number"]').first();
  await margin.focus();
  await page.keyboard.press("ArrowUp");
  await expect(margin).toHaveValue("1.6");
  await page.keyboard.press("Control+ArrowUp");
  await expect(margin).toHaveValue("1.61");
  const rotation = page.locator('input[id^="inst-r-"]');
  await rotation.focus();
  await page.keyboard.press("ArrowUp");
  await expect(rotation).toHaveValue("1");
  await page.keyboard.press("Control+ArrowDown");
  await expect(rotation).toHaveValue("0.9");

  // Fabric roll settings.
  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  const rollWidth = page.locator("#roll-width");
  await rollWidth.focus();
  await page.keyboard.press("ArrowUp");
  await expect(rollWidth).toHaveValue("150.1");
  await page.keyboard.press("Control+ArrowUp");
  await expect(rollWidth).toHaveValue("150.11");
  await page.keyboard.press("Control+ArrowDown");
  await expect(rollWidth).toHaveValue("150.1");
});

test("measure tool snaps to points and curves with straight and along-curve modes", async ({ page }) => {
  await page.goto("/?example=stuff-sack", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  await page.locator(".toolbar-row").getByRole("button", { name: "Measure", exact: true }).click();
  const hud = page.locator(".measure-hud");
  await expect(hud).toBeVisible();
  await expect(page.locator(".stage-note")).toContainText("Measure mode");

  const dots = page.locator("svg.overlay g.point-handle circle.point-dot");
  const p1 = await centerOf(dots.nth(0));
  const p2 = await centerOf(dots.nth(1));
  const p3 = await centerOf(dots.nth(2));
  await page.mouse.click(p1.x, p1.y);
  await expect(hud).toContainText("Click a point or any curve to start");
  await page.mouse.click(p2.x, p2.y);
  await expect(hud.locator(".measure-total")).toContainText("30.00 cm");
  await expect(hud.locator(".measure-row")).toHaveCount(1);
  await expect(hud.locator(".measure-row").first()).toContainText("30.00 cm");

  await page.mouse.click(p3.x, p3.y);
  await expect(hud.locator(".measure-total")).toContainText("70.00 cm");
  await expect(hud.locator(".measure-row")).toHaveCount(2);
  await expect(hud.locator(".measure-row").nth(1)).toContainText("40.00 cm");

  await page.keyboard.press("Backspace");
  await expect(hud.locator(".measure-total")).toContainText("30.00 cm");
  await expect(hud.locator(".measure-row")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".measure-hud")).toHaveCount(0);

  // Along-curve mode measures arc length on one continuous curve.
  await page.goto("/?example=feature-playground", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  await page.locator(".toolbar-row").getByRole("button", { name: "Measure", exact: true }).click();
  await page.locator(".measure-hud").getByRole("button", { name: "Along curve", exact: true }).click();
  const curvedDots = page.locator("svg.overlay g.point-handle circle.point-dot");
  const c1 = await centerOf(curvedDots.nth(0));
  const c2 = await centerOf(curvedDots.nth(1));
  await page.mouse.click(c1.x, c1.y);
  await page.mouse.click(c2.x, c2.y);
  const curveHud = page.locator(".measure-hud");
  await expect(curveHud.locator(".measure-total")).toContainText("45.53 cm");
  await expect(curveHud.locator(".measure-row").first()).toContainText("Stitch line");

  // Points on different continuous curves are rejected in along-curve mode.
  await curveHud.getByRole("button", { name: "Clear", exact: true }).click();
  await page.mouse.click(c1.x, c1.y);
  const seamBox = await page.locator(".piece-preview svg .internal-seam").boundingBox();
  if (!seamBox) throw new Error("Internal seam preview missing");
  await page.mouse.click(seamBox.x + seamBox.width / 2, seamBox.y + seamBox.height / 2);
  await expect(curveHud.locator(".measure-notice")).toContainText("not on the same continuous curve");
  await expect(curveHud.locator(".measure-row")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".measure-hud")).toHaveCount(0);
});

test("internal seams can be drawn, edited and included in seam matching", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);

  const overlay = page.locator("svg.overlay").first();
  const box = await overlay.boundingBox();
  if (!box) throw new Error("Overlay canvas is not visible");
  await page.locator(".toolbar-row").getByRole("button", { name: "Draw seam", exact: true }).click();
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.45);
  await expect(page.locator(".stage-note")).toContainText("Draw internal seam");
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.5);
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.45);
  await page.keyboard.press("Enter");
  await expect(page.locator(".seam-draft")).toHaveCount(0);

  const internal = section(page, "Internal seams");
  await expect(internal.locator(".internal-seam-card")).toHaveCount(1);
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".error-box")).toHaveCount(0);
  await expect(page.locator(".piece-preview svg .internal-seam")).toHaveCount(1);

  const card = internal.locator(".internal-seam-card");
  await card.locator('input[aria-label="Internal seam label"]').fill("Strap line");
  await expect(page.locator(".piece-preview svg .internal-seam-label")).toHaveText("Strap line");

  // Nodes are editable expressions and changing type keeps the seam valid.
  await card.locator('input[aria-label="Seam node 1 x"]').fill("1");
  await card.locator('input[aria-label="Seam node 1 y"]').fill("2");
  await card.locator('input[aria-label="Seam node 3 x"]').fill("7");
  await card.locator('input[aria-label="Seam node 3 y"]').fill("2");
  await expect(pieceBadge(page)).toHaveText("valid");

  // A missing internal seam in a seam check reports an error instead of crashing.
  await page.locator("aside.panel").first().getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".piece-preview svg .internal-seam")).toHaveCount(1);

  const seams = await openSection(page, "Seam matching");
  await seams.getByRole("button", { name: "+ Seam check" }).click();
  const seamCard = seams.locator(".card").first();
  const selects = seamCard.locator("select");
  const aTarget = selects.nth(1);
  const seamOption = await aTarget
    .locator("option")
    .filter({ hasText: "Internal seam: Strap line" })
    .first()
    .getAttribute("value");
  if (!seamOption) throw new Error("Internal seam option missing in seam target picker");
  await aTarget.selectOption(seamOption);
  const bTarget = selects.nth(3);
  const bSeamOption = await bTarget
    .locator("option")
    .filter({ hasText: "Internal seam: Strap line" })
    .first()
    .getAttribute("value");
  if (!bSeamOption) throw new Error("Internal seam option missing on side B");
  await bTarget.selectOption(bSeamOption);
  await expect(seams.locator(".badge.ok")).toHaveText("matched");
  await expect(seamCard).toContainText("Internal seam");
  await seams.getByRole("button", { name: "Add matching notches at this fraction" }).click();
  await expect(card.locator('input[aria-label="Seam notch value"]')).toHaveCount(1);
  await expect(pieceBadge(page)).toHaveText("valid");
  await page.waitForTimeout(500);
  await expect(page.locator(".piece-preview svg .internal-seam-notch")).not.toHaveCount(0);

  // Sheet preview renders internal seams and the appearance toggle controls them.
  await page.getByRole("button", { name: /^Sheet/ }).click();
  await page.getByRole("button", { name: "+ First piece" }).click();
  await expect(page.locator(".svg-preview-layer svg .internal-seam")).toHaveCount(1);
  const seamToggle = section(page, "Sheet appearance")
    .locator("label")
    .filter({ hasText: "internal seams" })
    .locator('input[type="checkbox"]');
  await seamToggle.uncheck();
  await expect(page.locator(".svg-preview-layer svg .internal-seam")).toHaveCount(0);
  await seamToggle.check();
  await expect(page.locator(".svg-preview-layer svg .internal-seam")).toHaveCount(1);
});

test("live examples load from the query string and the wiki link is available", async ({ page }) => {
  await page.goto("/?example=stuff-sack", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.locator(".project-name")).toHaveValue("Beginner stuff sack");
  await expect(page.locator("#piece-label")).toHaveValue("Stuff sack body");
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".piece-preview svg polyline.hem-fold")).toHaveCount(1);
  expect(new URL(page.url()).search).toBe("");

  const wikiLink = page.locator(".wiki-link");
  await expect(wikiLink).toBeVisible();
  await expect(wikiLink).toContainText("Wiki");
  await expect(wikiLink).toHaveAttribute("target", "_blank");
  expect(await wikiLink.getAttribute("href")).toMatch(/\/wiki\/$/);
  const wikiIndex = await page.request.get("/wiki/");
  expect(wikiIndex.status()).toBe(200);
  expect(await wikiIndex.text()).toContain("Beginner guide");
  const guideOverview = await page.request.get("/wiki/guide-overview.html");
  expect(guideOverview.status()).toBe(200);
  const guideHtml = await guideOverview.text();
  expect(guideHtml.toLowerCase()).toContain("double-fold");
  expect(guideHtml).toContain("?example=stuff-sack");

  await page.getByRole("button", { name: /^Sheet/ }).click();
  await expect(page.locator(".svg-preview-layer svg polyline.hem-fold")).toHaveCount(2);
  await page.getByRole("button", { name: /^Fabric rolls/ }).click();
  await page.getByRole("button", { name: "Auto layout" }).click();
  await expect(section(page, "Placements").locator(".card")).toHaveCount(2);

  await page.goto("/?example=feature-playground", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".overlay-screen")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.locator(".project-name")).toHaveValue("Feature playground");
  await expect(page.locator("#piece-label")).toHaveValue("Curved tarp panel");
  await expect(pieceBadge(page)).toHaveText("valid");
  await page.locator("aside.panel").first().locator(".piece-item").filter({ hasText: "Patch pocket" }).click();
  await expect(pieceBadge(page)).toHaveText("valid");
  await expect(page.locator(".piece-preview svg .hole-cut")).toHaveCount(1);
  await expect(page.locator(".piece-preview svg .dart")).not.toHaveCount(0);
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
  await expect(page.locator(".warning-box")).toContainText("These pieces overlap");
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
  const handle = page.locator("svg.overlay .rotation-handle-hit");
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
  await printDetails.locator("select").first().selectOption("A6");
  await printDetails.getByRole("button", { name: /Print tiled pages/ }).click();
  await expect(page.locator(".modal")).toContainText("Tiled print pages");
  await expect(page.locator(".print-page").first()).toBeVisible();
  const firstPageHtml = await page.locator(".print-page").first().innerHTML();
  expect(firstPageHtml).toContain("Print at 100%");
  expect(firstPageHtml).toContain('class="trim-cut"');
  expect(firstPageHtml).toContain('class="trim-scissors"');
  expect(await page.locator(".print-page").count()).toBeGreaterThanOrEqual(1);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".app-shell")).toBeHidden();
  await expect(page.locator(".print-page").first()).toBeVisible();
  const tileCount = await page.locator(".print-page").count();
  expect(tileCount).toBeGreaterThanOrEqual(2);
  const printGeometry = await page.locator(".print-page").evaluateAll((pages) =>
    pages.map((page) => {
      const pageBox = page.getBoundingClientRect();
      const svgBox = page.querySelector("svg")?.getBoundingClientRect();
      const style = getComputedStyle(page);
      return {
        display: style.display,
        aspectRatio: style.aspectRatio,
        x: pageBox.x,
        y: pageBox.y,
        width: pageBox.width,
        height: pageBox.height,
        svgX: svgBox?.x ?? Number.NaN,
        svgY: svgBox?.y ?? Number.NaN,
        svgWidth: svgBox?.width ?? Number.NaN,
        svgHeight: svgBox?.height ?? Number.NaN,
      };
    }),
  );
  for (let index = 0; index < printGeometry.length; index += 1) {
    const box = printGeometry[index];
    // Print pages must be plain top-left aligned blocks with the SVG filling the
    // paper exactly; flex centering or inline aspect-ratio could shift content.
    expect(box.display).toBe("block");
    expect(box.aspectRatio).toBe("auto");
    expect(box.x).toBeCloseTo(0, 2);
    expect(box.svgX).toBeCloseTo(box.x, 2);
    expect(box.svgY).toBeCloseTo(box.y, 2);
    expect(box.svgWidth).toBeCloseTo(box.width, 2);
    expect(box.svgHeight).toBeCloseTo(box.height, 2);
    if (index > 0) {
      expect(box.y).toBeCloseTo(printGeometry[index - 1].y + printGeometry[index - 1].height, 1);
    }
  }
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const pdfText = pdf.toString("latin1");
  const countMatch = pdfText.match(/\/Type\s*\/Pages[\s\S]{0,400}?\/Count\s+(\d+)/);
  const pageObjects = (pdfText.match(/\/Type\s*\/Page\b/g) ?? []).length;
  const pdfPages = Number(countMatch?.[1] ?? pageObjects);
  expect(pdfPages).toBe(tileCount);
  await page.emulateMedia({ media: "screen" });
  await page.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".modal")).toHaveCount(0);
});

test("multiple sheets, fixed sheet sizes and clipped overflow", async ({ page }) => {
  await openApp(page);
  await buildRectanglePiece(page);
  const points = section(page, "Points");
  const xInputs = points.locator('input[aria-label="Point x expression"]');
  const yInputs = points.locator('input[aria-label="Point y expression"]');
  const xs = ["0", "8", "8", "0"];
  const ys = ["0", "0", "6", "6"];
  for (let index = 0; index < 4; index += 1) {
    await xInputs.nth(index).fill(xs[index]);
    await yInputs.nth(index).fill(ys[index]);
  }
  await expect(pieceBadge(page)).toHaveText("valid");

  await page.getByRole("button", { name: /^Sheet/ }).click();
  await page.getByRole("button", { name: "+ First piece" }).click();
  const leftPanel = page.locator("aside.panel").first();
  await expect(leftPanel.locator(".sheet-item")).toHaveCount(1);
  await expect(leftPanel.locator(".card")).toHaveCount(1);

  // Fixed paper presets, orientation and custom dimensions.
  const sizeSection = section(page, "Sheet size");
  await sizeSection.locator("#sheet-size-mode").selectOption("fixed");
  await expect(sizeSection.locator("#sheet-preset")).toHaveValue("A4");
  await expect(sizeSection.locator("#sheet-width")).toHaveValue("21");
  await expect(sizeSection.locator("#sheet-height")).toHaveValue("29.7");
  await sizeSection.locator("#sheet-preset").selectOption("Letter");
  await expect(sizeSection.locator("#sheet-width")).toHaveValue("21.59");
  await sizeSection.locator("#sheet-orientation").selectOption("landscape");
  await expect(sizeSection.locator("#sheet-width")).toHaveValue("27.94");
  await expect(sizeSection.locator("#sheet-height")).toHaveValue("21.59");

  // A fixed 4 x 4 cm sheet clips the 8 x 6 cm piece at (0, 0).
  await sizeSection.locator("#sheet-width").fill("4");
  await sizeSection.locator("#sheet-height").fill("4");
  await expect(sizeSection.locator("#sheet-preset")).toHaveValue("custom");
  await expect(page.locator(".kv").first()).toContainText("4.00 cm × 4.00 cm");
  await expect(page.locator(".warning-box")).toContainText("extends outside the fixed sheet and is clipped");
  const previewSvg = page.locator(".svg-preview-layer svg");
  await expect(previewSvg).toHaveAttribute("width", "40.00mm");
  await expect(previewSvg).toHaveAttribute("height", "40.00mm");
  await expect(previewSvg).toHaveAttribute("viewBox", "0 0 40.00 40.00");
  await expect(previewSvg).toHaveAttribute("overflow", "hidden");
  await expect(previewSvg.locator(".cut")).not.toHaveCount(0);

  // Add an independent second sheet.
  const sheetButtons = leftPanel.locator(".panel-scroll");
  await sheetButtons.getByRole("button", { name: "+ Sheet", exact: true }).click();
  await expect(leftPanel.locator(".sheet-item")).toHaveCount(2);
  await expect(leftPanel.locator(".sheet-item .piece-item.active")).toContainText("Sheet 2");
  await expect(leftPanel.locator(".card")).toHaveCount(0);
  await expect(page.locator(".stage-empty")).toContainText("The sheet is empty");
  // The copied fixed page is rendered blank even without instances.
  await expect(page.locator(".svg-preview-layer svg")).toHaveAttribute("width", "40.00mm");
  await page.locator("#sheet-title").fill("Pockets");
  await expect(leftPanel.locator(".sheet-item .piece-item.active")).toContainText("Pockets");

  // Auto mode on the second sheet grows to fit and has no clipping warning.
  await sizeSection.locator("#sheet-size-mode").selectOption("auto");
  await page.getByRole("button", { name: "+ First piece" }).click();
  await expect(leftPanel.locator(".card")).toHaveCount(1);
  await expect(page.locator(".warning-box")).toHaveCount(0);
  await expect(page.locator(".svg-preview-layer svg")).not.toHaveAttribute("width", "40.00mm");

  // Sheets keep independent instances and titles.
  await leftPanel.locator(".sheet-item .piece-item").filter({ hasText: "Pattern sheet" }).click();
  await expect(leftPanel.locator(".card")).toHaveCount(1);
  await expect(page.locator("#sheet-title")).toHaveValue("Pattern sheet");
  await expect(page.locator(".warning-box")).toContainText("clipped");

  // Duplicate and remove sheets.
  await sheetButtons.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(leftPanel.locator(".sheet-item")).toHaveCount(3);
  await sheetButtons.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(leftPanel.locator(".sheet-item")).toHaveCount(2);
  await leftPanel.locator(".sheet-item .piece-item").filter({ hasText: "Pattern sheet" }).click();

  // Export follows the active fixed sheet and keeps clipping.
  const [svgDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "SVG sheet" }).click(),
  ]);
  const svgText = await readDownload(svgDownload);
  expect(svgText).toContain('width="40.00mm"');
  expect(svgText).toContain('height="40.00mm"');
  expect(svgText).toContain('clip-path="url(#sheet-clip)"');
});

test("notes tab supports multiple lists/checklists and placed notes on sheets", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: /^Notes/ }).click();
  await expect(page.locator(".empty-state").first()).toContainText("No note lists yet");
  await page.getByRole("button", { name: "+ New", exact: true }).click();
  await page.locator("#note-title").fill("Packing list");
  const itemInputs = page.locator('input[aria-label="Note item text"]');
  await itemInputs.first().fill("Tent");
  await page.getByRole("button", { name: "+ Item", exact: true }).click();
  await itemInputs.nth(1).fill("Stakes");
  await page.getByRole("button", { name: "+ Item", exact: true }).click();
  await itemInputs.nth(2).fill("Stove");
  await page.locator("#note-list-style").selectOption("checklist");
  await page.locator('input[aria-label="Check item"]').nth(2).check();
  await expect(page.locator(".notes-paper")).toContainText("Packing list");
  await expect(page.locator(".notes-paper .note-preview-box").first()).toBeVisible();

  // Multiple named lists; duplicate and rename the second one.
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  await page.locator("#note-title").fill("Materials");
  await expect(page.locator("aside.panel").first().locator(".piece-item")).toHaveCount(2);
  await expect(page.locator("aside.panel").first().locator(".piece-item.active")).toContainText("Materials");

  // Place the checklist on a sheet.
  await page.getByRole("button", { name: /^Sheets/ }).click();
  await page.locator('select[aria-label="Add note to sheet"]').selectOption({ label: "Packing list" });
  const previewSvg = page.locator(".svg-preview-layer svg");
  await expect(previewSvg.locator("text.note-title")).toContainText("Packing list");
  await expect(previewSvg.locator("text.note-text")).toHaveCount(3);
  await expect(previewSvg.locator(".note-checkbox")).toHaveCount(3);
  await expect(previewSvg.locator(".note-check")).toHaveCount(1);
  await expect(page.locator(".note-placement-card")).toHaveCount(1);

  // Style can be overridden directly on the sheet and reset back to the note style.
  await page.locator('select[aria-label="Note placement list style"]').selectOption("bullets");
  await expect(previewSvg.locator(".note-checkbox")).toHaveCount(0);
  await expect(previewSvg.locator(".note-bullet")).toHaveCount(3);
  await page.locator('input[aria-label="Note placement font size"]').fill("0.6");
  await expect(previewSvg.locator(".sheet-note")).toHaveAttribute("transform", /rotate\(0\)/);
  const [sheetSvgDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "SVG sheet" }).click(),
  ]);
  const sheetSvg = await readDownload(sheetSvgDownload);
  expect(sheetSvg).toContain("Packing list");
  expect(sheetSvg).toContain("Tent");
  expect(sheetSvg).toContain('class="note-bullet"');
  await page.getByRole("button", { name: "Reset to note style" }).click();
  await expect(previewSvg.locator(".note-checkbox")).toHaveCount(3);

  // Drag the placed note, edit coordinates and open its double-click menu.
  const noteRect = page.locator(".note-placement-handle rect").first();
  const noteBox = await noteRect.boundingBox();
  if (!noteBox) throw new Error("Placed note handle missing");
  const noteXInput = page.locator('input[id^="note-x-"]');
  const noteYInput = page.locator('input[id^="note-y-"]');
  const startX = Number(await noteXInput.inputValue());
  const startY = Number(await noteYInput.inputValue());
  await page.mouse.move(noteBox.x + noteBox.width / 2, noteBox.y + noteBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(noteBox.x + noteBox.width / 2 + 50, noteBox.y + noteBox.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Number(await noteXInput.inputValue())).not.toBeCloseTo(startX, 3);
  await expect.poll(async () => Number(await noteYInput.inputValue())).not.toBeCloseTo(startY, 3);
  await page.waitForTimeout(450);
  const movedBox = await page.locator(".note-placement-handle rect").first().boundingBox();
  if (!movedBox) throw new Error("Moved note handle missing");
  await page.mouse.dblclick(movedBox.x + movedBox.width / 2, movedBox.y + movedBox.height / 2);
  const noteDialog = page.locator('[aria-label="Edit placed note"]');
  await expect(noteDialog).toBeVisible();
  await noteDialog.locator('button[aria-label="Close"]').click();
  await expect(noteDialog).toHaveCount(0);

  // A second placed note can be added and exported in tiled print preview.
  await page.locator('select[aria-label="Add note to sheet"]').selectOption({ label: "Materials" });
  await expect(page.locator(".note-placement-card")).toHaveCount(2);
  await page.waitForTimeout(600);
  const details = await openSection(page, "Print & tiled pages");
  await details.getByRole("button", { name: /Print tiled pages/ }).click();
  await expect(page.locator(".print-page").first()).toContainText("Packing list");
  await expect(page.locator(".print-page").first()).toContainText("Tent");
  await page.locator(".modal-foot").getByRole("button", { name: "Close" }).click();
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
  await expect(page.locator(".warning-box")).toContainText("These pieces overlap");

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
  await expect(page.locator(".stage-note")).toContainText("Preview is out of date");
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
