<script lang="ts">
  import { CONNECTION_TYPES, connectionTargetIds, connectionTitle } from "../connections";
  import { isMultiPointConnection } from "../project/mutations";
  import HintSelect from "./HintSelect.svelte";
  import { ARC_SIDE_OPTIONS, HINTS, NOTCH_MODE_OPTIONS } from "../hints";
  import type { ConnectionDef, ConnectionType, PieceDef } from "../project/types";

  let {
    connection,
    index,
    count,
    piece,
    baseUnit,
    edgeLetter = null,
    showTitle = true,
    onPatch,
    onChangeType,
    onMove,
    onRemove,
    onAddNotch,
    onPatchNotch,
    onRemoveNotch,
  }: {
    connection: ConnectionDef;
    index: number;
    count: number;
    piece: PieceDef;
    baseUnit: string;
    edgeLetter?: string | null;
    showTitle?: boolean;
    onPatch: (id: string, patch: Partial<ConnectionDef>, key: string) => void;
    onChangeType: (id: string, type: ConnectionType) => void;
    onMove: (index: number, delta: number) => void;
    onRemove: (id: string) => void;
    onAddNotch: (connectionId: string) => void;
    onPatchNotch: (
      connectionId: string,
      notchId: string,
      patch: Partial<{ mode: "at" | "distance"; value: string; label: string }>,
      key: string,
    ) => void;
    onRemoveNotch: (connectionId: string, notchId: string) => void;
  } = $props();

  const title = $derived(connectionTitle(index, connection, piece.points, edgeLetter));
  const multi = $derived(isMultiPointConnection(connection.type));
  const targets = $derived(connectionTargetIds(connection));
  const maxTargets = $derived(connection.type === "arc3" ? 2 : Number.POSITIVE_INFINITY);
  const availableTargets = $derived(piece.points.filter((point) => !targets.includes(point.id)));
  const folds = $derived(connection.folds ?? []);

  function foldsTotalExpression(values: string[]): string {
    const parts = values.map((value) => value.trim()).filter((value) => value.length > 0);
    if (parts.length === 0) return "0";
    return parts
      .map((value) => (/^[A-Za-z0-9_.]+$/.test(value) ? value : `(${value})`))
      .join(" + ");
  }

  function setFolds(next: string[]): void {
    onPatch(connection.id, { folds: next }, "folds");
  }

  function setFold(index: number, value: string): void {
    const next = [...folds];
    next[index] = value;
    setFolds(next);
  }

  function addFold(): void {
    setFolds([...folds, "1"]);
  }

  function removeFold(index: number): void {
    setFolds(folds.filter((_value, itemIndex) => itemIndex !== index));
  }

  function moveFold(index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= folds.length) return;
    const next = [...folds];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setFolds(next);
  }

  function updateTargets(next: string[]): void {
    onPatch(
      connection.id,
      { toPointIds: next, toPointId: next.length > 0 ? next[next.length - 1] : null },
      "toPointIds",
    );
  }

  function appendTarget(targetId: string): void {
    if (!targetId || targets.length >= maxTargets) return;
    updateTargets([...targets, targetId]);
  }

  function removeTarget(targetIndex: number): void {
    updateTargets(targets.filter((_id, idx) => idx !== targetIndex));
  }

  function moveTarget(targetIndex: number, delta: number): void {
    const nextIndex = targetIndex + delta;
    if (nextIndex < 0 || nextIndex >= targets.length) return;
    const next = [...targets];
    const [item] = next.splice(targetIndex, 1);
    next.splice(nextIndex, 0, item);
    updateTargets(next);
  }

  function pointName(id: string): string {
    return piece.points.find((point) => point.id === id)?.name || "(unnamed)";
  }
</script>

<div class="card connection-editor">
  {#if showTitle}
    <div class="card-head">
      <span class="card-title">{title}</span>
      <div class="row">
        <button class="btn small" disabled={index === 0} onclick={() => onMove(index, -1)} title="Move earlier">↑</button>
        <button class="btn small" disabled={index === count - 1} onclick={() => onMove(index, 1)} title="Move later">↓</button>
        <button class="btn small danger" onclick={() => onRemove(connection.id)} title="Remove connection">✕</button>
      </div>
    </div>
  {/if}
  <div class="grid2">
    <div class="field">
      <label data-hint={HINTS.connectionType}>Type</label>
      <HintSelect
        value={connection.type}
        options={CONNECTION_TYPES}
        ariaLabel="Connection type"
        buttonHint={HINTS.connectionType}
        onChange={(value) => onChangeType(connection.id, value as ConnectionType)}
      />
    </div>
    {#if connection.type === "close"}
      <div class="field">
        <span class="field-label">Target</span>
        <div class="small muted" style="padding-top:5px">Returns to the start point {piece.points.find((item) => item.id === piece.start.pointId)?.name ?? "?"}.</div>
      </div>
    {:else if multi}
      <div class="field">
        <span class="field-label">{connection.type === "arc3" ? "Waypoints (middle, end)" : "Target points (ordered)"}</span>
        <div class="small muted" style="padding-top:5px">
          {#if targets.length === 0}
            No target points yet.
          {:else}
            {targets.map(pointName).join(" → ")}
          {/if}
          {#if connection.type === "arc3" && targets.length < 2}
            · needs {2 - targets.length} more point{2 - targets.length === 1 ? "" : "s"}
          {/if}
        </div>
      </div>
    {:else}
      <div class="field">
        <label>Target point</label>
        <select value={connection.toPointId ?? ""} onchange={(event) => onPatch(connection.id, { toPointId: event.currentTarget.value || null }, "toPointId")}>
          <option value="">— choose —</option>
          {#each piece.points as point (point.id)}
            <option value={point.id}>{point.name || "(unnamed)"}</option>
          {/each}
        </select>
      </div>
    {/if}
  </div>

  {#if multi}
    <div class="mt">
      {#each targets as targetId, targetIndex (targetId)}
        <div class="row wrap" style="margin-bottom:5px">
          <span class="muted tiny" style="width:22px">{connection.type === "arc3" ? (targetIndex === 0 ? "mid" : "end") : `#${targetIndex + 1}`}</span>
          <select
            class="grow"
            value={targetId}
            onchange={(event) => {
              const next = [...targets];
              next[targetIndex] = event.currentTarget.value;
              updateTargets(next);
            }}
          >
            {#each piece.points as point (point.id)}
              <option value={point.id}>{point.name || "(unnamed)"}</option>
            {/each}
          </select>
          <button class="btn small" disabled={targetIndex === 0} onclick={() => moveTarget(targetIndex, -1)} title="Move waypoint earlier">↑</button>
          <button class="btn small" disabled={targetIndex === targets.length - 1} onclick={() => moveTarget(targetIndex, 1)} title="Move waypoint later">↓</button>
          <button class="btn small danger" onclick={() => removeTarget(targetIndex)} title="Remove waypoint">✕</button>
        </div>
      {/each}
      {#if targets.length < maxTargets && availableTargets.length > 0}
        <select
          aria-label="Add target point"
          data-hint={HINTS.targetPoints}
          value=""
          onchange={(event) => {
            const value = event.currentTarget.value;
            event.currentTarget.value = "";
            appendTarget(value);
          }}
        >
          <option value="">+ Add target point…</option>
          {#each availableTargets as point (point.id)}
            <option value={point.id}>{point.name || "(unnamed)"}</option>
          {/each}
        </select>
      {/if}
    </div>
  {/if}

  <div class="grid3 mt">
    <div class="field">
      <label data-hint={folds.length > 0 ? HINTS.hemAllowance : HINTS["Allowance"]}>Allowance ({baseUnit})</label>
      {#if folds.length > 0}
        <input
          class="mono"
          disabled
          aria-label="Allowance calculated from hem folds"
          data-hint={HINTS.hemAllowance}
          value={foldsTotalExpression(folds)}
        />
      {:else}
        <input class="mono" data-step="grid" value={connection.allowance} oninput={(event) => onPatch(connection.id, { allowance: event.currentTarget.value }, "allowance")} />
      {/if}
    </div>
    {#if connection.type === "parabola" || connection.type === "catenary"}
      <div class="field">
        <label>Sag ({baseUnit})</label>
        <input class="mono" data-step="grid" value={connection.sag} oninput={(event) => onPatch(connection.id, { sag: event.currentTarget.value }, "sag")} />
      </div>
    {:else if connection.type === "biarc"}
      <div class="field">
        <label>Split (0–1)</label>
        <input class="mono" data-step="0.1" value={connection.split} oninput={(event) => onPatch(connection.id, { split: event.currentTarget.value }, "split")} />
      </div>
    {:else if connection.type === "polyline"}
      <div class="field">
        <label>Bend radius ({baseUnit})</label>
        <input class="mono" data-step="grid" placeholder="0" value={connection.bendRadius ?? ""} oninput={(event) => onPatch(connection.id, { bendRadius: event.currentTarget.value }, "bendRadius")} />
      </div>
    {:else if connection.type === "spline"}
      <div class="field">
        <label>Tension (0 loose – 1 tight)</label>
        <input class="mono" data-step="0.1" value={connection.tension ?? "0.5"} oninput={(event) => onPatch(connection.id, { tension: event.currentTarget.value }, "tension")} />
      </div>
    {:else if connection.type === "arc"}
      <div class="field">
        <label>Radius ({baseUnit}, empty = half chord)</label>
        <input
          class="mono"
          data-step="grid"
          placeholder="auto (half distance)"
          value={connection.arcRadius ?? ""}
          oninput={(event) => onPatch(connection.id, { arcRadius: event.currentTarget.value }, "arcRadius")}
        />
      </div>
    {:else}
      <div></div>
    {/if}
    <div class="field">
      <label>Label</label>
      <input value={connection.label} placeholder="optional" oninput={(event) => onPatch(connection.id, { label: event.currentTarget.value }, "label")} />
    </div>
  </div>

  {#if connection.type === "arc"}
    <div class="grid2 mt">
      <div class="field">
        <label>Arc side</label>
        <HintSelect
          value={connection.arcSide ?? "left"}
          options={ARC_SIDE_OPTIONS}
          ariaLabel="Arc side"
          buttonHint={HINTS["Arc side"]}
          onChange={(value) => onPatch(connection.id, { arcSide: value as "left" | "right" }, "arcSide")}
        />
      </div>
      <div class="field">
        <span class="field-label">Large arc (&gt; 180°)</span>
        <label class="check" style="padding-top:5px" data-hint={HINTS.useMajorArc}>
          <input
            type="checkbox"
            checked={connection.arcLarge ?? false}
            onchange={(event) => onPatch(connection.id, { arcLarge: event.currentTarget.checked }, "arcLarge")}
          /> use major arc when radius &gt; half chord
        </label>
      </div>
    </div>
  {/if}

  {#if connection.type !== "close"}
    <div class="grid3 mt">
      <div class="field">
        <label>Corner radius ({baseUnit})</label>
        <input class="mono" data-step="grid" placeholder="none" value={connection.cornerRadius} oninput={(event) => onPatch(connection.id, { cornerRadius: event.currentTarget.value }, "cornerRadius")} />
      </div>
      <div class="field">
        <label>Corner allowance ({baseUnit})</label>
        <input class="mono" data-step="grid" placeholder="none" value={connection.cornerAllowance} oninput={(event) => onPatch(connection.id, { cornerAllowance: event.currentTarget.value }, "cornerAllowance")} />
      </div>
      <div class="field">
        <span class="field-label">Fold edge</span>
        <label class="check" style="padding-top:5px" data-hint={HINTS["cut on fold edge"]}>
          <input type="checkbox" checked={connection.fold} onchange={(event) => onPatch(connection.id, { fold: event.currentTarget.checked }, "fold")} /> cut on fold edge
        </label>
      </div>
    </div>
  {:else}
    <div class="mt">
      <label class="check small" data-hint={HINTS["fold edge"]}>
        <input type="checkbox" checked={connection.fold} onchange={(event) => onPatch(connection.id, { fold: event.currentTarget.checked }, "fold")} /> fold edge
      </label>
    </div>
  {/if}
  <div class="mt hem-folds">
    <div class="row wrap" style="justify-content:space-between">
      <span class="field-label" data-hint={HINTS.hemFolds}>Hem folds</span>
      <div class="row wrap">
        <button class="btn small" type="button" onclick={() => setFolds(["1"])} data-hint={HINTS.hemSingleFold}>Single fold</button>
        <button class="btn small" type="button" onclick={() => setFolds(["1", "1"])} data-hint={HINTS.hemDoubleFold}>Double fold</button>
      </div>
    </div>
    {#if folds.length > 0}
      {#each folds as fold, foldIndex (foldIndex)}
        <div class="row wrap mt">
          <span class="muted tiny" style="min-width:42px">Fold {foldIndex + 1}</span>
          <input
            class="mono"
            style="width:74px"
            aria-label={`Hem fold width ${foldIndex + 1}`}
            data-hint={HINTS.hemFoldWidth}
            data-step="grid"
            value={fold}
            oninput={(event) => setFold(foldIndex, event.currentTarget.value)}
          />
          <span class="muted tiny">{baseUnit}</span>
          <button class="btn small" type="button" disabled={foldIndex === 0} onclick={() => moveFold(foldIndex, -1)} title="Move toward cut edge">↑</button>
          <button class="btn small" type="button" disabled={foldIndex === folds.length - 1} onclick={() => moveFold(foldIndex, 1)} title="Move toward stitch line">↓</button>
          <button class="btn small danger" type="button" onclick={() => removeFold(foldIndex)} title="Remove fold">✕</button>
        </div>
      {/each}
      <div class="row wrap mt">
        <button class="btn small" type="button" onclick={addFold} data-hint={HINTS.hemAddFold}>+ Fold</button>
        <span class="muted tiny">Widths from cut edge inward · allowance is their sum</span>
      </div>
    {/if}
  </div>
  <div class="divider" style="margin:8px 0"></div>
  <div class="row wrap" style="justify-content:space-between">
    <span class="muted tiny" data-hint={HINTS["Notches on this edge"]}>Notches on this edge</span>
    <button class="btn small" onclick={() => onAddNotch(connection.id)}>+ Notch</button>
  </div>
  {#each connection.notches as notch (notch.id)}
    <div class="row wrap mt">
      <HintSelect
        value={notch.mode}
        options={NOTCH_MODE_OPTIONS}
        ariaLabel="Notch mode"
        buttonHint={HINTS.notchMode}
        onChange={(value) => onPatchNotch(connection.id, notch.id, { mode: value as "at" | "distance" }, "mode")}
        style="width:100px"
      />
      <input
        class="mono"
        aria-label="Notch value"
        data-hint={notch.mode === "at" ? HINTS.notchValueAt : HINTS.notchValueDistance}
        data-step={notch.mode === "at" ? "0.1" : "grid"}
        style="width:72px"
        value={notch.value}
        oninput={(event) => onPatchNotch(connection.id, notch.id, { value: event.currentTarget.value }, "value")}
      />
      <span class="muted tiny">{notch.mode === "at" ? "0..1" : baseUnit}</span>
      <input class="grow" aria-label="Notch label" data-hint={HINTS.notchLabel} placeholder="label" value={notch.label} oninput={(event) => onPatchNotch(connection.id, notch.id, { label: event.currentTarget.value }, "label")} />
      <button class="btn small danger" onclick={() => onRemoveNotch(connection.id, notch.id)} title="Remove notch">✕</button>
    </div>
  {/each}
  {#if !showTitle}
    <div class="row wrap mt" style="justify-content:space-between">
      <div class="row">
        <button class="btn small" disabled={index === 0} onclick={() => onMove(index, -1)} title="Move earlier">↑ Move earlier</button>
        <button class="btn small" disabled={index === count - 1} onclick={() => onMove(index, 1)} title="Move later">↓ Move later</button>
      </div>
      <button class="btn small danger" onclick={() => onRemove(connection.id)} title="Remove connection">Remove connection</button>
    </div>
  {/if}
</div>
