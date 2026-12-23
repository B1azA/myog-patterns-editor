<script lang="ts">
  import { app } from "../state/app.svelte";
  import { errorText } from "../engine/client";
  import { hasOpenModal, isEditableTarget } from "../shortcuts";
  import { HINTS } from "../hints";
  import * as mut from "../project/mutations";
  import { buildScreenGrid, clampValue } from "../canvas/grid";
  import { buildRotationGhostShape } from "../canvas/shape";
  import { formatArea, formatLength, formatPercent, roundClean, unitFactor } from "../units";
  import {
    formatIssue,
    formatWarning,
    revealIssueElement,
    tokenizePath,
    type FormattedIssue,
  } from "../issues";
  import type { RollEval, RollPlacement, RollPlacementEval, RollState } from "../project/types";

  const DEFAULT_ROLL_ZOOM = 1.4; // px per millimetre
  const ROLL_MIN_ZOOM = 0.01;
  const ROLL_MAX_ZOOM = 60;
  const ROLL_FIT_MAX_ZOOM = 12;
  const MIN_VISIBLE_MM = 12;

  let stageEl: HTMLDivElement | undefined = $state();
  let overlaySvg: SVGSVGElement | undefined = $state();
  let stageW = $state(0);
  let stageH = $state(0);
  let view = $state({ centerX: 0, centerY: 0, zoom: DEFAULT_ROLL_ZOOM });
  let rollEvals = $state<Record<string, RollEval>>({});
  let lastValidSvg = $state<Record<string, string>>({});
  let lastValidSize = $state<Record<string, { widthMm: number; lengthMm: number }>>({});
  let evalFailure = $state<string | null>(null);
  let evalTimer: ReturnType<typeof setTimeout> | null = null;
  let evalSeq = 0;
  let evaluatedRevision = $state(0);
  let immediateEvalNext = false;
  let autoBusy = $state(false);
  let exportBusy = $state(false);
  let snapToGrid = $state(false);
  let showGrid = $state(true);
  let gridStep = $state(1);
  let viewedRollId: string | null = null;
  let needsFit = true;
  let fitOnNextEval = false;
  let nudgeTimer: ReturnType<typeof setTimeout> | null = null;
  let guides = $state<{ x: number | null; y: number | null }>({ x: null, y: null });
  let placementDialogId = $state<string | null>(null);

  let ghost = $state<{
    placementId: string;
    mode: "move" | "rotate";
    /** Logical top-left position in fabric millimetres. */
    x: number;
    y: number;
    rotation: number;
    startRotation: number;
    baseWidthMm: number;
    baseHeightMm: number;
    centerX: number;
    centerY: number;
    committedRevision: number | null;
  } | null>(null);

  let lastPointerClick: { id: string; time: number; x: number; y: number } | null = null;
  let panning = $state<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCenterX: number;
    startCenterY: number;
  } | null>(null);

  let drag = $state<{
    placementId: string;
    pointerId: number;
    mode: "move" | "rotate";
    startWorldX: number;
    startWorldY: number;
    startLogicalX: number;
    startLogicalY: number;
    startRotation: number;
    widthBase: number;
    heightBase: number;
    widthMm: number;
    heightMm: number;
    centerX: number;
    centerY: number;
    visibleMinX: number;
    visibleMaxX: number;
    visibleMinY: number;
    visibleMaxY: number;
    rollWidthMm: number;
    centerScreenX: number;
    centerScreenY: number;
  } | null>(null);

  const roll = $derived(app.activeRoll);
  const baseFactor = $derived(unitFactor(app.project.unit));
  const baseUnit = $derived(app.project.unit);
  const displayUnit = $derived(app.project.displayUnit);
  const currentEval = $derived(roll ? rollEvals[roll.id] : null);
  const selectedPlacement = $derived(roll?.placements.find((item) => item.id === app.ui.selectedPlacementId) ?? null);
  const dialogPlacement = $derived(roll?.placements.find((item) => item.id === placementDialogId) ?? null);
  const dialogPlacementInfo = $derived(
    dialogPlacement ? (currentEval?.placements.find((item) => item.id === dialogPlacement.id) ?? null) : null,
  );
  const dialogPlacementPiece = $derived(
    dialogPlacement ? (app.project.pieces.find((item) => item.id === dialogPlacement.pieceId) ?? null) : null,
  );
  const evaluationForSelected = $derived(
    currentEval?.placements.find((item) => item.id === app.ui.selectedPlacementId) ?? null,
  );
  const rollErrors = $derived(currentEval?.errors ?? []);
  const rollWarnings = $derived(currentEval?.warnings ?? []);
  const rollIssues = $derived<FormattedIssue[]>(
    rollErrors.map((item) => formatIssue(item, { project: app.project, sheet: null })),
  );
  const rollWarningIssues = $derived<FormattedIssue[]>(
    rollWarnings.map((item) => formatWarning(item, { project: app.project, sheet: null })),
  );
  const rollFailureIssue = $derived<FormattedIssue | null>(
    evalFailure ? formatWarning(evalFailure, { project: app.project, sheet: null }, "error") : null,
  );
  const visibleSvg = $derived(roll ? (currentEval?.svg ?? lastValidSvg[roll.id] ?? null) : null);
  const previewSize = $derived.by(() => {
    if (!roll) return null;
    if (currentEval?.svg) return { widthMm: currentEval.widthMm, lengthMm: currentEval.lengthMm };
    return lastValidSize[roll.id] ?? null;
  });
  const stalePreview = $derived(!!visibleSvg && !!currentEval && !currentEval.svg);
  const canExport = $derived(!!roll && !!currentEval && !currentEval.empty && currentEval.valid && rollErrors.length === 0 && !exportBusy);

  const gridLines = $derived(
    buildScreenGrid({
      show: showGrid,
      step: gridStep * baseFactor,
      zoom: view.zoom,
      centerX: view.centerX,
      centerY: view.centerY,
      stageW,
      stageH,
    }),
  );

  const rollWidthMm = $derived(roll ? roll.width * baseFactor : 0);

  const previewWorldStyle = $derived.by(() => {
    const size = previewSize;
    if (!visibleSvg || !size) return "";
    const pageW = roll ? rollWidthMm : size.widthMm;
    const pageH = Math.max(size.lengthMm, 1);
    const left = stageW / 2 - view.centerX * view.zoom;
    const top = stageH / 2 - view.centerY * view.zoom;
    return `left:${left}px;top:${top}px;width:${pageW * view.zoom}px;height:${pageH * view.zoom}px;`;
  });

  const paperBorderView = $derived.by(() => {
    const size = previewSize;
    if (!visibleSvg || !size || stageW < 2 || stageH < 2) return null;
    const widthMm = roll ? rollWidthMm : size.widthMm;
    const heightMm = Math.max(size.lengthMm, 1);
    const x = stageW / 2 - view.centerX * view.zoom;
    const y = stageH / 2 - view.centerY * view.zoom;
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + widthMm * view.zoom);
    const y1 = Math.round(y + heightMm * view.zoom);
    return { x: x0 - 1, y: y0 - 1, width: x1 - x0 + 2, height: y1 - y0 + 2 };
  });

  const placementViews = $derived.by(() =>
    (currentEval?.placements ?? []).map((placement) => ({
      ...placement,
      ghosted: ghost?.placementId === placement.id,
      sx: worldToScreenX(placement.lowMm[0]),
      sy: worldToScreenY(placement.lowMm[1]),
      sw: placement.widthMm * view.zoom,
      sh: placement.heightMm * view.zoom,
      centerSx: worldToScreenX(placement.lowMm[0] + placement.widthMm / 2),
      topSy: worldToScreenY(placement.lowMm[1]),
    })),
  );

  const ghostView = $derived.by(() => {
    if (!ghost) return null;
    const placement = currentEval?.placements.find((item) => item.id === ghost!.placementId);
    const label = placement ? labelForPiece(placement.pieceId) : "Piece";
    if (ghost.mode === "move") {
      const widthMm = placement?.widthMm ?? ghost.baseWidthMm;
      const heightMm = placement?.heightMm ?? ghost.baseHeightMm;
      return {
        mode: "move" as const,
        label,
        sx: worldToScreenX(ghost.x),
        sy: worldToScreenY(ghost.y),
        sw: widthMm * view.zoom,
        sh: heightMm * view.zoom,
        centerSx: worldToScreenX(ghost.x + widthMm / 2),
        centerSy: worldToScreenY(ghost.y + heightMm / 2),
        angle: 0,
        rotationLabel: "",
      };
    }
    const delta = ghost.rotation - ghost.startRotation;
    const shape = buildRotationGhostShape(
      {
        lowX: ghost.x,
        lowY: ghost.y,
        widthMm: ghost.baseWidthMm,
        heightMm: ghost.baseHeightMm,
        cutPathsMm: placement?.cutPathsMm,
        boundsPointsMm: placement?.boundsPointsMm,
      },
      delta,
      worldToScreenX,
      worldToScreenY,
    );
    return {
      mode: "rotate" as const,
      label,
      sx: 0,
      sy: 0,
      sw: ghost.baseWidthMm * view.zoom,
      sh: ghost.baseHeightMm * view.zoom,
      centerSx: worldToScreenX(ghost.centerX),
      centerSy: worldToScreenY(ghost.centerY),
      angle: delta,
      rotationLabel: `${roundClean(ghost.rotation, 1)}°`,
      shape,
    };
  });

  const rollRect = $derived.by(() => {
    if (!roll) return null;
    // Always draw the roll at its configured width, independent of where pieces sit.
    const widthMm = roll.width * baseFactor;
    const lengthMm = Math.max(currentEval?.lengthMm ?? 0, 1);
    return {
      sx: worldToScreenX(0),
      sy: worldToScreenY(0),
      sw: widthMm * view.zoom,
      sh: lengthMm * view.zoom,
    };
  });

  $effect(() => {
    const id = app.ui.selectedRollId;
    if (id !== viewedRollId) {
      viewedRollId = id;
      needsFit = true;
      fitOnNextEval = false;
      panning = null;
      drag = null;
      if (nudgeTimer) {
        clearTimeout(nudgeTimer);
        nudgeTimer = null;
      }
      ghost = null;
      guides = { x: null, y: null };
    }
  });

  $effect(() => {
    const active = roll;
    const data = currentEval;
    if (!active || !data || stageW < 2 || stageH < 2) return;
    if (!needsFit && !fitOnNextEval) return;
    fitRoll(rollWidthMm || data.widthMm, Math.max(data.lengthMm, 1));
    needsFit = false;
    fitOnNextEval = false;
  });

  $effect(() => {
    const revision = evaluatedRevision;
    if (ghost && ghost.committedRevision !== null && revision >= ghost.committedRevision) {
      ghost = null;
    }
  });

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

  const rollOverlapIssues = $derived<FormattedIssue[]>(
    overlaps.map((item) => formatWarning(item, { project: app.project, sheet: null })),
  );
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
    const immediate = immediateEvalNext;
    immediateEvalNext = false;
    const requestRevision = app.revision;
    const seq = ++evalSeq;
    const snapshot = app.snapshot();
    const rollList = snapshot.rolls;
    if (rollList.length === 0) {
      rollEvals = {};
      evalFailure = null;
      evaluatedRevision = requestRevision;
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
        const nextSize: Record<string, { widthMm: number; lengthMm: number }> = { ...lastValidSize };
        for (const result of results) {
          next[result.rollId] = result;
          if (result.svg) {
            nextSvg[result.rollId] = result.svg;
            nextSize[result.rollId] = { widthMm: result.widthMm, lengthMm: result.lengthMm };
          }
        }
        rollEvals = next;
        lastValidSvg = nextSvg;
        lastValidSize = nextSize;
        evaluatedRevision = requestRevision;
      } catch (error) {
        if (seq !== evalSeq) return;
        evalFailure = errorText(error);
      }
    }, immediate ? 0 : 110);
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
    const sizes = { ...lastValidSize };
    delete sizes[id];
    lastValidSize = sizes;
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
    fitOnNextEval = true;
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
    fitOnNextEval = true;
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

  function rotateSelectedPlacement(delta: number): void {
    const placement = selectedPlacement;
    if (!placement) return;
    const next = (((placement.rotation + delta) % 360) + 360) % 360;
    setPlacementRotation(placement.id, roundClean(next, 6));
  }

  function cycleSelectedPlacement(delta: number): void {
    const list = roll?.placements ?? [];
    if (list.length === 0) return;
    const current = list.findIndex((item) => item.id === app.ui.selectedPlacementId);
    const next =
      current < 0
        ? delta > 0
          ? 0
          : list.length - 1
        : (current + delta + list.length) % list.length;
    app.selectPlacement(list[next].id);
  }

  function fitRollView(): void {
    if (currentEval) fitRoll(rollWidthMm || currentEval.widthMm, Math.max(currentEval.lengthMm, 1));
  }

  function removePlacement(id: string | undefined = app.ui.selectedPlacementId ?? undefined): void {
    if (!id || !roll) return;
    const index = roll.placements.findIndex((item) => item.id === id);
    app.edit((draft) => {
      const target = draft.rolls.find((item) => item.id === roll.id);
      if (target) target.placements = target.placements.filter((item) => item.id !== id);
    });
    if (ghost?.placementId === id) ghost = null;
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
      if (nudgeTimer) {
        clearTimeout(nudgeTimer);
        nudgeTimer = null;
      }
      ghost = null;
      fitOnNextEval = true;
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

  function measureStage(node: HTMLElement) {
    const update = () => {
      stageW = Math.max(1, node.clientWidth);
      stageH = Math.max(1, node.clientHeight);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return {
      destroy() {
        observer.disconnect();
      },
    };
  }

  function worldToScreenX(xMm: number): number {
    return stageW / 2 + (xMm - view.centerX) * view.zoom;
  }

  function worldToScreenY(yMm: number): number {
    return stageH / 2 + (yMm - view.centerY) * view.zoom;
  }

  function clientToLocal(clientX: number, clientY: number): { x: number; y: number } {
    const rect = stageEl?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  }

  function localToWorldMm(localX: number, localY: number): { x: number; y: number } {
    return {
      x: view.centerX + (localX - stageW / 2) / view.zoom,
      y: view.centerY + (localY - stageH / 2) / view.zoom,
    };
  }

  function currentVisibleWorld(): { minX: number; maxX: number; minY: number; maxY: number } {
    const halfW = stageW / 2 / view.zoom;
    const halfH = stageH / 2 / view.zoom;
    return {
      minX: view.centerX - halfW,
      maxX: view.centerX + halfW,
      minY: view.centerY - halfH,
      maxY: view.centerY + halfH,
    };
  }

  function fitRoll(widthMm: number, lengthMm: number): void {
    if (stageW < 2 || stageH < 2) return;
    const padding = 64;
    const availableW = Math.max(80, stageW - 2 * padding);
    const availableH = Math.max(80, stageH - 2 * padding);
    const zoom = Math.min(
      availableW / Math.max(widthMm, 1),
      availableH / Math.max(lengthMm, 1),
      ROLL_FIT_MAX_ZOOM,
    );
    view = {
      centerX: widthMm / 2,
      centerY: lengthMm / 2,
      zoom: clampValue(zoom, ROLL_MIN_ZOOM, ROLL_MAX_ZOOM),
    };
  }

  function zoomBy(factor: number): void {
    const next = clampValue(view.zoom * factor, ROLL_MIN_ZOOM, ROLL_MAX_ZOOM);
    view = { ...view, zoom: next };
  }

  function handleWheel(event: WheelEvent): void {
    if (drag || panning) return;
    event.preventDefault();
    if (!stageEl) return;
    const local = clientToLocal(event.clientX, event.clientY);
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    const factor = Math.exp(-delta * 0.0015);
    const nextZoom = clampValue(view.zoom * factor, ROLL_MIN_ZOOM, ROLL_MAX_ZOOM);
    if (Math.abs(nextZoom - view.zoom) < 1e-12) return;
    const world = localToWorldMm(local.x, local.y);
    view = {
      zoom: nextZoom,
      centerX: world.x - (local.x - stageW / 2) / nextZoom,
      centerY: world.y - (local.y - stageH / 2) / nextZoom,
    };
  }

  function startPan(event: PointerEvent): void {
    event.preventDefault();
    panning = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startCenterX: view.centerX,
      startCenterY: view.centerY,
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function handleBackgroundPointerDown(event: PointerEvent): void {
    if (event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))) {
      startPan(event);
    }
  }

  function commitGhostPlacement(
    current: {
      placementId: string;
      x: number;
      y: number;
      rotation: number;
    },
    coalesceKey: string | null,
  ): void {
    const rollId = app.ui.selectedRollId;
    if (!rollId) return;
    const xBase = roundClean(current.x / baseFactor, 6);
    const yBase = roundClean(current.y / baseFactor, 6);
    const rotation = roundClean(current.rotation, 4);
    immediateEvalNext = true;
    app.edit(
      (draft) => {
        const target = draft.rolls.find((item) => item.id === rollId);
        const placement = target?.placements.find((item) => item.id === current.placementId);
        if (placement) {
          placement.x = xBase;
          placement.y = yBase;
          placement.rotation = rotation;
        }
      },
      coalesceKey ? { coalesce: coalesceKey } : {},
    );
    if (ghost) {
      ghost = {
        ...ghost,
        x: roundClean(xBase * baseFactor, 4),
        y: roundClean(yBase * baseFactor, 4),
        rotation,
        committedRevision: app.revision,
      };
    }
  }

  function flushPendingGhost(): void {
    if (nudgeTimer) {
      clearTimeout(nudgeTimer);
      nudgeTimer = null;
    }
    if (!drag && ghost && ghost.committedRevision === null) {
      commitGhostPlacement(ghost, ghost.mode === "move" ? `roll-nudge:${ghost.placementId}` : null);
    }
  }

  function isDoublePointerClick(id: string, event: PointerEvent): boolean {
    const now = performance.now();
    const previous = lastPointerClick;
    const isDouble =
      previous !== null &&
      previous.id === id &&
      now - previous.time <= 450 &&
      Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 9;
    lastPointerClick = isDouble ? null : { id, time: now, x: event.clientX, y: event.clientY };
    return isDouble;
  }

  function startMove(event: PointerEvent, placementId: string, info: RollPlacementEval): void {
    if (event.ctrlKey || event.metaKey) return;
    event.stopPropagation();
    if (event.button !== 0) return;
    flushPendingGhost();
    app.selectPlacement(placementId);
    if (isDoublePointerClick(placementId, event)) {
      placementDialogId = placementId;
      event.preventDefault();
      return;
    }
    const active = app.activeRoll;
    const placement = active?.placements.find((item) => item.id === placementId);
    if (!active || !placement) return;
    event.preventDefault();
    const local = clientToLocal(event.clientX, event.clientY);
    const world = localToWorldMm(local.x, local.y);
    const visible = currentVisibleWorld();
    const centerX = info.lowMm[0] + info.widthMm / 2;
    const centerY = info.lowMm[1] + info.heightMm / 2;
    drag = {
      placementId,
      pointerId: event.pointerId,
      mode: "move",
      startWorldX: world.x,
      startWorldY: world.y,
      startLogicalX: info.lowMm[0],
      startLogicalY: info.lowMm[1],
      startRotation: placement.rotation,
      widthBase: info.widthMm / baseFactor,
      heightBase: info.heightMm / baseFactor,
      widthMm: info.widthMm,
      heightMm: info.heightMm,
      centerX,
      centerY,
      visibleMinX: visible.minX,
      visibleMaxX: visible.maxX,
      visibleMinY: visible.minY,
      visibleMaxY: visible.maxY,
      rollWidthMm: active.width * baseFactor,
      centerScreenX: worldToScreenX(centerX),
      centerScreenY: worldToScreenY(centerY),
    };
    ghost = {
      placementId,
      mode: "move",
      x: info.lowMm[0],
      y: info.lowMm[1],
      rotation: placement.rotation,
      startRotation: placement.rotation,
      baseWidthMm: info.widthMm,
      baseHeightMm: info.heightMm,
      centerX,
      centerY,
      committedRevision: null,
    };
    guides = { x: null, y: null };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function startRotate(event: PointerEvent, placementId: string, info: RollPlacementEval): void {
    event.stopPropagation();
    if (event.button !== 0) return;
    flushPendingGhost();
    app.selectPlacement(placementId);
    const active = app.activeRoll;
    const placement = active?.placements.find((item) => item.id === placementId);
    if (!active || !placement) return;
    event.preventDefault();
    const visible = currentVisibleWorld();
    const centerX = info.lowMm[0] + info.widthMm / 2;
    const centerY = info.lowMm[1] + info.heightMm / 2;
    drag = {
      placementId,
      pointerId: event.pointerId,
      mode: "rotate",
      startWorldX: 0,
      startWorldY: 0,
      startLogicalX: info.lowMm[0],
      startLogicalY: info.lowMm[1],
      startRotation: placement.rotation,
      widthBase: info.widthMm / baseFactor,
      heightBase: info.heightMm / baseFactor,
      widthMm: info.widthMm,
      heightMm: info.heightMm,
      centerX,
      centerY,
      visibleMinX: visible.minX,
      visibleMaxX: visible.maxX,
      visibleMinY: visible.minY,
      visibleMaxY: visible.maxY,
      rollWidthMm: active.width * baseFactor,
      centerScreenX: worldToScreenX(centerX),
      centerScreenY: worldToScreenY(centerY),
    };
    ghost = {
      placementId,
      mode: "rotate",
      x: info.lowMm[0],
      y: info.lowMm[1],
      rotation: placement.rotation,
      startRotation: placement.rotation,
      baseWidthMm: info.widthMm,
      baseHeightMm: info.heightMm,
      centerX,
      centerY,
      committedRevision: null,
    };
    guides = { x: null, y: null };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (panning && panning.pointerId === event.pointerId) {
      view = {
        ...view,
        centerX: panning.startCenterX - (event.clientX - panning.startClientX) / view.zoom,
        centerY: panning.startCenterY - (event.clientY - panning.startClientY) / view.zoom,
      };
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    lastPointerClick = null;
    const local = clientToLocal(event.clientX, event.clientY);
    if (drag.mode === "rotate") {
      let angle = (Math.atan2(local.y - drag.centerScreenY, local.x - drag.centerScreenX) * 180) / Math.PI + 90;
      if (!event.shiftKey) angle = Math.round(angle / 15) * 15;
      angle = ((angle % 360) + 360) % 360;
      const rotation = roundClean(angle, 4);
      if (ghost && ghost.rotation !== rotation) {
        ghost = { ...ghost, rotation, committedRevision: null };
      }
      return;
    }
    const world = localToWorldMm(local.x, local.y);
    let x = drag.startLogicalX / baseFactor + (world.x - drag.startWorldX) / baseFactor;
    let y = drag.startLogicalY / baseFactor + (world.y - drag.startWorldY) / baseFactor;
    if (snapToGrid && gridStep > 0) {
      x = Math.round(x / gridStep) * gridStep;
      y = Math.round(y / gridStep) * gridStep;
    }
    // Snap edges and centres to other pieces, like the Sheet editor.
    const threshold = Math.max(2.5 / baseFactor, 8 / Math.max(view.zoom * baseFactor, 1e-6));
    const others = (currentEval?.placements ?? [])
      .filter((item) => item.id !== drag!.placementId)
      .map((item) => ({
        x0: item.lowMm[0] / baseFactor,
        x1: item.highMm[0] / baseFactor,
        y0: item.lowMm[1] / baseFactor,
        y1: item.highMm[1] / baseFactor,
      }));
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
    guides = {
      x: guideX === null ? null : guideX * baseFactor,
      y: guideY === null ? null : guideY * baseFactor,
    };
    // Clamp to the roll itself (not the visible viewport) so pieces can reach
    // both roll edges even while zoomed/panned.
    const maxLowX = Math.max(0, drag.rollWidthMm - drag.widthMm);
    const lowX = roundClean(clampValue(x * baseFactor, 0, maxLowX), 4);
    const lowY = roundClean(Math.max(0, y * baseFactor), 4);
    if (!ghost || ghost.x !== lowX || ghost.y !== lowY) {
      ghost = {
        placementId: drag.placementId,
        mode: "move",
        x: lowX,
        y: lowY,
        rotation: drag.startRotation,
        startRotation: drag.startRotation,
        baseWidthMm: drag.widthMm,
        baseHeightMm: drag.heightMm,
        centerX: lowX + drag.widthMm / 2,
        centerY: lowY + drag.heightMm / 2,
        committedRevision: null,
      };
    }
  }

  function releasePointerCapture(event: { pointerId: number }): void {
    try {
      overlaySvg?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore already released capture.
    }
  }

  function handlePointerUp(event: PointerEvent): void {
    if (panning && panning.pointerId === event.pointerId) {
      releasePointerCapture(event);
      panning = null;
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    releasePointerCapture(event);
    const finished = drag;
    drag = null;
    guides = { x: null, y: null };
    if (ghost && ghost.placementId === finished.placementId) {
      const changed =
        ghost.mode === "move"
          ? Math.abs(ghost.x - finished.startLogicalX) > 1e-6 ||
            Math.abs(ghost.y - finished.startLogicalY) > 1e-6
          : Math.abs(ghost.rotation - finished.startRotation) > 1e-6;
      if (changed) commitGhostPlacement(ghost, null);
      else ghost = null;
    }
  }

  function scheduleNudgeCommit(): void {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => {
      nudgeTimer = null;
      if (!ghost || ghost.committedRevision !== null) return;
      if (ghost.mode === "move") {
        const placement = currentEval?.placements.find((item) => item.id === ghost!.placementId);
        if (
          placement &&
          Math.abs(ghost.x - placement.lowMm[0]) < 1e-6 &&
          Math.abs(ghost.y - placement.lowMm[1]) < 1e-6
        ) {
          ghost = null;
          return;
        }
      }
      commitGhostPlacement(ghost, ghost.mode === "move" ? `roll-nudge:${ghost.placementId}` : null);
    }, 180);
  }

  function moveSelectedPlacementBy(dxBase: number, dyBase: number): void {
    const active = roll;
    const placement = selectedPlacement;
    const info = evaluationForSelected;
    if (!active || !placement || !info) return;
    const base =
      ghost && ghost.placementId === placement.id && ghost.mode === "move"
        ? ghost
        : { x: info.lowMm[0], y: info.lowMm[1] };
    const maxLowX = Math.max(0, active.width * baseFactor - info.widthMm);
    const lowX = roundClean(clampValue(base.x + dxBase * baseFactor, 0, maxLowX), 4);
    const lowY = roundClean(Math.max(0, base.y + dyBase * baseFactor), 4);
    if (Math.abs(lowX - base.x) < 1e-9 && Math.abs(lowY - base.y) < 1e-9) return;
    ghost = {
      placementId: placement.id,
      mode: "move",
      x: lowX,
      y: lowY,
      rotation: placement.rotation,
      startRotation: placement.rotation,
      baseWidthMm: info.widthMm,
      baseHeightMm: info.heightMm,
      centerX: lowX + info.widthMm / 2,
      centerY: lowY + info.heightMm / 2,
      committedRevision: null,
    };
    scheduleNudgeCommit();
  }

  function focusRollIssue(path: string): void {
    if (!roll) return;
    const tokens = tokenizePath(path);
    if (tokens[0] === "placements") {
      const placement =
        typeof tokens[1] === "number"
          ? roll.placements[tokens[1]]
          : roll.placements.find((item) => item.id === tokens[1]);
      if (placement) {
        app.selectPlacement(placement.id);
        revealIssueElement(document.getElementById(`roll-placement-${placement.id}`));
        return;
      }
    }
    revealIssueElement(document.querySelector<HTMLElement>('select[aria-label="Add piece to roll"]'));
  }

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    if (hasOpenModal()) return;
    if (event.key === "Escape") {
      let handled = false;
      if (nudgeTimer) {
        clearTimeout(nudgeTimer);
        nudgeTimer = null;
        handled = true;
      }
      if (drag) {
        releasePointerCapture({ pointerId: drag.pointerId });
        drag = null;
        guides = { x: null, y: null };
        lastPointerClick = null;
        handled = true;
      }
      if (ghost && ghost.committedRevision === null) {
        ghost = null;
        handled = true;
      }
      if (handled) event.preventDefault();
      return;
    }
    if (isEditableTarget(event.target)) return;
    const key = event.key;
    const lower = key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    const plain = !mod && !event.altKey;

    if (key === "+" || key === "=") {
      event.preventDefault();
      zoomBy(1.25);
      return;
    }
    if (key === "-") {
      event.preventDefault();
      zoomBy(1 / 1.25);
      return;
    }
    if (plain && !event.shiftKey && lower === "f") {
      event.preventDefault();
      fitRollView();
      return;
    }
    if (plain && !event.shiftKey && lower === "g") {
      event.preventDefault();
      showGrid = !showGrid;
      return;
    }
    if (plain && !event.shiftKey && lower === "s") {
      event.preventDefault();
      snapToGrid = !snapToGrid;
      return;
    }
    if (plain && !event.shiftKey && key === "[") {
      event.preventDefault();
      cycleSelectedPlacement(-1);
      return;
    }
    if (plain && !event.shiftKey && key === "]") {
      event.preventDefault();
      cycleSelectedPlacement(1);
      return;
    }
    if (plain && !event.shiftKey && lower === "a") {
      event.preventDefault();
      void autoLayout();
      return;
    }
    if (plain && event.shiftKey && lower === "n") {
      event.preventDefault();
      addRoll();
      return;
    }
    if (plain && lower === "r") {
      event.preventDefault();
      rotateSelectedPlacement(event.shiftKey ? -90 : 90);
      return;
    }

    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const direction = directions[key];
    if (!direction) return;
    if (!selectedPlacement) return;
    event.preventDefault();
    const baseStep = Number.isFinite(gridStep) && gridStep > 0 ? gridStep : 1;
    const step = baseStep * (event.ctrlKey || event.metaKey ? 0.1 : 1);
    moveSelectedPlacementBy(direction[0] * step, direction[1] * step);
  }

  function stepNumberField(event: KeyboardEvent, apply: (value: number) => void): void {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const input = event.currentTarget as HTMLInputElement | null;
    const current = Number(input?.value ?? "");
    if (!Number.isFinite(current)) return;
    event.preventDefault();
    const baseStep = Number.isFinite(gridStep) && gridStep > 0 ? gridStep : 1;
    const delta =
      baseStep * (event.ctrlKey || event.metaKey ? 0.1 : 1) * (event.key === "ArrowUp" ? 1 : -1);
    apply(roundClean(current + delta, 6));
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<div class="workspace">
  <!-- left: rolls + settings -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Fabric rolls</h2>
      <button class="btn small" onclick={addRoll} title="Add a new roll (Shift+N)">+ Roll</button>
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
          <label class="check small" data-hint={HINTS["allow 90° rotation"]}>
            <input type="checkbox" checked={roll.allowRotation} onchange={(event) => patchRoll({ allowRotation: event.currentTarget.checked }, "allowRotation", true)} /> allow 90° rotation
          </label>
          <label class="check small" data-hint={HINTS["grainline lock"]}>
            <input type="checkbox" checked={roll.lockGrainline} onchange={(event) => patchRoll({ lockGrainline: event.currentTarget.checked }, "lockGrainline", true)} /> grainline lock
          </label>
        </div>

        <details class="section mt">
          <summary data-hint={HINTS.rollInclude}><span class="summary-title">Pieces to use in auto layout</span></summary>
          <div class="section-body">
            <div class="row wrap mb">
              <button class="btn small" onclick={includeAll} disabled={roll.includePieceIds === null} data-hint={HINTS.rollUseAll}>Use all pieces</button>
              <span class="muted tiny">{roll.includePieceIds === null ? "all definitions are included" : `${roll.includePieceIds.length} selected`}</span>
            </div>
            {#if app.project.pieces.length === 0}
              <div class="muted small">No pieces exist yet.</div>
            {/if}
            {#each app.project.pieces as piece (piece.id)}
              <label class="check small" style="display:flex; margin-bottom:4px" data-hint={HINTS.rollIncludePiece}>
                <input type="checkbox" checked={includeChecked(piece.id)} onchange={(event) => toggleInclude(piece.id, event.currentTarget.checked)} />
                {piece.label || piece.name} <span class="muted">({piece.name} · qty {piece.metadata.quantity})</span>
              </label>
            {/each}
            <div class="muted tiny mt">Automatic layout respects the structured quantity field and expands each piece into that many copies.</div>
          </div>
        </details>

        <div class="row wrap mt">
          <button class="btn primary" onclick={autoLayout} disabled={autoBusy} data-hint={HINTS.autoLayout}>
            {#if autoBusy}Laying out…{:else}Auto layout{/if}
          </button>
          {#if roll.placements.length > 0}
            <span class="muted tiny">Auto layout replaces current placements; Undo restores them.</span>
          {/if}
        </div>
        <div class="row wrap mt">
          <select
            aria-label="Add piece to roll"
            data-hint={HINTS.rollAddPiece}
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
      <span class="small muted">Drag pieces to move them. X is clamped to the roll width and Y starts at 0; edit rotation and Y numerically on the right.</span>
      <span class="spacer"></span>
      <div class="row" role="group" aria-label="Canvas zoom">
        <button class="btn small" onclick={() => zoomBy(1 / 1.25)} data-hint={HINTS["Zoom out"]} aria-label="Zoom out">−</button>
        <button class="btn small" onclick={() => zoomBy(1.25)} data-hint={HINTS["Zoom in"]} aria-label="Zoom in">+</button>
        <button class="btn small" onclick={fitRollView} data-hint={HINTS["Fit roll"]} aria-label="Fit roll">Fit</button>
      </div>
      <label class="check small" data-hint={HINTS.grid}>
        <input type="checkbox" bind:checked={showGrid} /> grid
      </label>
      <label class="check small" data-hint={HINTS.snap}>
        <input type="checkbox" bind:checked={snapToGrid} /> snap
      </label>
      <input class="mono" type="number" min="0.0001" step="0.5" style="width:68px" bind:value={gridStep} aria-label="Grid step" />
      <span class="muted small">{baseUnit}</span>
    </div>
    <div class="canvas-panel plain">
      <div class="svg-stage" bind:this={stageEl} use:measureStage onwheel={handleWheel}>
        {#if showGrid && gridLines.x.length + gridLines.y.length > 0}
          <svg class="grid-layer" width={stageW} height={stageH} viewBox={`0 0 ${stageW} ${stageH}`} aria-hidden="true">
            {#each gridLines.x as line (line.pos)}
              <line class={`grid-line ${line.kind}`} x1={line.pos} y1="0" x2={line.pos} y2={stageH} />
            {/each}
            {#each gridLines.y as line (line.pos)}
              <line class={`grid-line ${line.kind}`} x1="0" y1={line.pos} x2={stageW} y2={line.pos} />
            {/each}
          </svg>
        {/if}
        {#if visibleSvg && previewSize}
          <div class="svg-preview-layer world paper" class:stale={stalePreview || ghost !== null} style={previewWorldStyle}>{@html visibleSvg}</div>
        {/if}
        <svg
          bind:this={overlaySvg}
          class="overlay"
          class:panning={panning !== null}
          class:dragging-piece={drag !== null}
          width={stageW}
          height={stageH}
          viewBox={`0 0 ${stageW} ${stageH}`}
          onpointermove={handlePointerMove}
          onpointerup={handlePointerUp}
          onpointercancel={handlePointerUp}
        >
          <rect x="0" y="0" width={stageW} height={stageH} fill="transparent" onpointerdown={handleBackgroundPointerDown} />
          {#if paperBorderView}
            <rect
              class="paper-border"
              x={paperBorderView.x}
              y={paperBorderView.y}
              width={paperBorderView.width}
              height={paperBorderView.height}
              fill="none"
              stroke="var(--paper-border)"
              stroke-width="2"
              shape-rendering="crispEdges"
              pointer-events="none"
            />
          {/if}
          {#if rollRect}
            <rect
              class="roll-outline"
              x={rollRect.sx}
              y={rollRect.sy}
              width={rollRect.sw}
              height={rollRect.sh}
              fill="var(--roll-fill)"
              stroke="var(--roll-stroke)"
              stroke-width="1.1"
              stroke-dasharray="5,4"
              pointer-events="none"
            />
          {/if}
          {#if guides.x !== null || guides.y !== null}
            <g pointer-events="none">
              {#if guides.x !== null}
                <line class="guide-line" x1={worldToScreenX(guides.x)} y1="0" x2={worldToScreenX(guides.x)} y2={stageH} stroke="var(--guide)" stroke-width="1" stroke-dasharray="5,4" />
              {/if}
              {#if guides.y !== null}
                <line class="guide-line" x1="0" y1={worldToScreenY(guides.y)} x2={stageW} y2={worldToScreenY(guides.y)} stroke="var(--guide)" stroke-width="1" stroke-dasharray="5,4" />
              {/if}
            </g>
          {/if}
          {#each placementViews as placement (placement.id)}
            {@const selected = placement.id === app.ui.selectedPlacementId && !placement.ghosted}
            {@const grainLocked = roll?.lockGrainline && placement.grainline !== null && Math.abs((((placement.rotation + 180) % 180) + 180) % 180) > 1e-6}
            <g opacity={placement.ghosted ? 0.32 : 1}>
              <rect
                x={placement.sx}
                y={placement.sy}
                width={placement.sw}
                height={placement.sh}
                fill={selected ? "var(--placement-fill)" : grainLocked ? "var(--grain-fill)" : "transparent"}
                stroke={selected ? "var(--placement-accent)" : grainLocked ? "var(--grain-stroke)" : "var(--muted-stroke)"}
                stroke-width={selected ? 1.8 : 1.1}
                stroke-dasharray={selected ? undefined : "5,4"}
                style="cursor:move"
                onpointerdown={(event) => startMove(event, placement.id, placement)}
                ondblclick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  app.selectPlacement(placement.id);
                  placementDialogId = placement.id;
                }}
              />
              {#if selected}
                <text
                  x={placement.sx}
                  y={placement.sy - 8}
                  font-size="12.5"
                  font-weight="650"
                  fill="var(--placement-text)"
                  pointer-events="none"
                >{labelForPiece(placement.pieceId)}</text>
                <line
                  x1={placement.centerSx}
                  y1={placement.topSy}
                  x2={placement.centerSx}
                  y2={placement.topSy - 16}
                  stroke="var(--placement-accent)"
                  stroke-width="1.8"
                  pointer-events="none"
                />
                <g class="rotation-handle">
                  <title>Drag to rotate</title>
                  <circle
                    class="rotation-handle-visible"
                    cx={placement.centerSx}
                    cy={placement.topSy - 23}
                    r="9"
                    fill="var(--handle-fill)"
                    stroke="var(--placement-accent)"
                    stroke-width="2"
                    pointer-events="none"
                  />
                  <circle
                    class="rotation-handle-hit"
                    cx={placement.centerSx}
                    cy={placement.topSy - 23}
                    r="18"
                    fill="transparent"
                    pointer-events="all"
                    onpointerdown={(event) => startRotate(event, placement.id, placement)}
                  />
                </g>
              {/if}
            </g>
          {/each}
          {#if ghostView}
            {#if ghostView.mode === "move"}
              <g pointer-events="none">
                <rect
                  x={ghostView.sx}
                  y={ghostView.sy}
                  width={ghostView.sw}
                  height={ghostView.sh}
                  fill="var(--ghost-fill)"
                  stroke="var(--ghost-stroke)"
                  stroke-width="2"
                  stroke-dasharray="6,4"
                />
                <text x={ghostView.sx} y={ghostView.sy - 8} font-size="12.5" font-weight="700" fill="var(--ghost-text)">{ghostView.label}</text>
              </g>
            {:else}
              <g pointer-events="none">
                <path
                  class="rotation-ghost-shape"
                  d={ghostView.shape.d}
                  fill="var(--ghost-fill)"
                  fill-rule="evenodd"
                  stroke="var(--ghost-stroke)"
                  stroke-width="1.8"
                  stroke-linejoin="round"
                />
                <text
                  x={ghostView.shape.x + ghostView.shape.width / 2}
                  y={ghostView.shape.y - 8}
                  text-anchor="middle"
                  font-size="12.5"
                  font-weight="700"
                  fill="var(--ghost-text)"
                >{ghostView.label} · {ghostView.rotationLabel}</text>
              </g>
            {/if}
          {/if}
        </svg>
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
          <div class="stage-empty">This roll can’t be previewed yet — see the errors in the right panel.</div>
        {/if}
        {#if roll && currentEval}
          <div class="stage-help">
            roll {formatLength(rollWidthMm, displayUnit, 1)} wide × {formatLength(currentEval.lengthMm, displayUnit, 1)} used · Ctrl/Cmd + drag empty canvas (or middle mouse) to pan · wheel to zoom · double-click placement for actions · {#if showGrid}grid {gridStep} {baseUnit} · {/if}arrows move selected piece ({baseUnit})
          </div>
        {/if}
        {#if stalePreview}
          <div class="stage-note" style="left:auto; right:10px; bottom:30px">Preview is out of date — fix the roll errors below</div>
        {/if}
      </div>
    </div>
    {#if rollFailureIssue}
      <div class="error-box issue-list" style="margin-bottom:0">
        <div class="issue-item">
          <div class="issue-message">{rollFailureIssue.message}</div>
          <div class="issue-hint">{rollFailureIssue.hint}</div>
          <details class="issue-details"><summary>Technical details</summary><div class="mono">{rollFailureIssue.rawMessage}</div></details>
        </div>
      </div>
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
      {#if rollIssues.length > 0}
        <div class="error-box issue-list">
          <div class="issue-title">This roll has problems</div>
          {#each rollIssues as issue, index (index)}
            <div class="issue-item">
              <div class="issue-head">
                {#if issue.location}<span class="issue-location">{issue.location}</span>{/if}
                {#if issue.rawPath}
                  <button class="btn small issue-go" onclick={() => focusRollIssue(issue.rawPath)}>Go to field</button>
                {/if}
              </div>
              <div class="issue-message">{issue.message}</div>
              {#if issue.hint}<div class="issue-hint">{issue.hint}</div>{/if}
              <details class="issue-details">
                <summary>Technical details</summary>
                <div class="mono">{issue.rawPath ? `${issue.rawPath}: ` : ""}{issue.rawMessage}</div>
              </details>
            </div>
          {/each}
        </div>
      {/if}
      {#if rollWarningIssues.length > 0}
        <div class="warning-box issue-list">
          <div class="issue-title">Warnings — check these (not blocking)</div>
          {#each rollWarningIssues as issue, index (index)}
            <div class="issue-item">
              {#if issue.location}<div class="issue-location">{issue.location}</div>{/if}
              <div class="issue-message">{issue.message}</div>
              {#if issue.hint}<div class="issue-hint">{issue.hint}</div>{/if}
              <details class="issue-details"><summary>Technical details</summary><div class="mono">{issue.rawMessage}</div></details>
            </div>
          {/each}
        </div>
      {/if}
      {#if rollOverlapIssues.length > 0}
        <div class="warning-box issue-list">
          <div class="issue-title">Warnings — check these (not blocking)</div>
          {#each rollOverlapIssues as issue, index (index)}
            <div class="issue-item">
              <div class="issue-message">{issue.message}</div>
              {#if issue.hint}<div class="issue-hint">{issue.hint}</div>{/if}
            </div>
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
            <div id={`roll-placement-${placement.id}`} class="card" class:selected={selected}>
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
                    <input
                      class="mono"
                      type="number"
                      min="0"
                      step="0.1"
                      value={placement.x}
                      oninput={(event) => setPlacementNumber(placement.id, "x", event.currentTarget.value)}
                      onkeydown={(event) => stepNumberField(event, (value) => setPlacementNumber(placement.id, "x", String(value)))}
                    />
                  </div>
                  <div class="field">
                    <label>Y along length ({baseUnit})</label>
                    <input
                      class="mono"
                      type="number"
                      min="0"
                      step="0.1"
                      value={placement.y}
                      oninput={(event) => setPlacementNumber(placement.id, "y", event.currentTarget.value)}
                      onkeydown={(event) => stepNumberField(event, (value) => setPlacementNumber(placement.id, "y", String(value)))}
                    />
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
        <button class="btn primary" onclick={exportRoll} disabled={!canExport} data-hint={HINTS.exportRoll}>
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
{#if dialogPlacement}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget && event.detail <= 1) placementDialogId = null;
    }}
  >
    <div class="modal connection-modal" role="dialog" aria-modal="true" aria-label="Edit roll placement">
      <div class="modal-head">
        <h2>{placementLabel(dialogPlacement)}</h2>
        <button class="btn ghost" onclick={() => (placementDialogId = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <div class="grid2">
          <div class="field">
            <label>X across width ({baseUnit})</label>
            <input class="mono" aria-label="Dialog placement x" type="number" min="0" step="0.1" value={dialogPlacement.x} oninput={(event) => setPlacementNumber(dialogPlacement.id, "x", event.currentTarget.value)} />
          </div>
          <div class="field">
            <label>Y along length ({baseUnit})</label>
            <input class="mono" aria-label="Dialog placement y" type="number" min="0" step="0.1" value={dialogPlacement.y} oninput={(event) => setPlacementNumber(dialogPlacement.id, "y", event.currentTarget.value)} />
          </div>
        </div>
        <div class="grid2 mt">
          <div class="field">
            <label>Rotation (deg clockwise)</label>
            <input class="mono" aria-label="Dialog placement rotation" type="number" step="1" value={dialogPlacement.rotation} oninput={(event) => setPlacementNumber(dialogPlacement.id, "rotation", event.currentTarget.value)} />
          </div>
          <div class="field">
            <span class="field-label">Mirror</span>
            <label class="check" style="padding-top:5px">
              <input type="checkbox" checked={dialogPlacement.mirror} onchange={(event) => patchPlacement(dialogPlacement.id, { mirror: event.currentTarget.checked }, "mirror")} /> horizontal
            </label>
          </div>
        </div>
        {#if dialogPlacementInfo}
          <div class="muted tiny mt">Placed size: {formatLength(dialogPlacementInfo.widthMm, displayUnit, 1)} × {formatLength(dialogPlacementInfo.heightMm, displayUnit, 1)}</div>
        {/if}
        <div class="row wrap mt">
          {#each [0, 90, 180, 270] as angle (angle)}
            <button class="btn small" onclick={() => setPlacementRotation(dialogPlacement.id, angle)}>{angle}°</button>
          {/each}
        </div>
        <div class="row wrap mt">
          <button class="btn small" disabled={!dialogPlacementPiece} onclick={() => { const pieceId = dialogPlacement.pieceId; placementDialogId = null; app.selectPiece(pieceId); app.ui.activeTab = "piece"; }}>Open piece</button>
          <button class="btn small danger" onclick={() => { const id = dialogPlacement.id; placementDialogId = null; removePlacement(id); }}>Remove</button>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (placementDialogId = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}
