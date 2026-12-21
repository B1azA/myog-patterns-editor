<script lang="ts">
  import type { VariableDef } from "../project/types";
  import { HINTS } from "../hints";

  let {
    variables,
    onPatch,
    onAdd,
    onRemove,
  }: {
    variables: VariableDef[];
    onPatch: (id: string, patch: Partial<VariableDef>) => void;
    onAdd: () => void;
    onRemove: (id: string) => void;
  } = $props();
</script>

<div>
  {#if variables.length === 0}
    <div class="muted small mb">No variables yet.</div>
  {/if}
  {#each variables as variable (variable.id)}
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
      <button class="btn small danger" onclick={() => onRemove(variable.id)} title="Remove variable">✕</button>
    </div>
  {/each}
  <button class="btn small" onclick={onAdd}>+ Variable</button>
</div>
