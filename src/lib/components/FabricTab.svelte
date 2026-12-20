<script lang="ts">
  import { app } from "../state/app.svelte";
  import { errorText } from "../engine/client";
  import * as mut from "../project/mutations";
  import { formatArea, formatLength, formatPercent, roundClean, unitFactor } from "../units";
  import type { RollEval, RollPlacement, RollPlacementEval, RollState } from "../project/types";

  let overlaySvg: SVGSVGElement | undefined = $state();
  let rollEvals = $state<Record<string, RollEval>>({});
  let lastValidSvg = $state<Record<string, string>>({});
  let evalFailure = $state<string | null>(null);
  let evalTimer: ReturnType<typeof setTimeout> | null = null;
  let evalSeq = 0;
  let autoBusy = $state(false);
  let exportBusy = $state(false);
  let snapToGrid = $state(true);
  let gridStep = $state(1);
  let drag:
    | {
        placementId: string;
        pointerId: number;
        startSvgX: number;
        startSvgY: number;
        startX: number;
        startY: number;
        maxXBase: number;
        inverse: DOMMatrix;
      }
    | null = null;

  const ROLL_MARGIN_MM = 15;
  const ROLL_EXTRA_BOTTOM_MM = 12;

  const roll = $derived(app.activeRoll);
  const baseFactor = $derived(unitFactor(app.project.unit));
  const baseUnit = $derived(app.project.unit);
  const displayUnit = $derived(app.project.displayUnit);
  const currentEval = $derived(roll ? rollEvals[roll.id] : null);
  const selectedPlacement = $derived(roll?.placements.find((item) => item.id === app.ui.selectedPlacementId) ?? null);
  const evaluationForSelected = $derived(
    currentEval?.placements.find((item) => item.id === app.ui.selectedPlacementId) ?? null,
  );
  const rollErrors = $derived(currentEval?.errors ?? []);
  const rollWarnings = $derived(currentEval?.warnings ?? []);
  const visibleSvg = $derived(roll ? (currentEval?.svg ?? lastValidSvg[roll.id] ?? null) : null);
  const stalePreview = $derived(!!visibleSvg && !!currentEval && !currentEval.svg);
  const canExport = $derived(!!roll && !!currentEval && !currentEval.empty && currentEval.valid && rollErrors.length === 0 && !exportBusy);
  const pageWidthMm = $derived(currentEval ? currentEval.widthMm + 2 * ROLL_MARGIN_MM : 0);
  const pageHeightMm = $derived(currentEval ? Math.max(currentEval.lengthMm, 1) + 2 * ROLL_MARGIN_MM + ROLL_EXTRA_BOTTOM_MM : 0);
  const hasOverlay = $derived(!!currentEval && currentEval.widthMm > 0 && currentEval.placements.length > 0);

  const overlaps = $derived.by(() => {
    const list = currentEval?.placements ?? [];
    const warnings: string[] = [];
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        const overlapX = Math.min(a.highMm[0], b.highMm[0]) - Math.max(a.lowMm[0], b.lowMm[0]);
        const overlapY = Math.min(a.highMm[1], b.highMm[1]) - Math.max(a.lowMm[1], b.lowMm[1]);
        if (overlapX > 0.05 && overlapY > 0.05) {
          warnings.push(
            `Bounding boxes overlap: ${labelForPiece(a.pieceId)} (${a.id}) and ${labelForPiece(b.pieceId)} (${b.id})`,
          );
        }
      }
    }
    return warnings;
  });

  const totals = $derived.by(() => {
    let length = 0;
    let area = 0;
    let material = 0;
    let errors = 0;
    for (const value of Object.values(rollEvals)) {
      length += value.lengthMm;
      area += value.areaMm2;
      material += value.materialAreaMm2;
      if (value.errors.length > 0) errors += 1;
    }
    return { length, area, material, utilization: area > 0 ? material / area : 0, errors, count: Object.keys(rollEvals).length };
  });

  function labelForPiece(pieceId: string): string {
    const piece = app.project.pieces.find((item) => item.id === pieceId);
    return piece?.label || piece?.name || "missing piece";
  }

  function placementLabel(placement: RollPlacement): string {
    const piece = app.project.pieces.find((item) => item.id === placement.pieceId);
    return piece?.label || piece?.name || "Missing piece";
  }

  // --------------------------------------------------------- evaluation ----

  function scheduleEvaluation(): void {
    if (evalTimer) clearTimeout(evalTimer);
    evalTimer = null;
    const engine = app.engine;
    if (!engine || !app.engineReady) return;
    const seq = ++evalSeq;
    const snapshot = app.snapshot();
    const rollList = snapshot.rolls;
    if (rollList.length === 0) {
      rollEvals = {};
      evalFailure = null;
      return;
    }
    evalTimer = setTimeout(async () => {
      evalTimer = null;
      try {
        const results = await Promise.all(
          rollList.map((item) =>
            engine.call<RollEval>("evaluateRoll", { project: snapshot, rollId: item.id }),
          ),
        );
        if (seq !== evalSeq) return;
        evalFailure = null;
        const next: Record<string, RollEval> = {};
        const nextSvg: Record<string, string> = { ...lastValidSvg };
        for (const result of results) {
          next[result.rollId] = result;
          if (result.svg) nextSvg[result.rollId] = result.svg;
        }
        rollEvals = next;
        lastValidSvg = nextSvg;
      } catch (error) {
        if (seq !== evalSeq) return;
        evalFailure = errorText(error);
      }
    }, 110);
  }

  $effect(() => {
    const ready = app.engineReady;
    const tab = app.ui.activeTab;
    const revision = app.revision;
    void revision;
    if (ready && tab === "fabric") {
      scheduleEvaluation();
    } else if (tab !== "fabric") {
      if (evalTimer) clearTimeout(evalTimer);
      evalTimer = null;
      evalSeq += 1;
    }
  });

  // ------------------------------------------------------------ mutations --

  function addRoll(): void {
    const created = mut.createRoll(app.project.unit, app.project.rolls.length + 1);
    app.edit((draft) => {
      draft.rolls.push(created);
    });
    app.selectRoll(created.id);
  }

  function removeRoll(id: string | undefined = app.ui.selectedRollId ?? undefined): void {
    if (!id) return;
    const index = app.project.rolls.findIndex((item) => item.id === id);
    app.edit((draft) => {
      draft.rolls = draft.rolls.filter((item) => item.id !== id);
    });
    const remaining = app.project.rolls;
    app.selectRoll(remaining[Math.min(index, remaining.length - 1)]?.id ?? null);
    rollEvals = {};
    const copy = { ...lastValidSvg };
    delete copy[id];
    lastValidSvg = copy;
  }

  function patchRoll(patch: Partial<RollState>, key: string, raw = false): void {
    const id = app.ui.selectedRollId;
    if (!id) return;
    app.edit(
      (draft) => {
        const target = draft.rolls.find((item) => item.id === id);
        if (target) Object.assign(target, patch);
      },
      raw ? {} : { coalesce: `roll:${id}:${key}` },
    );
  }

  function setRollNumber(field: "width" | "spacing", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    if (field === "width" && parsed <= 0) return;
    if (field === "spacing" && parsed < 0) return;
    patchRoll({ [field]: roundClean(parsed, 6) }, field);
  }

  function includeChecked(pieceId: string): boolean {
    if (!roll) return false;
    return roll.includePieceIds === null || roll.includePieceIds.includes(pieceId);
  }

  function toggleInclude(pieceId: string, checked: boolean): void {
    if (!roll) return;
    const allIds = app.project.pieces.map((piece) => piece.id);
    let next: string[];
    if (roll.includePieceIds === null) {
      next = checked ? allIds : allIds.filter((id) => id !== pieceId);
    } else if (checked) {
      next = [...new Set([...roll.includePieceIds, pieceId])];
    } else {
      next = roll.includePieceIds.filter((id) => id !== pieceId);
    }
    patchRoll({ includePieceIds: next }, "include", true);
  }

  function includeAll(): void {
    patchRoll({ includePieceIds: null }, "include-all", true);
  }

  function addPlacement(): void {
    if (!roll) return;
    const piece = app.project.pieces[0];
    if (!piece) {
      app.notify("Create a piece in the Piece editor first.", "error");
      return;
    }
    let y = 0;
    if (currentEval && currentEval.placements.length > 0) {
      const maxBottom = Math.max(...currentEval.placements.map((item) => item.highMm[1]));
      y = Math.max(0, maxBottom / baseFactor + gridStep * 2);
    }
    const placement = mut.createPlacement(piece.id, 0, roundClean(y, 4));
    app.edit((draft) => {
      const target = draft.rolls.find((item) => item.id === roll.id);
      if (target) target.placements.push(placement);
    });
    app.selectPlacement(placement.id);
  }

  function addPlacementOf(pieceId: string): void {
    if (!roll || !pieceId) return;
    let y = 0;
    if (currentEval && currentEval.placements.length > 0) {
      const maxBottom = Math.max(...currentEval.placements.map((item) => item.highMm[1]));
      y = Math.max(0, maxBottom / baseFactor + gridStep * 2);
    }
    const placement = mut.createPlacement(pieceId, 0, roundClean(y, 4));
    app.edit((draft) => {
      const target = draft.rolls.find((item) => item.id === roll.id);
      if (target) target.placements.push(placement);
    });
    app.selectPlacement(placement.id);
  }

  function patchPlacement(id: string, patch: Partial<RollPlacement>, key: string): void {
    const rollId = app.ui.selectedRollId;
    if (!rollId) return;
    app.edit(
      (draft) => {
        const target = draft.rolls.find((item) => item.id === rollId);
        const placement = target?.placements.find((item) => item.id === id);
        if (placement) Object.assign(placement, patch);
      },
      { coalesce: `placement:${id}:${key}` },
    );
  }

  function setPlacementNumber(id: string, field: "x" | "y" | "rotation", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    if (field === "rotation") {
      patchPlacement(id, { rotation: roundClean(parsed, 6) }, "rotation");
      return;
    }
    if (parsed < 0) return;
    if (field === "x" && roll) {
      const info = currentEval?.placements.find((item) => item.id === id);
      if (info) {
        const maxX = Math.max(0, roll.width - info.widthMm / baseFactor);
        patchPlacement(id, { x: roundClean(Math.min(parsed, maxX), 6) }, "x");
        return;
      }
    }
    patchPlacement(id, { [field]: roundClean(parsed, 6) }, field);
  }

  function setPlacementRotation(id: string, rotation: number): void {
    patchPlacement(id, { rotation }, "rotation-preset");
  }

  function removePlacement(id: string | undefined = app.ui.selectedPlacementId ?? undefined): void {
    if (!id || !roll) return;
    const index = roll.placements.findIndex((item) => item.id === id);
    app.edit((draft) => {
      const target = draft.rolls.find((item) => item.id === roll.id);
      if (target) target.placements = target.placements.filter((item) => item.id !== id);
    });
    const remaining = app.project.rolls.find((item) => item.id === roll.id)?.placements ?? [];
    app.selectPlacement(remaining[Math.min(index, remaining.length - 1)]?.id ?? null);
  }

  async function autoLayout(): Promise<void> {
    const active = roll;
    const engine = app.engine;
    if (!active || !engine || autoBusy) return;
    autoBusy = true;
    try {
      const result = await engine.call<{ placements: { pieceId: string; x: number; y: number; rotation: number; mirror: boolean }[] }>(
        "autoLayoutRoll",
        { project: app.snapshot(), rollId: active.id },
      );
      const created = result.placements.map((item) => {
        const placement = mut.createPlacement(item.pieceId, roundClean(item.x, 6), roundClean(item.y, 6));
        placement.rotation = roundClean(item.rotation, 6);
        placement.mirror = item.mirror;
        return placement;
      });
      app.edit((draft) => {
        const target = draft.rolls.find((item) => item.id === active.id);
        if (target) target.placements = created;
      });
      app.selectPlacement(created[0]?.id ?? null);
      app.notify(`Placed ${created.length} piece${created.length === 1 ? "" : "s"} automatically. You can edit them by hand.`, "success");
    } catch (error) {
      app.notify(errorText(error), "error");
    } finally {
      autoBusy = false;
    }
  }

  function safeBase(): string {
    return (app.project.name || "pattern").replace(/[^A-Za-z0-9._-]+/g, "_").toLowerCase();
  }

  async function exportRoll(): Promise<void> {
    const active = roll;
    const engine = app.engine;
    if (!active || !engine || !canExport) return;
    exportBusy = true;
    try {
      const svg = await engine.call<string>("rollSvg", { project: app.snapshot(), rollId: active.id });
      const rollName = (active.name || "roll").replace(/[^A-Za-z0-9._-]+/g, "_").toLowerCase();
      app.downloadText(`${safeBase()}_${rollName}.svg`, svg, "image/svg+xml");
      app.notify("Roll SVG exported.", "success");
    } catch (error) {
      app.notify(errorText(error), "error");
    } finally {
      exportBusy = false;
    }
  }

  // -------------------------------------------------------------- canvas ----

  function clientToSvg(clientX: number, clientY: number): { x: number; y: number } {
    if (!overlaySvg) return { x: 0, y: 0 };
    const matrix = overlaySvg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function startMove(event: PointerEvent, placementId: string, info: RollPlacementEval): void {
    event.stopPropagation();
    if (event.button !== 0) return;
    app.selectPlacement(placementId);
    const active = app.activeRoll;
    const placement = active?.placements.find((item) => item.id === placementId);
    if (!active || !placement) return;
    const matrix = overlaySvg?.getScreenCTM();
    if (!matrix) return;
    event.preventDefault();
    const inverse = matrix.inverse();
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
    const widthBase = info.widthMm / baseFactor;
    drag = {
      placementId,
      pointerId: event.pointerId,
      startSvgX: local.x,
      startSvgY: local.y,
      startX: placement.x,
      startY: placement.y,
      maxXBase: Math.max(0, active.width - widthBase),
      inverse,
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(drag.inverse);
    let x = drag.startX + (local.x - drag.startSvgX) / baseFactor;
    let y = drag.startY + (local.y - drag.startSvgY) / baseFactor;
    if (snapToGrid && gridStep > 0) {
      x = Math.round(x / gridStep) * gridStep;
      y = Math.round(y / gridStep) * gridStep;
    }
    x = Math.min(Math.max(0, x), drag.maxXBase);
    y = Math.max(0, y);
    patchPlacement(drag.placementId, { x: roundClean(x, 4), y: roundClean(y, 4) }, "move-drag");
  }

  function handlePointerUp(event: PointerEvent): void {
    if (!drag || drag.pointerId !== event.pointerId) return;
    try {
      overlaySvg?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore already released capture.
    }
    drag = null;
    app.endCoalesce();
  }
</script>

<div class="workspace">
  <!-- left: rolls + settings -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Fabric rolls</h2>
      <button class="btn small" onclick={addRoll}>+ Roll</button>
    </div>
    <div class="panel-scroll">
      {#if app.project.rolls.length === 0}
        <div class="empty-state">No rolls yet. Click “+ Roll” to add one.</div>
      {/if}
      {#each app.project.rolls as item (item.id)}
        {@const itemEval = rollEvals[item.id]}
        <div class="card" class:selected={item.id === app.ui.selectedRollId}>
          <div class="card-head">
            <button class="piece-item" style="padding:0; flex:1" onclick={() => app.selectRoll(item.id)}>
              <span class="name">
                {item.name || "Roll"}
                <span class="sub">{item.width} {baseUnit} wide · {item.placements.length} piece{item.placements.length === 1 ? "" : "s"} · {itemEval ? formatLength(itemEval.lengthMm, displayUnit, 1) : "…"} used</span>
              </span>
            </button>
            <button class="btn small danger" onclick={() => removeRoll(item.id)} title="Remove roll">✕</button>
          </div>
        </div>
      {/each}

      {#if roll}
        <div class="divider"></div>
        <h3 class="mb">Selected roll settings</h3>
        <div class="field mb">
          <label for="roll-name">Name</label>
          <input id="roll-name" value={roll.name} oninput={(event) => patchRoll({ name: event.currentTarget.value }, "name")} />
        </div>
        <div class="grid2">
          <div class="field">
            <label for="roll-width">Roll width ({baseUnit})</label>
            <input id="roll-width" class="mono" type="number" min="0.0001" step="0.1" value={roll.width} oninput={(event) => setRollNumber("width", event.currentTarget.value)} />
          </div>
          <div class="field">
            <label for="roll-spacing">Spacing ({baseUnit})</label>
            <input id="roll-spacing" class="mono" type="number" min="0" step="0.1" value={roll.spacing} oninput={(event) => setRollNumber("spacing", event.currentTarget.value)} />
          </div>
        </div>
        <div class="grid2 mt">
          <label class="check small" title="Allow automatic layout to rotate pieces by 90 degrees">
            <input type="checkbox" checked={roll.allowRotation} onchange={(event) => patchRoll({ allowRotation: event.currentTarget.checked }, "allowRotation", true)} /> allow 90° rotation
          </label>
          <label class="check small" title="Automatic layout never rotates pieces that have a grainline set; manual rotation shows a warning">
            <input type="checkbox" checked={roll.lockGrainline} onchange={(event) => patchRoll({ lockGrainline: event.currentTarget.checked }, "lockGrainline", true)} /> grainline lock
          </label>
        </div>

        <details class="section mt">
          <summary><span class="summary-title">Pieces to use in auto layout</span></summary>
          <div class="section-body">
            <div class="row wrap mb">
              <button class="btn small" onclick={includeAll} disabled={roll.includePieceIds === null}>Use all pieces</button>
              <span class="muted tiny">{roll.includePieceIds === null ? "all definitions are included" : `${roll.includePieceIds.length} selected`}</span>
            </div>
            {#if app.project.pieces.length === 0}
              <div class="muted small">No pieces exist yet.</div>
            {/if}
            {#each app.project.pieces as piece (piece.id)}
              <label class="check small" style="display:flex; margin-bottom:4px">
                <input type="checkbox" checked={includeChecked(piece.id)} onchange={(event) => toggleInclude(piece.id, event.currentTarget.checked)} />
                {piece.label || piece.name} <span class="muted">({piece.name} · qty {piece.metadata.quantity})</span>
              </label>
            {/each}
            <div class="muted tiny mt">Automatic layout respects the structured quantity field and expands each piece into that many copies.</div>
          </div>
        </details>

        <div class="row wrap mt">
          <button class="btn primary" onclick={autoLayout} disabled={autoBusy} title="Pack selected pieces on this roll; replaces current placements (undo restores them)">
            {#if autoBusy}Laying out…{:else}Auto layout{/if}
          </button>
          {#if roll.placements.length > 0}
            <span class="muted tiny">Auto layout replaces current placements; Undo restores them.</span>
          {/if}
        </div>
        <div class="row wrap mt">
          <select
            aria-label="Add piece to roll"
            value=""
            onchange={(event) => {
              const value = event.currentTarget.value;
              event.currentTarget.value = "";
              addPlacementOf(value);
            }}
          >
            <option value="">Add piece manually…</option>
            {#each app.project.pieces as piece (piece.id)}
              <option value={piece.id}>{piece.label || piece.name} ({piece.name})</option>
            {/each}
          </select>
        </div>
      {/if}
    </div>
  </aside>

  <!-- center: roll preview -->
  <section class="center-col">
    <div class="toolbar-row">
      <span class="small muted">Drag pieces to move them across and along the roll. X is clamped to the roll width; edit rotation and Y numerically on the right.</span>
      <span class="spacer"></span>
      <label class="check small"><input type="checkbox" bind:checked={snapToGrid} /> grid snap</label>
      <input class="mono" type="number" min="0.0001" step="0.5" style="width:68px" bind:value={gridStep} aria-label="Grid step" title={`Grid step in ${baseUnit}`} />
      <span class="muted small">{baseUnit}</span>
    </div>
    <div class="canvas-panel">
      <div class="svg-stage">
        {#if visibleSvg}
          <div class="svg-preview-layer" class:stale={stalePreview}>{@html visibleSvg}</div>
        {/if}
        {#if hasOverlay && currentEval}
          <svg
            bind:this={overlaySvg}
            class="overlay"
            viewBox={`0 0 ${pageWidthMm} ${pageHeightMm}`}
            onpointermove={handlePointerMove}
            onpointerup={handlePointerUp}
            onpointercancel={handlePointerUp}
          >
            <rect x="0" y="0" width={pageWidthMm} height={pageHeightMm} fill="transparent" onpointerdown={() => app.selectPlacement(null)} />
            <rect
              x={ROLL_MARGIN_MM}
              y={ROLL_MARGIN_MM}
              width={currentEval.widthMm}
              height={Math.max(currentEval.lengthMm, 1)}
              fill="rgba(31,111,92,0.035)"
              stroke="#98a59f"
              stroke-width="0.35"
              stroke-dasharray="3,2"
              pointer-events="none"
            />
            {#each currentEval.placements as placement (placement.id)}
              {@const selected = placement.id === app.ui.selectedPlacementId}
              {@const grainLocked = roll?.lockGrainline && placement.grainline !== null && Math.abs((((placement.rotation + 180) % 180) + 180) % 180) > 1e-6}
              <rect
                x={ROLL_MARGIN_MM + placement.lowMm[0]}
                y={ROLL_MARGIN_MM + placement.lowMm[1]}
                width={placement.widthMm}
                height={placement.heightMm}
                fill={selected ? "rgba(31,111,92,0.12)" : grainLocked ? "rgba(217,119,6,0.08)" : "transparent"}
                stroke={selected ? "#1f6f5c" : grainLocked ? "#b45309" : "#7b8a83"}
                stroke-width={selected ? 0.9 : 0.4}
                stroke-dasharray={selected ? undefined : "2,2"}
                style="cursor:move"
                onpointerdown={(event) => startMove(event, placement.id, placement)}
              />
              {#if selected}
                <text
                  x={ROLL_MARGIN_MM + placement.lowMm[0]}
                  y={ROLL_MARGIN_MM + placement.lowMm[1] - 3}
                  font-size="3.6"
                  font-weight="650"
                  fill="#165344"
                  pointer-events="none"
                >{labelForPiece(placement.pieceId)}</text>
              {/if}
            {/each}
          </svg>
        {/if}
        {#if app.project.rolls.length === 0}
          <div class="stage-empty"><strong>No fabric rolls.</strong><br />Add a roll from the left panel to lay out pieces and estimate fabric consumption.</div>
        {:else if roll && !currentEval}
          <div class="stage-empty">Waiting for the Python roll preview…</div>
        {:else if roll && currentEval && currentEval.empty && rollErrors.length === 0}
          <div class="stage-empty">
            <strong>This roll is empty.</strong><br />
            Use <em>Auto layout</em> in the left panel, or add a piece manually and drag it onto the roll.
          </div>
        {:else if roll && currentEval && currentEval.empty && rollErrors.length > 0}
          <div class="stage-empty">The roll cannot be previewed until the errors in the right panel are fixed.</div>
        {/if}
        {#if stalePreview}
          <div class="stage-note" style="left:auto; right:10px">stale preview — fix roll errors</div>
        {/if}
      </div>
    </div>
    {#if evalFailure}
      <div class="error-box" style="margin-bottom:0">{evalFailure}</div>
    {/if}
  </section>

  <!-- right: stats + placements + export -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Roll stats &amp; placements</h2>
      {#if currentEval}
        <span class="badge {currentEval.valid ? 'ok' : 'err'}">{currentEval.empty ? "empty" : currentEval.valid ? "valid" : "invalid"}</span>
      {/if}
    </div>
    <div class="panel-scroll">
      {#if rollErrors.length > 0}
        <div class="error-box">
          {#each rollErrors as item, index (index)}
            <div class="mono">{item.path ? `${item.path}: ` : ""}{item.message}</div>
          {/each}
        </div>
      {/if}
      {#if rollWarnings.length > 0}
        <div class="warning-box">
          {#each rollWarnings as warning, index (index)}
            <div>• {warning}</div>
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
        <div class="card-title mb">Consumption — {roll?.name || "no roll selected"}</div>
        {#if currentEval && !currentEval.empty}
          <dl class="kv">
            <dt>Roll width</dt>
            <dd>{formatLength(currentEval.widthMm, displayUnit, 2)}</dd>
            <dt>Used length</dt>
            <dd>{formatLength(currentEval.lengthMm, displayUnit, 2)}</dd>
            <dt>Fabric area</dt>
            <dd>{formatArea(currentEval.areaMm2, displayUnit, 2)}</dd>
            <dt>Material area</dt>
            <dd>{formatArea(currentEval.materialAreaMm2, displayUnit, 2)}</dd>
            <dt>Utilization</dt>
            <dd>{formatPercent(currentEval.utilization, 1)}</dd>
            <dt>Placements</dt>
            <dd>{currentEval.placements.length}</dd>
          </dl>
        {:else}
          <div class="muted small">No placed pieces on this roll.</div>
        {/if}
      </div>

      <div class="card">
        <div class="card-title mb">All rolls totals</div>
        {#if app.project.rolls.length === 0}
          <div class="muted small">No rolls.</div>
        {:else}
          <dl class="kv">
            <dt>Rolls</dt>
            <dd>{totals.count}</dd>
            <dt>Sum of used lengths</dt>
            <dd>{formatLength(totals.length, displayUnit, 2)}</dd>
            <dt>Fabric area</dt>
            <dd>{formatArea(totals.area, displayUnit, 2)}</dd>
            <dt>Material area</dt>
            <dd>{formatArea(totals.material, displayUnit, 2)}</dd>
            <dt>Utilization</dt>
            <dd>{formatPercent(totals.utilization, 1)}</dd>
          </dl>
          {#if totals.errors > 0}
            <div class="warning-box mt">One or more rolls have errors, so their numbers may be incomplete.</div>
          {/if}
        {/if}
      </div>

      <details class="section" open>
        <summary><span class="summary-title">Placements <span class="badge">{roll?.placements.length ?? 0}</span></span></summary>
        <div class="section-body">
          {#if !roll}
            <div class="muted small">Select or add a roll first.</div>
          {:else if roll.placements.length === 0}
            <div class="muted small">No placements yet. Run auto layout or add a piece manually.</div>
          {/if}
          {#each roll?.placements ?? [] as placement (placement.id)}
            {@const selected = placement.id === app.ui.selectedPlacementId}
            {@const info = currentEval?.placements.find((item) => item.id === placement.id)}
            {@const piece = app.project.pieces.find((item) => item.id === placement.pieceId)}
            <div class="card" class:selected={selected}>
              <div class="card-head">
                <button class="piece-item" style="padding:0; flex:1" onclick={() => app.selectPlacement(placement.id)}>
                  <span class="name">
                    {placementLabel(placement)}
                    <span class="sub">{piece?.name ?? "definition missing"} · {info ? `${formatLength(info.widthMm, displayUnit, 1)} × ${formatLength(info.heightMm, displayUnit, 1)}` : "no valid bounds"}</span>
                  </span>
                </button>
                <button class="btn small danger" onclick={() => removePlacement(placement.id)} title="Remove placement">✕</button>
              </div>
              {#if selected}
                <div class="grid2">
                  <div class="field">
                    <label>X across width ({baseUnit})</label>
                    <input class="mono" type="number" min="0" step="0.1" value={placement.x} oninput={(event) => setPlacementNumber(placement.id, "x", event.currentTarget.value)} />
                  </div>
                  <div class="field">
                    <label>Y along length ({baseUnit})</label>
                    <input class="mono" type="number" min="0" step="0.1" value={placement.y} oninput={(event) => setPlacementNumber(placement.id, "y", event.currentTarget.value)} />
                  </div>
                </div>
                <div class="grid2 mt">
                  <div class="field">
                    <label>Rotation (deg clockwise)</label>
                    <input class="mono" type="number" step="1" value={placement.rotation} oninput={(event) => setPlacementNumber(placement.id, "rotation", event.currentTarget.value)} />
                  </div>
                  <div class="field">
                    <span class="field-label">Mirror</span>
                    <label class="check" style="padding-top:5px">
                      <input type="checkbox" checked={placement.mirror} onchange={(event) => patchPlacement(placement.id, { mirror: event.currentTarget.checked }, "mirror")} /> horizontal
                    </label>
                  </div>
                </div>
                <div class="row wrap mt">
                  {#each [0, 90, 180, 270] as angle (angle)}
                    <button class="btn small" onclick={() => setPlacementRotation(placement.id, angle)}>{angle}°</button>
                  {/each}
                  <button class="btn small danger" onclick={() => removePlacement(placement.id)}>Remove</button>
                </div>
              {/if}
            </div>
          {/each}
        </div>
      </details>

      <div class="card">
        <div class="card-title mb">Export roll preview</div>
        <button class="btn primary" onclick={exportRoll} disabled={!canExport}>
          {#if exportBusy}Exporting…{:else}Download SVG{/if}
        </button>
        {#if currentEval && !currentEval.empty && !canExport && currentEval.valid && rollErrors.length === 0}
          <span class="muted tiny"> preparing…</span>
        {/if}
        <div class="muted tiny mt">The exported SVG is 1:1 mm with labels in the current display/export unit ({displayUnit}).</div>
      </div>
    </div>
  </aside>
</div>
