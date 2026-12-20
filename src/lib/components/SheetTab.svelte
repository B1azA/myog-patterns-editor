<script lang="ts">
  import { app } from "../state/app.svelte";
  import { errorText } from "../engine/client";
  import * as mut from "../project/mutations";
  import { formatArea, formatLength, formatPercent, roundClean, unitFactor } from "../units";
  import type {
    EvalError,
    PrintSettings,
    SheetEval,
    SheetPlacementEval,
    SheetSettings,
    TiledPageEval,
  } from "../project/types";

  const PAPER_SIZES = ["A0", "A1", "A2", "A3", "A4", "A5", "A6", "Letter", "Legal", "Tabloid", "Ledger", "Executive"];

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      },
    };
  }

  let overlaySvg: SVGSVGElement | undefined = $state();
  let evalData = $state<SheetEval | null>(null);
  let evalFailure = $state<string | null>(null);
  let lastValidSvg = $state<string | null>(null);
  let evalTimer: ReturnType<typeof setTimeout> | null = null;
  let evalSeq = 0;
  let exporting = $state<string | null>(null);
  let tiledPages = $state<TiledPageEval[] | null>(null);
  let tiledBusy = $state(false);

  let snapToGrid = $state(true);
  let gridStep = $state(1);
  let guides = $state<{ x: number | null; y: number | null }>({ x: null, y: null });
  let drag:
    | {
        mode: "move" | "rotate";
        instanceId: string;
        pointerId: number;
        startSvgX: number;
        startSvgY: number;
        startX: number;
        startY: number;
        widthBase: number;
        heightBase: number;
        centerX: number;
        centerY: number;
        inverse: DOMMatrix;
      }
    | null = null;

  const sheet = $derived(app.project.sheet);
  const instances = $derived(sheet.instances);
  const selectedInstance = $derived(instances.find((item) => item.id === app.ui.selectedInstanceId) ?? null);
  const selectedPlacement = $derived(evalData?.placements.find((item) => item.instanceId === app.ui.selectedInstanceId) ?? null);
  const baseFactor = $derived(unitFactor(app.project.unit));
  const baseUnit = $derived(app.project.unit);
  const displayUnit = $derived(app.project.displayUnit);
  const sheetErrors = $derived<EvalError[]>(evalData?.errors ?? []);
  const canExport = $derived(
    !!evalData && !evalData.empty && evalData.svg !== null && sheetErrors.length === 0 && !exporting,
  );
  const overlaps = $derived.by(() => {
    const list = evalData?.placements ?? [];
    const warnings: string[] = [];
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        const overlapX = Math.min(a.highMm[0], b.highMm[0]) - Math.max(a.lowMm[0], b.lowMm[0]);
        const overlapY = Math.min(a.highMm[1], b.highMm[1]) - Math.max(a.lowMm[1], b.lowMm[1]);
        if (overlapX > 0.05 && overlapY > 0.05) {
          warnings.push(`Bounding boxes overlap: “${a.label}” and “${b.label}”`);
        }
      }
    }
    return warnings;
  });
  const visibleSvg = $derived(evalData?.svg ?? lastValidSvg ?? null);
  const showOverlay = $derived(!!evalData && !evalData.empty && evalData.svg !== null);
  const showStale = $derived(!!visibleSvg && (!evalData || evalData.svg === null));

  // --------------------------------------------------------- evaluation ----

  function scheduleEvaluation(): void {
    if (evalTimer) clearTimeout(evalTimer);
    evalTimer = null;
    const engine = app.engine;
    if (!engine || !app.engineReady) return;
    const seq = ++evalSeq;
    const snapshot = app.snapshot();
    evalTimer = setTimeout(async () => {
      evalTimer = null;
      try {
        const result = await engine.call<SheetEval>("evaluateSheet", { project: snapshot });
        if (seq !== evalSeq) return;
        evalFailure = null;
        evalData = result;
        if (result.svg) lastValidSvg = result.svg;
      } catch (error) {
        if (seq !== evalSeq) return;
        evalFailure = errorText(error);
      }
    }, 100);
  }

  $effect(() => {
    const ready = app.engineReady;
    const tab = app.ui.activeTab;
    const revision = app.revision;
    void revision;
    if (ready && tab === "sheet") {
      scheduleEvaluation();
    } else if (tab !== "sheet") {
      if (evalTimer) clearTimeout(evalTimer);
      evalTimer = null;
      evalSeq += 1;
    }
  });

  // ------------------------------------------------------------ mutations --

  function addInstance(): void {
    const piece = app.project.pieces[0];
    if (!piece) {
      app.notify("Create a piece in the Piece editor first.", "error");
      return;
    }
    const placements = evalData?.placements ?? [];
    let y = 0;
    if (placements.length > 0 && evalData) {
      const maxBottom = Math.max(...placements.map((item) => item.highMm[1]));
      y = Math.max(0, (maxBottom - evalData.marginMm) / baseFactor + gridStep * 2);
    }
    const instance = mut.createSheetInstance(piece.id, 0, roundClean(y, 4));
    app.edit((draft) => {
      draft.sheet.instances.push(instance);
    });
    app.selectInstance(instance.id);
    app.notify(`Added “${piece.label || piece.name}” to the sheet.`, "success");
  }

  function addInstanceOf(pieceId: string): void {
    if (!pieceId) return;
    const placements = evalData?.placements ?? [];
    let y = 0;
    if (placements.length > 0 && evalData) {
      const maxBottom = Math.max(...placements.map((item) => item.highMm[1]));
      y = Math.max(0, (maxBottom - evalData.marginMm) / baseFactor + gridStep * 2);
    }
    const instance = mut.createSheetInstance(pieceId, 0, roundClean(y, 4));
    app.edit((draft) => {
      draft.sheet.instances.push(instance);
    });
    app.selectInstance(instance.id);
  }

  function duplicateInstance(): void {
    if (!selectedInstance) return;
    const copy = structuredClone(selectedInstance);
    copy.id = mut.createSheetInstance(copy.pieceId, 0, 0).id;
    copy.x = roundClean(copy.x + gridStep * 2, 4);
    copy.y = roundClean(copy.y + gridStep * 2, 4);
    app.edit((draft) => {
      draft.sheet.instances.push(copy);
    });
    app.selectInstance(copy.id);
  }

  function removeInstance(id: string | undefined = app.ui.selectedInstanceId ?? undefined): void {
    if (!id) return;
    const list = app.project.sheet.instances;
    const index = list.findIndex((item) => item.id === id);
    app.edit((draft) => {
      draft.sheet.instances = draft.sheet.instances.filter((item) => item.id !== id);
    });
    const remaining = app.project.sheet.instances;
    app.selectInstance(remaining[Math.min(index, remaining.length - 1)]?.id ?? null);
  }

  function patchInstance(id: string, patch: Record<string, unknown>, key: string): void {
    app.edit(
      (draft) => {
        const instance = draft.sheet.instances.find((item) => item.id === id);
        if (instance) Object.assign(instance, patch);
      },
      { coalesce: `instance:${id}:${key}` },
    );
  }

  function setInstanceNumber(id: string, field: "x" | "y" | "rotation", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    if (field !== "rotation" && parsed < 0) return;
    patchInstance(id, { [field]: roundClean(parsed, 6) }, field);
  }

  function setRotationPreset(instanceId: string, rotation: number): void {
    patchInstance(instanceId, { rotation }, "rotation-preset");
  }

  function patchSheetTitle(value: string): void {
    app.edit(
      (draft) => {
        draft.sheet.title = value;
      },
      { coalesce: "sheet-title" },
    );
  }

  function patchSheetSettings(patch: Partial<SheetSettings>, key: string, raw = false): void {
    app.edit(
      (draft) => {
        Object.assign(draft.sheet.settings, patch);
      },
      raw ? {} : { coalesce: `sheet-setting:${key}` },
    );
  }

  function patchPrint(patch: Partial<PrintSettings>, key: string, raw = false): void {
    app.edit(
      (draft) => {
        Object.assign(draft.sheet.print, patch);
      },
      raw ? {} : { coalesce: `sheet-print:${key}` },
    );
  }

  function setSettingsNumber(field: "margin" | "gap" | "notchOverhang", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    patchSheetSettings({ [field]: roundClean(parsed, 6) }, field);
  }

  function setPrintNumber(field: "overlap" | "printableMargin", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    patchPrint({ [field]: roundClean(parsed, 6) }, field);
  }

  // -------------------------------------------------------------- canvas ----

  function clientToSvg(clientX: number, clientY: number): { x: number; y: number } {
    if (!overlaySvg) return { x: 0, y: 0 };
    const matrix = overlaySvg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function contentBox(placement: SheetPlacementEval): { x0: number; y0: number; x1: number; y1: number } {
    const margin = evalData?.marginMm ?? 0;
    return {
      x0: (placement.lowMm[0] - margin) / baseFactor,
      x1: (placement.highMm[0] - margin) / baseFactor,
      y0: (placement.lowMm[1] - margin) / baseFactor,
      y1: (placement.highMm[1] - margin) / baseFactor,
    };
  }

  function startMove(event: PointerEvent, instanceId: string): void {
    event.stopPropagation();
    if (event.button !== 0) return;
    app.selectInstance(instanceId);
    const placement = evalData?.placements.find((item) => item.instanceId === instanceId);
    const instance = instances.find((item) => item.id === instanceId);
    if (!placement || !instance) return;
    const matrix = overlaySvg?.getScreenCTM();
    if (!matrix) return;
    event.preventDefault();
    const inverse = matrix.inverse();
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
    drag = {
      mode: "move",
      instanceId,
      pointerId: event.pointerId,
      startSvgX: local.x,
      startSvgY: local.y,
      startX: instance.x,
      startY: instance.y,
      widthBase: placement.widthMm / baseFactor,
      heightBase: placement.heightMm / baseFactor,
      centerX: (placement.lowMm[0] + placement.highMm[0]) / 2,
      centerY: (placement.lowMm[1] + placement.highMm[1]) / 2,
      inverse,
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
    guides = { x: null, y: null };
  }

  function startRotate(event: PointerEvent, instanceId: string): void {
    event.stopPropagation();
    if (event.button !== 0) return;
    app.selectInstance(instanceId);
    const placement = evalData?.placements.find((item) => item.instanceId === instanceId);
    if (!placement) return;
    const matrix = overlaySvg?.getScreenCTM();
    if (!matrix) return;
    event.preventDefault();
    drag = {
      mode: "rotate",
      instanceId,
      pointerId: event.pointerId,
      startSvgX: 0,
      startSvgY: 0,
      startX: 0,
      startY: 0,
      widthBase: 0,
      heightBase: 0,
      centerX: (placement.lowMm[0] + placement.highMm[0]) / 2,
      centerY: (placement.lowMm[1] + placement.highMm[1]) / 2,
      inverse: matrix.inverse(),
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(drag.inverse);
    if (drag.mode === "rotate") {
      let angle = (Math.atan2(local.y - drag.centerY, local.x - drag.centerX) * 180) / Math.PI + 90;
      if (!event.shiftKey) angle = Math.round(angle / 15) * 15;
      angle = ((angle % 360) + 360) % 360;
      patchInstance(drag.instanceId, { rotation: roundClean(angle, 4) }, "rotation-drag");
      return;
    }
    let x = drag.startX + (local.x - drag.startSvgX) / baseFactor;
    let y = drag.startY + (local.y - drag.startSvgY) / baseFactor;
    if (snapToGrid && gridStep > 0) {
      x = Math.round(x / gridStep) * gridStep;
      y = Math.round(y / gridStep) * gridStep;
    }
    const threshold = 2.5 / baseFactor;
    const others = (evalData?.placements ?? [])
      .filter((item) => item.instanceId !== drag!.instanceId)
      .map((item) => contentBox(item));
    let bestDx = Infinity;
    let guideX: number | null = null;
    const draggedXAnchors = [x, x + drag.widthBase / 2, x + drag.widthBase];
    for (const box of others) {
      const otherXAnchors = [box.x0, (box.x0 + box.x1) / 2, box.x1];
      for (const dragged of draggedXAnchors) {
        for (const other of otherXAnchors) {
          const diff = other - dragged;
          if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDx)) {
            bestDx = diff;
            guideX = other;
          }
        }
      }
    }
    let bestDy = Infinity;
    let guideY: number | null = null;
    const draggedYAnchors = [y, y + drag.heightBase / 2, y + drag.heightBase];
    for (const box of others) {
      const otherYAnchors = [box.y0, (box.y0 + box.y1) / 2, box.y1];
      for (const dragged of draggedYAnchors) {
        for (const other of otherYAnchors) {
          const diff = other - dragged;
          if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDy)) {
            bestDy = diff;
            guideY = other;
          }
        }
      }
    }
    if (Number.isFinite(bestDx)) x += bestDx;
    if (Number.isFinite(bestDy)) y += bestDy;
    x = Math.max(0, x);
    y = Math.max(0, y);
    const margin = evalData?.marginMm ?? 0;
    guides = {
      x: guideX === null ? null : margin + guideX * baseFactor,
      y: guideY === null ? null : margin + guideY * baseFactor,
    };
    patchInstance(drag.instanceId, { x: roundClean(x, 4), y: roundClean(y, 4) }, "move-drag");
  }

  function handlePointerUp(event: PointerEvent): void {
    if (!drag || drag.pointerId !== event.pointerId) return;
    try {
      overlaySvg?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore already released capture.
    }
    drag = null;
    guides = { x: null, y: null };
    app.endCoalesce();
  }

  // -------------------------------------------------------------- exports ----

  function safeBase(): string {
    return (app.project.name || "pattern").replace(/[^A-Za-z0-9._-]+/g, "_").toLowerCase();
  }

  async function runExport(kind: "svg" | "dxf" | "csv" | "json"): Promise<void> {
    const engine = app.engine;
    if (!engine || !canExport) return;
    const project = app.snapshot();
    const op = kind === "svg" ? "sheetSvg" : kind === "dxf" ? "sheetDxf" : kind === "csv" ? "sheetOverviewCsv" : "sheetOverviewJson";
    exporting = kind;
    try {
      const content = await engine.call<string>(op, { project });
      if (kind === "svg") app.downloadText(`${safeBase()}_sheet.svg`, content, "image/svg+xml");
      else if (kind === "dxf") app.downloadText(`${safeBase()}_sheet.dxf`, content, "application/dxf");
      else if (kind === "csv") app.downloadText(`${safeBase()}_overview.csv`, content, "text/csv");
      else app.downloadText(`${safeBase()}_overview.json`, content, "application/json");
      app.notify(`Exported ${kind.toUpperCase()}.`, "success");
    } catch (error) {
      app.notify(errorText(error), "error");
    } finally {
      exporting = null;
    }
  }

  function setPrintPageStyle(widthMm: number, heightMm: number): void {
    let style = document.getElementById("myog-print-page-style") as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement("style");
      style.id = "myog-print-page-style";
      document.head.appendChild(style);
    }
    style.textContent = `@page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }`;
  }

  async function openTiled(): Promise<void> {
    const engine = app.engine;
    if (!engine || !canExport || tiledBusy) return;
    tiledBusy = true;
    try {
      const pages = await engine.call<TiledPageEval[]>("sheetTiled", { project: app.snapshot() });
      if (pages.length === 0) {
        app.notify("No tiled pages were produced.", "error");
        return;
      }
      setPrintPageStyle(pages[0].pageWidthMm, pages[0].pageHeightMm);
      tiledPages = pages;
    } catch (error) {
      app.notify(errorText(error), "error");
    } finally {
      tiledBusy = false;
    }
  }

  function closeTiled(): void {
    tiledPages = null;
    app.selectInstance(app.ui.selectedInstanceId);
  }
</script>

<div class="workspace">
  <!-- left: instances -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Sheet instances</h2>
      <div class="row">
        <button class="btn small" onclick={addInstance} title="Add an instance of the first piece definition">+ First piece</button>
        <button class="btn small" onclick={duplicateInstance} disabled={!selectedInstance} title="Duplicate the selected instance">Duplicate</button>
      </div>
    </div>
    <div class="panel-scroll">
      <div class="row mb">
        <select
          aria-label="Add piece instance"
          value=""
          onchange={(event) => {
            const value = event.currentTarget.value;
            event.currentTarget.value = "";
            addInstanceOf(value);
          }}
        >
          <option value="">Add piece definition…</option>
          {#each app.project.pieces as piece (piece.id)}
            <option value={piece.id}>{piece.label || piece.name} ({piece.name})</option>
          {/each}
        </select>
      </div>
      <div class="muted small mb">Instances reference piece definitions. Editing a definition updates every instance on this sheet and on rolls.</div>
      {#if instances.length === 0}
        <div class="empty-state">The sheet is empty. Add an instance of a piece definition to start arranging.</div>
      {/if}
      {#each instances as instance (instance.id)}
        {@const def = app.project.pieces.find((item) => item.id === instance.pieceId)}
        {@const placement = evalData?.placements.find((item) => item.instanceId === instance.id)}
        <div class="card" class:selected={instance.id === app.ui.selectedInstanceId}>
          <div class="card-head">
            <button class="piece-item" style="padding:0; flex:1" onclick={() => app.selectInstance(instance.id)}>
              <span class="name">
                {def?.label || def?.name || "Missing piece"}
                <span class="sub">{def?.name ?? "definition missing"} · {placement ? formatLength(placement.widthMm, displayUnit, 1) : "—"} × {placement ? formatLength(placement.heightMm, displayUnit, 1) : "—"}</span>
              </span>
            </button>
            <button class="btn small danger" onclick={() => removeInstance(instance.id)} title="Remove from sheet">✕</button>
          </div>
          {#if instance.id === app.ui.selectedInstanceId}
            <div class="grid2">
              <div class="field">
                <label for={`inst-x-${instance.id}`}>X ({baseUnit})</label>
                <input id={`inst-x-${instance.id}`} class="mono" type="number" step="0.1" min="0" value={instance.x} oninput={(event) => setInstanceNumber(instance.id, "x", event.currentTarget.value)} />
              </div>
              <div class="field">
                <label for={`inst-y-${instance.id}`}>Y ({baseUnit})</label>
                <input id={`inst-y-${instance.id}`} class="mono" type="number" step="0.1" min="0" value={instance.y} oninput={(event) => setInstanceNumber(instance.id, "y", event.currentTarget.value)} />
              </div>
            </div>
            <div class="grid2 mt">
              <div class="field">
                <label for={`inst-r-${instance.id}`}>Rotation (deg clockwise)</label>
                <input id={`inst-r-${instance.id}`} class="mono" type="number" step="1" value={instance.rotation} oninput={(event) => setInstanceNumber(instance.id, "rotation", event.currentTarget.value)} />
              </div>
              <div class="field">
                <span class="field-label">Mirror</span>
                <label class="check" style="padding-top:5px">
                  <input type="checkbox" checked={instance.mirror} onchange={(event) => patchInstance(instance.id, { mirror: event.currentTarget.checked }, "mirror")} /> horizontal
                </label>
              </div>
            </div>
            <div class="row wrap mt">
              {#each [0, 90, 180, 270] as angle (angle)}
                <button class="btn small" onclick={() => setRotationPreset(instance.id, angle)}>{angle}°</button>
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  </aside>

  <!-- center: sheet preview -->
  <section class="center-col">
    <div class="toolbar-row">
      <span class="small muted">Drag a piece to move it. Use the round handle above the selection to rotate (15° snap; hold Shift for free rotation).</span>
      <span class="spacer"></span>
      <label class="check small"><input type="checkbox" bind:checked={snapToGrid} /> grid snap</label>
      <input class="mono" type="number" min="0.0001" step="0.5" style="width:68px" bind:value={gridStep} aria-label="Grid step" title={`Grid step in ${baseUnit}`} />
      <span class="muted small">{baseUnit}</span>
      {#if exporting}
        <span class="badge">exporting {exporting}…</span>
      {/if}
    </div>
    <div class="canvas-panel">
      <div class="svg-stage">
        {#if visibleSvg}
          <div class="svg-preview-layer" class:stale={showStale}>{@html visibleSvg}</div>
        {/if}
        {#if showOverlay && evalData}
          <svg
            bind:this={overlaySvg}
            class="overlay"
            viewBox={`0 0 ${evalData.widthMm} ${evalData.heightMm}`}
            onpointermove={handlePointerMove}
            onpointerup={handlePointerUp}
            onpointercancel={handlePointerUp}
          >
            <rect x="0" y="0" width={evalData.widthMm} height={evalData.heightMm} fill="transparent" onpointerdown={() => app.selectInstance(null)} />
            {#if guides.x !== null || guides.y !== null}
              <g pointer-events="none">
                {#if guides.x !== null}
                  <line x1={guides.x} y1={0} x2={guides.x} y2={evalData.heightMm} stroke="#d97706" stroke-width="0.35" stroke-dasharray="2,2" />
                {/if}
                {#if guides.y !== null}
                  <line x1={0} y1={guides.y} x2={evalData.widthMm} y2={guides.y} stroke="#d97706" stroke-width="0.35" stroke-dasharray="2,2" />
                {/if}
              </g>
            {/if}
            {#each evalData.placements as placement (placement.instanceId)}
              {@const selected = placement.instanceId === app.ui.selectedInstanceId}
              <g>
                <rect
                  x={placement.lowMm[0]}
                  y={placement.lowMm[1]}
                  width={placement.widthMm}
                  height={placement.heightMm}
                  fill={selected ? "rgba(31,111,92,0.10)" : "transparent"}
                  stroke={selected ? "#1f6f5c" : "#7b8a83"}
                  stroke-width={selected ? 0.8 : 0.35}
                  stroke-dasharray={selected ? undefined : "2,2"}
                  style="cursor:move"
                  onpointerdown={(event) => startMove(event, placement.instanceId)}
                />
                {#if selected}
                  <text x={placement.lowMm[0]} y={placement.lowMm[1] - 3.2} font-size="3.6" font-weight="650" fill="#165344" pointer-events="none">{placement.label}</text>
                  <line
                    x1={(placement.lowMm[0] + placement.highMm[0]) / 2}
                    y1={placement.lowMm[1]}
                    x2={(placement.lowMm[0] + placement.highMm[0]) / 2}
                    y2={placement.lowMm[1] - 6}
                    stroke="#1f6f5c"
                    stroke-width="0.45"
                    pointer-events="none"
                  />
                  <circle
                    cx={(placement.lowMm[0] + placement.highMm[0]) / 2}
                    cy={placement.lowMm[1] - 7}
                    r="2.3"
                    fill="#ffffff"
                    stroke="#1f6f5c"
                    stroke-width="0.8"
                    style="cursor:grab"
                    onpointerdown={(event) => startRotate(event, placement.instanceId)}
                  />
                {/if}
              </g>
            {/each}
          </svg>
        {/if}
        {#if !evalData}
          <div class="stage-empty">Waiting for the Python sheet preview…</div>
        {:else if evalData.empty && sheetErrors.length === 0}
          <div class="stage-empty">
            <strong>The sheet is empty.</strong><br />
            Add a piece instance from the left panel. Positions and rotation are stored in project units; you can type exact values or drag pieces here.
          </div>
        {:else if evalData.empty}
          <div class="stage-empty">The sheet cannot be previewed until the errors in the right panel are fixed.</div>
        {/if}
        {#if showStale}
          <div class="stage-note" style="left:auto; right:10px">stale preview — fix sheet errors</div>
        {/if}
      </div>
    </div>
    {#if evalFailure}
      <div class="error-box" style="margin-bottom:0">{evalFailure}</div>
    {/if}
  </section>

  <!-- right: stats, settings, exports -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Sheet settings &amp; export</h2>
    </div>
    <div class="panel-scroll">
      {#if sheetErrors.length > 0}
        <div class="error-box">
          {#each sheetErrors as item, index (index)}
            <div class="mono">{item.path ? `${item.path}: ` : ""}{item.message}</div>
          {/each}
        </div>
      {/if}
      {#if (evalData?.warnings.length ?? 0) > 0}
        <div class="warning-box">
          {#each evalData?.warnings ?? [] as warning, index (index)}
            <div>{warning}</div>
          {/each}
        </div>
      {/if}
      {#if overlaps.length > 0}
        <div class="warning-box">
          <strong>Envelope overlap warning (not blocking):</strong>
          {#each overlaps as warning, index (index)}
            <div>• {warning}</div>
          {/each}
        </div>
      {/if}

      <div class="card">
        <div class="card-title mb">Occupied area &amp; sheet stats</div>
        {#if evalData && !evalData.empty}
          <dl class="kv">
            <dt>Sheet size</dt>
            <dd>{formatLength(evalData.widthMm, displayUnit, 2)} × {formatLength(evalData.heightMm, displayUnit, 2)}</dd>
            <dt>Instances</dt>
            <dd>{evalData.placements.length}</dd>
            <dt>Material area</dt>
            <dd>{formatArea(evalData.materialAreaMm2, displayUnit, 2)}</dd>
            <dt>Sheet area</dt>
            <dd>{formatArea(evalData.sheetAreaMm2, displayUnit, 2)}</dd>
            <dt>Utilization</dt>
            <dd>{formatPercent(evalData.utilization, 1)}</dd>
          </dl>
        {:else}
          <div class="muted small">No placed pieces yet.</div>
        {/if}
      </div>

      <details class="section" open>
        <summary><span class="summary-title">Sheet appearance</span></summary>
        <div class="section-body">
          <div class="field">
            <label for="sheet-title">Title</label>
            <input id="sheet-title" value={sheet.title} oninput={(event) => patchSheetTitle(event.currentTarget.value)} />
          </div>
          <div class="grid2 mt">
            <div class="field">
              <label>Margin ({baseUnit})</label>
              <input class="mono" type="number" min="0" step="0.1" value={sheet.settings.margin} oninput={(event) => setSettingsNumber("margin", event.currentTarget.value)} />
            </div>
            <div class="field">
              <label>Gap ({baseUnit})</label>
              <input class="mono" type="number" min="0" step="0.1" value={sheet.settings.gap} oninput={(event) => setSettingsNumber("gap", event.currentTarget.value)} />
            </div>
          </div>
          <div class="grid2 mt">
            <label class="check small"><input type="checkbox" checked={sheet.settings.showEdgeLabels} onchange={(event) => patchSheetSettings({ showEdgeLabels: event.currentTarget.checked }, "showEdgeLabels", true)} /> edge labels</label>
            <label class="check small"><input type="checkbox" checked={sheet.settings.showLengthTable} onchange={(event) => patchSheetSettings({ showLengthTable: event.currentTarget.checked }, "showLengthTable", true)} /> length table</label>
            <label class="check small"><input type="checkbox" checked={sheet.settings.showNotches} onchange={(event) => patchSheetSettings({ showNotches: event.currentTarget.checked }, "showNotches", true)} /> notches</label>
            <label class="check small"><input type="checkbox" checked={sheet.settings.showDarts} onchange={(event) => patchSheetSettings({ showDarts: event.currentTarget.checked }, "showDarts", true)} /> darts</label>
            <label class="check small"><input type="checkbox" checked={sheet.settings.showPoints} onchange={(event) => patchSheetSettings({ showPoints: event.currentTarget.checked }, "showPoints", true)} /> point markers</label>
            <label class="check small"><input type="checkbox" checked={sheet.settings.calibrationSquare} onchange={(event) => patchSheetSettings({ calibrationSquare: event.currentTarget.checked }, "calibrationSquare", true)} /> calibration square</label>
          </div>
          <div class="grid2 mt">
            <div class="field">
              <label>Stitch color</label>
              <input type="color" value={sheet.settings.stitchColor} oninput={(event) => patchSheetSettings({ stitchColor: event.currentTarget.value }, "stitchColor", true)} />
            </div>
            <div class="field">
              <label>Cut color</label>
              <input type="color" value={sheet.settings.cutColor} oninput={(event) => patchSheetSettings({ cutColor: event.currentTarget.value }, "cutColor", true)} />
            </div>
            <div class="field">
              <label>Fold color</label>
              <input type="color" value={sheet.settings.foldColor} oninput={(event) => patchSheetSettings({ foldColor: event.currentTarget.value }, "foldColor", true)} />
            </div>
            <div class="field">
              <label>Notch color</label>
              <input type="color" value={sheet.settings.notchColor} oninput={(event) => patchSheetSettings({ notchColor: event.currentTarget.value }, "notchColor", true)} />
            </div>
            <div class="field">
              <label>Edge label color</label>
              <input type="color" value={sheet.settings.edgeLabelColor} oninput={(event) => patchSheetSettings({ edgeLabelColor: event.currentTarget.value }, "edgeLabelColor", true)} />
            </div>
            <div class="field">
              <label>Dart color</label>
              <input type="color" value={sheet.settings.dartColor} oninput={(event) => patchSheetSettings({ dartColor: event.currentTarget.value }, "dartColor", true)} />
            </div>
          </div>
          <div class="field mt">
            <label>Notch overhang ({baseUnit})</label>
            <input class="mono" type="number" min="0" step="0.1" value={sheet.settings.notchOverhang} oninput={(event) => setSettingsNumber("notchOverhang", event.currentTarget.value)} />
          </div>
        </div>
      </details>

      <details class="section" open={false}>
        <summary><span class="summary-title">Print &amp; tiled pages</span></summary>
        <div class="section-body">
          <div class="grid2">
            <div class="field">
              <label>Paper</label>
              <select value={sheet.print.page} onchange={(event) => patchPrint({ page: event.currentTarget.value }, "page", true)}>
                {#each PAPER_SIZES as paper (paper)}
                  <option value={paper}>{paper}</option>
                {/each}
              </select>
            </div>
            <div class="field">
              <label>Orientation</label>
              <select value={sheet.print.orientation} onchange={(event) => patchPrint({ orientation: event.currentTarget.value as PrintSettings["orientation"] }, "orientation", true)}>
                <option value="portrait">portrait</option>
                <option value="landscape">landscape</option>
              </select>
            </div>
          </div>
          <div class="grid2 mt">
            <div class="field">
              <label>Overlap ({baseUnit})</label>
              <input class="mono" type="number" min="0" step="0.1" value={sheet.print.overlap} oninput={(event) => setPrintNumber("overlap", event.currentTarget.value)} />
            </div>
            <div class="field">
              <label>Printable margin ({baseUnit})</label>
              <input class="mono" type="number" min="0" step="0.1" value={sheet.print.printableMargin} oninput={(event) => setPrintNumber("printableMargin", event.currentTarget.value)} />
            </div>
          </div>
          <div class="muted tiny mt">Tiled pages carry registration marks, a 1:1 check bar and “Print at 100%” instructions. PDF is produced by the browser print dialog.</div>
          <button class="btn primary mt" onclick={openTiled} disabled={!canExport || tiledBusy}>
            {#if tiledBusy}Rendering pages…{:else}Print tiled pages / PDF{/if}
          </button>
        </div>
      </details>

      <details class="section" open>
        <summary><span class="summary-title">Export</span></summary>
        <div class="section-body">
          {#if !canExport}
            <div class="muted small mb">Fix sheet errors and add at least one piece before exporting.</div>
          {/if}
          <div class="grid2">
            <button class="btn" onclick={() => runExport("svg")} disabled={!canExport}>SVG sheet</button>
            <button class="btn" onclick={() => runExport("dxf")} disabled={!canExport}>DXF</button>
            <button class="btn" onclick={() => runExport("csv")} disabled={!canExport}>Overview CSV</button>
            <button class="btn" onclick={() => runExport("json")} disabled={!canExport}>Overview JSON</button>
          </div>
          <div class="muted tiny mt">Current display/export unit: <strong>{displayUnit}</strong>. Calibration square and labels use it; physical scale is always 1:1.</div>
        </div>
      </details>
    </div>
  </aside>
</div>

{#if tiledPages}
  {@const first = tiledPages[0]}
  <div class="modal-backdrop print-modal" use:portal role="presentation">
    <div class="modal" role="dialog" aria-modal="true" aria-label="Tiled print pages">
      <div class="modal-head">
        <div>
          <h2>Tiled print pages</h2>
          <div class="muted small">{tiledPages.length} page{tiledPages.length === 1 ? "" : "s"} · {first.pageWidthMm.toFixed(0)} × {first.pageHeightMm.toFixed(0)} mm · print at 100 % scale</div>
        </div>
        <button class="btn ghost" onclick={closeTiled} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <div class="row wrap mb print-toolbar">
          <button class="btn primary" onclick={() => window.print()}>Print / Save as PDF</button>
          <span class="muted small">In the print dialog choose 100 % scale (not “fit to page”), disable headers/footers and align the registration crosses when taping.</span>
        </div>
        <div class="print-pages">
          {#each tiledPages as page (page.index)}
            <div class="print-page" style={`aspect-ratio: ${page.pageWidthMm} / ${page.pageHeightMm}; --print-width: ${page.pageWidthMm}mm; --print-height: ${page.pageHeightMm}mm;`}>
              {@html page.svg}
            </div>
            <div class="row print-toolbar" style="align-items:center">
              <span class="muted small">Page {page.index} · column {page.column + 1}, row {page.row + 1}</span>
              <button class="btn small" onclick={() => app.downloadText(`${safeBase()}_tile_${String(page.index).padStart(3, "0")}.svg`, page.svg, "image/svg+xml")}>Download SVG</button>
            </div>
          {/each}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" onclick={closeTiled}>Close</button>
        <button class="btn primary" onclick={() => window.print()}>Print / Save as PDF</button>
      </div>
    </div>
  </div>
{/if}
