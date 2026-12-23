<script lang="ts">
  import { untrack } from "svelte";
  import { app } from "../state/app.svelte";
  import {
    CONNECTION_TYPES,
    connectionTargetIds,
    connectionTitle,
    finalConnectionTargetId,
  } from "../connections";
  import { hasOpenModal, isEditableTarget } from "../shortcuts";
  import {
    anchorHasCurvePosition,
    measureAlongSegment,
    nearestCurveSnap,
    straightDistance,
    type MeasureAnchor,
  } from "../canvas/measure";
  import ConnectionEditor from "./ConnectionEditor.svelte";
  import InternalSeamEditor from "./InternalSeamEditor.svelte";
  import HintSelect from "./HintSelect.svelte";
  import {
    ANCHOR_OPTIONS,
    APEX_MODE_OPTIONS,
    AXIS_OPTIONS,
    GRAINLINE_OPTIONS,
    HINTS,
    HOLE_JOIN_STYLE_OPTIONS,
    HOLE_KIND_OPTIONS,
    JOIN_STYLE_OPTIONS,
    OFFSET_SIDE_OPTIONS,
    OPERATION_TYPE_OPTIONS,
  } from "../hints";
  import * as mut from "../project/mutations";
  import type { EditOptions } from "../state/app.svelte";
  import {
    isValidVariableName,
    renameGlobalVariableReferences,
    renameLocalVariableReferences,
  } from "../expressionRename";
  import { cleanNumber, formatLength, roundClean, unitFactor } from "../units";
  import {
    formatIssue,
    formatWarning,
    revealIssueElement,
    tokenizePath,
    type FormattedIssue,
  } from "../issues";
  import type {
    ConnectionDef,
    ConnectionType,
    HoleDef,
    InternalSeamDef,
    MeasurePathEval,
    OperationDef,
    OperationType,
    PieceDef,
    PiecePreviewInfo,
    PointDef,
    WorldPoint,
  } from "../project/types";
  import VariableTable from "./VariableTable.svelte";

  const DEFAULT_ZOOM = 3.5; // pixels per millimetre
  const MIN_ZOOM = 0.01;
  const MAX_ZOOM = 80;
  const FIT_MAX_ZOOM = 12;
  const DRAG_EDGE_INSET = 12; // px
  const REVEAL_PAD = 28; // px

  const lastValidGlobalNames = new Map<string, string>();
  const lastValidLocalNames = new Map<string, string>();
  let stageEl: HTMLDivElement | undefined = $state();
  let previewLayer: HTMLDivElement | undefined = $state();
  let overlaySvg: SVGSVGElement | undefined = $state();
  let stageW = $state(0);
  let stageH = $state(0);
  let view = $state({ centerX: 0, centerY: 0, zoom: DEFAULT_ZOOM });
  let addPointMode = $state(false);
  let snapToGrid = $state(true);
  let showGrid = $state(true);
  let gridStep = $state(1);
  let selectedPointId = $state<string | null>(null);
  let connectionType = $state<ConnectionType>("line");
  let connectionMode = $state(false);
  let seamDrawMode = $state(false);
  let seamDraftNodes = $state<{ x: number; y: number }[]>([]);
  let measureMode = $state(false);
  let measureAlong = $state(false);
  let measurePoints = $state<MeasureAnchor[]>([]);
  let measureHover = $state<MeasureAnchor | null>(null);
  let measureNotice = $state<string | null>(null);
  let connectionDialogId = $state<string | null>(null);
  let pointDialogId = $state<string | null>(null);
  let annotationDialogId = $state<string | null>(null);
  let seamDialogId = $state<string | null>(null);
  let holeDialogId = $state<string | null>(null);
  let selectedConnectionId = $state<string | null>(null);
  let selectedAnnotationId = $state<string | null>(null);
  let selectedSeamId = $state<string | null>(null);
  let selectedHoleId = $state<string | null>(null);
  let activeMultiConnectionId = $state<string | null>(null);
  let objectGhost = $state<
    | { kind: "annotation"; id: string; x: number; y: number; size: number; rotation: number; committedRevision: number | null }
    | { kind: "seam"; id: string; nodes: { x: number; y: number }[]; committedRevision: number | null }
    | { kind: "hole"; id: string; points: { x: number; y: number }[]; committedRevision: number | null }
    | null
  >(null);
  let lastPointerClick: { key: string; time: number; x: number; y: number } | null = null;
  let objectDrag = $state<
    | {
        kind: "annotation";
        id: string;
        mode: "move" | "rotate" | "resize";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        startX: number;
        startY: number;
        startSize: number;
        startRotation: number;
        startPointerAngle: number;
        startDistance: number;
        pendingCommittedRevision: number | null;
      }
    | {
        kind: "seam" | "hole";
        id: string;
        mode: "move" | "node";
        nodeIndex: number;
        pointerId: number;
        startClientX: number;
        startClientY: number;
        startPoints: { x: number; y: number }[];
        pendingCommittedRevision: number | null;
      }
    | null
  >(null);
  let newOperationType = $state<OperationType>("add_notch");
  let ghost = $state<{
    pointId: string;
    x: number;
    y: number;
    committedRevision: number | null;
  } | null>(null);
  let nudgeTimer: ReturnType<typeof setTimeout> | null = null;

  let viewedPieceId: string | null = null;
  let pendingInitialFit = $state(false);
  let pendingInitialFitRevision = 0;
  let pendingRevealPointId = $state<string | null>(null);
  let pendingRevealRevision = 0;

  let panning = $state<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCenterX: number;
    startCenterY: number;
  } | null>(null);

  let dragging = $state<{
    pointId: string;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startBaseX: number;
    startBaseY: number;
    scale: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);

  const piece = $derived.by(() => app.project.pieces.find((item) => item.id === app.ui.selectedPieceId) ?? null);
  const evaluation = $derived.by(() => (piece ? app.pieceEvals[piece.id] : undefined));
  const validPreview = $derived.by<PiecePreviewInfo | null>(() =>
    evaluation?.ok && evaluation.preview?.svg ? evaluation.preview : null,
  );
  const worldPoints = $derived.by<WorldPoint[]>(() => evaluation?.evaluatedPoints ?? []);
  const baseFactor = $derived(unitFactor(app.project.unit));
  const baseUnit = $derived(app.project.unit);
  const displayUnit = $derived(app.project.displayUnit);
  const operationModeOptions = $derived([
    {
      value: "at",
      label: "fraction 0..1",
      hint: "Position along the edge as a fraction 0–1 of its stitch length (0 = start, 1 = end).",
    },
    {
      value: "distance",
      label: `distance in ${baseUnit}`,
      hint: `Position along the edge as a distance from its start in ${baseUnit}.`,
    },
  ]);
  const scale = $derived(view.zoom * baseFactor);

  $effect(() => {
    void connectionType;
    activeMultiConnectionId = null;
  });

  const displayWorldPoints = $derived.by<WorldPoint[]>(() =>
    ghost ? worldPoints.map((point) => (point.id === ghost!.pointId ? { ...point, x: ghost!.x, y: ghost!.y } : point)) : worldPoints,
  );

  const startPoint = $derived.by<WorldPoint | null>(() => {
    const startId = piece?.start.pointId;
    if (!startId) return null;
    return displayWorldPoints.find((item) => item.id === startId) ?? null;
  });

  const lastTargetPointId = $derived.by<string | null>(() => {
    if (!piece) return null;
    let target: string | null = null;
    for (const connection of piece.connections) {
      target =
        connection.type === "close" ? piece.start.pointId : finalConnectionTargetId(connection);
    }
    return target;
  });

  const sketchSegments = $derived.by(() => {
    const segments: { x1: number; y1: number; x2: number; y2: number }[] = [];
    if (!piece) return segments;
    const showSketch = ghost !== null || (!!evaluation && !evaluation.ok);
    if (!showSketch) return segments;
    let current: WorldPoint | null = startPoint;
    for (const connection of piece.connections) {
      const targetIds =
        connection.type === "close" ? [piece.start.pointId] : connectionTargetIds(connection);
      for (const targetId of targetIds) {
        const target = targetId
          ? (displayWorldPoints.find((item) => item.id === targetId) ?? null)
          : null;
        if (current && target) {
          segments.push({ x1: current.x, y1: current.y, x2: target.x, y2: target.y });
        }
        current = target;
      }
    }
    return segments;
  });

  const pointViews = $derived.by(() =>
    worldPoints.map((point) => {
      const isGhosted = point.id === ghost?.pointId;
      const isStart = point.id === piece?.start.pointId;
      const isLast = !isStart && point.id === lastTargetPointId;
      const isSelected = point.id === selectedPointId && !isGhosted;
      let fill = "var(--point-default-fill)";
      let stroke = "var(--point-default-stroke)";
      let textColor = "var(--point-default-text)";
      if (isGhosted) {
        fill = "var(--point-ghost-fill)";
        stroke = "var(--point-ghost-stroke)";
        textColor = "var(--point-ghost-text)";
      } else if (isStart) {
        fill = "var(--point-start-fill)";
        stroke = "var(--point-start-stroke)";
        textColor = "var(--point-start-text)";
      } else if (isLast) {
        fill = "var(--point-last-fill)";
        stroke = "var(--point-last-stroke)";
        textColor = "var(--point-last-text)";
      } else if (connectionMode) {
        fill = "var(--point-target-fill)";
        stroke = "var(--point-target-stroke)";
      }
      return {
        ...point,
        sx: stageW / 2 + (point.x - view.centerX) * scale,
        sy: stageH / 2 + (point.y - view.centerY) * scale,
        isStart,
        isLast,
        isSelected,
        isGhosted,
        fill,
        stroke,
        textColor,
      };
    }),
  );

  const ghostView = $derived.by(() => {
    if (!ghost) return null;
    const basePoint = worldPoints.find((point) => point.id === ghost!.pointId);
    const name = basePoint?.name ?? piece?.points.find((point) => point.id === ghost!.pointId)?.name ?? "?";
    return {
      id: ghost.pointId,
      name,
      x: ghost.x,
      y: ghost.y,
      sx: stageW / 2 + (ghost.x - view.centerX) * scale,
      sy: stageH / 2 + (ghost.y - view.centerY) * scale,
    };
  });

  // Corner rounding inserts extra fillet_arc edges into the evaluation; the
  // remaining edges still correspond one-to-one with piece connections.
  const connectionEdges = $derived((evaluation?.edges ?? []).filter((edge) => edge.kind !== "fillet_arc"));

  const connectionHitViews = $derived.by(() => {
    if (!piece || !evaluation?.ok) return [];
    const factor = baseFactor;
    return piece.connections.flatMap((connection, index) => {
      const edge = connectionEdges[index];
      if (!edge?.pointsMm?.length) return [];
      const points = edge.pointsMm
        .map(([x, y]) => `${worldToScreenX(x / factor).toFixed(2)},${worldToScreenY(y / factor).toFixed(2)}`)
        .join(" ");
      return [{ index, connectionId: connection.id, points }];
    });
  });

  const seamDraftViews = $derived(
    seamDraftNodes.map((node) => ({
      sx: stageW / 2 + (node.x - view.centerX) * scale,
      sy: stageH / 2 + (node.y - view.centerY) * scale,
    })),
  );
  const seamDraftPoints = $derived(
    seamDraftViews.map((point) => `${point.sx.toFixed(2)},${point.sy.toFixed(2)}`).join(" "),
  );

  const measurePaths = $derived<MeasurePathEval[]>(evaluation?.measurePaths ?? []);

  const annotationViews = $derived.by(() => {
    if (!piece) return [];
    return (evaluation?.annotations ?? []).flatMap((ann) => {
      const def = piece.annotations[ann.index];
      if (!def) return [];
      const ghostAnn =
        objectGhost?.kind === "annotation" && objectGhost.id === def.id ? objectGhost : null;
      const x = ghostAnn?.x ?? ann.x;
      const y = ghostAnn?.y ?? ann.y;
      const size = ghostAnn?.size ?? ann.size;
      const rotation = ghostAnn?.rotation ?? ann.rotation;
      const text = def.text || ann.text || " ";
      const sx = worldToScreenX(x);
      const sy = worldToScreenY(y);
      // Annotation text is rendered at its real physical size (WYSIWYG), so the
      // overlay hit box must use the same world-space scale as the preview SVG.
      const widthPx = Math.max(text.length, 1) * size * scale * 0.62;
      const heightPx = size * scale * 1.15;
      const left = ann.anchor === "middle" ? -widthPx / 2 : ann.anchor === "end" ? -widthPx : 0;
      const top = -heightPx * 0.72;
      return [
        {
          id: def.id,
          index: ann.index,
          text,
          x,
          y,
          size,
          rotation,
          anchor: ann.anchor,
          color: def.color || ann.color,
          sx,
          sy,
          widthPx,
          heightPx,
          left,
          top,
          selected: selectedAnnotationId === def.id,
        },
      ];
    });
  });

  const seamViews = $derived.by(() => {
    if (!piece) return [];
    return (piece.internalSeams ?? []).flatMap((def, index) => {
      const path = measurePaths.find((item) => item.id === `internal:${index}`);
      const evaluated = evaluation?.internalSeams?.find((item) => item.index === index);
      const ghostSeam =
        objectGhost?.kind === "seam" && objectGhost.id === def.id ? objectGhost : null;
      const nodes = ghostSeam?.nodes ?? evaluated?.nodes ?? [];
      const points = path
        ? path.points
            .map(([x, y]) => `${worldToScreenX(x).toFixed(2)},${worldToScreenY(y).toFixed(2)}`)
            .join(" ")
        : "";
      return [
        {
          id: def.id,
          index,
          label: def.label || `Seam ${index + 1}`,
          points,
          selected: selectedSeamId === def.id,
          nodes: nodes.map((node, nodeIndex) => ({
            index: nodeIndex,
            sx: worldToScreenX(node.x),
            sy: worldToScreenY(node.y),
          })),
        },
      ];
    });
  });

  const holeViews = $derived.by(() => {
    if (!piece) return [];
    return piece.holes.flatMap((def, index) => {
      const path =
        measurePaths.find((item) => item.id === `hole:${index}:stitch`) ??
        measurePaths.find((item) => item.id === `hole:${index}:cut`);
      const evaluated = evaluation?.holes?.[index];
      const ghostHole =
        objectGhost?.kind === "hole" && objectGhost.id === def.id ? objectGhost : null;
      const points = ghostHole?.points ?? evaluated?.polygonPoints ?? [];
      const pointsText = path
        ? path.points
            .map(([x, y]) => `${worldToScreenX(x).toFixed(2)},${worldToScreenY(y).toFixed(2)}`)
            .join(" ")
        : points
            .map((point) => `${worldToScreenX(point.x).toFixed(2)},${worldToScreenY(point.y).toFixed(2)}`)
            .join(" ");
      return [
        {
          id: def.id,
          index,
          label: def.label || `Hole ${index + 1}`,
          points: pointsText,
          selected: selectedHoleId === def.id,
          nodes: points.map((point, nodeIndex) => ({
            index: nodeIndex,
            sx: worldToScreenX(point.x),
            sy: worldToScreenY(point.y),
          })),
        },
      ];
    });
  });

  interface MeasureSegmentInfo {
    a: MeasureAnchor;
    b: MeasureAnchor;
    valid: boolean;
    distanceBase: number;
    pathLabel?: string;
  }

  function formatMeasure(baseDistance: number): string {
    return formatLength(baseDistance * baseFactor, displayUnit, 2);
  }

  const measureSegments = $derived.by<MeasureSegmentInfo[]>(() => {
    const segments: MeasureSegmentInfo[] = [];
    for (let index = 1; index < measurePoints.length; index += 1) {
      const a = measurePoints[index - 1];
      const b = measurePoints[index];
      if (measureAlong) {
        const along = measureAlongSegment(a, b, measurePaths, 1e-3);
        if (along) {
          segments.push({ a, b, valid: true, distanceBase: along.length, pathLabel: along.pathLabel });
        } else {
          segments.push({ a, b, valid: false, distanceBase: 0 });
        }
      } else {
        segments.push({ a, b, valid: true, distanceBase: straightDistance(a, b) });
      }
    }
    return segments;
  });
  const measureAllValid = $derived(measureSegments.every((segment) => segment.valid));
  const measureTotalBase = $derived(
    measureAllValid ? measureSegments.reduce((sum, segment) => sum + segment.distanceBase, 0) : null,
  );
  const measurePointViews = $derived(
    measurePoints.map((point, index) => ({
      index,
      sx: worldToScreenX(point.x),
      sy: worldToScreenY(point.y),
    })),
  );
  const measureSegmentViews = $derived(
    measureSegments.map((segment) => {
      const x1 = worldToScreenX(segment.a.x);
      const y1 = worldToScreenY(segment.a.y);
      const x2 = worldToScreenX(segment.b.x);
      const y2 = worldToScreenY(segment.b.y);
      return { ...segment, x1, y1, x2, y2, midX: (x1 + x2) / 2, midY: (y1 + y2) / 2 };
    }),
  );
  const measureHoverView = $derived(
    measureHover
      ? {
          sx: worldToScreenX(measureHover.x),
          sy: worldToScreenY(measureHover.y),
          snap: measureHover.snap,
          label:
            measureHover.snap === "point"
              ? `Point ${measureHover.label ?? ""}`
              : measureHover.label ?? (measureHover.snap === "curve" ? "Curve" : ""),
        }
      : null,
  );

  const dialogIndex = $derived(
    piece && connectionDialogId
      ? piece.connections.findIndex((item) => item.id === connectionDialogId)
      : -1,
  );
  const dialogConnection = $derived(
    piece && dialogIndex >= 0 ? (piece.connections[dialogIndex] ?? null) : null,
  );
  const dialogTitle = $derived.by(() => {
    if (!piece || !dialogConnection || dialogIndex < 0) return "Connection parameters";
    return connectionTitle(dialogIndex, dialogConnection, piece.points, connectionEdges[dialogIndex]?.letter);
  });

  const pointDialog = $derived.by(() =>
    piece && pointDialogId ? (piece.points.find((item) => item.id === pointDialogId) ?? null) : null,
  );
  const annotationDialog = $derived.by(() =>
    piece && annotationDialogId
      ? (piece.annotations.find((item) => item.id === annotationDialogId) ?? null)
      : null,
  );
  const seamDialogIndex = $derived.by(() =>
    piece && seamDialogId
      ? (piece.internalSeams ?? []).findIndex((item) => item.id === seamDialogId)
      : -1,
  );
  const seamDialog = $derived.by(() =>
    piece && seamDialogIndex >= 0 ? ((piece.internalSeams ?? [])[seamDialogIndex] ?? null) : null,
  );
  const holeDialog = $derived.by(() =>
    piece && holeDialogId ? (piece.holes.find((item) => item.id === holeDialogId) ?? null) : null,
  );

  const globalIssue = $derived<FormattedIssue | null>(
    app.globalError ? formatIssue(app.globalError, { project: app.project, piece }) : null,
  );
  const pieceIssues = $derived<FormattedIssue[]>(
    (evaluation?.errors ?? []).map((item) => formatIssue(item, { project: app.project, piece })),
  );
  const pieceWarnings = $derived<FormattedIssue[]>(
    (evaluation?.warnings ?? []).map((item) => formatWarning(item, { project: app.project, piece })),
  );

  const sketchViews = $derived.by(() =>
    sketchSegments.map((segment) => ({
      x1: stageW / 2 + (segment.x1 - view.centerX) * scale,
      y1: stageH / 2 + (segment.y1 - view.centerY) * scale,
      x2: stageW / 2 + (segment.x2 - view.centerX) * scale,
      y2: stageH / 2 + (segment.y2 - view.centerY) * scale,
    })),
  );

  const gridLines = $derived.by(() => {
    const empty = { x: [] as { pos: number; kind: string }[], y: [] as { pos: number; kind: string }[] };
    if (!showGrid || !Number.isFinite(gridStep) || gridStep <= 0 || stageW < 1 || stageH < 1 || scale <= 0) {
      return empty;
    }
    const visibleMinX = view.centerX - stageW / 2 / scale;
    const visibleMaxX = view.centerX + stageW / 2 / scale;
    const visibleMinY = view.centerY - stageH / 2 / scale;
    const visibleMaxY = view.centerY + stageH / 2 / scale;
    let step = gridStep;
    // Keep lines readable at low zoom by showing a nice multiple of the snap step.
    if (step * scale < 9) {
      const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
      const need = 9 / (step * scale);
      const multiplier = nice.find((value) => value >= need) ?? Math.ceil(need);
      step *= multiplier;
    }
    const kindFor = (index: number) => (index === 0 ? "axis" : index % 5 === 0 ? "major" : "minor");
    const x: { pos: number; kind: string }[] = [];
    const y: { pos: number; kind: string }[] = [];
    const startX = Math.ceil(visibleMinX / step);
    const endX = Math.floor(visibleMaxX / step);
    for (let index = startX; index <= endX && x.length < 400; index += 1) {
      const pos = stageW / 2 + (index * step - view.centerX) * scale;
      if (pos >= -1 && pos <= stageW + 1) x.push({ pos, kind: kindFor(index) });
    }
    const startY = Math.ceil(visibleMinY / step);
    const endY = Math.floor(visibleMaxY / step);
    for (let index = startY; index <= endY && y.length < 400; index += 1) {
      const pos = stageH / 2 + (index * step - view.centerY) * scale;
      if (pos >= -1 && pos <= stageH + 1) y.push({ pos, kind: kindFor(index) });
    }
    return { x, y };
  });

  const previewWorldStyle = $derived.by(() => {
    const preview = validPreview;
    if (!preview) return "";
    const left = stageW / 2 + (preview.boundsLowMm[0] - preview.marginMm) * view.zoom - view.centerX * scale;
    const top = stageH / 2 + (preview.boundsLowMm[1] - preview.marginMm) * view.zoom - view.centerY * scale;
    const width = preview.viewBox[0] * view.zoom;
    const height = preview.viewBox[1] * view.zoom;
    return `left:${left}px;top:${top}px;width:${width}px;height:${height}px;`;
  });

  // Keep preview text readable at any zoom/piece size: scale font sizes in
  // user units so on-screen text keeps a constant pixel size (like point handles).
  $effect(() => {
    const svg = validPreview?.svg;
    const zoom = view.zoom;
    const layer = previewLayer;
    if (!svg || !layer || !Number.isFinite(zoom) || zoom <= 0) return;
    // Keep generated labels readable at any zoom, but leave free annotations at
    // their true physical size so they match library-computed bounds and exports.
    const textElements = (Array.from(layer.querySelectorAll("svg text")) as SVGTextElement[]).filter(
      (element) => !element.classList.contains("annotation"),
    );
    for (const element of textElements) {
      if (element.dataset.originalFontSize === undefined) {
        element.dataset.originalFontSize = element.getAttribute("font-size") ?? "";
      }
      const sizeMm = Number.parseFloat(element.dataset.originalFontSize);
      if (!Number.isFinite(sizeMm) || sizeMm <= 0) continue;
      const targetPx = sizeMm * DEFAULT_ZOOM;
      element.style.fontSize = `${targetPx / zoom}px`;
    }
    // The metadata block consists of several separate text lines whose original
    // baselines were spaced in millimetres. Scale their positions as a block by
    // the same factor as their fonts so the lines never collapse into each other.
    const metadata = textElements.filter((element) => element.classList.contains("piece-label"));
    if (metadata.length > 0) {
      for (const element of metadata) {
        if (element.dataset.originalX === undefined) {
          element.dataset.originalX = element.getAttribute("x") ?? "0";
          element.dataset.originalY = element.getAttribute("y") ?? "0";
        }
      }
      const scale = DEFAULT_ZOOM / zoom;
      const originals = metadata.map((element) => ({
        element,
        x: Number.parseFloat(element.dataset.originalX ?? "0"),
        y: Number.parseFloat(element.dataset.originalY ?? "0"),
      }));
      const centerX = originals.reduce((sum, item) => sum + item.x, 0) / originals.length;
      const centerY = originals.reduce((sum, item) => sum + item.y, 0) / originals.length;
      for (const item of originals) {
        item.element.setAttribute("x", String(centerX + (item.x - centerX) * scale));
        item.element.setAttribute("y", String(centerY + (item.y - centerY) * scale));
      }
    }
  });

  function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
  }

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

  function worldToScreenX(x: number): number {
    return stageW / 2 + (x - view.centerX) * scale;
  }

  function worldToScreenY(y: number): number {
    return stageH / 2 + (y - view.centerY) * scale;
  }

  function clientToLocal(clientX: number, clientY: number): { x: number; y: number } {
    const rect = stageEl?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  }

  function localToWorld(localX: number, localY: number): { x: number; y: number } {
    const currentScale = view.zoom * baseFactor;
    return {
      x: view.centerX + (localX - stageW / 2) / currentScale,
      y: view.centerY + (localY - stageH / 2) / currentScale,
    };
  }

  function clientToBase(clientX: number, clientY: number, snap: boolean | null = null): { x: number; y: number } {
    const local = clientToLocal(clientX, clientY);
    const world = localToWorld(local.x, local.y);
    let x = world.x;
    let y = world.y;
    const shouldSnap = snap === null ? snapToGrid : snap;
    if (shouldSnap && gridStep > 0) {
      x = Math.round(x / gridStep) * gridStep;
      y = Math.round(y / gridStep) * gridStep;
    }
    return { x: roundClean(x, 4), y: roundClean(y, 4) };
  }

  function fitToPoints(points: { x: number; y: number }[]): void {
    if (stageW < 1 || stageH < 1) return;
    if (points.length === 0) {
      view = { centerX: 0, centerY: 0, zoom: DEFAULT_ZOOM };
      return;
    }
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const widthMm = (maxX - minX) * baseFactor;
    const heightMm = (maxY - minY) * baseFactor;
    const padding = 76;
    const availableW = Math.max(80, stageW - 2 * padding);
    const availableH = Math.max(80, stageH - 2 * padding);
    let zoom: number;
    if (widthMm < 1e-6 && heightMm < 1e-6) {
      zoom = DEFAULT_ZOOM;
    } else {
      zoom = Math.min(
        widthMm > 1e-6 ? availableW / widthMm : Number.POSITIVE_INFINITY,
        heightMm > 1e-6 ? availableH / heightMm : Number.POSITIVE_INFINITY,
        FIT_MAX_ZOOM,
      );
    }
    view = {
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM),
    };
  }

  function fitPiece(): void {
    fitToPoints(displayWorldPoints);
  }

  function revealPoint(point: { x: number; y: number }): void {
    if (stageW < 1 || stageH < 1) return;
    const screenX = worldToScreenX(point.x);
    const screenY = worldToScreenY(point.y);
    if (
      screenX >= REVEAL_PAD &&
      screenX <= stageW - REVEAL_PAD &&
      screenY >= REVEAL_PAD &&
      screenY <= stageH - REVEAL_PAD
    ) {
      return;
    }
    const dx = Math.abs(point.x - view.centerX);
    const dy = Math.abs(point.y - view.centerY);
    const currentScale = view.zoom * baseFactor;
    const availableW = Math.max(80, stageW - 2 * REVEAL_PAD);
    const availableH = Math.max(80, stageH - 2 * REVEAL_PAD);
    let targetScale = currentScale;
    if (dx > 1e-9) targetScale = Math.min(targetScale, availableW / dx);
    if (dy > 1e-9) targetScale = Math.min(targetScale, availableH / dy);
    const nextZoom = clamp(targetScale / baseFactor, MIN_ZOOM, MAX_ZOOM);
    view = {
      centerX: (view.centerX + point.x) / 2,
      centerY: (view.centerY + point.y) / 2,
      zoom: nextZoom,
    };
  }

  function zoomBy(factor: number): void {
    const next = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    view = { ...view, zoom: next };
  }

  function handleWheel(event: WheelEvent): void {
    if (dragging || panning || objectDrag) return;
    event.preventDefault();
    if (!stageEl) return;
    const local = clientToLocal(event.clientX, event.clientY);
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    const factor = Math.exp(-delta * 0.0015);
    const nextZoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(nextZoom - view.zoom) < 1e-12) return;
    const world = localToWorld(local.x, local.y);
    const nextScale = nextZoom * baseFactor;
    view = {
      zoom: nextZoom,
      centerX: world.x - (local.x - stageW / 2) / nextScale,
      centerY: world.y - (local.y - stageH / 2) / nextScale,
    };
  }

  $effect(() => {
    const id = app.ui.selectedPieceId;
    if (id !== viewedPieceId) {
      viewedPieceId = id;
      pendingInitialFit = false;
      pendingRevealPointId = null;
      selectedPointId = null;
      selectedConnectionId = null;
      selectedAnnotationId = null;
      selectedSeamId = null;
      selectedHoleId = null;
      connectionDialogId = null;
      pointDialogId = null;
      annotationDialogId = null;
      seamDialogId = null;
      holeDialogId = null;
      objectGhost = null;
      objectDrag = null;
      lastPointerClick = null;
      connectionMode = false;
      activeMultiConnectionId = null;
      stopMeasureMode();
      if (nudgeTimer) {
        clearTimeout(nudgeTimer);
        nudgeTimer = null;
      }
      ghost = null;
      addPointMode = false;
      panning = null;
      dragging = null;
      if (!id) return;
      const definition = untrack(() => app.project.pieces.find((item) => item.id === id) ?? null);
      if (!definition || definition.points.length === 0) {
        // A blank piece starts at a stable default origin; adding points later
        // must not move the canvas.
        view = { centerX: 0, centerY: 0, zoom: DEFAULT_ZOOM };
        return;
      }
      const cached = untrack(() => app.pieceEvals[id]);
      if (cached && stageW > 1 && stageH > 1) {
        fitToPoints(cached.evaluatedPoints ?? []);
        return;
      }
      pendingInitialFit = true;
      pendingInitialFitRevision = untrack(() => app.revision);
    }
  });

  $effect(() => {
    if (!pendingInitialFit) return;
    const id = app.ui.selectedPieceId;
    if (!id) {
      pendingInitialFit = false;
      return;
    }
    if (app.revision !== pendingInitialFitRevision) {
      // The user edited before the first fit completed; do not jump later.
      pendingInitialFit = false;
      return;
    }
    if (stageW < 2 || stageH < 2) return;
    if (app.lastEvaluatedRevision < pendingInitialFitRevision) return;
    const evaluated = app.pieceEvals[id];
    if (!evaluated) return;
    fitToPoints(evaluated.evaluatedPoints ?? []);
    pendingInitialFit = false;
  });

  $effect(() => {
    const pointId = pendingRevealPointId;
    if (!pointId) return;
    const id = app.ui.selectedPieceId;
    if (!id) {
      pendingRevealPointId = null;
      return;
    }
    if (app.lastEvaluatedRevision < pendingRevealRevision) return;
    const point = app.pieceEvals[id]?.evaluatedPoints?.find((item) => item.id === pointId);
    pendingRevealPointId = null;
    if (point && stageW > 0 && stageH > 0) revealPoint(point);
  });

  $effect(() => {
    const revision = app.lastEvaluatedRevision;
    if (ghost && ghost.committedRevision !== null && revision >= ghost.committedRevision) {
      ghost = null;
    }
    if (objectGhost && objectGhost.committedRevision !== null && revision >= objectGhost.committedRevision) {
      objectGhost = null;
    }
  });

  // -------------------------------------------------------------- editing --

  function editPiece(fn: (draft: PieceDef) => void, options: EditOptions = {}): void {
    const id = app.ui.selectedPieceId;
    if (!id) return;
    app.edit((draft) => {
      const target = draft.pieces.find((item) => item.id === id);
      if (target) fn(target);
    }, options);
  }

  function addGlobalVariable(): void {
    app.edit((draft) => {
      draft.variables.push(mut.createVariable());
    });
  }

  function patchGlobalVariable(id: string, patch: Partial<{ name: string; expression: string }>): void {
    const key = Object.keys(patch)[0] ?? "value";
    if (patch.name !== undefined) {
      const nextName = patch.name;
      const current = app.project.variables.find((item) => item.id === id);
      const previous =
        lastValidGlobalNames.get(id) ??
        (current && isValidVariableName(current.name) ? current.name : "");
      const valid =
        isValidVariableName(nextName) &&
        !app.project.variables.some((item) => item.id !== id && item.name === nextName);
      app.edit(
        (draft) => {
          const variable = draft.variables.find((item) => item.id === id);
          if (!variable) return;
          if (valid && previous && previous !== nextName) {
            renameGlobalVariableReferences(draft, previous, nextName);
          }
          Object.assign(variable, patch);
        },
        { coalesce: `global-var:${id}:name` },
      );
      if (valid) lastValidGlobalNames.set(id, nextName);
      return;
    }
    app.edit(
      (draft) => {
        const variable = draft.variables.find((item) => item.id === id);
        if (variable) Object.assign(variable, patch);
      },
      { coalesce: `global-var:${id}:${key}` },
    );
  }

  function removeGlobalVariable(id: string): void {
    lastValidGlobalNames.delete(id);
    app.edit((draft) => {
      draft.variables = draft.variables.filter((item) => item.id !== id);
    });
  }

  function moveGlobalVariable(id: string, delta: number): void {
    app.edit((draft) => {
      const index = draft.variables.findIndex((item) => item.id === id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= draft.variables.length) return;
      const [item] = draft.variables.splice(index, 1);
      draft.variables.splice(target, 0, item);
    });
  }

  function patchLocalVariable(id: string, patch: Partial<{ name: string; expression: string }>): void {
    const key = Object.keys(patch)[0] ?? "value";
    const pieceId = app.ui.selectedPieceId;
    if (!pieceId) return;
    if (patch.name !== undefined) {
      const nextName = patch.name;
      const currentPiece = app.project.pieces.find((item) => item.id === pieceId);
      const mapKey = `${pieceId}:${id}`;
      const current = currentPiece?.localVariables.find((item) => item.id === id);
      const previous =
        lastValidLocalNames.get(mapKey) ??
        (current && isValidVariableName(current.name) ? current.name : "");
      const valid =
        isValidVariableName(nextName) &&
        !(currentPiece?.localVariables ?? []).some((item) => item.id !== id && item.name === nextName);
      editPiece(
        (draft) => {
          const variable = draft.localVariables.find((item) => item.id === id);
          if (!variable) return;
          if (valid && previous && previous !== nextName) {
            renameLocalVariableReferences(draft, previous, nextName);
          }
          Object.assign(variable, patch);
        },
        { coalesce: `local-var:${id}:name` },
      );
      if (valid) lastValidLocalNames.set(mapKey, nextName);
      return;
    }
    editPiece(
      (draft) => {
        const variable = draft.localVariables.find((item) => item.id === id);
        if (variable) Object.assign(variable, patch);
      },
      { coalesce: `local-var:${id}:${key}` },
    );
  }

  function moveLocalVariable(id: string, delta: number): void {
    editPiece((draft) => {
      const index = draft.localVariables.findIndex((item) => item.id === id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= draft.localVariables.length) return;
      const [item] = draft.localVariables.splice(index, 1);
      draft.localVariables.splice(target, 0, item);
    });
  }

  function addLocalVariable(): void {
    editPiece((draft) => {
      draft.localVariables.push(mut.createVariable());
    });
  }

  function removeLocalVariable(id: string): void {
    const pieceId = app.ui.selectedPieceId;
    if (pieceId) lastValidLocalNames.delete(`${pieceId}:${id}`);
    editPiece((draft) => {
      draft.localVariables = draft.localVariables.filter((item) => item.id !== id);
    });
  }

  function patchPiece(patch: Partial<Pick<PieceDef, "name" | "label">>, key: string): void {
    editPiece((draft) => Object.assign(draft, patch), { coalesce: `piece:${key}` });
  }

  function patchSettings(patch: Partial<PieceDef["settings"]>, key: string): void {
    editPiece((draft) => Object.assign(draft.settings, patch), { coalesce: `settings:${key}` });
  }

  function patchMetadata(patch: Partial<PieceDef["metadata"]>, key: string, raw = false): void {
    editPiece((draft) => Object.assign(draft.metadata, patch), raw ? {} : { coalesce: `metadata:${key}` });
  }

  function patchStart(patch: Partial<PieceDef["start"]>, key: string): void {
    editPiece((draft) => Object.assign(draft.start, patch), { coalesce: `start:${key}` });
  }

  function addPiece(): void {
    const snapshot = app.snapshot();
    const created = mut.createPiece(app.project.unit, mut.uniquePieceName(snapshot));
    app.edit((draft) => {
      draft.pieces.push(created);
    });
    app.selectPiece(created.id);
  }

  function duplicatePiece(): void {
    const snapshot = app.snapshot();
    const source = snapshot.pieces.find((item) => item.id === app.ui.selectedPieceId);
    if (!source) return;
    const copy = mut.duplicatePieceDefinition(source, snapshot);
    app.edit((draft) => {
      draft.pieces.push(copy);
    });
    app.selectPiece(copy.id);
    app.notify("Piece duplicated as an independent definition.", "success");
  }

  function deletePiece(): void {
    const id = app.ui.selectedPieceId;
    if (!id) return;
    const snapshot = app.snapshot();
    const index = snapshot.pieces.findIndex((item) => item.id === id);
    app.edit((draft) => mut.deletePieceFromProject(draft, id));
    const remaining = app.project.pieces;
    app.selectPiece(remaining[Math.min(index, remaining.length - 1)]?.id ?? null);
    app.notify("Piece removed. Undo restores it.", "info");
  }

  // --------------------------------------------------------------- points --

  function patchPoint(id: string, patch: Partial<PointDef>, key: string): void {
    editPiece(
      (draft) => {
        const point = draft.points.find((item) => item.id === id);
        if (point) Object.assign(point, patch);
      },
      { coalesce: `point:${id}:${key}` },
    );
    if ((key === "x" || key === "y") && !dragging) {
      pendingRevealPointId = id;
      pendingRevealRevision = app.revision;
    }
  }

  function pointIsReferenced(target: PieceDef, id: string): boolean {
    return (
      target.start.pointId === id ||
      target.connections.some((connection) => {
        const ids = connectionTargetIds(connection);
        return ids.includes(id) || connection.toPointId === id;
      })
    );
  }

  function removePoint(id: string): void {
    if (!piece) return;
    if (pointIsReferenced(piece, id)) {
      app.notify("This point is used as the start or a connection target. Change those references first.", "error");
      return;
    }
    editPiece((draft) => {
      draft.points = draft.points.filter((item) => item.id !== id);
    });
    if (selectedPointId === id) selectedPointId = null;
    if (ghost?.pointId === id) ghost = null;
  }

  function addPointAt(baseX: number, baseY: number): string | null {
    let createdId: string | null = null;
    editPiece((draft) => {
      const created = mut.createPoint(draft, cleanNumber(baseX), cleanNumber(baseY));
      draft.points.push(created);
      if (!draft.start.pointId || !draft.points.some((point) => point.id === draft.start.pointId)) {
        draft.start.pointId = created.id;
      }
      createdId = created.id;
    });
    return createdId;
  }

  function addDefaultPoint(): void {
    const id = addPointAt(0, 0);
    if (id) {
      selectedPointId = id;
      pendingRevealPointId = id;
      pendingRevealRevision = app.revision;
      app.notify("Point added at the origin. Drag it on the canvas or edit its coordinates.", "info");
    }
  }

  function addConnectionInDraft(
    draft: PieceDef,
    type: ConnectionType,
    targetId: string,
  ): { connectionId: string | null; appended: boolean; finished: boolean; duplicate: boolean } {
    if (!mut.isMultiPointConnection(type)) {
      const created = mut.createConnection(type, type === "close" ? null : targetId);
      draft.connections.push(created);
      return { connectionId: created.id, appended: false, finished: false, duplicate: false };
    }
    const last = draft.connections[draft.connections.length - 1];
    const lastIds = last ? connectionTargetIds(last) : [];
    if (
      last &&
      last.id === activeMultiConnectionId &&
      last.type === type &&
      !(type === "arc3" && lastIds.length >= 2)
    ) {
      if (lastIds[lastIds.length - 1] === targetId) {
        return { connectionId: last.id, appended: false, finished: false, duplicate: true };
      }
      const nextIds = [...lastIds, targetId];
      last.toPointIds = nextIds;
      last.toPointId = targetId;
      return {
        connectionId: last.id,
        appended: true,
        finished: type === "arc3" && nextIds.length >= 2,
        duplicate: false,
      };
    }
    const created = mut.createConnection(type, targetId);
    draft.connections.push(created);
    return { connectionId: created.id, appended: false, finished: false, duplicate: false };
  }

  function applyConnectionResult(
    type: ConnectionType,
    result: { connectionId: string | null; appended: boolean; finished: boolean; duplicate: boolean },
  ): void {
    if (result.duplicate) {
      app.notify("This point is already the last target of the current connection.", "info");
      return;
    }
    if (!mut.isMultiPointConnection(type)) {
      activeMultiConnectionId = null;
      return;
    }
    if (result.finished) {
      activeMultiConnectionId = null;
      return;
    }
    if (!result.appended && result.connectionId) {
      activeMultiConnectionId = result.connectionId;
    }
  }

  function addConnectionToTarget(targetId: string | null): void {
    if (!piece) return;
    const type = connectionType;
    if (type !== "close" && !targetId) return;
    let result = {
      connectionId: null as string | null,
      appended: false,
      finished: false,
      duplicate: false,
    };
    editPiece((draft) => {
      result = addConnectionInDraft(draft, type, targetId ?? "");
    });
    applyConnectionResult(type, result);
  }

  function toggleAddPointMode(): void {
    addPointMode = !addPointMode;
    if (addPointMode) {
      connectionMode = false;
      activeMultiConnectionId = null;
      seamDrawMode = false;
      seamDraftNodes = [];
      stopMeasureMode();
    }
  }

  // -------------------------------------------------------- internal seams --

  function cancelSeamDraw(): void {
    seamDrawMode = false;
    seamDraftNodes = [];
  }

  function finishSeamDraft(): void {
    if (seamDraftNodes.length < 2) {
      app.notify("An internal seam needs at least two points.", "error");
      return;
    }
    const points = seamDraftNodes.map((node) => ({ x: cleanNumber(node.x), y: cleanNumber(node.y) }));
    editPiece((draft) => {
      if (!draft.internalSeams) draft.internalSeams = [];
      draft.internalSeams.push(mut.createInternalSeam(points));
    });
    seamDrawMode = false;
    seamDraftNodes = [];
    app.markNextEvaluationImmediate();
    app.notify("Internal seam added. Edit its type, nodes and label in the inspector.", "success");
  }

  function toggleSeamDrawMode(): void {
    if (!piece) return;
    if (seamDrawMode) {
      if (seamDraftNodes.length >= 2) finishSeamDraft();
      else cancelSeamDraw();
      return;
    }
    seamDrawMode = true;
    seamDraftNodes = [];
    addPointMode = false;
    connectionMode = false;
    stopMeasureMode();
    activeMultiConnectionId = null;
  }

  // -------------------------------------------------------------- measure --

  function stopMeasureMode(): void {
    measureMode = false;
    measurePoints = [];
    measureHover = null;
    measureNotice = null;
  }

  function toggleMeasureMode(): void {
    if (!piece) return;
    if (measureMode) {
      stopMeasureMode();
      return;
    }
    measureMode = true;
    measureAlong = false;
    measurePoints = [];
    measureHover = null;
    measureNotice = null;
    addPointMode = false;
    connectionMode = false;
    activeMultiConnectionId = null;
    seamDrawMode = false;
    seamDraftNodes = [];
    selectedPointId = null;
    selectedConnectionId = null;
  }

  function setMeasureAlong(next: boolean): void {
    measureAlong = next;
    measureNotice = null;
  }

  function findMeasureSnap(clientX: number, clientY: number): MeasureAnchor {
    const local = clientToLocal(clientX, clientY);
    const world = localToWorld(local.x, local.y);
    const pointRadius = 13 / scale;
    let nearestPoint: WorldPoint | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const point of worldPoints) {
      const distance = Math.hypot(point.x - world.x, point.y - world.y);
      if (distance <= pointRadius && distance < nearestDistance) {
        nearestPoint = point;
        nearestDistance = distance;
      }
    }
    if (nearestPoint) {
      return {
        x: nearestPoint.x,
        y: nearestPoint.y,
        snap: "point",
        label: nearestPoint.name,
      };
    }
    const curveRadius = 10 / scale;
    const curve = nearestCurveSnap(measurePaths, world.x, world.y);
    if (curve && curve.distance <= curveRadius) {
      return {
        x: curve.x,
        y: curve.y,
        snap: "curve",
        label: curve.pathLabel,
        pathId: curve.pathId,
        along: curve.along,
      };
    }
    return { x: roundClean(world.x, 4), y: roundClean(world.y, 4), snap: "free" };
  }

  function addMeasureAnchor(anchor: MeasureAnchor): void {
    if (measureAlong) {
      if (anchor.snap === "free") {
        measureNotice = "Snap to a curve or a point on a curve to measure along it.";
        return;
      }
      if (measurePoints.length > 0) {
        const previous = measurePoints[measurePoints.length - 1];
        if (!measureAlongSegment(previous, anchor, measurePaths, 1e-3)) {
          measureNotice = "Those points are not on the same continuous curve.";
          return;
        }
      } else if (!anchorHasCurvePosition(anchor, measurePaths, 1e-3)) {
        measureNotice = "That point is not on a measurable curve.";
        return;
      }
    }
    measurePoints = [...measurePoints, anchor];
    measureNotice = null;
  }

  function undoMeasurePoint(): void {
    if (measurePoints.length === 0) return;
    measurePoints = measurePoints.slice(0, -1);
    measureNotice = null;
  }

  function clearMeasurement(): void {
    measurePoints = [];
    measureNotice = null;
  }

  function patchInternalSeam(id: string, patch: Partial<InternalSeamDef>, key: string): void {
    editPiece(
      (draft) => {
        if (!draft.internalSeams) draft.internalSeams = [];
        const seam = draft.internalSeams.find((item) => item.id === id);
        if (seam) Object.assign(seam, patch);
      },
      { coalesce: `internal-seam:${id}:${key}` },
    );
  }

  function removeInternalSeam(id: string): void {
    editPiece((draft) => {
      if (!draft.internalSeams) draft.internalSeams = [];
      draft.internalSeams = draft.internalSeams.filter((item) => item.id !== id);
    });
  }

  function toggleConnectionMode(): void {
    if (!piece) return;
    if (connectionMode) {
      connectionMode = false;
      activeMultiConnectionId = null;
      return;
    }
    if (piece.points.length === 0) {
      app.notify("Add at least one point first: enable “Add point” and click the canvas.", "error");
      return;
    }
    connectionMode = true;
    addPointMode = false;
    seamDrawMode = false;
    seamDraftNodes = [];
    stopMeasureMode();
    activeMultiConnectionId = null;
  }

  function cycleConnectionType(delta: number): void {
    const index = CONNECTION_TYPES.findIndex((option) => option.value === connectionType);
    const next = CONNECTION_TYPES[(index + delta + CONNECTION_TYPES.length) % CONNECTION_TYPES.length];
    if (next) connectionType = next.value;
  }

  function selectConnectionType(index: number): void {
    const option = CONNECTION_TYPES[index];
    if (option) connectionType = option.value;
  }

  function cycleSelectedPoint(delta: number): void {
    if (!piece || piece.points.length === 0) return;
    const current = piece.points.findIndex((point) => point.id === selectedPointId);
    const next =
      current < 0
        ? delta > 0
          ? 0
          : piece.points.length - 1
        : (current + delta + piece.points.length) % piece.points.length;
    selectedPointId = piece.points[next].id;
  }

  // ------------------------------------------------------- object mouse UX --

  function clearOtherSelections(keep?: "point" | "connection" | "annotation" | "seam" | "hole"): void {
    if (keep !== "point") selectedPointId = null;
    if (keep !== "connection") selectedConnectionId = null;
    if (keep !== "annotation") selectedAnnotationId = null;
    if (keep !== "seam") selectedSeamId = null;
    if (keep !== "hole") selectedHoleId = null;
  }

  function seamBaseNodes(seamId: string): { x: number; y: number }[] {
    if (!piece) return [];
    const index = (piece.internalSeams ?? []).findIndex((item) => item.id === seamId);
    if (index < 0) return [];
    if (objectGhost?.kind === "seam" && objectGhost.id === seamId) {
      return objectGhost.nodes.map((node) => ({ ...node }));
    }
    const evaluated = evaluation?.internalSeams?.find((item) => item.index === index);
    if (evaluated?.nodes?.length) {
      return evaluated.nodes.map((node) => ({ x: node.x, y: node.y }));
    }
    const def = piece.internalSeams[index];
    return def.nodes.map((node) => ({ x: Number(node.x) || 0, y: Number(node.y) || 0 }));
  }

  function holeBasePoints(holeId: string): { x: number; y: number }[] {
    if (!piece) return [];
    const index = piece.holes.findIndex((item) => item.id === holeId);
    if (index < 0) return [];
    if (objectGhost?.kind === "hole" && objectGhost.id === holeId) {
      return objectGhost.points.map((point) => ({ ...point }));
    }
    const evaluated = evaluation?.holes?.[index];
    if (evaluated?.polygonPoints?.length) {
      return evaluated.polygonPoints.map((point) => ({ x: point.x, y: point.y }));
    }
    const def = piece.holes[index];
    return def.points.map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 }));
  }

  function isDoublePointerClick(key: string, event: PointerEvent): boolean {
    const now = performance.now();
    const previous = lastPointerClick;
    const isDouble =
      previous !== null &&
      previous.key === key &&
      now - previous.time <= 450 &&
      Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 9;
    lastPointerClick = isDouble ? null : { key, time: now, x: event.clientX, y: event.clientY };
    return isDouble;
  }

  function startAnnotationDrag(event: PointerEvent, id: string, mode: "move" | "rotate" | "resize"): void {
    if (event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))) {
      startPan(event);
      return;
    }
    if (event.button !== 0) return;
    event.stopPropagation();
    const view = annotationViews.find((item) => item.id === id);
    if (!view) return;
    event.preventDefault();
    clearOtherSelections("annotation");
    selectedAnnotationId = id;
    if (mode === "move" && isDoublePointerClick(`annotation:${id}`, event)) {
      annotationDialogId = id;
      return;
    }
    const local = clientToLocal(event.clientX, event.clientY);
    const anchorSX = worldToScreenX(view.x);
    const anchorSY = worldToScreenY(view.y);
    const angle = (Math.atan2(local.y - anchorSY, local.x - anchorSX) * 180) / Math.PI;
    const distance = Math.max(1, Math.hypot(local.x - anchorSX, local.y - anchorSY));
    const pending =
      objectGhost?.kind === "annotation" && objectGhost.id === id
        ? objectGhost.committedRevision
        : null;
    objectDrag = {
      kind: "annotation",
      id,
      mode,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: view.x,
      startY: view.y,
      startSize: view.size,
      startRotation: view.rotation,
      startPointerAngle: angle,
      startDistance: distance,
      pendingCommittedRevision: pending,
    };
    objectGhost = {
      kind: "annotation",
      id,
      x: view.x,
      y: view.y,
      size: view.size,
      rotation: view.rotation,
      committedRevision: pending,
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function startPointsDrag(
    event: PointerEvent,
    kind: "seam" | "hole",
    id: string,
    nodeIndex: number | null,
  ): void {
    if (event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))) {
      startPan(event);
      return;
    }
    if (event.button !== 0) return;
    event.stopPropagation();
    const points = kind === "seam" ? seamBaseNodes(id) : holeBasePoints(id);
    if (points.length === 0) return;
    event.preventDefault();
    clearOtherSelections(kind);
    if (kind === "seam") selectedSeamId = id;
    else selectedHoleId = id;
    const clickKey = nodeIndex === null ? `${kind}:${id}` : `${kind}-node:${id}:${nodeIndex}`;
    if (isDoublePointerClick(clickKey, event)) {
      if (kind === "seam") seamDialogId = id;
      else holeDialogId = id;
      return;
    }
    const pending =
      objectGhost?.kind === kind && objectGhost.id === id ? objectGhost.committedRevision : null;
    objectDrag = {
      kind,
      id,
      mode: nodeIndex === null ? "move" : "node",
      nodeIndex: nodeIndex ?? -1,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPoints: points.map((point) => ({ ...point })),
      pendingCommittedRevision: pending,
    };
    objectGhost =
      kind === "seam"
        ? { kind: "seam", id, nodes: points.map((point) => ({ ...point })), committedRevision: pending }
        : { kind: "hole", id, points: points.map((point) => ({ ...point })), committedRevision: pending };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function handleObjectPointerMove(event: PointerEvent): boolean {
    if (!objectDrag || objectDrag.pointerId !== event.pointerId) return false;
    lastPointerClick = null;
    const dragState = objectDrag;
    if (dragState.kind === "annotation") {
      if (dragState.mode === "move") {
        let x = dragState.startX + (event.clientX - dragState.startClientX) / scale;
        let y = dragState.startY + (event.clientY - dragState.startClientY) / scale;
        if (snapToGrid && gridStep > 0) {
          x = Math.round(x / gridStep) * gridStep;
          y = Math.round(y / gridStep) * gridStep;
        }
        x = roundClean(x, 4);
        y = roundClean(y, 4);
        objectGhost = {
          kind: "annotation",
          id: dragState.id,
          x,
          y,
          size: dragState.startSize,
          rotation: dragState.startRotation,
          committedRevision: dragState.pendingCommittedRevision,
        };
      } else if (dragState.mode === "rotate") {
        const local = clientToLocal(event.clientX, event.clientY);
        const anchorSX = worldToScreenX(dragState.startX);
        const anchorSY = worldToScreenY(dragState.startY);
        const angle = (Math.atan2(local.y - anchorSY, local.x - anchorSX) * 180) / Math.PI;
        let rotation = dragState.startRotation + (angle - dragState.startPointerAngle);
        if (!event.shiftKey) rotation = Math.round(rotation / 15) * 15;
        rotation = roundClean(((rotation % 360) + 360) % 360, 4);
        objectGhost = {
          kind: "annotation",
          id: dragState.id,
          x: dragState.startX,
          y: dragState.startY,
          size: dragState.startSize,
          rotation,
          committedRevision: dragState.pendingCommittedRevision,
        };
      } else {
        const local = clientToLocal(event.clientX, event.clientY);
        const anchorSX = worldToScreenX(dragState.startX);
        const anchorSY = worldToScreenY(dragState.startY);
        const distance = Math.max(1, Math.hypot(local.x - anchorSX, local.y - anchorSY));
        const size = roundClean(Math.max(0.001, dragState.startSize * (distance / dragState.startDistance)), 4);
        objectGhost = {
          kind: "annotation",
          id: dragState.id,
          x: dragState.startX,
          y: dragState.startY,
          size,
          rotation: dragState.startRotation,
          committedRevision: dragState.pendingCommittedRevision,
        };
      }
      return true;
    }
    const points = dragState.startPoints.map((point) => ({ ...point }));
    if (dragState.mode === "move") {
      let dx = (event.clientX - dragState.startClientX) / scale;
      let dy = (event.clientY - dragState.startClientY) / scale;
      if (snapToGrid && gridStep > 0) {
        dx = Math.round(dx / gridStep) * gridStep;
        dy = Math.round(dy / gridStep) * gridStep;
      }
      for (const point of points) {
        point.x = roundClean(point.x + dx, 4);
        point.y = roundClean(point.y + dy, 4);
      }
    } else {
      const target = clientToBase(event.clientX, event.clientY, snapToGrid);
      if (points[dragState.nodeIndex]) {
        points[dragState.nodeIndex] = { x: target.x, y: target.y };
      }
    }
    objectGhost =
      dragState.kind === "seam"
        ? { kind: "seam", id: dragState.id, nodes: points, committedRevision: dragState.pendingCommittedRevision }
        : { kind: "hole", id: dragState.id, points, committedRevision: dragState.pendingCommittedRevision };
    return true;
  }

  function objectGhostChanged(ghost: NonNullable<typeof objectGhost>, dragState: NonNullable<typeof objectDrag>): boolean {
    if (ghost.kind === "annotation" && dragState.kind === "annotation") {
      return (
        Math.abs(ghost.x - dragState.startX) > 1e-9 ||
        Math.abs(ghost.y - dragState.startY) > 1e-9 ||
        Math.abs(ghost.size - dragState.startSize) > 1e-9 ||
        Math.abs(ghost.rotation - dragState.startRotation) > 1e-9
      );
    }
    if (ghost.kind === "seam" && dragState.kind === "seam") {
      return ghost.nodes.some((node, index) => {
        const start = dragState.startPoints[index];
        return !start || Math.abs(node.x - start.x) > 1e-9 || Math.abs(node.y - start.y) > 1e-9;
      });
    }
    if (ghost.kind === "hole" && dragState.kind === "hole") {
      return ghost.points.some((point, index) => {
        const start = dragState.startPoints[index];
        return !start || Math.abs(point.x - start.x) > 1e-9 || Math.abs(point.y - start.y) > 1e-9;
      });
    }
    return false;
  }

  function commitObjectGhost(ghost: NonNullable<typeof objectGhost>): void {
    app.markNextEvaluationImmediate();
    if (ghost.kind === "annotation") {
      editPiece((draft) => {
        const annotation = draft.annotations.find((item) => item.id === ghost.id);
        if (!annotation) return;
        annotation.x = cleanNumber(roundClean(ghost.x, 4));
        annotation.y = cleanNumber(roundClean(ghost.y, 4));
        annotation.size = cleanNumber(roundClean(ghost.size, 4));
        annotation.rotation = cleanNumber(roundClean(ghost.rotation, 4));
      });
    } else if (ghost.kind === "seam") {
      editPiece((draft) => {
        const seam = (draft.internalSeams ?? []).find((item) => item.id === ghost.id);
        if (!seam) return;
        seam.nodes = seam.nodes.map((node, index) => {
          const next = ghost.nodes[index];
          return next ? { ...node, x: cleanNumber(roundClean(next.x, 4)), y: cleanNumber(roundClean(next.y, 4)) } : node;
        });
      });
    } else {
      editPiece((draft) => {
        const hole = draft.holes.find((item) => item.id === ghost.id);
        if (!hole) return;
        hole.points = hole.points.map((point, index) => {
          const next = ghost.points[index];
          return next ? { ...point, x: cleanNumber(roundClean(next.x, 4)), y: cleanNumber(roundClean(next.y, 4)) } : point;
        });
      });
    }
    if (ghost.kind === "annotation") {
      objectGhost = { ...ghost, committedRevision: app.revision };
    } else if (ghost.kind === "seam") {
      objectGhost = { ...ghost, committedRevision: app.revision };
    } else {
      objectGhost = { ...ghost, committedRevision: app.revision };
    }
  }

  function handleObjectPointerUp(event: PointerEvent): boolean {
    if (!objectDrag || objectDrag.pointerId !== event.pointerId) return false;
    const finished = objectDrag;
    objectDrag = null;
    try {
      overlaySvg?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore already released capture.
    }
    const ghost = objectGhost;
    if (!ghost) return true;
    if (objectGhostChanged(ghost, finished)) commitObjectGhost(ghost);
    else if (ghost.committedRevision === null) objectGhost = null;
    return true;
  }

  function cancelObjectDrag(): boolean {
    if (!objectDrag && !objectGhost) return false;
    if (objectDrag) {
      try {
        overlaySvg?.releasePointerCapture?.(objectDrag.pointerId);
      } catch {
        // Ignore already released capture.
      }
    }
    objectDrag = null;
    objectGhost = null;
    return true;
  }

  function nudgeSelectedObject(dxBase: number, dyBase: number): boolean {
    if (!piece) return false;
    if (selectedAnnotationId) {
      const view = annotationViews.find((item) => item.id === selectedAnnotationId);
      if (!view) return false;
      app.markNextEvaluationImmediate();
      editPiece(
        (draft) => {
          const annotation = draft.annotations.find((item) => item.id === selectedAnnotationId);
          if (!annotation) return;
          annotation.x = cleanNumber(roundClean(view.x + dxBase, 4));
          annotation.y = cleanNumber(roundClean(view.y + dyBase, 4));
        },
        { coalesce: `annotation-nudge:${selectedAnnotationId}` },
      );
      return true;
    }
    if (selectedHoleId) {
      const base = holeBasePoints(selectedHoleId);
      if (base.length === 0) return false;
      app.markNextEvaluationImmediate();
      editPiece(
        (draft) => {
          const hole = draft.holes.find((item) => item.id === selectedHoleId);
          if (!hole) return;
          hole.points = hole.points.map((point, index) =>
            base[index]
              ? {
                  ...point,
                  x: cleanNumber(roundClean(base[index].x + dxBase, 4)),
                  y: cleanNumber(roundClean(base[index].y + dyBase, 4)),
                }
              : point,
          );
        },
        { coalesce: `hole-nudge:${selectedHoleId}` },
      );
      return true;
    }
    if (selectedSeamId) {
      const base = seamBaseNodes(selectedSeamId);
      if (base.length === 0) return false;
      app.markNextEvaluationImmediate();
      editPiece(
        (draft) => {
          const seam = (draft.internalSeams ?? []).find((item) => item.id === selectedSeamId);
          if (!seam) return;
          seam.nodes = seam.nodes.map((node, index) =>
            base[index]
              ? {
                  ...node,
                  x: cleanNumber(roundClean(base[index].x + dxBase, 4)),
                  y: cleanNumber(roundClean(base[index].y + dyBase, 4)),
                }
              : node,
          );
        },
        { coalesce: `seam-nudge:${selectedSeamId}` },
      );
      return true;
    }
    return false;
  }

  // ----------------------------------------------------------- coordinates --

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
      return;
    }
    if (event.button !== 0) return;
    clearOtherSelections();
    if (measureMode) {
      addMeasureAnchor(findMeasureSnap(event.clientX, event.clientY));
      return;
    }
    if (seamDrawMode) {
      if (event.detail >= 2 && seamDraftNodes.length >= 2) {
        finishSeamDraft();
        return;
      }
      const coords = clientToBase(event.clientX, event.clientY);
      seamDraftNodes = [...seamDraftNodes, { x: roundClean(coords.x, 4), y: roundClean(coords.y, 4) }];
      return;
    }
    if (connectionMode) {
      if (connectionType === "close") return;
      const coords = clientToBase(event.clientX, event.clientY);
      const type = connectionType;
      let createdPointId: string | null = null;
      let result = {
        connectionId: null as string | null,
        appended: false,
        finished: false,
        duplicate: false,
      };
      editPiece((draft) => {
        const created = mut.createPoint(draft, cleanNumber(coords.x), cleanNumber(coords.y));
        draft.points.push(created);
        if (!draft.start.pointId || !draft.points.some((point) => point.id === draft.start.pointId)) {
          draft.start.pointId = created.id;
        }
        createdPointId = created.id;
        result = addConnectionInDraft(draft, type, created.id);
      });
      applyConnectionResult(type, result);
      if (createdPointId) {
        selectedPointId = createdPointId;
        app.notify(
          result.appended ? "Point created and added to the current connection." : "Point created and connection added.",
          "info",
        );
      }
      return;
    }
    if (addPointMode) {
      const coords = clientToBase(event.clientX, event.clientY);
      const id = addPointAt(coords.x, coords.y);
      if (id) selectedPointId = id;
      return;
    }
  }

  function flushPendingGhost(): void {
    if (nudgeTimer) {
      clearTimeout(nudgeTimer);
      nudgeTimer = null;
    }
    if (!dragging && ghost && ghost.committedRevision === null) {
      const authoritative = worldPoints.find((item) => item.id === ghost!.pointId);
      if (
        authoritative &&
        Math.abs(ghost.x - authoritative.x) < 1e-9 &&
        Math.abs(ghost.y - authoritative.y) < 1e-9
      ) {
        ghost = null;
        return;
      }
      commitGhostPoint(ghost, `point-nudge:${ghost.pointId}`);
    }
  }

  function handlePointPointerDown(event: PointerEvent, pointId: string): void {
    if (event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))) {
      startPan(event);
      return;
    }
    event.stopPropagation();
    if (event.button !== 0) return;
    flushPendingGhost();
    if (connectionMode) {
      selectedPointId = pointId;
      addConnectionToTarget(pointId);
      return;
    }
    const point = displayWorldPoints.find((item) => item.id === pointId);
    if (!point) return;
    clearOtherSelections("point");
    selectedPointId = pointId;
    if (isDoublePointerClick(`point:${pointId}`, event)) {
      pointDialogId = pointId;
      event.preventDefault();
      return;
    }
    event.preventDefault();
    const currentScale = scale;
    const halfW = stageW / 2 / currentScale - DRAG_EDGE_INSET / currentScale;
    const halfH = stageH / 2 / currentScale - DRAG_EDGE_INSET / currentScale;
    dragging = {
      pointId,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startBaseX: point.x,
      startBaseY: point.y,
      scale: currentScale,
      minX: view.centerX - Math.max(0, halfW),
      maxX: view.centerX + Math.max(0, halfW),
      minY: view.centerY - Math.max(0, halfH),
      maxY: view.centerY + Math.max(0, halfH),
    };
    ghost = { pointId, x: point.x, y: point.y, committedRevision: null };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (panning && panning.pointerId === event.pointerId) {
      const currentScale = view.zoom * baseFactor;
      view = {
        ...view,
        centerX: panning.startCenterX - (event.clientX - panning.startClientX) / currentScale,
        centerY: panning.startCenterY - (event.clientY - panning.startClientY) / currentScale,
      };
      return;
    }
    if (handleObjectPointerMove(event)) return;
    if (measureMode) {
      measureHover = findMeasureSnap(event.clientX, event.clientY);
      return;
    }
    if (!dragging || dragging.pointerId !== event.pointerId) return;
    let x = dragging.startBaseX + (event.clientX - dragging.startClientX) / dragging.scale;
    let y = dragging.startBaseY + (event.clientY - dragging.startClientY) / dragging.scale;
    if (snapToGrid && gridStep > 0) {
      x = Math.round(x / gridStep) * gridStep;
      y = Math.round(y / gridStep) * gridStep;
    }
    // A mouse drag cannot leave the visible canvas; pan or zoom out instead.
    x = clamp(x, dragging.minX, dragging.maxX);
    y = clamp(y, dragging.minY, dragging.maxY);
    const nx = roundClean(x, 4);
    const ny = roundClean(y, 4);
    if (!ghost || ghost.pointId !== dragging.pointId || ghost.x !== nx || ghost.y !== ny) {
      lastPointerClick = null;
      ghost = { pointId: dragging.pointId, x: nx, y: ny, committedRevision: null };
    }
  }

  function releasePointerCapture(event: PointerEvent): void {
    try {
      overlaySvg?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture may already have been released.
    }
  }

  function commitGhostPoint(
    current: { pointId: string; x: number; y: number },
    coalesceKey: string | null,
  ): void {
    const x = roundClean(current.x, 4);
    const y = roundClean(current.y, 4);
    const xText = cleanNumber(x);
    const yText = cleanNumber(y);
    app.markNextEvaluationImmediate();
    editPiece(
      (draft) => {
        const point = draft.points.find((item) => item.id === current.pointId);
        if (point) {
          point.x = xText;
          point.y = yText;
        }
      },
      coalesceKey ? { coalesce: coalesceKey } : {},
    );
    ghost = {
      pointId: current.pointId,
      x,
      y,
      committedRevision: app.revision,
    };
  }

  function handlePointerUp(event: PointerEvent): void {
    if (panning && panning.pointerId === event.pointerId) {
      releasePointerCapture(event);
      panning = null;
      return;
    }
    if (handleObjectPointerUp(event)) return;
    if (!dragging || dragging.pointerId !== event.pointerId) return;
    releasePointerCapture(event);
    const finished = dragging;
    dragging = null;
    if (ghost && ghost.pointId === finished.pointId) {
      if (
        Math.abs(ghost.x - finished.startBaseX) > 1e-9 ||
        Math.abs(ghost.y - finished.startBaseY) > 1e-9
      ) {
        commitGhostPoint(ghost, null);
      } else {
        ghost = null;
      }
    }
  }

  function scheduleNudgeCommit(): void {
    if (nudgeTimer) clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => {
      nudgeTimer = null;
      if (!ghost || ghost.committedRevision !== null) return;
      const authoritative = worldPoints.find((item) => item.id === ghost!.pointId);
      if (
        authoritative &&
        Math.abs(ghost.x - authoritative.x) < 1e-9 &&
        Math.abs(ghost.y - authoritative.y) < 1e-9
      ) {
        ghost = null;
        return;
      }
      commitGhostPoint(ghost, `point-nudge:${ghost.pointId}`);
    }, 180);
  }

  function moveSelectedPointBy(dxBase: number, dyBase: number): void {
    if (!selectedPointId) return;
    const base =
      ghost && ghost.pointId === selectedPointId
        ? ghost
        : worldPoints.find((item) => item.id === selectedPointId);
    if (!base) return;
    const currentScale = scale;
    const halfW = Math.max(0, stageW / 2 / currentScale - DRAG_EDGE_INSET / currentScale);
    const halfH = Math.max(0, stageH / 2 / currentScale - DRAG_EDGE_INSET / currentScale);
    const x = roundClean(clamp(base.x + dxBase, view.centerX - halfW, view.centerX + halfW), 4);
    const y = roundClean(clamp(base.y + dyBase, view.centerY - halfH, view.centerY + halfH), 4);
    if (Math.abs(x - base.x) < 1e-9 && Math.abs(y - base.y) < 1e-9) return;
    ghost = { pointId: selectedPointId, x, y, committedRevision: null };
    scheduleNudgeCommit();
  }

  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    if (connectionDialogId || pointDialogId || annotationDialogId || seamDialogId || holeDialogId) {
      if (event.key === "Escape") {
        event.preventDefault();
        connectionDialogId = null;
        pointDialogId = null;
        annotationDialogId = null;
        seamDialogId = null;
        holeDialogId = null;
      }
      return;
    }
    if (hasOpenModal()) return;
    if (event.key === "Escape") {
      let handled = false;
      if (measureMode) {
        stopMeasureMode();
        handled = true;
      }
      if (seamDrawMode) {
        cancelSeamDraw();
        handled = true;
      }
      if (connectionMode) {
        connectionMode = false;
        activeMultiConnectionId = null;
        handled = true;
      }
      if (addPointMode) {
        addPointMode = false;
        handled = true;
      }
      if (nudgeTimer) {
        clearTimeout(nudgeTimer);
        nudgeTimer = null;
        handled = true;
      }
      if (dragging) {
        try {
          overlaySvg?.releasePointerCapture?.(dragging.pointerId);
        } catch {
          // Ignore already released capture.
        }
        dragging = null;
        handled = true;
      }
      if (ghost && ghost.committedRevision === null) {
        ghost = null;
        handled = true;
      }
      if (cancelObjectDrag()) handled = true;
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
      fitPiece();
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
    if (plain && !event.shiftKey && lower === "m") {
      event.preventDefault();
      toggleMeasureMode();
      return;
    }
    if (seamDrawMode && key === "Enter") {
      event.preventDefault();
      finishSeamDraft();
      return;
    }
    if (plain && !event.shiftKey && key === "[") {
      event.preventDefault();
      cycleSelectedPoint(-1);
      return;
    }
    if (plain && !event.shiftKey && key === "]") {
      event.preventDefault();
      cycleSelectedPoint(1);
      return;
    }

    if (key === "Enter" && connectionMode && activeMultiConnectionId) {
      event.preventDefault();
      activeMultiConnectionId = null;
      app.notify("Connection finished. Click another point to start a new one.", "info");
      return;
    }
    if (plain && (key === "Delete" || key === "Backspace")) {
      if (measureMode) {
        event.preventDefault();
        undoMeasurePoint();
        return;
      }
      if (selectedConnectionId) {
        event.preventDefault();
        removeConnection(selectedConnectionId);
        return;
      }
      if (selectedAnnotationId) {
        event.preventDefault();
        const id = selectedAnnotationId;
        selectedAnnotationId = null;
        removeAnnotation(id);
        return;
      }
      if (selectedHoleId) {
        event.preventDefault();
        const id = selectedHoleId;
        selectedHoleId = null;
        removeHole(id);
        return;
      }
      if (selectedSeamId) {
        event.preventDefault();
        const id = selectedSeamId;
        selectedSeamId = null;
        removeInternalSeam(id);
        return;
      }
      if (selectedPointId) {
        event.preventDefault();
        removePoint(selectedPointId);
        return;
      }
    }

    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const direction = directions[key];
    if (direction) {
      if (!piece) return;
      const baseStep = Number.isFinite(gridStep) && gridStep > 0 ? gridStep : 1;
      const step = baseStep * (event.ctrlKey || event.metaKey ? 0.1 : 1);
      if (selectedPointId) {
        event.preventDefault();
        moveSelectedPointBy(direction[0] * step, direction[1] * step);
        return;
      }
      if (nudgeSelectedObject(direction[0] * step, direction[1] * step)) {
        event.preventDefault();
        return;
      }
      return;
    }

    if (!piece) return;
    if (plain && !event.shiftKey && lower === "p") {
      event.preventDefault();
      toggleAddPointMode();
      return;
    }
    if (plain && event.shiftKey && lower === "p") {
      event.preventDefault();
      addDefaultPoint();
      return;
    }
    if (plain && !event.shiftKey && lower === "c") {
      event.preventDefault();
      toggleConnectionMode();
      return;
    }
    if (plain && !event.shiftKey && lower === "t") {
      event.preventDefault();
      cycleConnectionType(1);
      return;
    }
    if (plain && event.shiftKey && lower === "t") {
      event.preventDefault();
      cycleConnectionType(-1);
      return;
    }
    // Use the physical key code so digits work on layouts where a digit
    // requires Shift (e.g. Czech) as well as on English keyboards and numpads.
    const digitMatch = /^(?:Digit|Numpad)([0-9])$/.exec(event.code);
    const digitValue = digitMatch ? Number(digitMatch[1]) : /^[0-9]$/.test(key) ? Number(key) : null;
    if (plain && digitValue !== null) {
      const index = digitValue === 0 ? CONNECTION_TYPES.length - 1 : digitValue - 1;
      if (index >= 0 && index < CONNECTION_TYPES.length) {
        event.preventDefault();
        selectConnectionType(index);
        return;
      }
    }
    if (plain && event.shiftKey && lower === "n") {
      event.preventDefault();
      addPiece();
      return;
    }
    if (plain && event.shiftKey && lower === "d") {
      event.preventDefault();
      duplicatePiece();
      return;
    }
    if (plain && event.shiftKey && lower === "a") {
      event.preventDefault();
      addAnnotation();
      return;
    }
  }

  function stepExpressionInput(event: KeyboardEvent, apply: (value: string) => void): void {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const input = event.currentTarget as HTMLInputElement | null;
    const text = (input?.value ?? "").trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) return;
    const current = Number(text);
    if (!Number.isFinite(current)) return;
    event.preventDefault();
    const baseStep = Number.isFinite(gridStep) && gridStep > 0 ? gridStep : 1;
    const step = baseStep * (event.ctrlKey || event.metaKey ? 0.1 : 1) * (event.key === "ArrowUp" ? 1 : -1);
    apply(cleanNumber(roundClean(current + step, 6)));
  }

  function detailsSectionByTitle(title: string): HTMLElement | null {
    const sections = Array.from(document.querySelectorAll<HTMLElement>("details.section"));
    return (
      sections.find((item) =>
        (item.querySelector("summary")?.textContent ?? "").toLowerCase().includes(title.toLowerCase()),
      ) ?? null
    );
  }

  function findFieldByLabel(container: HTMLElement | null, text: string): HTMLElement | null {
    if (!container) return null;
    const fields = Array.from(container.querySelectorAll<HTMLElement>(".field"));
    const lowered = text.toLowerCase();
    for (const field of fields) {
      const label = field.querySelector("label, .field-label");
      if ((label?.textContent ?? "").toLowerCase().includes(lowered)) {
        return (
          field.querySelector<HTMLElement>("input, select, textarea, button") ?? field
        );
      }
    }
    return null;
  }

  function focusPieceIssue(path: string): void {
    if (!piece) return;
    const tokens = tokenizePath(path);
    const head = typeof tokens[0] === "string" ? tokens[0] : "";
    let target: HTMLElement | null = null;
    if (head === "points" && typeof tokens[1] === "number") {
      const field = tokens[2];
      const aria =
        field === "x"
          ? "Point x expression"
          : field === "y"
            ? "Point y expression"
            : field === "name"
              ? "Point name"
              : null;
      if (aria) {
        target = document.querySelectorAll<HTMLInputElement>(`input[aria-label="${aria}"]`)[tokens[1]] ?? null;
      }
    } else if (head === "connections" && typeof tokens[1] === "number") {
      const card =
        detailsSectionByTitle("Connections")?.querySelectorAll<HTMLElement>(".connection-editor")[tokens[1]] ?? null;
      const field = typeof tokens[2] === "string" ? tokens[2] : "";
      const labels: Record<string, string> = {
        type: "Type",
        allowance: "Allowance",
        sag: "Sag",
        split: "Split",
        bendRadius: "Bend radius",
        tension: "Tension",
        arcRadius: "Radius",
        cornerRadius: "Corner radius",
        cornerAllowance: "Corner allowance",
        label: "Label",
        toPointId: "Target point",
      };
      target = (labels[field] ? findFieldByLabel(card, labels[field]) : null) ?? card;
    } else if (head === "internalSeams" && typeof tokens[1] === "number") {
      const card =
        detailsSectionByTitle("Internal seams")?.querySelectorAll<HTMLElement>(".internal-seam-card")[tokens[1]] ?? null;
      if (card && tokens[2] === "nodes" && typeof tokens[3] === "number") {
        const field = tokens[4] === "y" ? "y" : "x";
        target =
          card.querySelector<HTMLInputElement>(`input[aria-label="Seam node ${tokens[3] + 1} ${field}"]`) ?? card;
      } else {
        const labels: Record<string, string> = {
          label: "Label",
          kind: "Type",
          bendRadius: "Bend radius",
          tension: "Tension",
          sag: "Sag",
          arcRadius: "Radius",
        };
        const field = typeof tokens[2] === "string" ? tokens[2] : "";
        target = (labels[field] ? findFieldByLabel(card, labels[field]) : null) ?? card;
      }
    } else if (head === "holes" && typeof tokens[1] === "number") {
      const card = detailsSectionByTitle("Holes")?.querySelectorAll<HTMLElement>(".card")[tokens[1]] ?? null;
      if (card && tokens[2] === "points" && typeof tokens[3] === "number") {
        const field = tokens[4] === "y" ? "y" : "x";
        const inputs = card.querySelectorAll<HTMLInputElement>(`input[aria-label="Hole point ${field}"]`);
        target = inputs[tokens[3]] ?? card;
      } else {
        const labels: Record<string, string> = {
          label: "Label",
          allowance: "Allowance override",
          kind: "Contour kind",
          joinStyle: "Join style override",
          miterLimit: "Miter limit override",
        };
        const field = typeof tokens[2] === "string" ? tokens[2] : "";
        target = (labels[field] ? findFieldByLabel(card, labels[field]) : null) ?? card;
      }
    } else if (head === "annotations" && typeof tokens[1] === "number") {
      const card =
        detailsSectionByTitle("Free annotations")?.querySelectorAll<HTMLElement>(".card")[tokens[1]] ?? null;
      if (card) {
        const field = typeof tokens[2] === "string" ? tokens[2] : "";
        if (field === "text") target = card.querySelector<HTMLElement>("input.grow");
        else if (field === "size") target = card.querySelectorAll<HTMLElement>("input.mono")[2] ?? card;
        else if (field === "rotation") target = card.querySelectorAll<HTMLElement>("input.mono")[3] ?? card;
        else if (field === "x") target = card.querySelectorAll<HTMLElement>("input.mono")[0] ?? card;
        else if (field === "y") target = card.querySelectorAll<HTMLElement>("input.mono")[1] ?? card;
        else target = card;
      }
    } else if (head === "operations" && typeof tokens[1] === "number") {
      target =
        detailsSectionByTitle("Post-build operations")?.querySelectorAll<HTMLElement>(".card")[tokens[1]] ?? null;
    } else if (head === "localVariables" && typeof tokens[1] === "number") {
      const section = detailsSectionByTitle("Local variables");
      const rows = section ? Array.from(section.querySelectorAll<HTMLElement>(".row")).filter((row) => row.querySelector('input[aria-label="Variable name"]')) : [];
      target = rows[tokens[1]] ?? section;
    } else if (head === "settings") {
      const field = typeof tokens[1] === "string" ? tokens[1] : "";
      const ids: Record<string, string> = {
        miterLimit: "#piece-miter",
        tolerance: "#piece-tolerance",
        joinStyle: "#piece-join",
        offsetSide: "#piece-offset",
        miterUnequalAllowances: "#piece-miter-unequal",
      };
      target = document.querySelector<HTMLElement>(ids[field] ?? "");
    } else if (head === "start") {
      const field = typeof tokens[1] === "string" ? tokens[1] : "";
      const ids: Record<string, string> = {
        pointId: "#start-point",
        cornerRadius: "#start-radius",
        cornerAllowance: "#start-allowance",
      };
      target = document.querySelector<HTMLElement>(ids[field] ?? "");
    } else if (head === "metadata") {
      const field = typeof tokens[1] === "string" ? tokens[1] : "";
      const ids: Record<string, string> = {
        qty: "#piece-qty",
        quantity: "#piece-quantity",
        material: "#piece-material",
        note: "#piece-note",
        grainline: "#piece-grainline",
      };
      target = document.querySelector<HTMLElement>(ids[field] ?? "");
    } else if (head === "name") {
      target = document.querySelector<HTMLElement>("#piece-name");
    } else if (head === "label") {
      target = document.querySelector<HTMLElement>("#piece-label");
    }
    if (target) revealIssueElement(target);
  }

  // ---------------------------------------------------------- connections --

  function patchConnection(id: string, patch: Partial<ConnectionDef>, key: string): void {
    editPiece(
      (draft) => {
        const connection = draft.connections.find((item) => item.id === id);
        if (connection) Object.assign(connection, patch);
      },
      { coalesce: `connection:${id}:${key}` },
    );
  }

  function changeConnectionType(id: string, type: ConnectionType): void {
    editPiece((draft) => {
      const connection = draft.connections.find((item) => item.id === id);
      if (!connection) return;
      const existingTargets = connectionTargetIds(connection);
      const previousType = connection.type;
      connection.type = type;
      if (type === "close") {
        connection.toPointId = null;
        connection.toPointIds = [];
        connection.cornerRadius = "";
        connection.cornerAllowance = "";
        connection.sag = "";
        connection.split = "";
      } else {
        if (mut.isMultiPointConnection(type)) {
          let nextTargets = existingTargets;
          if (type === "arc3" && nextTargets.length > 2) nextTargets = nextTargets.slice(0, 2);
          connection.toPointIds = nextTargets;
          connection.toPointId = nextTargets.length > 0 ? nextTargets[nextTargets.length - 1] : null;
          if (type === "polyline" && !(connection.bendRadius ?? "").trim()) connection.bendRadius = "0";
          if (type === "spline" && !(connection.tension ?? "").trim()) connection.tension = "0.5";
        } else {
          const finalTarget = existingTargets.length > 0
            ? existingTargets[existingTargets.length - 1]
            : connection.toPointId;
          connection.toPointId = finalTarget ?? null;
          connection.toPointIds = [];
          if (type === "arc") {
            if (!connection.arcSide) connection.arcSide = "left";
            if (connection.arcLarge === undefined) connection.arcLarge = false;
            if (connection.arcRadius === undefined) connection.arcRadius = "";
          }
        }
        if ((type === "parabola" || type === "catenary") && !connection.sag.trim()) connection.sag = "1";
        if (type === "biarc" && !connection.split.trim()) connection.split = "0.5";
      }
      if (id === activeMultiConnectionId && previousType !== type) activeMultiConnectionId = null;
    });
  }

  function removeConnection(id: string): void {
    editPiece((draft) => {
      draft.connections = draft.connections.filter((item) => item.id !== id);
    });
    if (connectionDialogId === id) connectionDialogId = null;
    if (selectedConnectionId === id) selectedConnectionId = null;
    if (activeMultiConnectionId === id) activeMultiConnectionId = null;
  }

  function moveConnection(index: number, delta: number): void {
    editPiece((draft) => {
      const target = index + delta;
      if (target < 0 || target >= draft.connections.length) return;
      const [item] = draft.connections.splice(index, 1);
      draft.connections.splice(target, 0, item);
    });
  }

  function addNotch(connectionId: string): void {
    editPiece((draft) => {
      const connection = draft.connections.find((item) => item.id === connectionId);
      if (connection) connection.notches.push(mut.createNotch("at"));
    });
  }

  function patchNotch(connectionId: string, notchId: string, patch: Partial<{ mode: "at" | "distance"; value: string; label: string }>, key: string): void {
    editPiece(
      (draft) => {
        const connection = draft.connections.find((item) => item.id === connectionId);
        const notch = connection?.notches.find((item) => item.id === notchId);
        if (notch) Object.assign(notch, patch);
      },
      { coalesce: `notch:${notchId}:${key}` },
    );
  }

  function removeNotch(connectionId: string, notchId: string): void {
    editPiece((draft) => {
      const connection = draft.connections.find((item) => item.id === connectionId);
      if (connection) connection.notches = connection.notches.filter((item) => item.id !== notchId);
    });
  }

  // ---------------------------------------------------------------- holes --

  function addHole(kind: "polygon" | "piece"): void {
    editPiece((draft) => {
      const hole = mut.createHole(app.project.unit, kind);
      const outline = evaluation?.outlineBoundsMm ?? evaluation?.boundsMm;
      if (kind === "polygon" && outline) {
        const [x0, y0, x1, y1] = outline;
        const centerX = (x0 + x1) / 2 / baseFactor;
        const centerY = (y0 + y1) / 2 / baseFactor;
        for (const point of hole.points) {
          point.x = cleanNumber(Number(point.x) + centerX);
          point.y = cleanNumber(Number(point.y) + centerY);
        }
      }
      draft.holes.push(hole);
    });
  }

  function patchHole(id: string, patch: Partial<HoleDef>, key: string): void {
    editPiece(
      (draft) => {
        const hole = draft.holes.find((item) => item.id === id);
        if (hole) Object.assign(hole, patch);
      },
      { coalesce: `hole:${id}:${key}` },
    );
  }

  function changeHoleKind(id: string, kind: "polygon" | "piece"): void {
    editPiece((draft) => {
      const hole = draft.holes.find((item) => item.id === id);
      if (!hole) return;
      hole.kind = kind;
      if (kind === "piece") {
        hole.points = [];
        hole.pieceId = null;
      } else {
        hole.pieceId = null;
        if (hole.points.length === 0) hole.points = mut.createHole(app.project.unit, "polygon").points;
      }
    });
  }

  function addHolePoint(holeId: string): void {
    editPiece(
      (draft) => {
        const hole = draft.holes.find((item) => item.id === holeId);
        if (hole) hole.points.push({ id: mut.createHole(app.project.unit, "polygon").points[0].id, x: "0", y: "0" });
      },
      { history: true },
    );
  }

  function patchHolePoint(holeId: string, pointId: string, patch: Partial<{ x: string; y: string }>, key: string): void {
    editPiece(
      (draft) => {
        const hole = draft.holes.find((item) => item.id === holeId);
        const point = hole?.points.find((item) => item.id === pointId);
        if (point) Object.assign(point, patch);
      },
      { coalesce: `hole-point:${pointId}:${key}` },
    );
  }

  function removeHolePoint(holeId: string, pointId: string): void {
    editPiece((draft) => {
      const hole = draft.holes.find((item) => item.id === holeId);
      if (hole) hole.points = hole.points.filter((item) => item.id !== pointId);
    });
  }

  function removeHole(id: string): void {
    editPiece((draft) => {
      draft.holes = draft.holes.filter((item) => item.id !== id);
    });
  }

  // ----------------------------------------------------------- operations --

  function edgeOptions(current?: number): { index: number; label: string }[] {
    const options = (evaluation?.edges ?? []).map((edge) => ({
      index: edge.index,
      label: `${edge.letter} (e${edge.index})${edge.label ? ` — ${edge.label}` : ""} · ${formatLength(edge.lengthMm, displayUnit, 1)}`,
    }));
    if (current !== undefined && !options.some((item) => item.index === current)) {
      options.push({ index: current, label: `Edge ${current} (not built yet)` });
    }
    if (options.length === 0) options.push({ index: current ?? 0, label: `Edge ${current ?? 0} (not built yet)` });
    return options;
  }

  function addOperation(): void {
    editPiece((draft) => {
      draft.operations.push(mut.createOperation(newOperationType, 0));
    });
  }

  function patchOperation(id: string, patch: Record<string, unknown>, key: string): void {
    editPiece(
      (draft) => {
        const operation = draft.operations.find((item) => item.id === id);
        if (operation) Object.assign(operation, patch);
      },
      { coalesce: `operation:${id}:${key}` },
    );
  }

  function changeOperationType(id: string, type: OperationType): void {
    editPiece((draft) => {
      const index = draft.operations.findIndex((item) => item.id === id);
      if (index < 0) return;
      const current = draft.operations[index];
      const edge = "edge" in current ? current.edge : 0;
      draft.operations[index] = mut.createOperation(type, edge);
    });
  }

  function removeOperation(id: string): void {
    editPiece((draft) => {
      draft.operations = draft.operations.filter((item) => item.id !== id);
    });
  }

  function moveOperation(index: number, delta: number): void {
    editPiece((draft) => {
      const target = index + delta;
      if (target < 0 || target >= draft.operations.length) return;
      const [item] = draft.operations.splice(index, 1);
      draft.operations.splice(target, 0, item);
    });
  }

  // ---------------------------------------------------------- annotations --

  function addAnnotation(): void {
    editPiece((draft) => {
      draft.annotations.push(mut.createAnnotation(app.project.unit));
    });
  }

  function patchAnnotation(id: string, patch: Record<string, unknown>, key: string): void {
    editPiece(
      (draft) => {
        const annotation = draft.annotations.find((item) => item.id === id);
        if (annotation) Object.assign(annotation, patch);
      },
      { coalesce: `annotation:${id}:${key}` },
    );
  }

  function removeAnnotation(id: string): void {
    editPiece((draft) => {
      draft.annotations = draft.annotations.filter((item) => item.id !== id);
    });
  }

  // ---------------------------------------------------------------- seams --

  function addSeam(): void {
    const seam = mut.createSeamCheck(app.snapshot(), app.ui.selectedPieceId ?? undefined);
    app.edit((draft) => {
      draft.seams.push(seam);
    });
  }

  function patchSeam(id: string, patch: Record<string, unknown>, key: string): void {
    app.edit(
      (draft) => {
        const seam = draft.seams.find((item) => item.id === id);
        if (seam) Object.assign(seam, patch);
      },
      { coalesce: `seam:${id}:${key}` },
    );
  }

  function removeSeam(id: string): void {
    app.edit((draft) => {
      draft.seams = draft.seams.filter((item) => item.id !== id);
    });
  }

  function addSeamNotches(seamId: string): void {
    const seam = app.project.seams.find((item) => item.id === seamId);
    const result = app.seamEvals[seamId];
    if (!seam || !result?.ok) return;
    app.edit((draft) => {
      const addSide = (pieceId: string, edge: number, seamIdValue: string | null) => {
        const target = draft.pieces.find((item) => item.id === pieceId);
        if (!target) return;
        if (seamIdValue) {
          if (!target.internalSeams) target.internalSeams = [];
          const seamDef = target.internalSeams.find((item) => item.id === seamIdValue);
          if (!seamDef) return;
          const notch = mut.createNotch("at");
          notch.value = seam.fraction;
          notch.label = "seam";
          seamDef.notches.push(notch);
          return;
        }
        const operation = mut.createOperation("add_notch", edge);
        if (operation.type === "add_notch") {
          operation.mode = "at";
          operation.value = seam.fraction;
          operation.label = "seam";
        }
        target.operations.push(operation);
      };
      addSide(seam.aPieceId, seam.aEdge, seam.aSeamId);
      addSide(seam.bPieceId, seam.bEdge, seam.bSeamId);
    });
    app.notify("Matching notches were added to both seam targets.", "success");
  }

  function seamTargets(
    pieceId: string,
    currentEdge: number,
    currentSeamId: string | null,
  ): { value: string; label: string }[] {
    const evalResult = app.pieceEvals[pieceId];
    const pieceDef = app.project.pieces.find((item) => item.id === pieceId);
    const options = (evalResult?.edges ?? []).map((edge) => ({
      value: `edge:${edge.index}`,
      label: `Edge ${edge.letter} (e${edge.index}) · ${formatLength(edge.lengthMm, displayUnit, 1)}`,
    }));
    if (!options.some((item) => item.value === `edge:${currentEdge}`)) {
      options.push({ value: `edge:${currentEdge}`, label: `Edge ${currentEdge} (not built yet)` });
    }
    const seams = pieceDef?.internalSeams ?? [];
    for (const [index, seam] of seams.entries()) {
      const evaluated = evalResult?.internalSeams?.find((item) => item.index === index);
      const lengthText = evaluated ? ` · ${formatLength(evaluated.lengthMm, displayUnit, 1)}` : "";
      options.push({
        value: `seam:${seam.id}`,
        label: `Internal seam: ${seam.label || `Seam ${index + 1}`}${lengthText}`,
      });
    }
    if (currentSeamId && !options.some((item) => item.value === `seam:${currentSeamId}`)) {
      options.push({ value: `seam:${currentSeamId}`, label: "Internal seam (missing)" });
    }
    return options;
  }

  function setSeamTarget(id: string, side: "a" | "b", value: string): void {
    if (value.startsWith("seam:")) {
      const seamId = value.slice(5);
      patchSeam(id, side === "a" ? { aSeamId: seamId } : { bSeamId: seamId }, `${side}Target`);
    } else {
      const edge = Number(value.slice(5));
      patchSeam(
        id,
        side === "a" ? { aSeamId: null, aEdge: edge } : { bSeamId: null, bEdge: edge },
        `${side}Target`,
      );
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<div class="workspace">
  <!-- left: pieces + global variables -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Pieces</h2>
      <div class="row">
        <button class="btn small" onclick={addPiece} title="Add a new blank piece (Shift+N)">+ New</button>
        <button class="btn small" onclick={duplicatePiece} disabled={!piece} title="Duplicate the selected definition as an independent copy (Shift+D)">Duplicate</button>
        <button class="btn small danger" onclick={deletePiece} disabled={!piece} title="Delete the selected definition">Delete</button>
      </div>
    </div>
    <div class="panel-scroll">
      {#if app.project.pieces.length === 0}
        <div class="empty-state">No pieces yet. Click “+ New” to create one.</div>
      {/if}
      {#each app.project.pieces as item (item.id)}
        {@const itemEval = app.pieceEvals[item.id]}
        <button class="piece-item" class:active={item.id === app.ui.selectedPieceId} onclick={() => app.selectPiece(item.id)}>
          <span class="name">
            {item.label || item.name}
            <span class="sub">{item.name}</span>
          </span>
          {#if itemEval?.ok}
            <span class="badge ok">ok</span>
          {:else if itemEval}
            <span class="badge err">error</span>
          {:else}
            <span class="badge">…</span>
          {/if}
        </button>
      {/each}

      <div class="divider"></div>
      <div class="row" style="justify-content:space-between; margin-bottom:6px">
        <h3>Global variables</h3>
        <span class="badge">{app.project.variables.length}</span>
      </div>
      <div class="muted small mb">Available to every piece; a piece’s local variable can shadow a global name.</div>
      <VariableTable
        variables={app.project.variables}
        onPatch={patchGlobalVariable}
        onAdd={addGlobalVariable}
        onRemove={removeGlobalVariable}
        onMove={moveGlobalVariable}
      />
      <div class="info-box mt tiny">
        Expressions: <span class="mono">+ - * / ** ( )</span>, <span class="mono">min max abs sqrt sin cos tan</span> (degrees), <span class="mono">pi</span>. Coordinates and lengths use
        <strong>{baseUnit}</strong>. In piece number fields (not variable expressions) reference points as
        <span class="mono">[1].x</span> / <span class="mono">[1].y</span> or cross-piece as
        <span class="mono">'Piece'[1].x</span>, and measure a stitch path as
        <span class="mono">(1, 2, A)</span> or <span class="mono">'Piece'(1, 2, A)</span> (current piece and edge letter).
      </div>
    </div>
  </aside>

  <!-- center: preview + canvas -->
  <section class="center-col">
    <div class="toolbar-row">
      <button
        class="btn"
        class:primary={addPointMode}
        onclick={toggleAddPointMode}
        disabled={!piece}
        data-hint={HINTS.addPoint}
        aria-pressed={addPointMode}
      >
        {addPointMode ? "Adding points…" : "+ Add point"}
      </button>
      <HintSelect
        value={connectionType}
        options={CONNECTION_TYPES}
        ariaLabel="Connection type"
        buttonHint={HINTS.connectionType}
        onChange={(value) => (connectionType = value as ConnectionType)}
        style="min-width:190px"
      />
      <button
        class="btn"
        class:primary={connectionMode}
        onclick={toggleConnectionMode}
        disabled={!piece}
        aria-pressed={connectionMode}
        data-hint={HINTS.addConnection}
      >
        Add connection
      </button>
      <button
        class="btn small"
        class:primary={seamDrawMode}
        onclick={toggleSeamDrawMode}
        disabled={!piece}
        data-hint={HINTS.internalSeamDraw}
        aria-pressed={seamDrawMode}
      >
        {seamDrawMode ? (seamDraftNodes.length >= 2 ? "Finish seam" : "Cancel seam") : "Draw seam"}
      </button>
      <button
        class="btn small"
        class:primary={measureMode}
        onclick={toggleMeasureMode}
        disabled={!piece}
        data-hint={HINTS.measure}
        aria-pressed={measureMode}
      >
        Measure
      </button>
      <span class="spacer"></span>
      <div class="row" role="group" aria-label="Canvas zoom">
        <button class="btn small" onclick={() => zoomBy(1 / 1.25)} data-hint={HINTS["Zoom out"]} aria-label="Zoom out">−</button>
        <button class="btn small" onclick={() => zoomBy(1.25)} data-hint={HINTS["Zoom in"]} aria-label="Zoom in">+</button>
        <button class="btn small" onclick={fitPiece} data-hint={HINTS["Fit piece"]} aria-label="Fit piece">Fit</button>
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
        {#if validPreview}
          <div bind:this={previewLayer} class="svg-preview-layer world piece-preview" class:stale={ghost !== null} style={previewWorldStyle}>{@html validPreview.svg}</div>
        {/if}
        <svg
          bind:this={overlaySvg}
          class="overlay"
          class:pointer={addPointMode || connectionMode || seamDrawMode || measureMode}
          class:measuring={measureMode}
          class:panning={panning !== null}
          class:dragging-point={dragging !== null}
          width={stageW}
          height={stageH}
          viewBox={`0 0 ${stageW} ${stageH}`}
          onpointermove={handlePointerMove}
          onpointerup={handlePointerUp}
          onpointercancel={handlePointerUp}
          onpointerleave={() => {
            if (measureMode) measureHover = null;
          }}
        >
          <rect x="0" y="0" width={stageW} height={stageH} fill="transparent" onpointerdown={handleBackgroundPointerDown} />
          {#if sketchViews.length > 0}
            <g class="sketch" pointer-events="none">
              {#each sketchViews as segment, index (index)}
                <line x1={segment.x1} y1={segment.y1} x2={segment.x2} y2={segment.y2} stroke={ghost ? "var(--ghost-stroke)" : "var(--sketch)"} stroke-width="1.6" stroke-dasharray="6 4" stroke-linecap="round" />
              {/each}
            </g>
          {/if}
          {#each connectionHitViews as hit (hit.connectionId)}
            <polyline
              class="connection-hit"
              class:selected={selectedConnectionId === hit.connectionId}
              points={hit.points}
              fill="none"
              stroke="transparent"
              stroke-width="14"
              stroke-linecap="round"
              stroke-linejoin="round"
              pointer-events="stroke"
              onpointerdown={(event) => {
                if (event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))) {
                  startPan(event);
                  return;
                }
                event.stopPropagation();
                if (event.button !== 0) return;
                clearOtherSelections("connection");
                selectedConnectionId = hit.connectionId;
              }}
              ondblclick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                clearOtherSelections("connection");
                selectedConnectionId = hit.connectionId;
                connectionDialogId = hit.connectionId;
              }}
            />
          {/each}
          {#each annotationViews as annotation (annotation.id)}
            <g
              class="annotation-object"
              class:selected={annotation.selected}
              transform={`translate(${annotation.sx} ${annotation.sy}) rotate(${annotation.rotation})`}
            >
              <rect
                class="annotation-hit"
                x={annotation.left}
                y={annotation.top}
                width={annotation.widthPx}
                height={annotation.heightPx}
                fill="transparent"
                pointer-events="all"
                style="cursor:move"
                onpointerdown={(event) => startAnnotationDrag(event, annotation.id, "move")}
                ondblclick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  clearOtherSelections("annotation");
                  selectedAnnotationId = annotation.id;
                  annotationDialogId = annotation.id;
                }}
              ><title>{annotation.text}</title></rect>
              {#if annotation.selected}
                <rect
                  class="object-selection-box"
                  x={annotation.left}
                  y={annotation.top}
                  width={annotation.widthPx}
                  height={annotation.heightPx}
                  fill="none"
                  pointer-events="none"
                />
                <line
                  class="object-selection-handle-line"
                  x1={annotation.left + annotation.widthPx / 2}
                  y1={annotation.top}
                  x2={annotation.left + annotation.widthPx / 2}
                  y2={annotation.top - 20}
                  pointer-events="none"
                />
                <circle
                  class="object-rotate-handle"
                  cx={annotation.left + annotation.widthPx / 2}
                  cy={annotation.top - 24}
                  r="5"
                  pointer-events="all"
                  onpointerdown={(event) => startAnnotationDrag(event, annotation.id, "rotate")}
                ><title>Drag to rotate (Shift = free)</title></circle>
                <rect
                  class="object-resize-handle"
                  x={annotation.left + annotation.widthPx - 5}
                  y={annotation.top + annotation.heightPx - 5}
                  width="10"
                  height="10"
                  pointer-events="all"
                  onpointerdown={(event) => startAnnotationDrag(event, annotation.id, "resize")}
                ><title>Drag to resize</title></rect>
              {/if}
            </g>
          {/each}
          {#each seamViews as seam (seam.id)}
            {#if seam.points}
              <g class="internal-seam-object" class:selected={seam.selected}>
                <polyline
                  class="object-hit seam-hit"
                  class:selected={seam.selected}
                  points={seam.points}
                  fill="none"
                  stroke="transparent"
                  stroke-width="14"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  pointer-events="stroke"
                  onpointerdown={(event) => startPointsDrag(event, "seam", seam.id, null)}
                  ondblclick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    clearOtherSelections("seam");
                    selectedSeamId = seam.id;
                    seamDialogId = seam.id;
                  }}
                />
                {#if seam.selected}
                  <polyline class="object-selection-line" points={seam.points} fill="none" pointer-events="none" />
                {/if}
                {#each seam.nodes as node (node.index)}
                  <circle
                    class="seam-node-handle"
                    class:selected={seam.selected}
                    cx={node.sx}
                    cy={node.sy}
                    r={seam.selected ? 5 : 3.5}
                    pointer-events="all"
                    onpointerdown={(event) => startPointsDrag(event, "seam", seam.id, node.index)}
                    ondblclick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      clearOtherSelections("seam");
                      selectedSeamId = seam.id;
                      seamDialogId = seam.id;
                    }}
                  ><title>{seam.label} · node {node.index + 1}</title></circle>
                {/each}
              </g>
            {/if}
          {/each}
          {#each holeViews as hole (hole.id)}
            {#if hole.points}
              <g class="hole-object" class:selected={hole.selected}>
                <polygon
                  class="object-hit hole-hit"
                  class:selected={hole.selected}
                  points={hole.points}
                  fill="none"
                  stroke="transparent"
                  stroke-width="14"
                  stroke-linejoin="round"
                  pointer-events="stroke"
                  onpointerdown={(event) => startPointsDrag(event, "hole", hole.id, null)}
                  ondblclick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    clearOtherSelections("hole");
                    selectedHoleId = hole.id;
                    holeDialogId = hole.id;
                  }}
                />
                {#if hole.selected}
                  <polygon class="object-selection-line" points={hole.points} fill="none" pointer-events="none" />
                {/if}
                {#each hole.nodes as node (node.index)}
                  <circle
                    class="hole-node-handle"
                    class:selected={hole.selected}
                    cx={node.sx}
                    cy={node.sy}
                    r={hole.selected ? 5 : 3.5}
                    pointer-events="all"
                    onpointerdown={(event) => startPointsDrag(event, "hole", hole.id, node.index)}
                    ondblclick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      clearOtherSelections("hole");
                      selectedHoleId = hole.id;
                      holeDialogId = hole.id;
                    }}
                  ><title>{hole.label} · point {node.index + 1}</title></circle>
                {/each}
              </g>
            {/if}
          {/each}
          {#if seamDraftViews.length > 0}
            <g class="seam-draft" pointer-events="none">
              {#if seamDraftViews.length > 1}
                <polyline class="seam-draft-line" points={seamDraftPoints} />
              {/if}
              {#each seamDraftViews as point, index (index)}
                <circle class="seam-draft-node" cx={point.sx} cy={point.sy} r="4.5" />
              {/each}
            </g>
          {/if}
          {#each pointViews as point (point.id)}
            <g
              class="point-handle"
              class:target={connectionMode}
              class:ghosted={point.isGhosted}
              class:start={point.isStart}
              class:last={point.isLast}
              class:selected={point.isSelected}
              opacity={point.isGhosted ? 0.45 : 1}
              transform={`translate(${point.sx} ${point.sy})`}
              onpointerdown={(event) => handlePointPointerDown(event, point.id)}
              ondblclick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                clearOtherSelections("point");
                selectedPointId = point.id;
                pointDialogId = point.id;
              }}
            >
              <title>{point.name}: ({point.x.toFixed(2)}, {point.y.toFixed(2)}) {baseUnit}</title>
              {#if point.isSelected}
                <circle r="11.5" fill="none" stroke="var(--ghost-stroke)" stroke-width="1.8" stroke-dasharray="3 2" pointer-events="none" />
              {/if}
              <circle r="12" fill="transparent" />
              <circle class="point-dot" r="6.5" fill={point.fill} stroke={point.stroke} stroke-width="2.4" />
              <text
                x="11"
                y="-9"
                font-size="13"
                font-weight={point.isSelected ? 800 : 700}
                fill={point.textColor}
                style="pointer-events:none; user-select:none; paint-order:stroke; stroke:var(--point-halo); stroke-width:3px; stroke-linejoin:round;"
              >{point.name}</text>
            </g>
          {/each}
          {#if ghostView}
            <g class="ghost-point active selected" transform={`translate(${ghostView.sx} ${ghostView.sy})`} pointer-events="none">
              <title>{ghostView.name}: ({ghostView.x.toFixed(2)}, {ghostView.y.toFixed(2)}) {baseUnit}</title>
              <circle r="11.5" fill="none" stroke="var(--ghost-stroke)" stroke-width="1.8" stroke-dasharray="3 2" />
              <circle class="point-dot" r="7.6" fill="var(--point-active-fill)" stroke="var(--point-active-stroke)" stroke-width="2.8" />
              <text
                x="11"
                y="-9"
                font-size="13"
                font-weight="800"
                fill="var(--point-active-text)"
                style="user-select:none; paint-order:stroke; stroke:var(--point-halo); stroke-width:3px; stroke-linejoin:round;"
              >{ghostView.name}</text>
            </g>
          {/if}
          {#if measureMode}
            <g class="measure-overlay" pointer-events="none">
              {#each measureSegmentViews as segment, index (index)}
                <line
                  class={`measure-segment${segment.valid ? "" : " invalid"}`}
                  x1={segment.x1}
                  y1={segment.y1}
                  x2={segment.x2}
                  y2={segment.y2}
                />
                {#if segment.valid}
                  <text class="measure-segment-label" x={segment.midX} y={segment.midY - 7}>{formatMeasure(segment.distanceBase)}</text>
                {/if}
              {/each}
              {#each measurePointViews as point, index (index)}
                <g class="measure-vertex" transform={`translate(${point.sx} ${point.sy})`}>
                  <circle r="7" />
                  <text x="0" y="3.5">{index + 1}</text>
                </g>
              {/each}
              {#if measureHoverView}
                <g class="measure-snap" transform={`translate(${measureHoverView.sx} ${measureHoverView.sy})`}>
                  {#if measureHoverView.snap === "point"}
                    <rect class="measure-snap-ring" x="-9" y="-9" width="18" height="18" />
                  {:else}
                    <circle class="measure-snap-ring" r="9" />
                  {/if}
                  {#if measureHoverView.label}
                    <text class="measure-snap-label" x="13" y="-11">{measureHoverView.label}</text>
                  {/if}
                </g>
              {/if}
            </g>
          {/if}
        </svg>
        {#if measureMode}
          <div class="measure-hud" role="region" aria-label="Measurement">
            <div class="measure-hud-head">
              <strong>Measure</strong>
              <div class="row" role="group" aria-label="Measurement mode">
                <button
                  type="button"
                  class="btn small"
                  class:primary={!measureAlong}
                  onclick={() => setMeasureAlong(false)}
                  data-hint={HINTS.measureStraight}
                  aria-pressed={!measureAlong}
                >Straight</button>
                <button
                  type="button"
                  class="btn small"
                  class:primary={measureAlong}
                  onclick={() => setMeasureAlong(true)}
                  data-hint={HINTS.measureAlong}
                  aria-pressed={measureAlong}
                >Along curve</button>
              </div>
            </div>
            <div class="measure-total">
              {#if measurePoints.length < 2}
                <span class="muted small">Click a point or any curve to start</span>
              {:else if measureTotalBase === null}
                <span class="measure-invalid">Not measurable along one curve</span>
              {:else}
                <span>Total</span> <strong>{formatMeasure(measureTotalBase)}</strong>
              {/if}
            </div>
            {#if measureNotice}
              <div class="measure-notice">{measureNotice}</div>
            {/if}
            {#if measureSegments.length > 0}
              <div class="measure-segments">
                {#each measureSegments as segment, index (index)}
                  <div class="measure-row" class:invalid={!segment.valid}>
                    <span>{index + 1} → {index + 2}</span>
                    <span>
                      {#if segment.valid}
                        {formatMeasure(segment.distanceBase)}{#if measureAlong && segment.pathLabel} · {segment.pathLabel}{/if}
                      {:else}
                        not on one curve
                      {/if}
                    </span>
                  </div>
                {/each}
              </div>
            {/if}
            <div class="row wrap measure-actions">
              <button type="button" class="btn small" onclick={undoMeasurePoint} disabled={measurePoints.length === 0}>Undo last</button>
              <button type="button" class="btn small" onclick={clearMeasurement} disabled={measurePoints.length === 0}>Clear</button>
            </div>
          </div>
        {/if}
        {#if !piece}
          <div class="stage-empty">Select or create a piece in the left panel.</div>
        {:else if !evaluation}
          <div class="stage-empty">Waiting for the Python preview…</div>
        {:else if piece.points.length === 0}
          <div class="stage-empty">
            <strong>Start a piece on the grid.</strong><br />
            Enable <em>+ Add point</em> and click the canvas, or add a point from the Points section. Then choose a start point and add connections.
          </div>
        {:else if !validPreview && evaluation.ok}
          <div class="stage-empty">The preview could not be rendered, but points remain editable.</div>
        {/if}
        {#if globalIssue || pieceIssues.length > 0 || pieceWarnings.length > 0}
          <div class="canvas-notices">
            {#if globalIssue}
              <div class="error-box issue-list">
                <div class="issue-item">
                  {#if globalIssue.location}<div class="issue-location">{globalIssue.location}</div>{/if}
                  <div class="issue-message">{globalIssue.message}</div>
                  <div class="issue-hint">{globalIssue.hint}</div>
                  <details class="issue-details">
                    <summary>Technical details</summary>
                    <div class="mono">{globalIssue.rawPath ? `${globalIssue.rawPath}: ` : ""}{globalIssue.rawMessage}</div>
                  </details>
                </div>
              </div>
            {/if}
            {#if pieceIssues.length > 0}
              <div class="error-box issue-list">
                <div class="issue-title">This piece can’t be drawn yet</div>
                {#each pieceIssues as issue, index (index)}
                  <div class="issue-item">
                    <div class="issue-head">
                      {#if issue.location}<span class="issue-location">{issue.location}</span>{/if}
                      {#if issue.rawPath}
                        <button class="btn small issue-go" onclick={() => focusPieceIssue(issue.rawPath)}>Go to field</button>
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
            {#if pieceWarnings.length > 0}
              <div class="warning-box issue-list">
                <div class="issue-title">Warnings — check these (not blocking)</div>
                {#each pieceWarnings as issue, index (index)}
                  <div class="issue-item">
                    {#if issue.location}<div class="issue-location">{issue.location}</div>{/if}
                    <div class="issue-message">{issue.message}</div>
                    {#if issue.hint}<div class="issue-hint">{issue.hint}</div>{/if}
                    <details class="issue-details">
                      <summary>Technical details</summary>
                      <div class="mono">{issue.rawMessage}</div>
                    </details>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
        {#if piece}
          <div class="stage-note">
            {#if measureMode}
              Measure mode: click a point or any curve to snap · Backspace removes last point · Esc stops
            {:else if seamDrawMode}
              Draw internal seam: click the canvas to add nodes ({seamDraftNodes.length}) · Enter or double-click finishes · Esc cancels
            {:else if connectionMode}
              {#if connectionType === "close"}
                Connection mode: close — click a point to close · Esc stops
              {:else if mut.isMultiPointConnection(connectionType)}
                {connectionType}{connectionType === "arc3" ? " (pick 2 points)" : ""}: click points to add to the current connection{activeMultiConnectionId ? " · Enter finishes the curve" : ""} · Esc stops
              {:else}
                Connection mode: {connectionType} — click target points or empty canvas · Esc stops
              {/if}
            {:else if addPointMode}
              Add point mode: click empty canvas to add points · Esc stops
            {:else}
              Ctrl/Cmd + drag empty canvas (or middle mouse) to pan · wheel to zoom · double-click point, seam, hole, text or connection to edit · y grows downward · {#if showGrid}grid {gridStep} {baseUnit} · {/if}arrows move selected object ({baseUnit}) · points: start green, last amber, active red
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </section>

  <!-- right: inspector -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Piece inspector</h2>
      {#if piece}
        <span class="badge {evaluation?.ok ? 'ok' : 'err'}">{evaluation?.ok ? "valid" : evaluation ? "invalid" : "pending"}</span>
      {/if}
    </div>
    <div class="panel-scroll">
      {#if !piece}
        <div class="empty-state">No piece selected.</div>
      {:else}
        <!-- settings + metadata -->
        <details class="section" open>
          <summary><span class="summary-title">Settings &amp; metadata</span></summary>
          <div class="section-body">
            <div class="grid2">
              <div class="field">
                <label for="piece-name" data-hint={HINTS.pieceName}>Name (technical)</label>
                <input id="piece-name" class="mono" value={piece.name} oninput={(event) => patchPiece({ name: event.currentTarget.value }, "name")} />
              </div>
              <div class="field">
                <label for="piece-label" data-hint={HINTS.pieceLabel}>Label (on drawing)</label>
                <input id="piece-label" value={piece.label} oninput={(event) => patchPiece({ label: event.currentTarget.value }, "label")} />
              </div>
            </div>
            <div class="grid3 mt">
              <div class="field">
                <label for="piece-join" data-hint={HINTS.joinStyle}>Join style</label>
                <HintSelect
                  id="piece-join"
                  value={piece.settings.joinStyle}
                  options={JOIN_STYLE_OPTIONS}
                  ariaLabel="Join style"
                  buttonHint={HINTS.joinStyle}
                  onChange={(value) => patchSettings({ joinStyle: value as PieceDef["settings"]["joinStyle"] }, "joinStyle")}
                />
              </div>
              <div class="field">
                <label for="piece-miter" data-hint={HINTS.miterLimit}>Miter limit</label>
                <input id="piece-miter" class="mono" data-step="0.1" value={piece.settings.miterLimit} oninput={(event) => patchSettings({ miterLimit: event.currentTarget.value }, "miterLimit")} />
              </div>
              <div class="field">
                <label for="piece-tolerance" data-hint={HINTS.pieceTolerance}>Tolerance (mm)</label>
                <input id="piece-tolerance" class="mono" data-step="0.01" value={piece.settings.tolerance} oninput={(event) => patchSettings({ tolerance: event.currentTarget.value }, "tolerance")} />
              </div>
            </div>
            <div class="grid3 mt">
              <div class="field">
                <label for="piece-offset" data-hint={HINTS.offsetSide}>Offset side (open pieces)</label>
                <HintSelect
                  id="piece-offset"
                  value={piece.settings.offsetSide}
                  options={OFFSET_SIDE_OPTIONS}
                  ariaLabel="Offset side"
                  buttonHint={HINTS.offsetSide}
                  onChange={(value) => patchSettings({ offsetSide: value as PieceDef["settings"]["offsetSide"] }, "offsetSide")}
                />
              </div>
              <div class="field">
                <label for="piece-qty" data-hint={HINTS.qtyText}>Qty text</label>
                <input id="piece-qty" placeholder="e.g. Cut 2x" value={piece.metadata.qty} oninput={(event) => patchMetadata({ qty: event.currentTarget.value }, "qty")} />
              </div>
              <div class="field">
                <label for="piece-quantity" data-hint={HINTS.quantity}>Quantity (copies)</label>
                <input
                  id="piece-quantity"
                  type="number"
                  min="1"
                  step="1"
                  data-fine-step="1"
                  value={piece.metadata.quantity}
                  oninput={(event) => patchMetadata({ quantity: Math.max(1, Math.trunc(Number(event.currentTarget.value) || 1)) }, "quantity", true)}
                />
              </div>
            </div>
            <div class="grid3 mt">
              <div class="field">
                <label for="piece-material" data-hint={HINTS.material}>Material</label>
                <input id="piece-material" value={piece.metadata.material} oninput={(event) => patchMetadata({ material: event.currentTarget.value }, "material")} />
              </div>
              <div class="field">
                <label for="piece-grainline" data-hint={HINTS.grainline}>Grainline</label>
                <HintSelect
                  id="piece-grainline"
                  value={piece.metadata.grainline}
                  options={GRAINLINE_OPTIONS}
                  ariaLabel="Grainline"
                  buttonHint={HINTS.grainline}
                  onChange={(value) => patchMetadata({ grainline: value as PieceDef["metadata"]["grainline"] }, "grainline", true)}
                />
              </div>
              <div class="field">
                <span class="field-label" data-hint={HINTS.foldMetadata}>Fold metadata</span>
                <label class="check" style="padding-top:5px">
                  <input type="checkbox" checked={piece.metadata.onFold} onchange={(event) => patchMetadata({ onFold: event.currentTarget.checked }, "onFold", true)} /> cut on fold
                </label>
              </div>
            </div>
            <div class="field mt">
              <label class="check small" data-hint={HINTS.miterUnequalAllowances}>
                <input
                  id="piece-miter-unequal"
                  type="checkbox"
                  checked={piece.settings.miterUnequalAllowances ?? false}
                  onchange={(event) => patchSettings({ miterUnequalAllowances: event.currentTarget.checked }, "miterUnequalAllowances")}
                /> miter unequal allowances at corners
              </label>
            </div>
            <div class="field mt">
              <label for="piece-note" data-hint={HINTS.note}>Note</label>
              <input id="piece-note" value={piece.metadata.note} oninput={(event) => patchMetadata({ note: event.currentTarget.value }, "note")} />
            </div>
          </div>
        </details>

        <details class="section" open={piece.localVariables.length > 0}>
          <summary><span class="summary-title">Local variables <span class="badge">{piece.localVariables.length}</span></span></summary>
          <div class="section-body">
            <div class="muted small mb">Local variables override globals of the same name inside this piece.</div>
            <VariableTable
              variables={piece.localVariables}
              onPatch={patchLocalVariable}
              onAdd={addLocalVariable}
              onRemove={removeLocalVariable}
              onMove={moveLocalVariable}
            />
          </div>
        </details>

        <details class="section" open>
          <summary><span class="summary-title">Points <span class="badge">{piece.points.length}</span></span></summary>
          <div class="section-body">
            <div class="row wrap mb">
              <button class="btn small" onclick={addDefaultPoint}>+ Point at 0, 0</button>
              <span class="muted tiny">or use “+ Add point” and click the canvas. Drag handles to move points.</span>
            </div>
            {#each piece.points as point, index (point.id)}
              <div
                class="card"
                class:selected={connectionMode || selectedPointId === point.id}
                onclick={() => {
                  selectedPointId = point.id;
                  selectedConnectionId = null;
                }}
              >
                <div class="row wrap">
                  <input
                    class="mono"
                    style="width:58px"
                    aria-label="Point name"
                    data-hint={HINTS.pointName}
                    value={point.name}
                    oninput={(event) => patchPoint(point.id, { name: event.currentTarget.value }, "name")}
                  />
                  <span class="muted">x</span>
                  <input
                    class="mono grow"
                    aria-label="Point x expression"
                    data-hint={HINTS.pointX}
                    data-step="grid"
                    placeholder="e.g. [1].x + width"
                    value={point.x}
                    oninput={(event) => patchPoint(point.id, { x: event.currentTarget.value }, "x")}
                    onkeydown={(event) => stepExpressionInput(event, (value) => patchPoint(point.id, { x: value }, "x"))}
                  />
                  <span class="muted">y</span>
                  <input
                    class="mono grow"
                    aria-label="Point y expression"
                    data-hint={HINTS.pointY}
                    data-step="grid"
                    placeholder="e.g. [1].y + height"
                    value={point.y}
                    oninput={(event) => patchPoint(point.id, { y: event.currentTarget.value }, "y")}
                    onkeydown={(event) => stepExpressionInput(event, (value) => patchPoint(point.id, { y: value }, "y"))}
                  />
                </div>
                <div class="row wrap mt" style="justify-content:space-between">
                  <span class="muted tiny">#{index + 1}{point.name && point.name !== String(index + 1) ? ` · ${point.name}` : ""}</span>
                  <div class="row">
                    {#if connectionMode}
                      <button class="btn small primary" onclick={(event) => { event.stopPropagation(); addConnectionToTarget(point.id); }}>
                        {connectionType === "close" ? "Close here" : "Use as target"}
                      </button>
                    {/if}
                    <button
                      class="btn small danger"
                      onclick={(event) => {
                        event.stopPropagation();
                        removePoint(point.id);
                      }}
                      disabled={pointIsReferenced(piece, point.id)}
                      title={pointIsReferenced(piece, point.id) ? "Used as start or connection target" : "Remove point"}
                    >Remove</button>
                  </div>
                </div>
              </div>
            {/each}
          </div>
        </details>

        <details class="section" open>
          <summary><span class="summary-title">Start point</span></summary>
          <div class="section-body">
            <div class="grid3">
              <div class="field">
                <label for="start-point" data-hint={HINTS.Point}>Point</label>
                <select id="start-point" value={piece.start.pointId ?? ""} onchange={(event) => patchStart({ pointId: event.currentTarget.value || null }, "pointId")}>
                  <option value="">— choose —</option>
                  {#each piece.points as point (point.id)}
                    <option value={point.id}>{point.name || "(unnamed)"}</option>
                  {/each}
                </select>
              </div>
              <div class="field">
                <label for="start-radius">Corner radius ({baseUnit})</label>
                <input id="start-radius" class="mono" data-step="grid" placeholder="none" value={piece.start.cornerRadius} oninput={(event) => patchStart({ cornerRadius: event.currentTarget.value }, "cornerRadius")} />
              </div>
              <div class="field">
                <label for="start-allowance">Corner allowance ({baseUnit})</label>
                <input id="start-allowance" class="mono" data-step="grid" placeholder="none" value={piece.start.cornerAllowance} oninput={(event) => patchStart({ cornerAllowance: event.currentTarget.value }, "cornerAllowance")} />
              </div>
            </div>
          </div>
        </details>

        <details class="section" open>
          <summary><span class="summary-title">Connections <span class="badge">{piece.connections.length}</span></span></summary>
          <div class="section-body">
            {#if piece.connections.length === 0}
              <div class="muted small mb">No connections yet. Pick a type in the canvas toolbar and click “Add connection”.</div>
            {/if}
            {#each piece.connections as connection, index (connection.id)}
              <ConnectionEditor
                {connection}
                {index}
                count={piece.connections.length}
                {piece}
                {baseUnit}
                edgeLetter={connectionEdges[index]?.letter ?? null}
                onPatch={patchConnection}
                onChangeType={changeConnectionType}
                onMove={moveConnection}
                onRemove={removeConnection}
                onAddNotch={addNotch}
                onPatchNotch={patchNotch}
                onRemoveNotch={removeNotch}
              />
            {/each}
          </div>
        </details>

        <details class="section" open={piece.internalSeams.length > 0 || seamDrawMode}>
          <summary><span class="summary-title">Internal seams <span class="badge">{piece.internalSeams.length}</span></span></summary>
          <div class="section-body">
            <div class="row wrap mb">
              <button class="btn small" class:primary={seamDrawMode} onclick={toggleSeamDrawMode} data-hint={HINTS.internalSeamDraw}>
                {seamDrawMode ? (seamDraftNodes.length >= 2 ? "Finish seam" : "Cancel seam") : "Draw seam"}
              </button>
              <span class="muted tiny" data-hint={HINTS.internalSeamsHint}>Sewing/attachment guide lines · Enter finishes · Esc cancels</span>
            </div>
            {#if piece.internalSeams.length === 0}
              <div class="muted small">No internal seams yet. Click Draw seam and place points inside the piece.</div>
            {/if}
            {#each piece.internalSeams as seam, index (seam.id)}
              <InternalSeamEditor
                {seam}
                {index}
                {baseUnit}
                onChange={patchInternalSeam}
                onRemove={removeInternalSeam}
              />
            {/each}
          </div>
        </details>

        <details class="section" open={piece.holes.length > 0}>
          <summary><span class="summary-title">Holes <span class="badge">{piece.holes.length}</span></span></summary>
          <div class="section-body">
            <div class="row wrap mb">
              <button class="btn small" onclick={() => addHole("polygon")} data-hint={HINTS.holeAddPolygon}>+ Polygon hole</button>
              <button class="btn small" onclick={() => addHole("piece")} data-hint={HINTS.holeAddPiece}>+ Contour hole</button>
            </div>
            {#each piece.holes as hole (hole.id)}
              <div class="card">
                <div class="card-head">
                  <span class="card-title">{hole.label || "Hole"} · {hole.kind}</span>
                  <button class="btn small danger" onclick={() => removeHole(hole.id)} title="Remove hole">✕</button>
                </div>
                <div class="grid2">
                  <div class="field">
                    <label>Contour kind</label>
                    <HintSelect
                      value={hole.kind}
                      options={HOLE_KIND_OPTIONS}
                      ariaLabel="Contour kind"
                      onChange={(value) => changeHoleKind(hole.id, value as "polygon" | "piece")}
                    />
                  </div>
                  <div class="field">
                    <label>Label</label>
                    <input value={hole.label} placeholder="optional" oninput={(event) => patchHole(hole.id, { label: event.currentTarget.value }, "label")} />
                  </div>
                </div>
                {#if hole.kind === "polygon"}
                  <div class="mt">
                    <div class="row wrap" style="justify-content:space-between">
                      <span class="muted tiny" data-hint={HINTS["Polygon points"]}>Polygon points in {baseUnit} (at least 3)</span>
                      <button class="btn small" onclick={() => addHolePoint(hole.id)}>+ Point</button>
                    </div>
                    {#each hole.points as hp, pointIndex (hp.id)}
                      <div class="row wrap mt">
                        <span class="muted tiny" style="width:18px">#{pointIndex + 1}</span>
                        <span class="muted">x</span>
                        <input class="mono grow" aria-label="Hole point x" data-hint={HINTS.holePointX} data-step="grid" value={hp.x} oninput={(event) => patchHolePoint(hole.id, hp.id, { x: event.currentTarget.value }, "x")} />
                        <span class="muted">y</span>
                        <input class="mono grow" aria-label="Hole point y" data-hint={HINTS.holePointY} data-step="grid" value={hp.y} oninput={(event) => patchHolePoint(hole.id, hp.id, { y: event.currentTarget.value }, "y")} />
                        <button class="btn small danger" onclick={() => removeHolePoint(hole.id, hp.id)} title="Remove point">✕</button>
                      </div>
                    {/each}
                  </div>
                {:else}
                  <div class="field mt">
                    <label>Closed contour piece</label>
                    <select value={hole.pieceId ?? ""} onchange={(event) => patchHole(hole.id, { pieceId: event.currentTarget.value || null }, "pieceId")}>
                      <option value="">— choose definition —</option>
                      {#each app.project.pieces as other (other.id)}
                        {#if other.id !== piece.id}
                          <option value={other.id}>{other.label || other.name} ({other.name})</option>
                        {/if}
                      {/each}
                    </select>
                    <span class="hint">The referenced piece is rebuilt as a closed contour using its own coordinates as drawn, so it must lie inside this piece. It cannot itself have post-build operations or annotations.</span>
                  </div>
                {/if}
                <div class="grid2 mt">
                  <div class="field">
                    <label>Allowance override ({baseUnit})</label>
                    <input class="mono" data-step="grid" placeholder="use contour" value={hole.allowance} oninput={(event) => patchHole(hole.id, { allowance: event.currentTarget.value }, "allowance")} />
                  </div>
                  <div class="field">
                    <label>Join style override</label>
                    <HintSelect
                      value={hole.joinStyle}
                      options={HOLE_JOIN_STYLE_OPTIONS}
                      ariaLabel="Join style override"
                      onChange={(value) => patchHole(hole.id, { joinStyle: value as HoleDef["joinStyle"] }, "joinStyle")}
                    />
                  </div>
                </div>
                <div class="field mt">
                  <label>Miter limit override</label>
                  <input class="mono" data-step="0.1" placeholder="inherit" value={hole.miterLimit} oninput={(event) => patchHole(hole.id, { miterLimit: event.currentTarget.value }, "miterLimit")} />
                </div>
              </div>
            {/each}
          </div>
        </details>

        <details class="section" open={piece.operations.length > 0}>
          <summary><span class="summary-title">Post-build operations <span class="badge">{piece.operations.length}</span></span></summary>
          <div class="section-body">
            <div class="row wrap mb">
              <HintSelect
                value={newOperationType}
                options={OPERATION_TYPE_OPTIONS}
                ariaLabel="New operation type"
                buttonHint={HINTS["New operation type"]}
                onChange={(value) => (newOperationType = value as OperationType)}
                style="width:165px"
              />
              <button class="btn small" onclick={addOperation}>+ Add operation</button>
            </div>
            <div class="muted small mb">Operations run in this order after the outline is built; edge numbers refer to the built edge list.</div>
            {#each piece.operations as operation, index (operation.id)}
              <div class="card">
                <div class="card-head">
                  <span class="card-title">#{index + 1} · {operation.type}</span>
                  <div class="row">
                    <button class="btn small" disabled={index === 0} onclick={() => moveOperation(index, -1)} title="Move earlier">↑</button>
                    <button class="btn small" disabled={index === piece.operations.length - 1} onclick={() => moveOperation(index, 1)} title="Move later">↓</button>
                    <button class="btn small danger" onclick={() => removeOperation(operation.id)} title="Remove operation">✕</button>
                  </div>
                </div>
                <div class="field">
                  <label>Type</label>
                  <HintSelect
                    value={operation.type}
                    options={OPERATION_TYPE_OPTIONS}
                    ariaLabel="Operation type"
                    onChange={(value) => changeOperationType(operation.id, value as OperationType)}
                  />
                </div>
                {#if operation.type === "add_notch"}
                  <div class="grid2 mt">
                    <div class="field">
                      <label>Edge</label>
                      <select value={operation.edge} onchange={(event) => patchOperation(operation.id, { edge: Number(event.currentTarget.value) }, "edge")}>
                        {#each edgeOptions(operation.edge) as option (option.index)}
                          <option value={option.index}>{option.label}</option>
                        {/each}
                      </select>
                    </div>
                    <div class="field">
                      <label>Position mode</label>
                      <HintSelect
                        value={operation.mode}
                        options={operationModeOptions}
                        ariaLabel="Position mode"
                        onChange={(value) => patchOperation(operation.id, { mode: value }, "mode")}
                      />
                    </div>
                  </div>
                  <div class="grid2 mt">
                    <div class="field">
                      <label>Value ({operation.mode === "at" ? "fraction" : baseUnit})</label>
                      <input class="mono" data-step={operation.mode === "at" ? "0.1" : "grid"} value={operation.value} oninput={(event) => patchOperation(operation.id, { value: event.currentTarget.value }, "value")} />
                    </div>
                    <div class="field">
                      <label>Label</label>
                      <input value={operation.label} placeholder="optional" oninput={(event) => patchOperation(operation.id, { label: event.currentTarget.value }, "label")} />
                    </div>
                  </div>
                {:else if operation.type === "add_dart"}
                  <div class="grid2 mt">
                    <div class="field">
                      <label>Edge</label>
                      <select value={operation.edge} onchange={(event) => patchOperation(operation.id, { edge: Number(event.currentTarget.value) }, "edge")}>
                        {#each edgeOptions(operation.edge) as option (option.index)}
                          <option value={option.index}>{option.label}</option>
                        {/each}
                      </select>
                    </div>
                    <div class="field">
                      <label>Position mode</label>
                      <HintSelect
                        value={operation.mode}
                        options={operationModeOptions}
                        ariaLabel="Position mode"
                        onChange={(value) => patchOperation(operation.id, { mode: value }, "mode")}
                      />
                    </div>
                  </div>
                  <div class="grid3 mt">
                    <div class="field">
                      <label>Position value ({operation.mode === "at" ? "fraction" : baseUnit})</label>
                      <input class="mono" data-step={operation.mode === "at" ? "0.1" : "grid"} value={operation.value} oninput={(event) => patchOperation(operation.id, { value: event.currentTarget.value }, "value")} />
                    </div>
                    <div class="field">
                      <label>Width ({baseUnit})</label>
                      <input class="mono" data-step="grid" value={operation.width} oninput={(event) => patchOperation(operation.id, { width: event.currentTarget.value }, "width")} />
                    </div>
                    <div class="field">
                      <label>Label</label>
                      <input value={operation.label} placeholder="optional" oninput={(event) => patchOperation(operation.id, { label: event.currentTarget.value }, "label")} />
                    </div>
                  </div>
                  <div class="grid3 mt">
                    <div class="field">
                      <label>Apex mode</label>
                      <HintSelect
                        value={operation.apexMode}
                        options={APEX_MODE_OPTIONS}
                        ariaLabel="Apex mode"
                        onChange={(value) => patchOperation(operation.id, { apexMode: value }, "apexMode")}
                      />
                    </div>
                    {#if operation.apexMode === "depth"}
                      <div class="field">
                        <label>Depth ({baseUnit})</label>
                        <input class="mono" data-step="grid" value={operation.depth} oninput={(event) => patchOperation(operation.id, { depth: event.currentTarget.value }, "depth")} />
                      </div>
                    {:else}
                      <div class="field">
                        <label>Apex X ({baseUnit})</label>
                        <input class="mono" data-step="grid" value={operation.apexX} oninput={(event) => patchOperation(operation.id, { apexX: event.currentTarget.value }, "apexX")} />
                      </div>
                      <div class="field">
                        <label>Apex Y ({baseUnit})</label>
                        <input class="mono" data-step="grid" value={operation.apexY} oninput={(event) => patchOperation(operation.id, { apexY: event.currentTarget.value }, "apexY")} />
                      </div>
                    {/if}
                  </div>
                {:else if operation.type === "mirror_join" || operation.type === "mirror"}
                  <div class="grid2 mt">
                    <div class="field">
                      <label>Axis</label>
                      <HintSelect
                        value={operation.axis}
                        options={AXIS_OPTIONS}
                        ariaLabel="Axis"
                        onChange={(value) => patchOperation(operation.id, { axis: value }, "axis")}
                      />
                    </div>
                    <div class="field">
                      <label>At ({baseUnit})</label>
                      <input class="mono" data-step="grid" value={operation.at} oninput={(event) => patchOperation(operation.id, { at: event.currentTarget.value }, "at")} />
                    </div>
                  </div>
                {:else if operation.type === "rotate"}
                  <div class="grid3 mt">
                    <div class="field">
                      <label>Angle (deg, clockwise)</label>
                      <input class="mono" data-step="1" value={operation.angle} oninput={(event) => patchOperation(operation.id, { angle: event.currentTarget.value }, "angle")} />
                    </div>
                    <div class="field">
                      <label>Origin X ({baseUnit})</label>
                      <input class="mono" data-step="grid" value={operation.originX} oninput={(event) => patchOperation(operation.id, { originX: event.currentTarget.value }, "originX")} />
                    </div>
                    <div class="field">
                      <label>Origin Y ({baseUnit})</label>
                      <input class="mono" data-step="grid" value={operation.originY} oninput={(event) => patchOperation(operation.id, { originY: event.currentTarget.value }, "originY")} />
                    </div>
                  </div>
                {:else if operation.type === "translate"}
                  <div class="grid2 mt">
                    <div class="field">
                      <label>dx ({baseUnit})</label>
                      <input class="mono" data-step="grid" value={operation.dx} oninput={(event) => patchOperation(operation.id, { dx: event.currentTarget.value }, "dx")} />
                    </div>
                    <div class="field">
                      <label>dy ({baseUnit})</label>
                      <input class="mono" data-step="grid" value={operation.dy} oninput={(event) => patchOperation(operation.id, { dy: event.currentTarget.value }, "dy")} />
                    </div>
                  </div>
                {:else if operation.type === "rename"}
                  <div class="grid2 mt">
                    <div class="field">
                      <label>Name</label>
                      <input class="mono" value={operation.name} oninput={(event) => patchOperation(operation.id, { name: event.currentTarget.value }, "name")} />
                    </div>
                    <div class="field">
                      <label>Label</label>
                      <input value={operation.label} placeholder="optional" oninput={(event) => patchOperation(operation.id, { label: event.currentTarget.value }, "label")} />
                    </div>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        </details>

        <details class="section" open={piece.annotations.length > 0}>
          <summary><span class="summary-title">Free annotations <span class="badge">{piece.annotations.length}</span></span></summary>
          <div class="section-body">
            <div class="row mb">
              <button class="btn small" onclick={addAnnotation} title="Add a free annotation (Shift+A)">+ Annotation</button>
              <span class="muted tiny">Single-line text placed in final piece coordinates after operations.</span>
            </div>
            {#each piece.annotations as annotation (annotation.id)}
              <div class="card">
                <div class="row wrap">
                  <input class="grow" aria-label="Annotation text" data-hint={HINTS.annotationText} placeholder="text" value={annotation.text} oninput={(event) => patchAnnotation(annotation.id, { text: event.currentTarget.value }, "text")} />
                  <input type="color" style="width:34px; padding:1px" aria-label="Annotation color" data-hint={HINTS.annotationColor} value={annotation.color} oninput={(event) => patchAnnotation(annotation.id, { color: event.currentTarget.value }, "color")} />
                  <button class="btn small danger" onclick={() => removeAnnotation(annotation.id)} title="Remove annotation">✕</button>
                </div>
                <div class="grid3 mt">
                  <div class="field">
                    <label>x ({baseUnit})</label>
                    <input class="mono" data-step="grid" value={annotation.x} oninput={(event) => patchAnnotation(annotation.id, { x: event.currentTarget.value }, "x")} />
                  </div>
                  <div class="field">
                    <label>y ({baseUnit})</label>
                    <input class="mono" data-step="grid" value={annotation.y} oninput={(event) => patchAnnotation(annotation.id, { y: event.currentTarget.value }, "y")} />
                  </div>
                  <div class="field">
                    <label>Size ({baseUnit})</label>
                    <input class="mono" data-step="grid" value={annotation.size} oninput={(event) => patchAnnotation(annotation.id, { size: event.currentTarget.value }, "size")} />
                  </div>
                </div>
                <div class="grid3 mt">
                  <div class="field">
                    <label>Rotation (deg)</label>
                    <input class="mono" data-step="1" value={annotation.rotation} oninput={(event) => patchAnnotation(annotation.id, { rotation: event.currentTarget.value }, "rotation")} />
                  </div>
                  <div class="field">
                    <label>Anchor</label>
                    <HintSelect
                      value={annotation.anchor}
                      options={ANCHOR_OPTIONS}
                      ariaLabel="Anchor"
                      onChange={(value) => patchAnnotation(annotation.id, { anchor: value }, "anchor")}
                    />
                  </div>
                </div>
              </div>
            {/each}
          </div>
        </details>

        <details class="section" open={app.project.seams.length > 0}>
          <summary><span class="summary-title">Seam matching <span class="badge">{app.project.seams.length}</span></span></summary>
          <div class="section-body">
            <div class="row mb">
              <button class="btn small" onclick={addSeam} disabled={app.project.pieces.length === 0}>+ Seam check</button>
              <span class="muted tiny">Compares full stitch edges or internal seam lines and suggests matching notches.</span>
            </div>
            {#each app.project.seams as seam (seam.id)}
              {@const seamResult = app.seamEvals[seam.id]}
              <div class="card">
                <div class="card-head">
                  <span class="card-title">Seam check</span>
                  <button class="btn small danger" onclick={() => removeSeam(seam.id)} title="Remove seam check">✕</button>
                </div>
                <div class="grid2">
                  <div class="field">
                    <label>A piece</label>
                    <select value={seam.aPieceId} onchange={(event) => patchSeam(seam.id, { aPieceId: event.currentTarget.value, aEdge: 0, aSeamId: null }, "aPieceId")}>
                      {#each app.project.pieces as item (item.id)}
                        <option value={item.id}>{item.label || item.name}</option>
                      {/each}
                    </select>
                  </div>
                  <div class="field">
                    <label data-hint={HINTS["Seam target"]}>A target</label>
                    <select
                      value={seam.aSeamId ? `seam:${seam.aSeamId}` : `edge:${seam.aEdge}`}
                      onchange={(event) => setSeamTarget(seam.id, "a", event.currentTarget.value)}
                    >
                      {#each seamTargets(seam.aPieceId, seam.aEdge, seam.aSeamId) as option (option.value)}
                        <option value={option.value}>{option.label}</option>
                      {/each}
                    </select>
                  </div>
                </div>
                <div class="grid2 mt">
                  <div class="field">
                    <label>B piece</label>
                    <select value={seam.bPieceId} onchange={(event) => patchSeam(seam.id, { bPieceId: event.currentTarget.value, bEdge: 0, bSeamId: null }, "bPieceId")}>
                      {#each app.project.pieces as item (item.id)}
                        <option value={item.id}>{item.label || item.name}</option>
                      {/each}
                    </select>
                  </div>
                  <div class="field">
                    <label data-hint={HINTS["Seam target"]}>B target</label>
                    <select
                      value={seam.bSeamId ? `seam:${seam.bSeamId}` : `edge:${seam.bEdge}`}
                      onchange={(event) => setSeamTarget(seam.id, "b", event.currentTarget.value)}
                    >
                      {#each seamTargets(seam.bPieceId, seam.bEdge, seam.bSeamId) as option (option.value)}
                        <option value={option.value}>{option.label}</option>
                      {/each}
                    </select>
                  </div>
                </div>
                <div class="grid2 mt">
                  <div class="field">
                    <label>Tolerance ({baseUnit})</label>
                    <input class="mono" data-step="grid" value={seam.tolerance} oninput={(event) => patchSeam(seam.id, { tolerance: event.currentTarget.value }, "tolerance")} />
                  </div>
                  <div class="field">
                    <label>Notch fraction (0–1)</label>
                    <input class="mono" data-step="0.1" value={seam.fraction} oninput={(event) => patchSeam(seam.id, { fraction: event.currentTarget.value }, "fraction")} />
                  </div>
                </div>
                {#if seamResult}
                  {#if seamResult.ok}
                    <div class="row wrap mt">
                      <span class="badge {seamResult.matched ? 'ok' : 'warn'}">{seamResult.matched ? "matched" : "mismatch"}</span>
                      <span class="muted tiny">A {formatLength(seamResult.lengthAMm ?? 0, displayUnit, 2)} · B {formatLength(seamResult.lengthBMm ?? 0, displayUnit, 2)} · Δ {formatLength(seamResult.differenceMm ?? 0, displayUnit, 2)}</span>
                    </div>
                    <div class="small muted mt">{seamResult.message}</div>
                    <button class="btn small mt" onclick={() => addSeamNotches(seam.id)}>Add matching notches at this fraction</button>
                  {:else}
                    <div class="error-box mt">{seamResult.error}</div>
                  {/if}
                {:else}
                  <div class="muted small mt">Waiting for seam evaluation…</div>
                {/if}
              </div>
            {/each}
          </div>
        </details>
      {/if}
    </div>
  </aside>
</div>

{#if piece && pointDialog}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget && event.detail <= 1) pointDialogId = null;
    }}
  >
    <div class="modal connection-modal" role="dialog" aria-modal="true" aria-label={`Edit point ${pointDialog.name}`}>
      <div class="modal-head">
        <h2>Point {pointDialog.name || "(unnamed)"}</h2>
        <button class="btn ghost" onclick={() => (pointDialogId = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <div class="grid3">
          <div class="field">
            <label>Name</label>
            <input class="mono" aria-label="Dialog point name" value={pointDialog.name} oninput={(event) => patchPoint(pointDialog.id, { name: event.currentTarget.value }, "name")} />
          </div>
          <div class="field">
            <label>X ({baseUnit})</label>
            <input class="mono" aria-label="Dialog point x" data-step="grid" value={pointDialog.x} oninput={(event) => patchPoint(pointDialog.id, { x: event.currentTarget.value }, "x")} />
          </div>
          <div class="field">
            <label>Y ({baseUnit})</label>
            <input class="mono" aria-label="Dialog point y" data-step="grid" value={pointDialog.y} oninput={(event) => patchPoint(pointDialog.id, { y: event.currentTarget.value }, "y")} />
          </div>
        </div>
        <div class="row wrap mt">
          <button
            class="btn small"
            class:primary={piece.start.pointId === pointDialog.id}
            disabled={piece.start.pointId === pointDialog.id}
            onclick={() => patchStart({ pointId: pointDialog.id }, "pointId")}
          >Use as start point</button>
          <button class="btn small danger" onclick={() => { const id = pointDialog.id; pointDialogId = null; removePoint(id); }}>Delete point</button>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (pointDialogId = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}

{#if piece && annotationDialog}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget && event.detail <= 1) annotationDialogId = null;
    }}
  >
    <div class="modal connection-modal" role="dialog" aria-modal="true" aria-label="Edit annotation">
      <div class="modal-head">
        <h2>Annotation</h2>
        <button class="btn ghost" onclick={() => (annotationDialogId = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <div class="row wrap">
          <input class="grow" aria-label="Dialog annotation text" placeholder="text" value={annotationDialog.text} oninput={(event) => patchAnnotation(annotationDialog.id, { text: event.currentTarget.value }, "text")} />
          <input type="color" style="width:38px; padding:1px" aria-label="Dialog annotation color" value={annotationDialog.color} oninput={(event) => patchAnnotation(annotationDialog.id, { color: event.currentTarget.value }, "color")} />
        </div>
        <div class="grid3 mt">
          <div class="field">
            <label>X ({baseUnit})</label>
            <input class="mono" aria-label="Dialog annotation x" data-step="grid" value={annotationDialog.x} oninput={(event) => patchAnnotation(annotationDialog.id, { x: event.currentTarget.value }, "x")} />
          </div>
          <div class="field">
            <label>Y ({baseUnit})</label>
            <input class="mono" aria-label="Dialog annotation y" data-step="grid" value={annotationDialog.y} oninput={(event) => patchAnnotation(annotationDialog.id, { y: event.currentTarget.value }, "y")} />
          </div>
          <div class="field">
            <label>Size ({baseUnit})</label>
            <input class="mono" aria-label="Dialog annotation size" data-step="grid" value={annotationDialog.size} oninput={(event) => patchAnnotation(annotationDialog.id, { size: event.currentTarget.value }, "size")} />
          </div>
        </div>
        <div class="grid3 mt">
          <div class="field">
            <label>Rotation (deg)</label>
            <input class="mono" aria-label="Dialog annotation rotation" data-step="1" value={annotationDialog.rotation} oninput={(event) => patchAnnotation(annotationDialog.id, { rotation: event.currentTarget.value }, "rotation")} />
          </div>
          <div class="field">
            <label>Anchor</label>
            <HintSelect
              value={annotationDialog.anchor}
              options={ANCHOR_OPTIONS}
              ariaLabel="Dialog annotation anchor"
              onChange={(value) => patchAnnotation(annotationDialog.id, { anchor: value }, "anchor")}
            />
          </div>
          <div class="field">
            <span class="field-label">Actions</span>
            <button class="btn small danger" onclick={() => { const id = annotationDialog.id; annotationDialogId = null; selectedAnnotationId = null; removeAnnotation(id); }}>Delete annotation</button>
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (annotationDialogId = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}

{#if piece && seamDialog}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget && event.detail <= 1) seamDialogId = null;
    }}
  >
    <div class="modal connection-modal" role="dialog" aria-modal="true" aria-label="Edit internal seam">
      <div class="modal-head">
        <h2>Internal seam {seamDialog.label || seamDialogIndex + 1}</h2>
        <button class="btn ghost" onclick={() => (seamDialogId = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <InternalSeamEditor
          seam={seamDialog}
          index={seamDialogIndex}
          {baseUnit}
          onChange={patchInternalSeam}
          onRemove={(id) => {
            seamDialogId = null;
            if (selectedSeamId === id) selectedSeamId = null;
            removeInternalSeam(id);
          }}
        />
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (seamDialogId = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}

{#if piece && holeDialog}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget && event.detail <= 1) holeDialogId = null;
    }}
  >
    <div class="modal connection-modal" role="dialog" aria-modal="true" aria-label="Edit hole">
      <div class="modal-head">
        <h2>{holeDialog.label || "Hole"} · {holeDialog.kind}</h2>
        <button class="btn ghost" onclick={() => (holeDialogId = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <div class="grid2">
          <div class="field">
            <label>Label</label>
            <input aria-label="Dialog hole label" value={holeDialog.label} placeholder="optional" oninput={(event) => patchHole(holeDialog.id, { label: event.currentTarget.value }, "label")} />
          </div>
          <div class="field">
            <label>Contour kind</label>
            <HintSelect
              value={holeDialog.kind}
              options={HOLE_KIND_OPTIONS}
              ariaLabel="Dialog contour kind"
              onChange={(value) => changeHoleKind(holeDialog.id, value as "polygon" | "piece")}
            />
          </div>
        </div>
        {#if holeDialog.kind === "piece"}
          <div class="field mt">
            <label>Closed contour piece</label>
            <select aria-label="Dialog hole piece" value={holeDialog.pieceId ?? ""} onchange={(event) => patchHole(holeDialog.id, { pieceId: event.currentTarget.value || null }, "pieceId")}>
              <option value="">— choose definition —</option>
              {#each app.project.pieces as other (other.id)}
                {#if other.id !== piece.id}
                  <option value={other.id}>{other.label || other.name} ({other.name})</option>
                {/if}
              {/each}
            </select>
          </div>
        {/if}
        <div class="grid2 mt">
          <div class="field">
            <label>Allowance override ({baseUnit})</label>
            <input class="mono" aria-label="Dialog hole allowance" data-step="grid" placeholder="use contour" value={holeDialog.allowance} oninput={(event) => patchHole(holeDialog.id, { allowance: event.currentTarget.value }, "allowance")} />
          </div>
          <div class="field">
            <label>Join style override</label>
            <HintSelect
              value={holeDialog.joinStyle}
              options={HOLE_JOIN_STYLE_OPTIONS}
              ariaLabel="Dialog join style override"
              onChange={(value) => patchHole(holeDialog.id, { joinStyle: value as HoleDef["joinStyle"] }, "joinStyle")}
            />
          </div>
        </div>
        <div class="field mt">
          <label>Miter limit override</label>
          <input class="mono" aria-label="Dialog hole miter limit" data-step="0.1" placeholder="inherit" value={holeDialog.miterLimit} oninput={(event) => patchHole(holeDialog.id, { miterLimit: event.currentTarget.value }, "miterLimit")} />
        </div>
        {#if holeDialog.kind === "polygon"}
          <div class="muted tiny mt">Drag the polygon points on the canvas to reshape or move the hole. Press Delete to remove the selected hole.</div>
        {/if}
        <div class="row mt">
          <button class="btn small danger" onclick={() => { const id = holeDialog.id; holeDialogId = null; selectedHoleId = null; removeHole(id); }}>Delete hole</button>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (holeDialogId = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}

{#if piece && dialogConnection && dialogIndex >= 0}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget && event.detail <= 1) connectionDialogId = null;
    }}
  >
    <div class="modal connection-modal" role="dialog" aria-modal="true" aria-label={`Edit ${dialogTitle}`}>
      <div class="modal-head">
        <h2>{dialogTitle}</h2>
        <button class="btn ghost" onclick={() => (connectionDialogId = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <ConnectionEditor
          connection={dialogConnection}
          index={dialogIndex}
          count={piece.connections.length}
          {piece}
          {baseUnit}
          edgeLetter={connectionEdges[dialogIndex]?.letter ?? null}
          showTitle={false}
          onPatch={patchConnection}
          onChangeType={changeConnectionType}
          onMove={moveConnection}
          onRemove={removeConnection}
          onAddNotch={addNotch}
          onPatchNotch={patchNotch}
          onRemoveNotch={removeNotch}
        />
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (connectionDialogId = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}
