<script lang="ts">
  import type { VariableDef } from "../project/types";
  import { HINTS } from "../hints";

  let {
    variables,
    onPatch,
    onAdd,
    onRemove,
    onMove,
  }: {
    variables: VariableDef[];
    onPatch: (id: string, patch: Partial<VariableDef>) => void;
    onAdd: () => void;
    onRemove: (id: string) => void;
    onMove: (id: string, delta: number) => void;
  } = $props();
</script>

<div>
  {#if variables.length === 0}
    <div class="muted small mb">No variables yet.</div>
  {/if}
  {#each variables as variable, index (variable.id)}
    <div class="row" style="margin-bottom:5px">
      <input
        class="mono"
        style="width:88px"
        placeholder="name"
        aria-label="Variable name"
        data-hint={HINTS["Variable name"]}
        value={variable.name}
        oninput={(event) => onPatch(variable.id, { name: event.currentTarget.value })}
      />
      <span class="muted">=</span>
      <input
        class="mono grow"
        placeholder="expression"
        aria-label="Variable expression"
        data-hint={HINTS["Variable expression"]}
        data-step="grid"
        value={variable.expression}
        oninput={(event) => onPatch(variable.id, { expression: event.currentTarget.value })}
      />
      <button
        class="btn small"
        disabled={index === 0}
        onclick={() => onMove(variable.id, -1)}
        title="Move variable up"
        aria-label="Move variable up"
      >↑</button>
      <button
        class="btn small"
        disabled={index === variables.length - 1}
        onclick={() => onMove(variable.id, 1)}
        title="Move variable down"
        aria-label="Move variable down"
      >↓</button>
      <button class="btn small danger" onclick={() => onRemove(variable.id)} title="Remove variable">✕</button>
    </div>
  {/each}
  <button class="btn small" onclick={onAdd}>+ Variable</button>
</div>
