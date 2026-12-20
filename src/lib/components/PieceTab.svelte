<script lang="ts">
  import { app } from "../state/app.svelte";
  import * as mut from "../project/mutations";
  import type { EditOptions } from "../state/app.svelte";
  import { cleanNumber, formatLength, roundClean, unitFactor } from "../units";
  import type {
    ConnectionDef,
    ConnectionType,
    HoleDef,
    OperationDef,
    OperationType,
    PieceDef,
    PiecePreviewInfo,
    PointDef,
  } from "../project/types";
  import VariableTable from "./VariableTable.svelte";

  const FALLBACK_PREVIEW: PiecePreviewInfo = {
    svg: null,
    viewBox: [200, 150],
    marginMm: 10,
    boundsLowMm: [0, 0],
    points: [],
    edges: [],
  };

  const connectionTypes: { value: ConnectionType; label: string }[] = [
    { value: "line", label: "Line" },
    { value: "parabola", label: "Parabola" },
    { value: "catenary", label: "Catenary" },
    { value: "tangent_arc", label: "Tangent arc" },
    { value: "biarc", label: "Biarc" },
    { value: "close", label: "Close (return to start)" },
  ];
  const operationTypes: { value: OperationType; label: string }[] = [
    { value: "add_notch", label: "Add notch" },
    { value: "add_dart", label: "Add dart" },
    { value: "mirror_join", label: "Mirror and join half" },
    { value: "mirror", label: "Mirror" },
    { value: "rotate", label: "Rotate" },
    { value: "translate", label: "Translate" },
    { value: "rename", label: "Rename" },
  ];

  let overlaySvg: SVGSVGElement | undefined = $state();
  let addPointMode = $state(false);
  let snapToGrid = $state(true);
  let gridStep = $state(1);
  let connectionType = $state<ConnectionType>("line");
  let pendingType = $state<ConnectionType | null>(null);
  let newOperationType = $state<OperationType>("add_notch");
  let dragging: {
    pointId: string;
    pointerId: number;
    inverse: DOMMatrix;
    startSvgX: number;
    startSvgY: number;
    startBaseX: number;
    startBaseY: number;
  } | null = null;

  const piece = $derived.by(() => app.project.pieces.find((item) => item.id === app.ui.selectedPieceId) ?? null);
  const evaluation = $derived.by(() => (piece ? app.pieceEvals[piece.id] : undefined));
  const previewInfo = $derived.by<PiecePreviewInfo>(() => evaluation?.preview ?? FALLBACK_PREVIEW);
  const baseFactor = $derived(unitFactor(app.project.unit));
  const baseUnit = $derived(app.project.unit);
  const displayUnit = $derived(app.project.displayUnit);

  $effect(() => {
    const id = app.ui.selectedPieceId;
    void id;
    pendingType = null;
    addPointMode = false;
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
    app.edit(
      (draft) => {
        const variable = draft.variables.find((item) => item.id === id);
        if (variable) Object.assign(variable, patch);
      },
      { coalesce: `global-var:${id}:${key}` },
    );
  }

  function removeGlobalVariable(id: string): void {
    app.edit((draft) => {
      draft.variables = draft.variables.filter((item) => item.id !== id);
    });
  }

  function patchLocalVariable(id: string, patch: Partial<{ name: string; expression: string }>): void {
    const key = Object.keys(patch)[0] ?? "value";
    editPiece(
      (draft) => {
        const variable = draft.localVariables.find((item) => item.id === id);
        if (variable) Object.assign(variable, patch);
      },
      { coalesce: `local-var:${id}:${key}` },
    );
  }

  function addLocalVariable(): void {
    editPiece((draft) => {
      draft.localVariables.push(mut.createVariable());
    });
  }

  function removeLocalVariable(id: string): void {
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
  }

  function pointIsReferenced(target: PieceDef, id: string): boolean {
    return target.start.pointId === id || target.connections.some((connection) => connection.toPointId === id);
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
  }

  function addPointAt(baseX: number, baseY: number): string | null {
    let createdId: string | null = null;
    editPiece((draft) => {
      const created = mut.createPoint(draft, cleanNumber(baseX), cleanNumber(baseY));
      draft.points.push(created);
      createdId = created.id;
    });
    return createdId;
  }

  function addDefaultPoint(): void {
    const id = addPointAt(0, 0);
    if (id) app.notify("Point added at the origin. Drag it on the canvas or edit its coordinates.", "info");
  }

  function finishPendingConnection(targetId: string): void {
    const type = pendingType;
    if (!type) return;
    editPiece((draft) => {
      draft.connections.push(mut.createConnection(type, targetId));
    });
    pendingType = null;
  }

  function beginAddConnection(): void {
    if (!piece) return;
    if (connectionType === "close") {
      editPiece((draft) => {
        draft.connections.push(mut.createConnection("close", null));
      });
      pendingType = null;
      return;
    }
    if (piece.points.length === 0) {
      app.notify("Add at least one point first: enable “Add point” and click the canvas.", "error");
      return;
    }
    pendingType = connectionType;
    addPointMode = false;
  }

  // ----------------------------------------------------------- coordinates --

  function clientToSvg(clientX: number, clientY: number): { x: number; y: number } {
    if (!overlaySvg) return { x: 0, y: 0 };
    const matrix = overlaySvg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function clientToBase(clientX: number, clientY: number, snap: boolean | null = null): { x: number; y: number } {
    const info = previewInfo;
    const local = clientToSvg(clientX, clientY);
    let x = (local.x - info.marginMm + info.boundsLowMm[0]) / baseFactor;
    let y = (local.y - info.marginMm + info.boundsLowMm[1]) / baseFactor;
    const shouldSnap = snap === null ? snapToGrid : snap;
    if (shouldSnap && gridStep > 0) {
      x = Math.round(x / gridStep) * gridStep;
      y = Math.round(y / gridStep) * gridStep;
    }
    return { x: roundClean(x, 4), y: roundClean(y, 4) };
  }

  function handleBackgroundPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const coords = clientToBase(event.clientX, event.clientY);
    if (pendingType) {
      const type = pendingType;
      let createdId: string | null = null;
      editPiece((draft) => {
        const created = mut.createPoint(draft, cleanNumber(coords.x), cleanNumber(coords.y));
        draft.points.push(created);
        createdId = created.id;
        draft.connections.push(mut.createConnection(type, created.id));
      });
      pendingType = null;
      if (createdId) app.notify("Point created and connection added.", "info");
      return;
    }
    if (addPointMode) {
      addPointAt(coords.x, coords.y);
    }
  }

  function handlePointPointerDown(event: PointerEvent, pointId: string): void {
    event.stopPropagation();
    if (event.button !== 0) return;
    if (pendingType) {
      finishPendingConnection(pointId);
      return;
    }
    const info = previewInfo;
    const point = info.points.find((item) => item.id === pointId);
    const matrix = overlaySvg?.getScreenCTM();
    if (!point || !matrix) return;
    event.preventDefault();
    const inverse = matrix.inverse();
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
    dragging = {
      pointId,
      pointerId: event.pointerId,
      inverse,
      startSvgX: local.x,
      startSvgY: local.y,
      startBaseX: (point.x - info.marginMm + info.boundsLowMm[0]) / baseFactor,
      startBaseY: (point.y - info.marginMm + info.boundsLowMm[1]) / baseFactor,
    };
    overlaySvg?.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!dragging || dragging.pointerId !== event.pointerId) return;
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(dragging.inverse);
    let x = dragging.startBaseX + (local.x - dragging.startSvgX) / baseFactor;
    let y = dragging.startBaseY + (local.y - dragging.startSvgY) / baseFactor;
    if (snapToGrid && gridStep > 0) {
      x = Math.round(x / gridStep) * gridStep;
      y = Math.round(y / gridStep) * gridStep;
    }
    patchPoint(dragging.pointId, { x: cleanNumber(roundClean(x, 4)), y: cleanNumber(roundClean(y, 4)) }, "xy");
  }

  function handlePointerUp(event: PointerEvent): void {
    if (!dragging || dragging.pointerId !== event.pointerId) return;
    try {
      overlaySvg?.releasePointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture may already have been released.
    }
    dragging = null;
    app.endCoalesce();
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
      connection.type = type;
      if (type === "close") {
        connection.toPointId = null;
        connection.cornerRadius = "";
        connection.cornerAllowance = "";
        connection.sag = "";
        connection.split = "";
      } else {
        if ((type === "parabola" || type === "catenary") && !connection.sag.trim()) connection.sag = "1";
        if (type === "biarc" && !connection.split.trim()) connection.split = "0.5";
      }
    });
  }

  function removeConnection(id: string): void {
    editPiece((draft) => {
      draft.connections = draft.connections.filter((item) => item.id !== id);
    });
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
      for (const [pieceId, edge] of [
        [seam.aPieceId, seam.aEdge],
        [seam.bPieceId, seam.bEdge],
      ] as const) {
        const target = draft.pieces.find((item) => item.id === pieceId);
        if (!target) continue;
        const operation = mut.createOperation("add_notch", edge);
        if (operation.type === "add_notch") {
          operation.mode = "at";
          operation.value = seam.fraction;
          operation.label = "seam";
        }
        target.operations.push(operation);
      }
    });
    app.notify("Matching notches were added as post-build operations on both pieces.", "success");
  }

  function seamEdges(pieceId: string, current: number): { index: number; label: string }[] {
    const evalResult = app.pieceEvals[pieceId];
    const options = (evalResult?.edges ?? []).map((edge) => ({
      index: edge.index,
      label: `${edge.letter} (e${edge.index}) · ${formatLength(edge.lengthMm, displayUnit, 1)}`,
    }));
    if (!options.some((item) => item.index === current)) {
      options.push({ index: current, label: `Edge ${current} (not built yet)` });
    }
    return options;
  }
</script>

<div class="workspace">
  <!-- left: pieces + global variables -->
  <aside class="panel">
    <div class="panel-head">
      <h2>Pieces</h2>
      <div class="row">
        <button class="btn small" onclick={addPiece} title="Add a new blank piece">+ New</button>
        <button class="btn small" onclick={duplicatePiece} disabled={!piece} title="Duplicate the selected definition as an independent copy">Duplicate</button>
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
      />
      <div class="info-box mt tiny">
        Expressions: <span class="mono">+ - * / ** ( )</span>, <span class="mono">min max abs sqrt sin cos tan</span> (degrees), <span class="mono">pi</span>. Coordinates and lengths use
        <strong>{baseUnit}</strong>.
      </div>
    </div>
  </aside>

  <!-- center: preview + canvas -->
  <section class="center-col">
    <div class="toolbar-row">
      <button class="btn" class:primary={addPointMode} onclick={() => { addPointMode = !addPointMode; if (addPointMode) pendingType = null; }} disabled={!piece} title="Click empty canvas to add named points">
        {addPointMode ? "Adding points…" : "+ Add point"}
      </button>
      <select bind:value={connectionType} aria-label="Connection type" style="min-width:150px">
        {#each connectionTypes as option (option.value)}
          <option value={option.value}>{option.label}</option>
        {/each}
      </select>
      <button class="btn" onclick={beginAddConnection} disabled={!piece}>Add connection</button>
      {#if pendingType}
        <span class="badge warn">Pick target for {pendingType}: click a point, its row, or empty canvas</span>
        <button class="btn small" onclick={() => (pendingType = null)}>Cancel</button>
      {/if}
      <span class="spacer"></span>
      <label class="check small" title="Snap point coordinates to the grid">
        <input type="checkbox" bind:checked={snapToGrid} /> snap
      </label>
      <input class="mono" type="number" min="0.0001" step="0.5" style="width:68px" bind:value={gridStep} aria-label="Grid step" title={`Grid step in ${baseUnit}`} />
      <span class="muted small">{baseUnit}</span>
    </div>

    <div class="canvas-panel">
      <div class="svg-stage">
        {#if previewInfo.svg}
          <div class="svg-preview-layer">{@html previewInfo.svg}</div>
        {/if}
        <svg
          bind:this={overlaySvg}
          class="overlay"
          class:pointer={addPointMode || pendingType !== null}
          viewBox={`0 0 ${previewInfo.viewBox[0]} ${previewInfo.viewBox[1]}`}
          onpointermove={handlePointerMove}
          onpointerup={handlePointerUp}
          onpointercancel={handlePointerUp}
        >
          <rect x="0" y="0" width={previewInfo.viewBox[0]} height={previewInfo.viewBox[1]} fill="transparent" onpointerdown={handleBackgroundPointerDown} />
          {#each previewInfo.points as point (point.id)}
            <g class="point-handle" class:target={pendingType !== null} onpointerdown={(event) => handlePointPointerDown(event, point.id)}>
              <circle cx={point.x} cy={point.y} r="2" fill={pendingType ? "#1f6f5c" : "#ffffff"} stroke="#1f6f5c" stroke-width="0.55" />
              <text x={point.x + 2.7} y={point.y - 2.3} font-size="3.4" font-weight="700" fill="#17372e" style="pointer-events:none; user-select:none">{point.name}</text>
            </g>
          {/each}
        </svg>
        {#if !piece}
          <div class="stage-empty">Select or create a piece in the left panel.</div>
        {:else if !evaluation}
          <div class="stage-empty">Waiting for the Python preview…</div>
        {:else if !previewInfo.svg && previewInfo.points.length === 0 && !piece.points.length}
          <div class="stage-empty">
            <strong>Start a piece on the grid.</strong><br />
            Enable <em>+ Add point</em> and click the canvas, or add a point from the Points section. Then choose a start point and add connections.
          </div>
        {:else if !previewInfo.svg}
          <div class="stage-empty">
            The piece cannot be built yet. Points stay editable in the overlay and the table while you fix the error shown below.
          </div>
        {/if}
        {#if piece}
          <div class="stage-note">
            y grows downward (SVG coordinates) · grid {gridStep} {baseUnit} · coordinates and sizes in the table use {baseUnit}
          </div>
        {/if}
      </div>
    </div>

    {#if evaluation && !evaluation.ok}
      <div class="error-box" style="margin-bottom:0">
        <strong>Preview shows the last valid state.</strong> Fix the piece to update it.
        {#each evaluation.errors as item, index (index)}
          <div class="mono">{item.path ? `${item.path}: ` : ""}{item.message}</div>
        {/each}
      </div>
    {/if}
    {#if evaluation && evaluation.warnings.length > 0}
      <div class="warning-box" style="margin-bottom:0">
        {#each evaluation.warnings as warning, index (index)}
          <div>{warning}</div>
        {/each}
      </div>
    {/if}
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
                <label for="piece-name">Name (technical)</label>
                <input id="piece-name" class="mono" value={piece.name} oninput={(event) => patchPiece({ name: event.currentTarget.value }, "name")} />
              </div>
              <div class="field">
                <label for="piece-label">Label (on drawing)</label>
                <input id="piece-label" value={piece.label} oninput={(event) => patchPiece({ label: event.currentTarget.value }, "label")} />
              </div>
            </div>
            <div class="grid3 mt">
              <div class="field">
                <label for="piece-join">Join style</label>
                <select id="piece-join" value={piece.settings.joinStyle} onchange={(event) => patchSettings({ joinStyle: event.currentTarget.value as PieceDef["settings"]["joinStyle"] }, "joinStyle")}>
                  <option value="miter">miter</option>
                  <option value="bevel">bevel</option>
                  <option value="round">round</option>
                </select>
              </div>
              <div class="field">
                <label for="piece-miter">Miter limit</label>
                <input id="piece-miter" class="mono" value={piece.settings.miterLimit} oninput={(event) => patchSettings({ miterLimit: event.currentTarget.value }, "miterLimit")} />
              </div>
              <div class="field">
                <label for="piece-tolerance">Tolerance (mm)</label>
                <input id="piece-tolerance" class="mono" value={piece.settings.tolerance} oninput={(event) => patchSettings({ tolerance: event.currentTarget.value }, "tolerance")} />
              </div>
            </div>
            <div class="grid3 mt">
              <div class="field">
                <label for="piece-offset">Offset side (open pieces)</label>
                <select id="piece-offset" value={piece.settings.offsetSide} onchange={(event) => patchSettings({ offsetSide: event.currentTarget.value as PieceDef["settings"]["offsetSide"] }, "offsetSide")}>
                  <option value="left">left</option>
                  <option value="right">right</option>
                </select>
              </div>
              <div class="field">
                <label for="piece-qty">Qty text</label>
                <input id="piece-qty" placeholder="e.g. Cut 2x" value={piece.metadata.qty} oninput={(event) => patchMetadata({ qty: event.currentTarget.value }, "qty")} />
              </div>
              <div class="field">
                <label for="piece-quantity">Quantity (copies)</label>
                <input
                  id="piece-quantity"
                  type="number"
                  min="1"
                  step="1"
                  value={piece.metadata.quantity}
                  oninput={(event) => patchMetadata({ quantity: Math.max(1, Math.trunc(Number(event.currentTarget.value) || 1)) }, "quantity", true)}
                />
              </div>
            </div>
            <div class="grid3 mt">
              <div class="field">
                <label for="piece-material">Material</label>
                <input id="piece-material" value={piece.metadata.material} oninput={(event) => patchMetadata({ material: event.currentTarget.value }, "material")} />
              </div>
              <div class="field">
                <label for="piece-grainline">Grainline</label>
                <select id="piece-grainline" value={piece.metadata.grainline} onchange={(event) => patchMetadata({ grainline: event.currentTarget.value as PieceDef["metadata"]["grainline"] }, "grainline", true)}>
                  <option value="">none</option>
                  <option value="vertical">vertical</option>
                  <option value="horizontal">horizontal</option>
                </select>
              </div>
              <div class="field">
                <span class="field-label">Fold metadata</span>
                <label class="check" style="padding-top:5px">
                  <input type="checkbox" checked={piece.metadata.onFold} onchange={(event) => patchMetadata({ onFold: event.currentTarget.checked }, "onFold", true)} /> cut on fold
                </label>
              </div>
            </div>
            <div class="field mt">
              <label for="piece-note">Note</label>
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
              <div class="card" class:selected={pendingType !== null}>
                <div class="row wrap">
                  <input
                    class="mono"
                    style="width:58px"
                    aria-label="Point name"
                    value={point.name}
                    oninput={(event) => patchPoint(point.id, { name: event.currentTarget.value }, "name")}
                  />
                  <span class="muted">x</span>
                  <input class="mono grow" aria-label="Point x expression" value={point.x} oninput={(event) => patchPoint(point.id, { x: event.currentTarget.value }, "x")} />
                  <span class="muted">y</span>
                  <input class="mono grow" aria-label="Point y expression" value={point.y} oninput={(event) => patchPoint(point.id, { y: event.currentTarget.value }, "y")} />
                </div>
                <div class="row wrap mt" style="justify-content:space-between">
                  <span class="muted tiny">#{index + 1}{point.name ? ` · ${point.name}` : ""}</span>
                  <div class="row">
                    {#if pendingType !== null}
                      <button class="btn small primary" onclick={() => finishPendingConnection(point.id)}>Use as target</button>
                    {/if}
                    <button
                      class="btn small danger"
                      onclick={() => removePoint(point.id)}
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
                <label for="start-point">Point</label>
                <select id="start-point" value={piece.start.pointId ?? ""} onchange={(event) => patchStart({ pointId: event.currentTarget.value || null }, "pointId")}>
                  <option value="">— choose —</option>
                  {#each piece.points as point (point.id)}
                    <option value={point.id}>{point.name || "(unnamed)"}</option>
                  {/each}
                </select>
              </div>
              <div class="field">
                <label for="start-radius">Corner radius ({baseUnit})</label>
                <input id="start-radius" class="mono" placeholder="none" value={piece.start.cornerRadius} oninput={(event) => patchStart({ cornerRadius: event.currentTarget.value }, "cornerRadius")} />
              </div>
              <div class="field">
                <label for="start-allowance">Corner allowance ({baseUnit})</label>
                <input id="start-allowance" class="mono" placeholder="none" value={piece.start.cornerAllowance} oninput={(event) => patchStart({ cornerAllowance: event.currentTarget.value }, "cornerAllowance")} />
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
              {@const target = piece.points.find((item) => item.id === connection.toPointId)}
              <div class="card">
                <div class="card-head">
                  <span class="card-title">#{index + 1} · {connection.type}{connection.type !== "close" && target ? ` → ${target.name}` : ""}</span>
                  <div class="row">
                    <button class="btn small" disabled={index === 0} onclick={() => moveConnection(index, -1)} title="Move earlier">↑</button>
                    <button class="btn small" disabled={index === piece.connections.length - 1} onclick={() => moveConnection(index, 1)} title="Move later">↓</button>
                    <button class="btn small danger" onclick={() => removeConnection(connection.id)} title="Remove connection">✕</button>
                  </div>
                </div>
                <div class="grid2">
                  <div class="field">
                    <label>Type</label>
                    <select value={connection.type} onchange={(event) => changeConnectionType(connection.id, event.currentTarget.value as ConnectionType)}>
                      {#each connectionTypes as option (option.value)}
                        <option value={option.value}>{option.label}</option>
                      {/each}
                    </select>
                  </div>
                  {#if connection.type === "close"}
                    <div class="field">
                      <span class="field-label">Target</span>
                      <div class="small muted" style="padding-top:5px">Returns to the start point {piece.points.find((item) => item.id === piece.start.pointId)?.name ?? "?"}.</div>
                    </div>
                  {:else}
                    <div class="field">
                      <label>Target point</label>
                      <select value={connection.toPointId ?? ""} onchange={(event) => patchConnection(connection.id, { toPointId: event.currentTarget.value || null }, "toPointId")}>
                        <option value="">— choose —</option>
                        {#each piece.points as point (point.id)}
                          <option value={point.id}>{point.name || "(unnamed)"}</option>
                        {/each}
                      </select>
                    </div>
                  {/if}
                </div>
                <div class="grid3 mt">
                  <div class="field">
                    <label>Allowance ({baseUnit})</label>
                    <input class="mono" value={connection.allowance} oninput={(event) => patchConnection(connection.id, { allowance: event.currentTarget.value }, "allowance")} />
                  </div>
                  {#if connection.type === "parabola" || connection.type === "catenary"}
                    <div class="field">
                      <label>Sag ({baseUnit})</label>
                      <input class="mono" value={connection.sag} oninput={(event) => patchConnection(connection.id, { sag: event.currentTarget.value }, "sag")} />
                    </div>
                  {:else if connection.type === "biarc"}
                    <div class="field">
                      <label>Split (0–1)</label>
                      <input class="mono" value={connection.split} oninput={(event) => patchConnection(connection.id, { split: event.currentTarget.value }, "split")} />
                    </div>
                  {:else}
                    <div></div>
                  {/if}
                  <div class="field">
                    <label>Label</label>
                    <input value={connection.label} placeholder="optional" oninput={(event) => patchConnection(connection.id, { label: event.currentTarget.value }, "label")} />
                  </div>
                </div>
                {#if connection.type !== "close"}
                  <div class="grid3 mt">
                    <div class="field">
                      <label>Corner radius ({baseUnit})</label>
                      <input class="mono" placeholder="none" value={connection.cornerRadius} oninput={(event) => patchConnection(connection.id, { cornerRadius: event.currentTarget.value }, "cornerRadius")} />
                    </div>
                    <div class="field">
                      <label>Corner allowance ({baseUnit})</label>
                      <input class="mono" placeholder="none" value={connection.cornerAllowance} oninput={(event) => patchConnection(connection.id, { cornerAllowance: event.currentTarget.value }, "cornerAllowance")} />
                    </div>
                    <div class="field">
                      <span class="field-label">Fold edge</span>
                      <label class="check" style="padding-top:5px">
                        <input type="checkbox" checked={connection.fold} onchange={(event) => patchConnection(connection.id, { fold: event.currentTarget.checked }, "fold")} /> cut on fold edge
                      </label>
                    </div>
                  </div>
                {:else}
                  <div class="mt">
                    <label class="check small">
                      <input type="checkbox" checked={connection.fold} onchange={(event) => patchConnection(connection.id, { fold: event.currentTarget.checked }, "fold")} /> fold edge
                    </label>
                  </div>
                {/if}
                <div class="divider" style="margin:8px 0"></div>
                <div class="row wrap" style="justify-content:space-between">
                  <span class="muted tiny">Notches on this edge</span>
                  <button class="btn small" onclick={() => addNotch(connection.id)}>+ Notch</button>
                </div>
                {#each connection.notches as notch (notch.id)}
                  <div class="row wrap mt">
                    <select style="width:96px" value={notch.mode} onchange={(event) => patchNotch(connection.id, notch.id, { mode: event.currentTarget.value as "at" | "distance" }, "mode")}>
                      <option value="at">fraction</option>
                      <option value="distance">distance</option>
                    </select>
                    <input
                      class="mono"
                      style="width:72px"
                      title={notch.mode === "at" ? "Fraction 0..1 along the edge" : `Distance in ${baseUnit}`}
                      value={notch.value}
                      oninput={(event) => patchNotch(connection.id, notch.id, { value: event.currentTarget.value }, "value")}
                    />
                    <span class="muted tiny">{notch.mode === "at" ? "0..1" : baseUnit}</span>
                    <input class="grow" placeholder="label" value={notch.label} oninput={(event) => patchNotch(connection.id, notch.id, { label: event.currentTarget.value }, "label")} />
                    <button class="btn small danger" onclick={() => removeNotch(connection.id, notch.id)} title="Remove notch">✕</button>
                  </div>
                {/each}
              </div>
            {/each}
          </div>
        </details>

        <details class="section" open={piece.holes.length > 0}>
          <summary><span class="summary-title">Holes <span class="badge">{piece.holes.length}</span></span></summary>
          <div class="section-body">
            <div class="row wrap mb">
              <button class="btn small" onclick={() => addHole("polygon")}>+ Polygon hole</button>
              <button class="btn small" onclick={() => addHole("piece")}>+ Contour hole</button>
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
                    <select value={hole.kind} onchange={(event) => changeHoleKind(hole.id, event.currentTarget.value as "polygon" | "piece")}>
                      <option value="polygon">Polygon points</option>
                      <option value="piece">Closed piece definition</option>
                    </select>
                  </div>
                  <div class="field">
                    <label>Label</label>
                    <input value={hole.label} placeholder="optional" oninput={(event) => patchHole(hole.id, { label: event.currentTarget.value }, "label")} />
                  </div>
                </div>
                {#if hole.kind === "polygon"}
                  <div class="mt">
                    <div class="row wrap" style="justify-content:space-between">
                      <span class="muted tiny">Polygon points in {baseUnit} (at least 3)</span>
                      <button class="btn small" onclick={() => addHolePoint(hole.id)}>+ Point</button>
                    </div>
                    {#each hole.points as hp, pointIndex (hp.id)}
                      <div class="row wrap mt">
                        <span class="muted tiny" style="width:18px">#{pointIndex + 1}</span>
                        <span class="muted">x</span>
                        <input class="mono grow" value={hp.x} oninput={(event) => patchHolePoint(hole.id, hp.id, { x: event.currentTarget.value }, "x")} />
                        <span class="muted">y</span>
                        <input class="mono grow" value={hp.y} oninput={(event) => patchHolePoint(hole.id, hp.id, { y: event.currentTarget.value }, "y")} />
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
                    <input class="mono" placeholder="use contour" value={hole.allowance} oninput={(event) => patchHole(hole.id, { allowance: event.currentTarget.value }, "allowance")} />
                  </div>
                  <div class="field">
                    <label>Join style override</label>
                    <select value={hole.joinStyle} onchange={(event) => patchHole(hole.id, { joinStyle: event.currentTarget.value as HoleDef["joinStyle"] }, "joinStyle")}>
                      <option value="">inherit</option>
                      <option value="miter">miter</option>
                      <option value="bevel">bevel</option>
                      <option value="round">round</option>
                    </select>
                  </div>
                </div>
                <div class="field mt">
                  <label>Miter limit override</label>
                  <input class="mono" placeholder="inherit" value={hole.miterLimit} oninput={(event) => patchHole(hole.id, { miterLimit: event.currentTarget.value }, "miterLimit")} />
                </div>
              </div>
            {/each}
          </div>
        </details>

        <details class="section" open={piece.operations.length > 0}>
          <summary><span class="summary-title">Post-build operations <span class="badge">{piece.operations.length}</span></span></summary>
          <div class="section-body">
            <div class="row wrap mb">
              <select bind:value={newOperationType} style="width:165px">
                {#each operationTypes as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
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
                  <select value={operation.type} onchange={(event) => changeOperationType(operation.id, event.currentTarget.value as OperationType)}>
                    {#each operationTypes as option (option.value)}
                      <option value={option.value}>{option.label}</option>
                    {/each}
                  </select>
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
                      <select value={operation.mode} onchange={(event) => patchOperation(operation.id, { mode: event.currentTarget.value }, "mode")}>
                        <option value="at">fraction 0..1</option>
                        <option value="distance">distance in {baseUnit}</option>
                      </select>
                    </div>
                  </div>
                  <div class="grid2 mt">
                    <div class="field">
                      <label>Value ({operation.mode === "at" ? "fraction" : baseUnit})</label>
                      <input class="mono" value={operation.value} oninput={(event) => patchOperation(operation.id, { value: event.currentTarget.value }, "value")} />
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
                      <select value={operation.mode} onchange={(event) => patchOperation(operation.id, { mode: event.currentTarget.value }, "mode")}>
                        <option value="at">fraction 0..1</option>
                        <option value="distance">distance in {baseUnit}</option>
                      </select>
                    </div>
                  </div>
                  <div class="grid3 mt">
                    <div class="field">
                      <label>Position value ({operation.mode === "at" ? "fraction" : baseUnit})</label>
                      <input class="mono" value={operation.value} oninput={(event) => patchOperation(operation.id, { value: event.currentTarget.value }, "value")} />
                    </div>
                    <div class="field">
                      <label>Width ({baseUnit})</label>
                      <input class="mono" value={operation.width} oninput={(event) => patchOperation(operation.id, { width: event.currentTarget.value }, "width")} />
                    </div>
                    <div class="field">
                      <label>Label</label>
                      <input value={operation.label} placeholder="optional" oninput={(event) => patchOperation(operation.id, { label: event.currentTarget.value }, "label")} />
                    </div>
                  </div>
                  <div class="grid3 mt">
                    <div class="field">
                      <label>Apex mode</label>
                      <select value={operation.apexMode} onchange={(event) => patchOperation(operation.id, { apexMode: event.currentTarget.value }, "apexMode")}>
                        <option value="depth">depth</option>
                        <option value="apex">apex coordinates</option>
                      </select>
                    </div>
                    {#if operation.apexMode === "depth"}
                      <div class="field">
                        <label>Depth ({baseUnit})</label>
                        <input class="mono" value={operation.depth} oninput={(event) => patchOperation(operation.id, { depth: event.currentTarget.value }, "depth")} />
                      </div>
                    {:else}
                      <div class="field">
                        <label>Apex X ({baseUnit})</label>
                        <input class="mono" value={operation.apexX} oninput={(event) => patchOperation(operation.id, { apexX: event.currentTarget.value }, "apexX")} />
                      </div>
                      <div class="field">
                        <label>Apex Y ({baseUnit})</label>
                        <input class="mono" value={operation.apexY} oninput={(event) => patchOperation(operation.id, { apexY: event.currentTarget.value }, "apexY")} />
                      </div>
                    {/if}
                  </div>
                {:else if operation.type === "mirror_join" || operation.type === "mirror"}
                  <div class="grid2 mt">
                    <div class="field">
                      <label>Axis</label>
                      <select value={operation.axis} onchange={(event) => patchOperation(operation.id, { axis: event.currentTarget.value }, "axis")}>
                        <option value="x">x (vertical line x = at)</option>
                        <option value="y">y (horizontal line y = at)</option>
                      </select>
                    </div>
                    <div class="field">
                      <label>At ({baseUnit})</label>
                      <input class="mono" value={operation.at} oninput={(event) => patchOperation(operation.id, { at: event.currentTarget.value }, "at")} />
                    </div>
                  </div>
                {:else if operation.type === "rotate"}
                  <div class="grid3 mt">
                    <div class="field">
                      <label>Angle (deg, clockwise)</label>
                      <input class="mono" value={operation.angle} oninput={(event) => patchOperation(operation.id, { angle: event.currentTarget.value }, "angle")} />
                    </div>
                    <div class="field">
                      <label>Origin X ({baseUnit})</label>
                      <input class="mono" value={operation.originX} oninput={(event) => patchOperation(operation.id, { originX: event.currentTarget.value }, "originX")} />
                    </div>
                    <div class="field">
                      <label>Origin Y ({baseUnit})</label>
                      <input class="mono" value={operation.originY} oninput={(event) => patchOperation(operation.id, { originY: event.currentTarget.value }, "originY")} />
                    </div>
                  </div>
                {:else if operation.type === "translate"}
                  <div class="grid2 mt">
                    <div class="field">
                      <label>dx ({baseUnit})</label>
                      <input class="mono" value={operation.dx} oninput={(event) => patchOperation(operation.id, { dx: event.currentTarget.value }, "dx")} />
                    </div>
                    <div class="field">
                      <label>dy ({baseUnit})</label>
                      <input class="mono" value={operation.dy} oninput={(event) => patchOperation(operation.id, { dy: event.currentTarget.value }, "dy")} />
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
              <button class="btn small" onclick={addAnnotation}>+ Annotation</button>
              <span class="muted tiny">Single-line text placed in final piece coordinates after operations.</span>
            </div>
            {#each piece.annotations as annotation (annotation.id)}
              <div class="card">
                <div class="row wrap">
                  <input class="grow" placeholder="text" value={annotation.text} oninput={(event) => patchAnnotation(annotation.id, { text: event.currentTarget.value }, "text")} />
                  <input type="color" style="width:34px; padding:1px" value={annotation.color} oninput={(event) => patchAnnotation(annotation.id, { color: event.currentTarget.value }, "color")} title="Text color" />
                  <button class="btn small danger" onclick={() => removeAnnotation(annotation.id)} title="Remove annotation">✕</button>
                </div>
                <div class="grid3 mt">
                  <div class="field">
                    <label>x ({baseUnit})</label>
                    <input class="mono" value={annotation.x} oninput={(event) => patchAnnotation(annotation.id, { x: event.currentTarget.value }, "x")} />
                  </div>
                  <div class="field">
                    <label>y ({baseUnit})</label>
                    <input class="mono" value={annotation.y} oninput={(event) => patchAnnotation(annotation.id, { y: event.currentTarget.value }, "y")} />
                  </div>
                  <div class="field">
                    <label>Size ({baseUnit})</label>
                    <input class="mono" value={annotation.size} oninput={(event) => patchAnnotation(annotation.id, { size: event.currentTarget.value }, "size")} />
                  </div>
                </div>
                <div class="grid3 mt">
                  <div class="field">
                    <label>Rotation (deg)</label>
                    <input class="mono" value={annotation.rotation} oninput={(event) => patchAnnotation(annotation.id, { rotation: event.currentTarget.value }, "rotation")} />
                  </div>
                  <div class="field">
                    <label>Anchor</label>
                    <select value={annotation.anchor} onchange={(event) => patchAnnotation(annotation.id, { anchor: event.currentTarget.value }, "anchor")}>
                      <option value="start">start</option>
                      <option value="middle">middle</option>
                      <option value="end">end</option>
                    </select>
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
              <span class="muted tiny">Compares full stitch edges and suggests matching notches.</span>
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
                    <select value={seam.aPieceId} onchange={(event) => patchSeam(seam.id, { aPieceId: event.currentTarget.value, aEdge: 0 }, "aPieceId")}>
                      {#each app.project.pieces as item (item.id)}
                        <option value={item.id}>{item.label || item.name}</option>
                      {/each}
                    </select>
                  </div>
                  <div class="field">
                    <label>A edge</label>
                    <select value={seam.aEdge} onchange={(event) => patchSeam(seam.id, { aEdge: Number(event.currentTarget.value) }, "aEdge")}>
                      {#each seamEdges(seam.aPieceId, seam.aEdge) as option (option.index)}
                        <option value={option.index}>{option.label}</option>
                      {/each}
                    </select>
                  </div>
                </div>
                <div class="grid2 mt">
                  <div class="field">
                    <label>B piece</label>
                    <select value={seam.bPieceId} onchange={(event) => patchSeam(seam.id, { bPieceId: event.currentTarget.value, bEdge: 0 }, "bPieceId")}>
                      {#each app.project.pieces as item (item.id)}
                        <option value={item.id}>{item.label || item.name}</option>
                      {/each}
                    </select>
                  </div>
                  <div class="field">
                    <label>B edge</label>
                    <select value={seam.bEdge} onchange={(event) => patchSeam(seam.id, { bEdge: Number(event.currentTarget.value) }, "bEdge")}>
                      {#each seamEdges(seam.bPieceId, seam.bEdge) as option (option.index)}
                        <option value={option.index}>{option.label}</option>
                      {/each}
                    </select>
                  </div>
                </div>
                <div class="grid2 mt">
                  <div class="field">
                    <label>Tolerance ({baseUnit})</label>
                    <input class="mono" value={seam.tolerance} oninput={(event) => patchSeam(seam.id, { tolerance: event.currentTarget.value }, "tolerance")} />
                  </div>
                  <div class="field">
                    <label>Notch fraction (0–1)</label>
                    <input class="mono" value={seam.fraction} oninput={(event) => patchSeam(seam.id, { fraction: event.currentTarget.value }, "fraction")} />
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
