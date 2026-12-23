<script lang="ts">
  import { app } from "../state/app.svelte";
  import { errorText } from "../engine/client";
  import { hasOpenModal, isEditableTarget } from "../shortcuts";
  import { HINTS } from "../hints";
  import * as mut from "../project/mutations";
  import { buildScreenGrid, clampValue } from "../canvas/grid";
  import { buildRotationGhostShape } from "../canvas/shape";
  import { cleanNumber, formatArea, formatLength, formatPercent, roundClean, unitFactor } from "../units";
  import {
    formatIssue,
    formatWarning,
    revealIssueElement,
    tokenizePath,
    type FormattedIssue,
  } from "../issues";
  import { SHEET_PRESETS, presetDimensions, sheetSizeLabel } from "../sheetSize";
  import type {
    EvalError,
    PrintSettings,
    SheetEval,
    SheetPlacementEval,
    NoteListStyle,
    NoteStyle,
    NoteStyleOverride,
    SheetNotePlacement,
    SheetSettings,
    SheetSize,
    SheetState,
    TiledPageEval,
  } from "../project/types";

  const PAPER_SIZES = SHEET_PRESETS;
  const DEFAULT_SHEET_ZOOM = 2.4; // px per millimetre on an empty sheet
  const SHEET_MIN_ZOOM = 0.02;
  const SHEET_MAX_ZOOM = 60;
  const SHEET_FIT_MAX_ZOOM = 12;
  const MIN_VISIBLE_MM = 12;

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return {
      destroy() {
        node.remove();
      },
    };
  }

  let stageEl: HTMLDivElement | undefined = $state();
  let overlaySvg: SVGSVGElement | undefined = $state();
  let stageW = $state(0);
  let stageH = $state(0);
  let view = $state({ centerX: 0, centerY: 0, zoom: DEFAULT_SHEET_ZOOM });
  let evalData = $state<SheetEval | null>(null);
  let evalFailure = $state<string | null>(null);
  let lastValidSvg = $state<string | null>(null);
  let lastValidInfo = $state<{ widthMm: number; heightMm: number; originMm: [number, number] } | null>(null);
  let evalTimer: ReturnType<typeof setTimeout> | null = null;
  let evalSeq = 0;
  let evaluatedRevision = $state(0);
  let immediateEvalNext = false;
  let exporting = $state<string | null>(null);
  let tiledPages = $state<TiledPageEval[] | null>(null);
  let tiledBusy = $state(false);
  let instanceDialogId = $state<string | null>(null);
  let noteDialogId = $state<string | null>(null);
  let noteGhost = $state<{
    placementId: string;
    x: number;
    y: number;
    rotation: number;
    committedRevision: number | null;
  } | null>(null);
  let noteDrag = $state<{
    placementId: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    rotation: number;
  } | null>(null);

  let snapToGrid = $state(false);
  let showGrid = $state(true);
  let gridStep = $state(1);
  let guides = $state<{ x: number | null; y: number | null }>({ x: null, y: null });
  let needsFit = true;
  let fitOnNextEval = false;
  let viewedSheetId: string | null = null;
  let nudgeTimer: ReturnType<typeof setTimeout> | null = null;

  let ghost = $state<{
    instanceId: string;
    mode: "move" | "rotate";
    /** Logical low position in millimetres (move) or start low position (rotate). */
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
    mode: "move" | "rotate";
    instanceId: string;
    pointerId: number;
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
    centerScreenX: number;
    centerScreenY: number;
  } | null>(null);

  const sheets = $derived(app.project.sheets);
  const sheet = $derived(app.activeSheet);
  const instances = $derived(sheet.instances);
  const notePlacements = $derived(sheet.notePlacements ?? []);
  const selectedInstance = $derived(instances.find((item) => item.id === app.ui.selectedInstanceId) ?? null);
  const selectedNotePlacement = $derived(
    notePlacements.find((item) => item.id === app.ui.selectedNotePlacementId) ?? null,
  );
  const dialogNotePlacement = $derived(notePlacements.find((item) => item.id === noteDialogId) ?? null);
  const dialogNoteDef = $derived(
    dialogNotePlacement
      ? (app.project.notes.find((item) => item.id === dialogNotePlacement.noteId) ?? null)
      : null,
  );
  const dialogNoteStyle = $derived(
    dialogNotePlacement && dialogNoteDef
      ? { ...dialogNoteDef.style, ...dialogNotePlacement.style }
      : null,
  );
  const selectedPlacement = $derived(evalData?.placements.find((item) => item.instanceId === app.ui.selectedInstanceId) ?? null);
  const dialogInstance = $derived(instances.find((item) => item.id === instanceDialogId) ?? null);
  const dialogInstancePiece = $derived(
    dialogInstance ? (app.project.pieces.find((item) => item.id === dialogInstance.pieceId) ?? null) : null,
  );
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
  const sheetIssues = $derived<FormattedIssue[]>(
    sheetErrors.map((item) => formatIssue(item, { project: app.project, sheet })),
  );
  const sheetWarnings = $derived<FormattedIssue[]>(
    (evalData?.warnings ?? []).map((item) => formatWarning(item, { project: app.project, sheet })),
  );
  const overlapIssues = $derived<FormattedIssue[]>(
    overlaps.map((item) => formatWarning(item, { project: app.project, sheet })),
  );
  const failureIssue = $derived<FormattedIssue | null>(
    evalFailure ? formatWarning(evalFailure, { project: app.project, sheet }, "error") : null,
  );

  const visibleSvg = $derived(evalData?.svg ?? lastValidSvg ?? null);
  const previewInfo = $derived(
    evalData?.svg
      ? { widthMm: evalData.widthMm, heightMm: evalData.heightMm, originMm: evalData.contentOriginMm }
      : lastValidInfo,
  );
  const showStale = $derived(!!visibleSvg && (!evalData || evalData.svg === null));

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

  const previewWorldStyle = $derived.by(() => {
    const size = previewInfo;
    if (!visibleSvg || !size) return "";
    const left = stageW / 2 + (-size.originMm[0] - view.centerX) * view.zoom;
    const top = stageH / 2 + (-size.originMm[1] - view.centerY) * view.zoom;
    return `left:${left}px;top:${top}px;width:${size.widthMm * view.zoom}px;height:${size.heightMm * view.zoom}px;`;
  });

  const paperBorderView = $derived.by(() => {
    const info = previewInfo;
    if (!visibleSvg || !info || stageW < 2 || stageH < 2) return null;
    const x = stageW / 2 + (-info.originMm[0] - view.centerX) * view.zoom;
    const y = stageH / 2 + (-info.originMm[1] - view.centerY) * view.zoom;
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + info.widthMm * view.zoom);
    const y1 = Math.round(y + info.heightMm * view.zoom);
    return { x: x0 - 1, y: y0 - 1, width: x1 - x0 + 2, height: y1 - y0 + 2 };
  });

  const placementViews = $derived.by(() => {
    const origin = evalData?.contentOriginMm ?? [0, 0];
    return (evalData?.placements ?? []).map((placement) => {
      const lowX = placement.lowMm[0] - origin[0];
      const lowY = placement.lowMm[1] - origin[1];
      const ghosted = ghost?.instanceId === placement.instanceId;
      return {
        ...placement,
        lowX,
        lowY,
        ghosted,
        sx: worldToScreenX(lowX),
        sy: worldToScreenY(lowY),
        sw: placement.widthMm * view.zoom,
        sh: placement.heightMm * view.zoom,
        centerSx: worldToScreenX(lowX + placement.widthMm / 2),
        topSy: worldToScreenY(lowY),
      };
    });
  });

  const notePlacementViews = $derived.by(() => {
    const origin = evalData?.contentOriginMm ?? [0, 0];
    return (evalData?.notePlacements ?? []).map((placement) => {
      const def = notePlacements.find((item) => item.id === placement.id);
      const noteDef = def ? app.project.notes.find((item) => item.id === def.noteId) : null;
      const ghosted = noteGhost?.placementId === placement.id;
      const anchorXMm = ghosted ? origin[0] + noteGhost!.x * baseFactor : placement.anchorXMm;
      const anchorYMm = ghosted ? origin[1] + noteGhost!.y * baseFactor : placement.anchorYMm;
      const worldX = anchorXMm - origin[0];
      const worldY = anchorYMm - origin[1];
      return {
        id: placement.id,
        noteId: placement.noteId,
        label: noteDef?.title || placement.label || "Note",
        sx: worldToScreenX(worldX),
        sy: worldToScreenY(worldY),
        sw: placement.widthMm * view.zoom,
        sh: placement.heightMm * view.zoom,
        rotation: ghosted ? noteGhost!.rotation : placement.rotation,
        ghosted,
      };
    });
  });

  const noteGhostView = $derived.by(() => {
    const ghost = noteGhost;
    if (!ghost) return null;
    const evalPlacement = evalData?.notePlacements?.find((item) => item.id === ghost.placementId);
    const def = notePlacements.find((item) => item.id === ghost.placementId);
    if (!evalPlacement || !def) return null;
    const noteDef = app.project.notes.find((item) => item.id === def.noteId);
    return {
      sx: worldToScreenX(ghost.x * baseFactor),
      sy: worldToScreenY(ghost.y * baseFactor),
      sw: evalPlacement.widthMm * view.zoom,
      sh: evalPlacement.heightMm * view.zoom,
      rotation: ghost.rotation,
      label: noteDef?.title || evalPlacement.label || "Note",
    };
  });

  const ghostView = $derived.by(() => {
    if (!ghost) return null;
    const placement = evalData?.placements.find((item) => item.instanceId === ghost!.instanceId);
    const label = placement?.label ?? "Piece";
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

  $effect(() => {
    const data = evalData;
    if (!data || data.empty || stageW < 2 || stageH < 2) return;
    if (!needsFit && !fitOnNextEval) return;
    fitSheet(data.widthMm, data.heightMm, data.contentOriginMm[0], data.contentOriginMm[1]);
    needsFit = false;
    fitOnNextEval = false;
  });

  $effect(() => {
    const revision = evaluatedRevision;
    if (ghost && ghost.committedRevision !== null && revision >= ghost.committedRevision) {
      ghost = null;
    }
    if (noteGhost && noteGhost.committedRevision !== null && revision >= noteGhost.committedRevision) {
      noteGhost = null;
    }
  });

  $effect(() => {
    const selected = app.ui.selectedSheetId;
    if (selected === viewedSheetId) return;
    viewedSheetId = selected;
    evalData = null;
    evalFailure = null;
    lastValidSvg = null;
    lastValidInfo = null;
    ghost = null;
    drag = null;
    noteGhost = null;
    noteDrag = null;
    noteDialogId = null;
    instanceDialogId = null;
    panning = null;
    guides = { x: null, y: null };
    needsFit = true;
    fitOnNextEval = false;
  });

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
    const sheetId = app.ui.selectedSheetId ?? app.activeSheet?.id ?? null;
    evalTimer = setTimeout(async () => {
      evalTimer = null;
      try {
        const result = await engine.call<SheetEval>("evaluateSheet", { project: snapshot, sheetId });
        if (seq !== evalSeq) return;
        evalFailure = null;
        evalData = result;
        evaluatedRevision = requestRevision;
        if (result.svg) {
          lastValidSvg = result.svg;
          lastValidInfo = {
            widthMm: result.widthMm,
            heightMm: result.heightMm,
            originMm: result.contentOriginMm,
          };
        } else if (result.empty) {
          needsFit = true;
        }
      } catch (error) {
        if (seq !== evalSeq) return;
        evalFailure = errorText(error);
      }
    }, immediate ? 0 : 100);
  }

  $effect(() => {
    const ready = app.engineReady;
    const tab = app.ui.activeTab;
    const revision = app.revision;
    const sheetId = app.ui.selectedSheetId;
    void revision;
    void sheetId;
    if (ready && tab === "sheet") {
      scheduleEvaluation();
    } else if (tab !== "sheet") {
      if (evalTimer) clearTimeout(evalTimer);
      evalTimer = null;
      evalSeq += 1;
    }
  });

  // ------------------------------------------------------------ mutations --

  function editActiveSheet(
    mutator: (sheet: SheetState) => void,
    options: { coalesce?: string; history?: boolean } = {},
  ): void {
    const sheetId = app.ui.selectedSheetId;
    app.edit((draft) => {
      const target = draft.sheets.find((item) => item.id === sheetId) ?? draft.sheets[0];
      if (target) mutator(target);
    }, options);
  }

  function nextInstanceY(): number {
    const placements = evalData?.placements ?? [];
    if (placements.length === 0 || !evalData) return 0;
    const maxBottom = Math.max(...placements.map((item) => item.highMm[1]));
    if (sheet.size.mode === "fixed") {
      return Math.max(0, maxBottom / baseFactor + gridStep * 2);
    }
    return Math.max(0, (maxBottom - evalData.marginMm) / baseFactor + gridStep * 2);
  }

  function addInstance(): void {
    const piece = app.project.pieces[0];
    if (!piece) {
      app.notify("Create a piece in the Piece editor first.", "error");
      return;
    }
    const instance = mut.createSheetInstance(piece.id, 0, roundClean(nextInstanceY(), 4));
    fitOnNextEval = true;
    editActiveSheet((target) => {
      target.instances.push(instance);
    });
    app.selectInstance(instance.id);
    app.notify(`Added “${piece.label || piece.name}” to the sheet.`, "success");
  }

  function addInstanceOf(pieceId: string): void {
    if (!pieceId) return;
    const instance = mut.createSheetInstance(pieceId, 0, roundClean(nextInstanceY(), 4));
    fitOnNextEval = true;
    editActiveSheet((target) => {
      target.instances.push(instance);
    });
    app.selectInstance(instance.id);
  }

  function duplicateInstance(): void {
    if (!selectedInstance) return;
    const copy = structuredClone($state.snapshot(selectedInstance));
    copy.id = mut.createSheetInstance(copy.pieceId, 0, 0).id;
    copy.x = roundClean(copy.x + gridStep * 2, 4);
    copy.y = roundClean(copy.y + gridStep * 2, 4);
    fitOnNextEval = true;
    editActiveSheet((target) => {
      target.instances.push(copy);
    });
    app.selectInstance(copy.id);
  }

  function removeInstance(id: string | undefined = app.ui.selectedInstanceId ?? undefined): void {
    if (!id) return;
    const list = sheet.instances;
    const index = list.findIndex((item) => item.id === id);
    editActiveSheet((target) => {
      target.instances = target.instances.filter((item) => item.id !== id);
    });
    if (ghost?.instanceId === id) ghost = null;
    const remaining = app.activeSheet.instances;
    app.selectInstance(remaining[Math.min(index, remaining.length - 1)]?.id ?? null);
  }

  function patchInstance(id: string, patch: Record<string, unknown>, key: string): void {
    editActiveSheet(
      (target) => {
        const instance = target.instances.find((item) => item.id === id);
        if (instance) Object.assign(instance, patch);
      },
      { coalesce: `instance:${id}:${key}` },
    );
  }

  function setInstanceNumber(id: string, field: "x" | "y" | "rotation", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    patchInstance(id, { [field]: roundClean(parsed, 6) }, field);
  }

  function setRotationPreset(instanceId: string, rotation: number): void {
    patchInstance(instanceId, { rotation }, "rotation-preset");
  }

  function rotateSelected(delta: number): void {
    if (!selectedInstance) return;
    const next = (((selectedInstance.rotation + delta) % 360) + 360) % 360;
    setRotationPreset(selectedInstance.id, roundClean(next, 6));
  }

  function cycleSelectedInstance(delta: number): void {
    if (instances.length === 0) return;
    const current = instances.findIndex((item) => item.id === app.ui.selectedInstanceId);
    const next =
      current < 0
        ? delta > 0
          ? 0
          : instances.length - 1
        : (current + delta + instances.length) % instances.length;
    app.selectInstance(instances[next].id);
  }

  function fitSheetView(): void {
    if (evalData && !evalData.empty) {
      fitSheet(evalData.widthMm, evalData.heightMm, evalData.contentOriginMm[0], evalData.contentOriginMm[1]);
    }
  }

  function patchSheetTitle(value: string): void {
    editActiveSheet(
      (target) => {
        target.title = value;
      },
      { coalesce: "sheet-title" },
    );
  }

  function patchSheetSettings(patch: Partial<SheetSettings>, key: string, raw = false): void {
    editActiveSheet(
      (target) => {
        Object.assign(target.settings, patch);
      },
      raw ? {} : { coalesce: `sheet-setting:${key}` },
    );
  }

  function patchPrint(patch: Partial<PrintSettings>, key: string, raw = false): void {
    editActiveSheet(
      (target) => {
        Object.assign(target.print, patch);
      },
      raw ? {} : { coalesce: `sheet-print:${key}` },
    );
  }

  function effectiveNoteStyle(placement: SheetNotePlacement): NoteStyle | null {
    const noteDef = app.project.notes.find((item) => item.id === placement.noteId);
    if (!noteDef) return null;
    return { ...noteDef.style, ...placement.style } as NoteStyle;
  }

  function addNotePlacement(noteId: string): void {
    if (!noteId) return;
    const hasPieces = (evalData?.placements.length ?? 0) > 0;
    const hasNotes = (evalData?.notePlacements?.length ?? 0) > 0;
    let y = 0;
    if (evalData && (hasPieces || hasNotes)) {
      const maxBottom = Math.max(
        0,
        ...evalData.placements.map((item) => item.highMm[1]),
        ...(evalData.notePlacements ?? []).map((item) => item.anchorYMm + item.heightMm),
      );
      y =
        sheet.size.mode === "fixed"
          ? Math.max(0, maxBottom / baseFactor + gridStep * 2)
          : Math.max(0, (maxBottom - evalData.marginMm) / baseFactor + gridStep * 2);
    }
    const placement = mut.createSheetNotePlacement(noteId, 0, roundClean(y, 4));
    fitOnNextEval = true;
    editActiveSheet((target) => {
      target.notePlacements.push(placement);
    });
    app.selectNotePlacement(placement.id);
    const noteDef = app.project.notes.find((item) => item.id === noteId);
    app.notify(`Added note “${noteDef?.title || "List"}” to the sheet.`, "success");
  }

  function patchNotePlacement(id: string, patch: Partial<SheetNotePlacement>, key: string): void {
    editActiveSheet(
      (target) => {
        const placement = target.notePlacements.find((item) => item.id === id);
        if (placement) Object.assign(placement, patch);
      },
      { coalesce: `sheet-note:${id}:${key}` },
    );
  }

  function setNoteNumber(id: string, field: "x" | "y" | "rotation", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    patchNotePlacement(id, { [field]: roundClean(parsed, 6) }, field);
  }

  function patchNoteStyleOverride(
    id: string,
    patch: Partial<NoteStyleOverride>,
    key: string,
    raw = false,
  ): void {
    editActiveSheet(
      (target) => {
        const placement = target.notePlacements.find((item) => item.id === id);
        if (placement) placement.style = { ...placement.style, ...patch };
      },
      raw ? {} : { coalesce: `sheet-note-style:${id}:${key}` },
    );
  }

  function setNoteStyleNumber(id: string, field: "fontSize" | "width" | "lineHeight", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    patchNoteStyleOverride(id, { [field]: parsed }, field);
  }

  function resetNoteStyle(id: string): void {
    editActiveSheet(
      (target) => {
        const placement = target.notePlacements.find((item) => item.id === id);
        if (placement) placement.style = {};
      },
      {},
    );
  }

  function removeNotePlacement(id: string): void {
    const list = notePlacements;
    const index = list.findIndex((item) => item.id === id);
    editActiveSheet((target) => {
      target.notePlacements = target.notePlacements.filter((item) => item.id !== id);
    });
    if (noteGhost?.placementId === id) noteGhost = null;
    if (noteDrag?.placementId === id) noteDrag = null;
    const remaining = app.activeSheet.notePlacements;
    app.selectNotePlacement(remaining[Math.min(index, remaining.length - 1)]?.id ?? null);
  }

  function startNoteMove(event: PointerEvent, placementId: string): void {
    if (event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))) {
      startPan(event);
      return;
    }
    event.stopPropagation();
    if (event.button !== 0) return;
    flushPendingGhost();
    app.selectNotePlacement(placementId);
    const placement = notePlacements.find((item) => item.id === placementId);
    if (!placement || !evalData) return;
    if (isDoublePointerClick(`note:${placementId}`, event)) {
      noteDialogId = placementId;
      event.preventDefault();
      return;
    }
    event.preventDefault();
    noteDrag = {
      placementId,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: placement.x,
      startY: placement.y,
      rotation: placement.rotation,
    };
    noteGhost = {
      placementId,
      x: placement.x,
      y: placement.y,
      rotation: placement.rotation,
      committedRevision: null,
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function commitNoteGhost(ghost: NonNullable<typeof noteGhost>): void {
    const x = roundClean(ghost.x, 4);
    const y = roundClean(ghost.y, 4);
    immediateEvalNext = true;
    editActiveSheet((target) => {
      const placement = target.notePlacements.find((item) => item.id === ghost.placementId);
      if (placement) {
        placement.x = x;
        placement.y = y;
      }
    });
    noteGhost = { ...ghost, x, y, committedRevision: app.revision };
  }

  function moveSelectedNoteBy(dxBase: number, dyBase: number): void {
    const placement = selectedNotePlacement;
    if (!placement) return;
    const base = noteGhost?.placementId === placement.id ? noteGhost : placement;
    editActiveSheet(
      (target) => {
        const item = target.notePlacements.find((entry) => entry.id === placement.id);
        if (!item) return;
        item.x = roundClean(base.x + dxBase, 4);
        item.y = roundClean(base.y + dyBase, 4);
      },
      { coalesce: `sheet-note-nudge:${placement.id}` },
    );
  }

  function addSheet(): void {
    const active = app.activeSheet;
    const created = mut.createSheet(app.project.unit, app.project.sheets.length + 1);
    created.title = mut.uniqueSheetTitle(app.project);
    created.size = structuredClone($state.snapshot(active.size));
    created.settings = structuredClone($state.snapshot(active.settings));
    created.print = structuredClone($state.snapshot(active.print));
    app.edit((draft) => {
      draft.sheets.push(created);
    });
    app.selectSheet(created.id);
    app.notify(`Added sheet “${created.title}”.`, "success");
  }

  function duplicateSheet(): void {
    const copy = mut.duplicateSheetDefinition($state.snapshot(app.activeSheet), app.project);
    app.edit((draft) => {
      draft.sheets.push(copy);
    });
    app.selectSheet(copy.id);
    app.notify(`Duplicated sheet as “${copy.title}”.`, "success");
  }

  function removeSheet(): void {
    if (app.project.sheets.length <= 1) return;
    const list = app.project.sheets;
    const index = list.findIndex((item) => item.id === app.activeSheet.id);
    const fallback = list[index + 1] ?? list[index - 1] ?? null;
    const removedTitle = app.activeSheet.title;
    app.edit((draft) => {
      draft.sheets = draft.sheets.filter((item) => item.id !== app.activeSheet.id);
    });
    app.selectSheet(fallback?.id ?? null);
    app.notify(`Removed sheet “${removedTitle}”. Undo restores it.`, "info");
  }

  function patchSheetSize(patch: Partial<SheetSize>, key: string, raw = false): void {
    editActiveSheet(
      (target) => {
        Object.assign(target.size, patch);
      },
      raw ? {} : { coalesce: `sheet-size:${key}` },
    );
  }

  function setSheetSizeMode(mode: SheetSize["mode"]): void {
    patchSheetSize({ mode }, "mode", true);
    fitOnNextEval = true;
  }

  function setSheetPreset(preset: string): void {
    if (preset === "custom") {
      patchSheetSize({ preset }, "preset", true);
      return;
    }
    const dims = presetDimensions(preset, sheet.size.orientation, app.project.unit);
    if (!dims) return;
    patchSheetSize({ preset, width: dims.width, height: dims.height }, "preset", true);
    fitOnNextEval = true;
  }

  function setSheetOrientation(orientation: SheetSize["orientation"]): void {
    const current = sheet.size;
    let width = current.width;
    let height = current.height;
    if (current.preset !== "custom") {
      const dims = presetDimensions(current.preset, orientation, app.project.unit);
      if (dims) {
        width = dims.width;
        height = dims.height;
      }
    } else {
      width = current.height;
      height = current.width;
    }
    patchSheetSize({ orientation, width, height }, "orientation", true);
    fitOnNextEval = true;
  }

  function setSheetDimension(field: "width" | "height", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    patchSheetSize({ [field]: roundClean(parsed, 6), preset: "custom" }, field);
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

  function fitSheet(widthMm: number, heightMm: number, originX: number, originY: number): void {
    if (stageW < 2 || stageH < 2) return;
    const padding = 64;
    const availableW = Math.max(80, stageW - 2 * padding);
    const availableH = Math.max(80, stageH - 2 * padding);
    const zoom = Math.min(availableW / Math.max(widthMm, 1), availableH / Math.max(heightMm, 1), SHEET_FIT_MAX_ZOOM);
    view = {
      centerX: -originX + widthMm / 2,
      centerY: -originY + heightMm / 2,
      zoom: clampValue(zoom, SHEET_MIN_ZOOM, SHEET_MAX_ZOOM),
    };
  }

  function zoomBy(factor: number): void {
    const next = clampValue(view.zoom * factor, SHEET_MIN_ZOOM, SHEET_MAX_ZOOM);
    view = { ...view, zoom: next };
  }

  function handleWheel(event: WheelEvent): void {
    if (drag || panning) return;
    event.preventDefault();
    if (!stageEl) return;
    const local = clientToLocal(event.clientX, event.clientY);
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    const factor = Math.exp(-delta * 0.0015);
    const nextZoom = clampValue(view.zoom * factor, SHEET_MIN_ZOOM, SHEET_MAX_ZOOM);
    if (Math.abs(nextZoom - view.zoom) < 1e-12) return;
    const world = localToWorldMm(local.x, local.y);
    view = {
      zoom: nextZoom,
      centerX: world.x - (local.x - stageW / 2) / nextZoom,
      centerY: world.y - (local.y - stageH / 2) / nextZoom,
    };
  }

  function clampPlacementLowMm(lowMm: number, sizeMm: number, viewMin: number, viewMax: number): number {
    const visible = viewMax - viewMin;
    let lower: number;
    let upper: number;
    if (sizeMm <= visible - 1e-6) {
      lower = viewMin;
      upper = viewMax - sizeMm;
    } else {
      lower = viewMin - sizeMm + MIN_VISIBLE_MM;
      upper = viewMax - MIN_VISIBLE_MM;
    }
    if (upper < lower) upper = lower;
    return clampValue(lowMm, lower, upper);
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

  function contentBox(placement: SheetPlacementEval): { x0: number; y0: number; x1: number; y1: number } {
    const origin = evalData?.contentOriginMm ?? [0, 0];
    return {
      x0: (placement.lowMm[0] - origin[0]) / baseFactor,
      x1: (placement.highMm[0] - origin[0]) / baseFactor,
      y0: (placement.lowMm[1] - origin[1]) / baseFactor,
      y1: (placement.highMm[1] - origin[1]) / baseFactor,
    };
  }

  function commitGhostInstance(
    current: {
      instanceId: string;
      x: number;
      y: number;
      rotation: number;
    },
    coalesceKey: string | null,
  ): void {
    const xBase = roundClean(current.x / baseFactor, 6);
    const yBase = roundClean(current.y / baseFactor, 6);
    const rotation = roundClean(current.rotation, 4);
    immediateEvalNext = true;
    editActiveSheet(
      (target) => {
        const instance = target.instances.find((item) => item.id === current.instanceId);
        if (instance) {
          instance.x = xBase;
          instance.y = yBase;
          instance.rotation = rotation;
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
      commitGhostInstance(ghost, ghost.mode === "move" ? `sheet-nudge:${ghost.instanceId}` : null);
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

  function startMove(event: PointerEvent, instanceId: string): void {
    if (event.ctrlKey || event.metaKey) return;
    event.stopPropagation();
    if (event.button !== 0) return;
    flushPendingGhost();
    app.selectInstance(instanceId);
    if (isDoublePointerClick(instanceId, event)) {
      instanceDialogId = instanceId;
      event.preventDefault();
      return;
    }
    const placement = evalData?.placements.find((item) => item.instanceId === instanceId);
    const instance = instances.find((item) => item.id === instanceId);
    if (!placement || !instance || !evalData) return;
    event.preventDefault();
    const origin = evalData.contentOriginMm;
    const local = clientToLocal(event.clientX, event.clientY);
    const world = localToWorldMm(local.x, local.y);
    const visible = currentVisibleWorld();
    const lowX = placement.lowMm[0] - origin[0];
    const lowY = placement.lowMm[1] - origin[1];
    const centerX = lowX + placement.widthMm / 2;
    const centerY = lowY + placement.heightMm / 2;
    drag = {
      mode: "move",
      instanceId,
      pointerId: event.pointerId,
      startWorldX: world.x,
      startWorldY: world.y,
      startLogicalX: lowX,
      startLogicalY: lowY,
      startRotation: instance.rotation,
      widthBase: placement.widthMm / baseFactor,
      heightBase: placement.heightMm / baseFactor,
      widthMm: placement.widthMm,
      heightMm: placement.heightMm,
      centerX,
      centerY,
      visibleMinX: visible.minX,
      visibleMaxX: visible.maxX,
      visibleMinY: visible.minY,
      visibleMaxY: visible.maxY,
      centerScreenX: worldToScreenX(centerX),
      centerScreenY: worldToScreenY(centerY),
    };
    ghost = {
      instanceId,
      mode: "move",
      x: lowX,
      y: lowY,
      rotation: instance.rotation,
      startRotation: instance.rotation,
      baseWidthMm: placement.widthMm,
      baseHeightMm: placement.heightMm,
      centerX,
      centerY,
      committedRevision: null,
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
    guides = { x: null, y: null };
  }

  function startRotate(event: PointerEvent, instanceId: string): void {
    event.stopPropagation();
    if (event.button !== 0) return;
    flushPendingGhost();
    app.selectInstance(instanceId);
    const placement = evalData?.placements.find((item) => item.instanceId === instanceId);
    const instance = instances.find((item) => item.id === instanceId);
    if (!placement || !instance || !evalData) return;
    event.preventDefault();
    const origin = evalData.contentOriginMm;
    const lowX = placement.lowMm[0] - origin[0];
    const lowY = placement.lowMm[1] - origin[1];
    const centerX = lowX + placement.widthMm / 2;
    const centerY = lowY + placement.heightMm / 2;
    drag = {
      mode: "rotate",
      instanceId,
      pointerId: event.pointerId,
      startWorldX: 0,
      startWorldY: 0,
      startLogicalX: lowX,
      startLogicalY: lowY,
      startRotation: instance.rotation,
      widthBase: placement.widthMm / baseFactor,
      heightBase: placement.heightMm / baseFactor,
      widthMm: placement.widthMm,
      heightMm: placement.heightMm,
      centerX,
      centerY,
      visibleMinX: 0,
      visibleMaxX: 0,
      visibleMinY: 0,
      visibleMaxY: 0,
      centerScreenX: worldToScreenX(centerX),
      centerScreenY: worldToScreenY(centerY),
    };
    ghost = {
      instanceId,
      mode: "rotate",
      x: lowX,
      y: lowY,
      rotation: instance.rotation,
      startRotation: instance.rotation,
      baseWidthMm: placement.widthMm,
      baseHeightMm: placement.heightMm,
      centerX,
      centerY,
      committedRevision: null,
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
    guides = { x: null, y: null };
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
    if (noteDrag && noteDrag.pointerId === event.pointerId) {
      lastPointerClick = null;
      const pxPerBase = view.zoom * baseFactor;
      let dx = (event.clientX - noteDrag.startClientX) / pxPerBase;
      let dy = (event.clientY - noteDrag.startClientY) / pxPerBase;
      if (snapToGrid && gridStep > 0) {
        dx = Math.round((noteDrag.startX + dx) / gridStep) * gridStep - noteDrag.startX;
        dy = Math.round((noteDrag.startY + dy) / gridStep) * gridStep - noteDrag.startY;
      }
      const x = roundClean(noteDrag.startX + dx, 4);
      const y = roundClean(noteDrag.startY + dy, 4);
      if (!noteGhost || noteGhost.placementId !== noteDrag.placementId || noteGhost.x !== x || noteGhost.y !== y) {
        noteGhost = {
          placementId: noteDrag.placementId,
          x,
          y,
          rotation: noteDrag.rotation,
          committedRevision: null,
        };
      }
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
      if (!ghost || ghost.rotation !== rotation) {
        ghost = {
          instanceId: drag.instanceId,
          mode: "rotate",
          x: drag.startLogicalX,
          y: drag.startLogicalY,
          rotation,
          startRotation: drag.startRotation,
          baseWidthMm: drag.widthMm,
          baseHeightMm: drag.heightMm,
          centerX: drag.centerX,
          centerY: drag.centerY,
          committedRevision: null,
        };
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
    // The piece must stay inside the visible canvas; zoom out or pan to go further.
    const lowX = roundClean(
      clampPlacementLowMm(x * baseFactor, drag.widthMm, drag.visibleMinX, drag.visibleMaxX),
      4,
    );
    const lowY = roundClean(
      clampPlacementLowMm(y * baseFactor, drag.heightMm, drag.visibleMinY, drag.visibleMaxY),
      4,
    );
    guides = {
      x: guideX === null ? null : guideX * baseFactor,
      y: guideY === null ? null : guideY * baseFactor,
    };
    if (!ghost || ghost.x !== lowX || ghost.y !== lowY) {
      ghost = {
        instanceId: drag.instanceId,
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
    if (noteDrag && noteDrag.pointerId === event.pointerId) {
      releasePointerCapture(event);
      const finishedNote = noteDrag;
      noteDrag = null;
      if (noteGhost && noteGhost.placementId === finishedNote.placementId) {
        if (
          Math.abs(noteGhost.x - finishedNote.startX) > 1e-9 ||
          Math.abs(noteGhost.y - finishedNote.startY) > 1e-9
        ) {
          commitNoteGhost(noteGhost);
        } else if (noteGhost.committedRevision === null) {
          noteGhost = null;
        }
      }
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    releasePointerCapture(event);
    const finished = drag;
    drag = null;
    guides = { x: null, y: null };
    if (ghost && ghost.instanceId === finished.instanceId) {
      const changed =
        ghost.mode === "move"
          ? Math.abs(ghost.x - finished.startLogicalX) > 1e-6 ||
            Math.abs(ghost.y - finished.startLogicalY) > 1e-6
          : Math.abs(ghost.rotation - finished.startRotation) > 1e-6;
      if (changed) commitGhostInstance(ghost, null);
      else ghost = null;
    }
  }

  function scheduleNudgeCommit(): void {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => {
      nudgeTimer = null;
      if (!ghost || ghost.committedRevision !== null) return;
      if (ghost.mode === "move" && evalData) {
        const placement = evalData.placements.find((item) => item.instanceId === ghost!.instanceId);
        if (placement) {
          const origin = evalData.contentOriginMm;
          const authX = placement.lowMm[0] - origin[0];
          const authY = placement.lowMm[1] - origin[1];
          if (Math.abs(ghost.x - authX) < 1e-6 && Math.abs(ghost.y - authY) < 1e-6) {
            ghost = null;
            return;
          }
        }
      }
      commitGhostInstance(ghost, ghost.mode === "move" ? `sheet-nudge:${ghost.instanceId}` : null);
    }, 180);
  }

  function moveSelectedInstanceBy(dxBase: number, dyBase: number): void {
    const instance = selectedInstance;
    const placement = selectedPlacement;
    if (!instance || !placement || !evalData) return;
    const origin = evalData.contentOriginMm;
    const authX = placement.lowMm[0] - origin[0];
    const authY = placement.lowMm[1] - origin[1];
    const base =
      ghost && ghost.instanceId === instance.id && ghost.mode === "move"
        ? ghost
        : { x: authX, y: authY };
    const visible = currentVisibleWorld();
    const lowX = roundClean(
      clampPlacementLowMm(base.x + dxBase * baseFactor, placement.widthMm, visible.minX, visible.maxX),
      4,
    );
    const lowY = roundClean(
      clampPlacementLowMm(base.y + dyBase * baseFactor, placement.heightMm, visible.minY, visible.maxY),
      4,
    );
    if (Math.abs(lowX - base.x) < 1e-9 && Math.abs(lowY - base.y) < 1e-9) return;
    ghost = {
      instanceId: instance.id,
      mode: "move",
      x: lowX,
      y: lowY,
      rotation: instance.rotation,
      startRotation: instance.rotation,
      baseWidthMm: placement.widthMm,
      baseHeightMm: placement.heightMm,
      centerX: lowX + placement.widthMm / 2,
      centerY: lowY + placement.heightMm / 2,
      committedRevision: null,
    };
    scheduleNudgeCommit();
  }

  function detailsSectionByTitle(title: string): HTMLElement | null {
    const sections = Array.from(document.querySelectorAll<HTMLElement>("details.section"));
    return (
      sections.find((item) =>
        (item.querySelector("summary")?.textContent ?? "").toLowerCase().includes(title.toLowerCase()),
      ) ?? null
    );
  }

  function focusSheetIssue(path: string): void {
    let tokens = tokenizePath(path);
    if (tokens[0] === "sheet") tokens = tokens.slice(1);
    const head = typeof tokens[0] === "string" ? tokens[0] : "";
    let target: HTMLElement | null = null;
    if (head === "instances" && (typeof tokens[1] === "string" || typeof tokens[1] === "number")) {
      const placement =
        typeof tokens[1] === "number"
          ? sheet.instances[tokens[1]]
          : sheet.instances.find((item) => item.id === tokens[1]);
      if (placement) {
        app.selectInstance(placement.id);
        target = document.getElementById(`instance-card-${placement.id}`);
      }
    } else if (
      head === "notePlacements" &&
      (typeof tokens[1] === "string" || typeof tokens[1] === "number")
    ) {
      const placement =
        typeof tokens[1] === "number"
          ? sheet.notePlacements[tokens[1]]
          : sheet.notePlacements.find((item) => item.id === tokens[1]);
      if (placement) {
        app.selectNotePlacement(placement.id);
        target = document.getElementById(`note-card-${placement.id}`);
      }
    } else if (head === "size") {
      const field = typeof tokens[1] === "string" ? tokens[1] : "";
      const ids: Record<string, string> = {
        width: "#sheet-width",
        height: "#sheet-height",
        preset: "#sheet-preset",
        orientation: "#sheet-orientation",
        mode: "#sheet-size-mode",
      };
      target =
        document.querySelector<HTMLElement>(ids[field] ?? "") ??
        detailsSectionByTitle("Sheet size");
    } else if (head === "print") {
      target =
        document.querySelector<HTMLElement>('select[aria-label="Print paper"], #sheet-print-paper') ??
        detailsSectionByTitle("Print & tiled pages");
    } else if (head === "settings") {
      target = detailsSectionByTitle("Sheet appearance");
    } else if (head === "title") {
      target = document.querySelector<HTMLElement>("#sheet-title");
    } else if (head === "notePlacements" || path.includes("notePlacements")) {
      target = document.querySelector<HTMLElement>(".note-placement-card");
    }
    if (target) revealIssueElement(target);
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
      if (noteDrag) {
        releasePointerCapture({ pointerId: noteDrag.pointerId });
        noteDrag = null;
        noteGhost = null;
        lastPointerClick = null;
        handled = true;
      }
      if (noteGhost && noteGhost.committedRevision === null) {
        noteGhost = null;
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
      fitSheetView();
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
      cycleSelectedInstance(-1);
      return;
    }
    if (plain && !event.shiftKey && key === "]") {
      event.preventDefault();
      cycleSelectedInstance(1);
      return;
    }
    if (plain && !event.shiftKey && lower === "a") {
      event.preventDefault();
      addInstance();
      return;
    }
    if (plain && event.shiftKey && lower === "d") {
      event.preventDefault();
      duplicateInstance();
      return;
    }
    if (plain && lower === "r") {
      event.preventDefault();
      if (selectedNotePlacement) {
        const next = (((selectedNotePlacement.rotation + (event.shiftKey ? -90 : 90)) % 360) + 360) % 360;
        patchNotePlacement(selectedNotePlacement.id, { rotation: roundClean(next, 6) }, "rotation-preset");
      } else {
        rotateSelected(event.shiftKey ? -90 : 90);
      }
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
    if (!selectedInstance && !selectedNotePlacement) return;
    event.preventDefault();
    const baseStep = Number.isFinite(gridStep) && gridStep > 0 ? gridStep : 1;
    const step = baseStep * (event.ctrlKey || event.metaKey ? 0.1 : 1);
    if (selectedNotePlacement) {
      moveSelectedNoteBy(direction[0] * step, direction[1] * step);
    } else {
      moveSelectedInstanceBy(direction[0] * step, direction[1] * step);
    }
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
      const content = await engine.call<string>(op, { project, sheetId: app.ui.selectedSheetId });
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
      const pages = await engine.call<TiledPageEval[]>("sheetTiled", {
        project: app.snapshot(),
        sheetId: app.ui.selectedSheetId,
      });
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

<svelte:window onkeydown={handleWindowKeyDown} />

<div class="workspace">
  <!-- left: instances -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Sheet instances</h2>
      <div class="row">
        <button class="btn small" onclick={addInstance} title="Add an instance of the first piece definition (A)">+ First piece</button>
        <button class="btn small" onclick={duplicateInstance} disabled={!selectedInstance} title="Duplicate the selected instance (Shift+D)">Duplicate</button>
      </div>
    </div>
    <div class="panel-scroll">
      <div class="row mb" style="justify-content:space-between">
        <div class="row">
          <h3>Sheets</h3>
          <span class="badge">{sheets.length}</span>
        </div>
      </div>
      <div class="row wrap mb">
        <button class="btn small" onclick={addSheet} title="Add a new sheet">+ Sheet</button>
        <button class="btn small" onclick={duplicateSheet} title="Duplicate the active sheet">Duplicate</button>
        <button class="btn small danger" onclick={removeSheet} disabled={sheets.length <= 1} title="Remove the active sheet">Remove</button>
      </div>
      <div class="mb">
        {#each sheets as item, index (item.id)}
          <div class="sheet-item">
            <button
              class="piece-item"
              class:active={item.id === sheet.id}
              onclick={() => app.selectSheet(item.id)}
              title={`Show sheet “${item.title || `Sheet ${index + 1}`}”`}
            >
              <span class="name">
                {item.title || `Sheet ${index + 1}`}
                <span class="sub">{sheetSizeLabel(item.size, baseUnit)} · {item.instances.length} piece{item.instances.length === 1 ? "" : "s"}</span>
              </span>
            </button>
          </div>
        {/each}
      </div>
      <div class="divider"></div>
      <div class="row mb" style="justify-content:space-between">
        <h3>Instances on this sheet</h3>
        <span class="badge">{instances.length}</span>
      </div>
      <div class="row mb">
        <select
          aria-label="Add piece instance"
          data-hint={HINTS.sheetAddInstance}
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
      <div class="row mb">
        <select
          aria-label="Add note to sheet"
          data-hint={HINTS.sheetAddNote}
          value=""
          onchange={(event) => {
            const value = event.currentTarget.value;
            event.currentTarget.value = "";
            addNotePlacement(value);
          }}
        >
          <option value="">Add note…</option>
          {#each app.project.notes as note (note.id)}
            <option value={note.id}>{note.title || "Untitled list"}</option>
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
        <div id={`instance-card-${instance.id}`} class="card" class:selected={instance.id === app.ui.selectedInstanceId}>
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
                <input
                  id={`inst-x-${instance.id}`}
                  class="mono"
                  type="number"
                  step="0.1"
                  value={instance.x}
                  oninput={(event) => setInstanceNumber(instance.id, "x", event.currentTarget.value)}
                  onkeydown={(event) => stepNumberField(event, (value) => setInstanceNumber(instance.id, "x", String(value)))}
                />
              </div>
              <div class="field">
                <label for={`inst-y-${instance.id}`}>Y ({baseUnit})</label>
                <input
                  id={`inst-y-${instance.id}`}
                  class="mono"
                  type="number"
                  step="0.1"
                  value={instance.y}
                  oninput={(event) => setInstanceNumber(instance.id, "y", event.currentTarget.value)}
                  onkeydown={(event) => stepNumberField(event, (value) => setInstanceNumber(instance.id, "y", String(value)))}
                />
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
      {#if notePlacements.length > 0}
        <div class="divider"></div>
        <div class="row mb" style="justify-content:space-between">
          <h3>Notes on this sheet</h3>
          <span class="badge">{notePlacements.length}</span>
        </div>
        {#each notePlacements as placement (placement.id)}
          {@const noteDef = app.project.notes.find((item) => item.id === placement.noteId)}
          {@const effective = effectiveNoteStyle(placement)}
          <div id={`note-card-${placement.id}`} class="card note-placement-card" class:selected={placement.id === app.ui.selectedNotePlacementId}>
            <div class="card-head">
              <button class="piece-item" style="padding:0; flex:1" onclick={() => app.selectNotePlacement(placement.id)}>
                <span class="name">
                  {noteDef?.title || "Missing note"}
                  <span class="sub">{noteDef ? `${effective?.listStyle === "checklist" ? "checklist" : "bullets"} · ${noteDef.items.length} items` : "definition missing"}</span>
                </span>
              </button>
              <button class="btn small danger" onclick={() => removeNotePlacement(placement.id)} title="Remove note from sheet">✕</button>
            </div>
            {#if placement.id === app.ui.selectedNotePlacementId && effective}
              <div class="grid2">
                <div class="field">
                  <label for={`note-x-${placement.id}`}>X ({baseUnit})</label>
                  <input id={`note-x-${placement.id}`} class="mono" type="number" step="0.1" value={placement.x} oninput={(event) => setNoteNumber(placement.id, "x", event.currentTarget.value)} onkeydown={(event) => stepNumberField(event, (value) => setNoteNumber(placement.id, "x", String(value)))} />
                </div>
                <div class="field">
                  <label for={`note-y-${placement.id}`}>Y ({baseUnit})</label>
                  <input id={`note-y-${placement.id}`} class="mono" type="number" step="0.1" value={placement.y} oninput={(event) => setNoteNumber(placement.id, "y", event.currentTarget.value)} onkeydown={(event) => stepNumberField(event, (value) => setNoteNumber(placement.id, "y", String(value)))} />
                </div>
              </div>
              <div class="grid2 mt">
                <div class="field">
                  <label for={`note-r-${placement.id}`}>Rotation (deg clockwise)</label>
                  <input id={`note-r-${placement.id}`} class="mono" type="number" step="1" value={placement.rotation} oninput={(event) => setNoteNumber(placement.id, "rotation", event.currentTarget.value)} />
                </div>
                <div class="field">
                  <span class="field-label">Style on this sheet</span>
                  <button class="btn small" disabled={Object.keys(placement.style ?? {}).length === 0} onclick={() => resetNoteStyle(placement.id)}>Reset to note style</button>
                </div>
              </div>
              <div class="grid2 mt">
                <div class="field">
                  <label>List style</label>
                  <select aria-label="Note placement list style" value={effective.listStyle} onchange={(event) => patchNoteStyleOverride(placement.id, { listStyle: event.currentTarget.value as NoteListStyle }, "listStyle", true)}>
                    <option value="bullets">bullets</option>
                    <option value="checklist">checklist</option>
                  </select>
                </div>
                <div class="field">
                  <label>Color</label>
                  <input aria-label="Note placement color" type="color" value={effective.color} oninput={(event) => patchNoteStyleOverride(placement.id, { color: event.currentTarget.value }, "color", true)} />
                </div>
              </div>
              <div class="grid3 mt">
                <div class="field">
                  <label>Font ({baseUnit})</label>
                  <input class="mono" aria-label="Note placement font size" type="number" min="0.01" step="0.1" value={effective.fontSize} oninput={(event) => setNoteStyleNumber(placement.id, "fontSize", event.currentTarget.value)} />
                </div>
                <div class="field">
                  <label>Width ({baseUnit})</label>
                  <input class="mono" aria-label="Note placement width" type="number" min="0.01" step="0.1" value={effective.width} oninput={(event) => setNoteStyleNumber(placement.id, "width", event.currentTarget.value)} />
                </div>
                <div class="field">
                  <label>Line height</label>
                  <input class="mono" aria-label="Note placement line height" type="number" min="0.5" step="0.05" value={effective.lineHeight} oninput={(event) => setNoteStyleNumber(placement.id, "lineHeight", event.currentTarget.value)} />
                </div>
              </div>
              <label class="check small mt">
                <input type="checkbox" checked={effective.showTitle} onchange={(event) => patchNoteStyleOverride(placement.id, { showTitle: event.currentTarget.checked }, "showTitle", true)} /> show title
              </label>
            {/if}
          </div>
        {/each}
      {/if}
    </div>
  </aside>

  <!-- center: sheet preview -->
  <section class="center-col">
    <div class="toolbar-row">
      <span class="small muted">Drag a piece to move it. Use the round handle above the selection to rotate (15° snap; Shift = free).</span>
      <span class="spacer"></span>
      <div class="row" role="group" aria-label="Canvas zoom">
        <button class="btn small" onclick={() => zoomBy(1 / 1.25)} data-hint={HINTS["Zoom out"]} aria-label="Zoom out">−</button>
        <button class="btn small" onclick={() => zoomBy(1.25)} data-hint={HINTS["Zoom in"]} aria-label="Zoom in">+</button>
        <button
          class="btn small"
          onclick={fitSheetView}
          data-hint={HINTS["Fit sheet"]}
          aria-label="Fit sheet"
        >Fit</button>
      </div>
      <label class="check small" data-hint={HINTS.grid}>
        <input type="checkbox" bind:checked={showGrid} /> grid
      </label>
      <label class="check small" data-hint={HINTS.snap}>
        <input type="checkbox" bind:checked={snapToGrid} /> snap
      </label>
      <input class="mono" type="number" min="0.0001" step="0.5" style="width:68px" bind:value={gridStep} aria-label="Grid step" />
      <span class="muted small">{baseUnit}</span>
      {#if exporting}
        <span class="badge">exporting {exporting}…</span>
      {/if}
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
        {#if visibleSvg && previewInfo}
          <div class="svg-preview-layer world paper" class:stale={showStale || ghost !== null} style={previewWorldStyle}>{@html visibleSvg}</div>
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
          {#each placementViews as placement (placement.instanceId)}
            {@const selected = placement.instanceId === app.ui.selectedInstanceId && !placement.ghosted}
            <g opacity={placement.ghosted ? 0.32 : 1}>
              <rect
                x={placement.sx}
                y={placement.sy}
                width={placement.sw}
                height={placement.sh}
                fill={selected ? "var(--placement-fill)" : "transparent"}
                stroke={selected ? "var(--placement-accent)" : "var(--muted-stroke)"}
                stroke-width={selected ? 1.8 : 1.1}
                stroke-dasharray={selected ? undefined : "5,4"}
                style="cursor:move"
                onpointerdown={(event) => startMove(event, placement.instanceId)}
                ondblclick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  app.selectInstance(placement.instanceId);
                  instanceDialogId = placement.instanceId;
                }}
              />
              {#if selected}
                <text x={placement.sx} y={placement.sy - 8} font-size="12.5" font-weight="650" fill="var(--placement-text)" pointer-events="none">{placement.label}</text>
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
                    onpointerdown={(event) => startRotate(event, placement.instanceId)}
                  />
                </g>
              {/if}
            </g>
          {/each}
          {#each notePlacementViews as note (note.id)}
            {@const noteSelected = app.ui.selectedNotePlacementId === note.id && !note.ghosted}
            <g
              class="note-placement-handle"
              class:selected={noteSelected}
              class:ghosted={note.ghosted}
              opacity={note.ghosted ? 0.25 : 1}
              transform={`translate(${note.sx} ${note.sy}) rotate(${note.rotation})`}
            >
              <rect
                width={note.sw}
                height={note.sh}
                fill={noteSelected ? "var(--placement-fill)" : "transparent"}
                stroke={noteSelected ? "var(--placement-accent)" : "var(--muted-stroke)"}
                stroke-width={noteSelected ? 1.8 : 1.1}
                stroke-dasharray={noteSelected ? undefined : "5,4"}
                style="cursor:move"
                onpointerdown={(event) => startNoteMove(event, note.id)}
                ondblclick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  app.selectNotePlacement(note.id);
                  noteDialogId = note.id;
                }}
              ><title>{note.label}</title></rect>
              {#if noteSelected}
                <text x="0" y="-8" font-size="12.5" font-weight="650" fill="var(--placement-text)" pointer-events="none">{note.label}</text>
              {/if}
            </g>
          {/each}
          {#if noteGhostView}
            <g
              class="note-placement-ghost"
              pointer-events="none"
              transform={`translate(${noteGhostView.sx} ${noteGhostView.sy}) rotate(${noteGhostView.rotation})`}
            >
              <rect
                width={noteGhostView.sw}
                height={noteGhostView.sh}
                fill="var(--ghost-fill)"
                stroke="var(--ghost-stroke)"
                stroke-width="2"
                stroke-dasharray="6,4"
              />
              <text x="0" y="-8" font-size="12.5" font-weight="700" fill="var(--ghost-text)">{noteGhostView.label}</text>
            </g>
          {/if}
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
        {#if !evalData}
          <div class="stage-empty">Waiting for the Python sheet preview…</div>
        {:else if evalData.empty && sheetErrors.length === 0}
          <div class="stage-empty">
            <strong>The sheet is empty.</strong><br />
            Add a piece instance from the left panel. Positions and rotation are stored in project units; you can type exact values or drag pieces here.
          </div>
        {:else if evalData.empty}
          <div class="stage-empty">This sheet can’t be previewed yet — see the errors in the right panel.</div>
        {/if}
        {#if evalData}
          <div class="stage-help">
            Ctrl/Cmd + drag empty canvas (or middle mouse) to pan · wheel to zoom · double-click piece for actions · {#if showGrid}grid {gridStep} {baseUnit} · {/if}arrows move selected piece ({baseUnit})
          </div>
        {/if}
        {#if showStale}
          <div class="stage-note" style="left:auto; right:10px; bottom:30px">Preview is out of date — fix the sheet errors below</div>
        {/if}
      </div>
    </div>
    {#if evalFailure}
      {#if failureIssue}
        <div class="error-box issue-list" style="margin-bottom:0">
          <div class="issue-item">
            <div class="issue-message">{failureIssue.message}</div>
            <div class="issue-hint">{failureIssue.hint}</div>
            <details class="issue-details"><summary>Technical details</summary><div class="mono">{failureIssue.rawMessage}</div></details>
          </div>
        </div>
      {/if}
    {/if}
  </section>

  <!-- right: stats, settings, exports -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Sheet settings &amp; export</h2>
    </div>
    <div class="panel-scroll">
      {#if sheetIssues.length > 0}
        <div class="error-box issue-list">
          <div class="issue-title">This sheet has problems</div>
          {#each sheetIssues as issue, index (index)}
            <div class="issue-item">
              <div class="issue-head">
                {#if issue.location}<span class="issue-location">{issue.location}</span>{/if}
                {#if issue.rawPath}
                  <button class="btn small issue-go" onclick={() => focusSheetIssue(issue.rawPath)}>Go to field</button>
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
      {#if sheetWarnings.length > 0}
        <div class="warning-box issue-list">
          <div class="issue-title">Warnings — check these (not blocking)</div>
          {#each sheetWarnings as issue, index (index)}
            <div class="issue-item">
              {#if issue.location}<div class="issue-location">{issue.location}</div>{/if}
              <div class="issue-message">{issue.message}</div>
              {#if issue.hint}<div class="issue-hint">{issue.hint}</div>{/if}
              <details class="issue-details"><summary>Technical details</summary><div class="mono">{issue.rawMessage}</div></details>
            </div>
          {/each}
        </div>
      {/if}
      {#if overlapIssues.length > 0}
        <div class="warning-box issue-list">
          <div class="issue-title">Warnings — check these (not blocking)</div>
          {#each overlapIssues as issue, index (index)}
            <div class="issue-item">
              <div class="issue-message">{issue.message}</div>
              {#if issue.hint}<div class="issue-hint">{issue.hint}</div>{/if}
            </div>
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
            {#if (evalData.notePlacements?.length ?? 0) > 0}
              <dt>Notes placed</dt>
              <dd>{evalData.notePlacements?.length ?? 0}</dd>
            {/if}
            <dt>Material area</dt>
            <dd>{formatArea(evalData.materialAreaMm2, displayUnit, 2)}</dd>
            <dt>Sheet area</dt>
            <dd>{formatArea(evalData.sheetAreaMm2, displayUnit, 2)}</dd>
            <dt>Utilization</dt>
            <dd>{formatPercent(evalData.utilization, 1)}</dd>
          </dl>
        {:else if evalData && evalData.sizeMode === "fixed" && evalData.widthMm > 0}
          <dl class="kv">
            <dt>Sheet size</dt>
            <dd>{formatLength(evalData.widthMm, displayUnit, 2)} × {formatLength(evalData.heightMm, displayUnit, 2)}</dd>
            <dt>Instances</dt>
            <dd>0</dd>
          </dl>
        {:else}
          <div class="muted small">No placed pieces yet.</div>
        {/if}
      </div>

      <details class="section" open>
        <summary><span class="summary-title">Sheet size</span></summary>
        <div class="section-body">
          <div class="field">
            <label for="sheet-size-mode" data-hint={HINTS.sheetSizeMode}>Size mode</label>
            <select
              id="sheet-size-mode"
              value={sheet.size.mode}
              onchange={(event) => setSheetSizeMode(event.currentTarget.value as SheetSize["mode"])}
            >
              <option value="auto">Automatic (fit content)</option>
              <option value="fixed">Fixed size</option>
            </select>
          </div>
          {#if sheet.size.mode === "fixed"}
            <div class="grid2 mt">
              <div class="field">
                <label for="sheet-preset" data-hint={HINTS.sheetPreset}>Preset</label>
                <select
                  id="sheet-preset"
                  value={sheet.size.preset}
                  onchange={(event) => setSheetPreset(event.currentTarget.value)}
                >
                  {#each PAPER_SIZES as paper (paper)}
                    <option value={paper}>{paper}</option>
                  {/each}
                  <option value="custom">Custom…</option>
                </select>
              </div>
              <div class="field">
                <label for="sheet-orientation" data-hint={HINTS.sheetOrientation}>Orientation</label>
                <select
                  id="sheet-orientation"
                  value={sheet.size.orientation}
                  onchange={(event) => setSheetOrientation(event.currentTarget.value as SheetSize["orientation"])}
                >
                  <option value="portrait">portrait</option>
                  <option value="landscape">landscape</option>
                </select>
              </div>
            </div>
            <div class="grid2 mt">
              <div class="field">
                <label for="sheet-width">Width ({baseUnit})</label>
                <input
                  id="sheet-width"
                  class="mono"
                  type="number"
                  min="0.01"
                  step="0.1"
                  data-step="0.1"
                  value={sheet.size.width}
                  oninput={(event) => setSheetDimension("width", event.currentTarget.value)}
                />
              </div>
              <div class="field">
                <label for="sheet-height">Height ({baseUnit})</label>
                <input
                  id="sheet-height"
                  class="mono"
                  type="number"
                  min="0.01"
                  step="0.1"
                  data-step="0.1"
                  value={sheet.size.height}
                  oninput={(event) => setSheetDimension("height", event.currentTarget.value)}
                />
              </div>
            </div>
            <div class="muted tiny mt">The sheet keeps this exact size. Pieces extending past the edge are clipped in the preview and exports.</div>
          {:else}
            <div class="muted tiny mt">Automatic sheet grows around the placed pieces using the margins below.</div>
          {/if}
        </div>
      </details>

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
            <label class="check small"><input type="checkbox" checked={sheet.settings.showFoldLines} onchange={(event) => patchSheetSettings({ showFoldLines: event.currentTarget.checked }, "showFoldLines", true)} /> hem folds</label>
            <label class="check small"><input type="checkbox" checked={sheet.settings.showInternalSeams} onchange={(event) => patchSheetSettings({ showInternalSeams: event.currentTarget.checked }, "showInternalSeams", true)} /> internal seams</label>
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
            <div class="field">
              <label>Internal seam color</label>
              <input type="color" value={sheet.settings.internalSeamColor} oninput={(event) => patchSheetSettings({ internalSeamColor: event.currentTarget.value }, "internalSeamColor", true)} />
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
          <button class="btn primary mt" onclick={openTiled} disabled={!canExport || tiledBusy} data-hint={HINTS.printTiled}>
            {#if tiledBusy}Rendering pages…{:else}Print tiled pages / PDF{/if}
          </button>
        </div>
      </details>

      <details class="section" open>
        <summary><span class="summary-title">Export</span></summary>
        <div class="section-body">
          {#if !canExport}
            <div class="muted small mb">Fix sheet errors and add at least one piece or note before exporting.</div>
          {/if}
          <div class="grid2">
            <button class="btn" onclick={() => runExport("svg")} disabled={!canExport} data-hint={HINTS.exportSvg}>SVG sheet</button>
            <button class="btn" onclick={() => runExport("dxf")} disabled={!canExport} data-hint={HINTS.exportDxf}>DXF</button>
            <button class="btn" onclick={() => runExport("csv")} disabled={!canExport} data-hint={HINTS.exportCsv}>Overview CSV</button>
            <button class="btn" onclick={() => runExport("json")} disabled={!canExport} data-hint={HINTS.exportJson}>Overview JSON</button>
          </div>
          <div class="muted tiny mt">Current display/export unit: <strong>{displayUnit}</strong>. Calibration square and labels use it; physical scale is always 1:1.</div>
        </div>
      </details>
    </div>
  </aside>
</div>

{#if dialogNotePlacement && dialogNoteDef && dialogNoteStyle}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget && event.detail <= 1) noteDialogId = null;
    }}
  >
    <div class="modal connection-modal" role="dialog" aria-modal="true" aria-label="Edit placed note">
      <div class="modal-head">
        <h2>{dialogNoteDef.title || "Note"}</h2>
        <button class="btn ghost" onclick={() => (noteDialogId = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <div class="grid2">
          <div class="field">
            <label>X ({baseUnit})</label>
            <input class="mono" aria-label="Dialog note x" type="number" step="0.1" value={dialogNotePlacement.x} oninput={(event) => setNoteNumber(dialogNotePlacement.id, "x", event.currentTarget.value)} />
          </div>
          <div class="field">
            <label>Y ({baseUnit})</label>
            <input class="mono" aria-label="Dialog note y" type="number" step="0.1" value={dialogNotePlacement.y} oninput={(event) => setNoteNumber(dialogNotePlacement.id, "y", event.currentTarget.value)} />
          </div>
        </div>
        <div class="grid2 mt">
          <div class="field">
            <label>Rotation (deg clockwise)</label>
            <input class="mono" aria-label="Dialog note rotation" type="number" step="1" value={dialogNotePlacement.rotation} oninput={(event) => setNoteNumber(dialogNotePlacement.id, "rotation", event.currentTarget.value)} />
          </div>
          <div class="field">
            <span class="field-label">Style on this sheet</span>
            <button class="btn small" disabled={Object.keys(dialogNotePlacement.style ?? {}).length === 0} onclick={() => resetNoteStyle(dialogNotePlacement.id)}>Reset to note style</button>
          </div>
        </div>
        <div class="grid2 mt">
          <div class="field">
            <label>List style</label>
            <select aria-label="Dialog note list style" value={dialogNoteStyle.listStyle} onchange={(event) => patchNoteStyleOverride(dialogNotePlacement.id, { listStyle: event.currentTarget.value as NoteListStyle }, "listStyle", true)}>
              <option value="bullets">bullets</option>
              <option value="checklist">checklist</option>
            </select>
          </div>
          <div class="field">
            <label>Color</label>
            <input aria-label="Dialog note color" type="color" value={dialogNoteStyle.color} oninput={(event) => patchNoteStyleOverride(dialogNotePlacement.id, { color: event.currentTarget.value }, "color", true)} />
          </div>
        </div>
        <div class="grid3 mt">
          <div class="field">
            <label>Font ({baseUnit})</label>
            <input class="mono" aria-label="Dialog note font size" type="number" min="0.01" step="0.1" value={dialogNoteStyle.fontSize} oninput={(event) => setNoteStyleNumber(dialogNotePlacement.id, "fontSize", event.currentTarget.value)} />
          </div>
          <div class="field">
            <label>Width ({baseUnit})</label>
            <input class="mono" aria-label="Dialog note width" type="number" min="0.01" step="0.1" value={dialogNoteStyle.width} oninput={(event) => setNoteStyleNumber(dialogNotePlacement.id, "width", event.currentTarget.value)} />
          </div>
          <div class="field">
            <label>Line height</label>
            <input class="mono" aria-label="Dialog note line height" type="number" min="0.5" step="0.05" value={dialogNoteStyle.lineHeight} oninput={(event) => setNoteStyleNumber(dialogNotePlacement.id, "lineHeight", event.currentTarget.value)} />
          </div>
        </div>
        <label class="check small mt">
          <input type="checkbox" checked={dialogNoteStyle.showTitle} onchange={(event) => patchNoteStyleOverride(dialogNotePlacement.id, { showTitle: event.currentTarget.checked }, "showTitle", true)} /> show title
        </label>
        <div class="row wrap mt">
          <button class="btn small" onclick={() => { const noteId = dialogNotePlacement.noteId; noteDialogId = null; app.selectNote(noteId); app.ui.activeTab = "notes"; }}>Open note</button>
          <button class="btn small danger" onclick={() => { const id = dialogNotePlacement.id; noteDialogId = null; removeNotePlacement(id); }}>Remove</button>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (noteDialogId = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}

{#if dialogInstance}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget && event.detail <= 1) instanceDialogId = null;
    }}
  >
    <div class="modal connection-modal" role="dialog" aria-modal="true" aria-label="Edit sheet instance">
      <div class="modal-head">
        <h2>{dialogInstancePiece?.label || dialogInstancePiece?.name || "Missing piece"}</h2>
        <button class="btn ghost" onclick={() => (instanceDialogId = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <div class="grid2">
          <div class="field">
            <label>X ({baseUnit})</label>
            <input class="mono" aria-label="Dialog instance x" type="number" step="0.1" value={dialogInstance.x} oninput={(event) => setInstanceNumber(dialogInstance.id, "x", event.currentTarget.value)} />
          </div>
          <div class="field">
            <label>Y ({baseUnit})</label>
            <input class="mono" aria-label="Dialog instance y" type="number" step="0.1" value={dialogInstance.y} oninput={(event) => setInstanceNumber(dialogInstance.id, "y", event.currentTarget.value)} />
          </div>
        </div>
        <div class="grid2 mt">
          <div class="field">
            <label>Rotation (deg clockwise)</label>
            <input class="mono" aria-label="Dialog instance rotation" type="number" step="1" value={dialogInstance.rotation} oninput={(event) => setInstanceNumber(dialogInstance.id, "rotation", event.currentTarget.value)} />
          </div>
          <div class="field">
            <span class="field-label">Mirror</span>
            <label class="check" style="padding-top:5px">
              <input type="checkbox" checked={dialogInstance.mirror} onchange={(event) => patchInstance(dialogInstance.id, { mirror: event.currentTarget.checked }, "mirror")} /> horizontal
            </label>
          </div>
        </div>
        <div class="row wrap mt">
          {#each [0, 90, 180, 270] as angle (angle)}
            <button class="btn small" onclick={() => setRotationPreset(dialogInstance.id, angle)}>{angle}°</button>
          {/each}
        </div>
        <div class="row wrap mt">
          <button class="btn small" onclick={() => { app.selectInstance(dialogInstance.id); duplicateInstance(); instanceDialogId = null; }}>Duplicate</button>
          <button class="btn small" disabled={!dialogInstancePiece} onclick={() => { const pieceId = dialogInstance.pieceId; instanceDialogId = null; app.selectPiece(pieceId); app.ui.activeTab = "piece"; }}>Open piece</button>
          <button class="btn small danger" onclick={() => { const id = dialogInstance.id; instanceDialogId = null; removeInstance(id); }}>Remove</button>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (instanceDialogId = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}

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
            <div
              class="print-page"
              class:last={page.index === tiledPages[tiledPages.length - 1].index}
              style={`aspect-ratio: ${page.pageWidthMm} / ${page.pageHeightMm}; --print-width: ${page.pageWidthMm}mm; --print-height: ${page.pageHeightMm}mm;`}
            >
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
