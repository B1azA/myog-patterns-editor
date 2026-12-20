<script lang="ts">
  import { onMount } from "svelte";
  import { app } from "./lib/state/app.svelte";
  import FabricTab from "./lib/components/FabricTab.svelte";
  import PieceTab from "./lib/components/PieceTab.svelte";
  import SheetTab from "./lib/components/SheetTab.svelte";
  import { UNIT_OPTIONS } from "./lib/units";
  import type { Unit } from "./lib/project/types";

  let fileInput: HTMLInputElement;
  let newUnit = $state<Unit>("cm");
  let modal = $state<null | { kind: "new" } | { kind: "loadErrors"; errors: string[] }>(null);

  onMount(() => {
    void app.init();
  });

  $effect(() => {
    const ready = app.engineReady;
    const tab = app.ui.activeTab;
    const revision = app.revision;
    void revision;
    if (ready && tab === "piece") {
      app.schedulePieceEvaluation();
    } else if (tab !== "piece") {
      app.cancelPieceEvaluation();
    }
  });

  function onProjectName(event: Event): void {
    const value = (event.currentTarget as HTMLInputElement).value;
    app.edit(
      (draft) => {
        draft.name = value;
      },
      { coalesce: "project-name" },
    );
  }

  function onDisplayUnit(event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement).value as Unit;
    app.edit((draft) => {
      draft.displayUnit = value;
    });
  }

  function openFilePicker(): void {
    fileInput?.click();
  }

  async function onFileChosen(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      const result = await app.loadProjectFile(file);
      if (!result.ok) modal = { kind: "loadErrors", errors: result.errors };
    }
    input.value = "";
  }

  function createNew(): void {
    app.newProject(newUnit);
    modal = null;
  }

  function onKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const editing =
      target !== null &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable);
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "s") {
      event.preventDefault();
      app.saveProjectFile();
      return;
    }
    if (!mod || editing) return;
    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey) {
      event.preventDefault();
      app.undo();
    } else if ((key === "z" && event.shiftKey) || key === "y") {
      event.preventDefault();
      app.redo();
    }
  }

  const activeTab = $derived(app.ui.activeTab);
</script>

<svelte:window onkeydown={onKeyDown} />

{#if !app.engineReady}
  <div class="overlay-screen">
    <div class="overlay-card">
      <h1>myog-patterns editor</h1>
      {#if app.engineError}
        <p>The Python engine could not start.</p>
        <div class="error-box" style="text-align:left">{app.engineError}</div>
        <button class="btn primary" onclick={() => app.retryEngine()}>Retry engine</button>
      {:else}
        <p>{app.engineStatus.message}</p>
        <div class="spinner"></div>
        <p class="small">The first load fetches about 16 MB of Pyodide runtime and packages. Later visits are cached by the browser.</p>
      {/if}
    </div>
  </div>
{/if}

<div class="app-shell" class:engine-pending={!app.engineReady}>
  <header class="topbar">
    <div class="brand">myog-patterns <span>editor</span></div>
    <input
      class="project-name"
      type="text"
      aria-label="Project name"
      value={app.project.name}
      oninput={onProjectName}
      title="Project name"
    />
    <span class="unit-pill" title="Project unit for formulas and inputs; fixed for the life of the project">base {app.project.unit}</span>
    <label class="topbar-label">
      Display / export
      <select value={app.project.displayUnit} onchange={onDisplayUnit} title="Display and export unit; only final values and labels are converted">
        {#each UNIT_OPTIONS as unit (unit)}
          <option value={unit}>{unit}</option>
        {/each}
      </select>
    </label>
    <div class="sep"></div>
    <button class="btn" onclick={() => (modal = { kind: "new" })} title="Start a new project">New</button>
    <button class="btn" onclick={openFilePicker} title="Open a .myogproj file">Open</button>
    <button class="btn" onclick={() => app.saveProjectFile()} title="Download the project file (Ctrl+S)">Save</button>
    <input
      bind:this={fileInput}
      class="file-input-hidden"
      type="file"
      accept=".myogproj,.json,application/json"
      onchange={onFileChosen}
      tabindex="-1"
    />
    <div class="sep"></div>
    <button class="btn" disabled={!app.canUndo} onclick={() => app.undo()} title="Undo (Ctrl+Z)">Undo</button>
    <button class="btn" disabled={!app.canRedo} onclick={() => app.redo()} title="Redo (Ctrl+Shift+Z)">Redo</button>
    <div class="spacer"></div>
    <span class="engine-pill" title={`Pyodide ${app.engineInfo.pyodideVersion}`}>myog-patterns {app.engineInfo.libraryVersion}</span>
    <span class="topbar-label" title="Autosave to browser storage">
      {#if app.autosaveState === "saved"}
        saved locally
      {:else if app.autosaveState === "error"}
        autosave failed
      {:else}
        autosave on
      {/if}
    </span>
  </header>

  <nav class="tabs" aria-label="Editor sections">
    <button class="tab" class:active={activeTab === "piece"} onclick={() => (app.ui.activeTab = "piece")}>
      Piece editor <span class="count">{app.project.pieces.length}</span>
    </button>
    <button class="tab" class:active={activeTab === "sheet"} onclick={() => (app.ui.activeTab = "sheet")}>
      Sheet <span class="count">{app.project.sheet.instances.length}</span>
    </button>
    <button class="tab" class:active={activeTab === "fabric"} onclick={() => (app.ui.activeTab = "fabric")}>
      Fabric rolls <span class="count">{app.project.rolls.length}</span>
    </button>
  </nav>

  {#if app.globalError}
    <div class="error-box" style="margin: 8px 10px 0">
      {app.globalError.path ? `${app.globalError.path}: ` : ""}{app.globalError.message}
    </div>
  {/if}

  <main class="app-main">
    {#if activeTab === "piece"}
      <PieceTab />
    {:else if activeTab === "sheet"}
      <SheetTab />
    {:else}
      <FabricTab />
    {/if}
  </main>
</div>

{#if modal?.kind === "new"}
  <div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (modal = null)}>
    <div class="modal" style="max-width: 460px" role="dialog" aria-modal="true" aria-label="New project">
      <div class="modal-head">
        <h2>New project</h2>
        <button class="btn ghost" onclick={() => (modal = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <p class="mb">Choose the project unit. It is fixed for formulas and inputs and only final display/export values can later be shown in another unit.</p>
        <div class="row wrap mb">
          {#each UNIT_OPTIONS as unit (unit)}
            <button class="btn" class:primary={newUnit === unit} onclick={() => (newUnit = unit)}>
              {unit === "mm" ? "millimetres (mm)" : unit === "cm" ? "centimetres (cm)" : "inches (in)"}
            </button>
          {/each}
        </div>
        <div class="warning-box">Creating a new project clears the undo history and replaces the current autosave.</div>
      </div>
      <div class="modal-foot">
        <button class="btn" onclick={() => (modal = null)}>Cancel</button>
        <button class="btn primary" onclick={createNew}>Create project</button>
      </div>
    </div>
  </div>
{:else if modal?.kind === "loadErrors"}
  <div class="modal-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (modal = null)}>
    <div class="modal" role="dialog" aria-modal="true" aria-label="Project file errors">
      <div class="modal-head">
        <h2>Project file could not be loaded</h2>
        <button class="btn ghost" onclick={() => (modal = null)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <p class="mb">The file was not applied. Current work is unchanged.</p>
        <div class="error-box mono">
          {#each modal.errors as error, index (index)}
            <div>{error}</div>
          {/each}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (modal = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}

<div class="toasts" aria-live="polite">
  {#each app.toasts as toast (toast.id)}
    <div class="toast {toast.kind}">
      <span>{toast.message}</span>
      <button onclick={() => app.dismissToast(toast.id)} aria-label="Dismiss">✕</button>
    </div>
  {/each}
</div>
