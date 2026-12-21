<script lang="ts">
  import HintSelect from "./HintSelect.svelte";
  import { ARC_SIDE_OPTIONS, HINTS, INTERNAL_SEAM_TYPE_OPTIONS, NOTCH_MODE_OPTIONS } from "../hints";
  import { createInternalSeamNode, createNotch } from "../project/mutations";
  import type { InternalSeamDef, InternalSeamKind, NotchDef } from "../project/types";

  let {
    seam,
    index,
    baseUnit,
    onChange,
    onRemove,
  }: {
    seam: InternalSeamDef;
    index: number;
    baseUnit: string;
    onChange: (id: string, patch: Partial<InternalSeamDef>, key: string) => void;
    onRemove: (id: string) => void;
  } = $props();

  const requiredNodes: Record<string, number> = {
    line: 2,
    arc: 2,
    parabola: 2,
    catenary: 2,
    arc3: 3,
  };

  const fixedCount = $derived(requiredNodes[seam.kind] ?? null);
  const canEditNodes = $derived(seam.kind === "polyline" || seam.kind === "spline");

  function changeKind(value: string): void {
    const kind = value as InternalSeamKind;
    const required = requiredNodes[kind];
    let nodes = seam.nodes;
    if (required !== undefined) {
      if (nodes.length > required) nodes = nodes.slice(0, required);
      while (nodes.length < required) nodes = [...nodes, createInternalSeamNode("0", "0")];
    }
    onChange(seam.id, { kind, nodes }, "kind");
  }

  function updateNode(nodeIndex: number, field: "x" | "y", value: string): void {
    const nodes = seam.nodes.map((node, index) => (index === nodeIndex ? { ...node, [field]: value } : node));
    onChange(seam.id, { nodes }, `node:${seam.nodes[nodeIndex]?.id}:${field}`);
  }

  function addNode(): void {
    onChange(seam.id, { nodes: [...seam.nodes, createInternalSeamNode("0", "0")] }, "nodes");
  }

  function removeNode(nodeIndex: number): void {
    if (seam.nodes.length <= 2) return;
    onChange(seam.id, { nodes: seam.nodes.filter((_node, index) => index !== nodeIndex) }, "nodes");
  }

  function moveNode(nodeIndex: number, delta: number): void {
    const target = nodeIndex + delta;
    if (target < 0 || target >= seam.nodes.length) return;
    const nodes = [...seam.nodes];
    const [item] = nodes.splice(nodeIndex, 1);
    nodes.splice(target, 0, item);
    onChange(seam.id, { nodes }, "nodes");
  }

  function addNotch(): void {
    onChange(seam.id, { notches: [...seam.notches, createNotch("at")] }, "notches");
  }

  function patchNotch(notchId: string, patch: Partial<NotchDef>, key: string): void {
    onChange(
      seam.id,
      { notches: seam.notches.map((notch) => (notch.id === notchId ? { ...notch, ...patch } : notch)) },
      `notch:${notchId}:${key}`,
    );
  }

  function removeNotch(notchId: string): void {
    onChange(seam.id, { notches: seam.notches.filter((notch) => notch.id !== notchId) }, "notches");
  }
</script>

<div class="card internal-seam-card">
  <div class="card-head">
    <span class="card-title">{seam.label || `Internal seam ${index + 1}`}</span>
    <button class="btn small danger" type="button" onclick={() => onRemove(seam.id)} title="Remove internal seam">✕</button>
  </div>

  <div class="grid2">
    <div class="field">
      <label data-hint={HINTS.internalSeamLabel}>Label</label>
      <input
        aria-label="Internal seam label"
        data-hint={HINTS.internalSeamLabel}
        placeholder="e.g. Strap line"
        value={seam.label}
        oninput={(event) => onChange(seam.id, { label: event.currentTarget.value }, "label")}
      />
    </div>
    <div class="field">
      <label data-hint={HINTS.internalSeamKind}>Type</label>
      <HintSelect
        value={seam.kind}
        options={INTERNAL_SEAM_TYPE_OPTIONS}
        ariaLabel="Internal seam type"
        buttonHint={HINTS.internalSeamKind}
        onChange={changeKind}
      />
    </div>
  </div>

  {#if seam.kind === "polyline"}
    <div class="field mt">
      <label data-hint={HINTS.internalSeamBend}>Bend radius ({baseUnit})</label>
      <input
        class="mono"
        aria-label="Internal seam bend radius"
        data-hint={HINTS.internalSeamBend}
        data-step="grid"
        value={seam.bendRadius}
        oninput={(event) => onChange(seam.id, { bendRadius: event.currentTarget.value }, "bendRadius")}
      />
    </div>
  {:else if seam.kind === "spline"}
    <div class="field mt">
      <label data-hint={HINTS.internalSeamTension}>Tension (0 loose – 1 tight)</label>
      <input
        class="mono"
        aria-label="Internal seam tension"
        data-hint={HINTS.internalSeamTension}
        data-step="0.1"
        value={seam.tension}
        oninput={(event) => onChange(seam.id, { tension: event.currentTarget.value }, "tension")}
      />
    </div>
  {:else if seam.kind === "parabola" || seam.kind === "catenary"}
    <div class="field mt">
      <label data-hint={HINTS.internalSeamSag}>Sag ({baseUnit})</label>
      <input
        class="mono"
        aria-label="Internal seam sag"
        data-hint={HINTS.internalSeamSag}
        data-step="grid"
        value={seam.sag}
        oninput={(event) => onChange(seam.id, { sag: event.currentTarget.value }, "sag")}
      />
    </div>
  {:else if seam.kind === "arc"}
    <div class="grid3 mt">
      <div class="field">
        <label data-hint={HINTS.internalSeamRadius}>Radius ({baseUnit}, empty = half chord)</label>
        <input
          class="mono"
          aria-label="Internal seam radius"
          data-hint={HINTS.internalSeamRadius}
          data-step="grid"
          placeholder="auto"
          value={seam.arcRadius}
          oninput={(event) => onChange(seam.id, { arcRadius: event.currentTarget.value }, "arcRadius")}
        />
      </div>
      <div class="field">
        <label data-hint={HINTS.internalSeamArcSide}>Arc side</label>
        <HintSelect
          value={seam.arcSide ?? "left"}
          options={ARC_SIDE_OPTIONS}
          ariaLabel="Internal seam arc side"
          buttonHint={HINTS.internalSeamArcSide}
          onChange={(value) => onChange(seam.id, { arcSide: value as "left" | "right" }, "arcSide")}
        />
      </div>
      <div class="field">
        <span class="field-label" data-hint={HINTS.internalSeamLargeArc}>Large arc (&gt; 180°)</span>
        <label class="check" style="padding-top:5px" data-hint={HINTS.internalSeamLargeArc}>
          <input
            type="checkbox"
            checked={seam.arcLarge ?? false}
            onchange={(event) => onChange(seam.id, { arcLarge: event.currentTarget.checked }, "arcLarge")}
          /> use major arc
        </label>
      </div>
    </div>
  {/if}

  <div class="mt">
    <div class="row wrap" style="justify-content:space-between">
      <span class="muted tiny" data-hint={HINTS.internalSeamNodes}>Nodes ({seam.nodes.length})</span>
      {#if canEditNodes}
        <button class="btn small" type="button" onclick={addNode} data-hint={HINTS.internalSeamNodes}>+ Node</button>
      {:else if fixedCount !== null}
        <span class="muted tiny">{fixedCount} nodes required</span>
      {/if}
    </div>
    {#each seam.nodes as node, nodeIndex (node.id)}
      <div class="row wrap mt">
        <span class="muted tiny" style="width:22px">#{nodeIndex + 1}</span>
        <span class="muted tiny">x</span>
        <input
          class="mono grow"
          aria-label={`Seam node ${nodeIndex + 1} x`}
          data-hint={HINTS.internalSeamNodes}
          data-step="grid"
          value={node.x}
          oninput={(event) => updateNode(nodeIndex, "x", event.currentTarget.value)}
        />
        <span class="muted tiny">y</span>
        <input
          class="mono grow"
          aria-label={`Seam node ${nodeIndex + 1} y`}
          data-hint={HINTS.internalSeamNodes}
          data-step="grid"
          value={node.y}
          oninput={(event) => updateNode(nodeIndex, "y", event.currentTarget.value)}
        />
        {#if canEditNodes}
          <button class="btn small" type="button" disabled={nodeIndex === 0} onclick={() => moveNode(nodeIndex, -1)} title="Move node earlier">↑</button>
          <button class="btn small" type="button" disabled={nodeIndex === seam.nodes.length - 1} onclick={() => moveNode(nodeIndex, 1)} title="Move node later">↓</button>
          <button class="btn small danger" type="button" disabled={seam.nodes.length <= 2} onclick={() => removeNode(nodeIndex)} title="Remove node">✕</button>
        {/if}
      </div>
    {/each}
  </div>

  <div class="row wrap mt" style="justify-content:space-between">
    <span class="muted tiny">Notches on this seam</span>
    <button class="btn small" type="button" onclick={addNotch}>+ Notch</button>
  </div>
  {#each seam.notches as notch (notch.id)}
    <div class="row wrap mt">
      <HintSelect
        value={notch.mode}
        options={NOTCH_MODE_OPTIONS}
        ariaLabel="Seam notch mode"
        onChange={(value) => patchNotch(notch.id, { mode: value as "at" | "distance" }, "mode")}
        style="width:100px"
      />
      <input
        class="mono"
        aria-label="Seam notch value"
        data-step={notch.mode === "at" ? "0.1" : "grid"}
        style="width:72px"
        value={notch.value}
        oninput={(event) => patchNotch(notch.id, { value: event.currentTarget.value }, "value")}
      />
      <span class="muted tiny">{notch.mode === "at" ? "0..1" : baseUnit}</span>
      <input
        class="grow"
        aria-label="Seam notch label"
        placeholder="label"
        value={notch.label}
        oninput={(event) => patchNotch(notch.id, { label: event.currentTarget.value }, "label")}
      />
      <button class="btn small danger" type="button" onclick={() => removeNotch(notch.id)} title="Remove seam notch">✕</button>
    </div>
  {/each}
</div>
