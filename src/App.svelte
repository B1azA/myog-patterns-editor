<script lang="ts">
  import { onMount } from "svelte";
  import { app } from "./lib/state/app.svelte";
  import FabricTab from "./lib/components/FabricTab.svelte";
  import NotesTab from "./lib/components/NotesTab.svelte";
  import PieceTab from "./lib/components/PieceTab.svelte";
  import SheetTab from "./lib/components/SheetTab.svelte";
  import { SHORTCUT_GROUPS, hasOpenModal, isEditableTarget } from "./lib/shortcuts";
  import { addNumericSteppingListener } from "./lib/numericStepping";
  import { HINTS, hintScope } from "./lib/hints";
  import { UNIT_OPTIONS } from "./lib/units";
  import { formatSchemaError } from "./lib/issues";
  import type { Unit } from "./lib/project/types";

  let fileInput: HTMLInputElement;
  let newUnit = $state<Unit>("cm");
  let modal = $state<null | { kind: "new" } | { kind: "loadErrors"; errors: string[] }>(null);
  let shortcutsOpen = $state(false);
  let theme = $state<"light" | "dark">("light");

  function applyTheme(next: "light" | "dark"): void {
    theme = next;
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem("myog-patterns-editor/theme", next);
    } catch {
      // Ignore storage failures (private mode etc.).
    }
  }

  function toggleTheme(): void {
    applyTheme(theme === "light" ? "dark" : "light");
  }

  onMount(() => {
    try {
      const stored = window.localStorage.getItem("myog-patterns-editor/theme");
      if (stored === "dark" || stored === "light") applyTheme(stored);
    } catch {
      // Ignore storage failures.
    }
    void app.init();
    window.addEventListener("keydown", onKeyDown, true);
    const removeNumericStepping = addNumericSteppingListener(window);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      removeNumericStepping();
    };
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
    const key = event.key;
    const lower = key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    const editing = isEditableTarget(event.target);

    const helpKey = key === "?" || (key === "/" && event.shiftKey);
    if (shortcutsOpen) {
      if (key === "Escape" || helpKey || key === "F1") {
        event.preventDefault();
        event.stopPropagation();
        shortcutsOpen = false;
      } else {
        event.stopPropagation();
      }
      return;
    }
    if (modal) {
      if (key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        modal = null;
      } else {
        event.stopPropagation();
      }
      return;
    }
    if (hasOpenModal()) return;

    if (mod && !event.altKey && !event.shiftKey && lower === "s") {
      event.preventDefault();
      event.stopPropagation();
      app.saveProjectFile();
      return;
    }
    if (mod && !event.altKey && !event.shiftKey && lower === "o") {
      event.preventDefault();
      event.stopPropagation();
      openFilePicker();
      return;
    }
    if (mod && event.altKey && !event.shiftKey && lower === "n") {
      event.preventDefault();
      event.stopPropagation();
      modal = { kind: "new" };
      return;
    }
    const tabShortcut = /^(?:Digit|Numpad)([1234])$/.exec(event.code);
    if (mod && event.shiftKey && !event.altKey && tabShortcut) {
      event.preventDefault();
      event.stopPropagation();
      app.ui.activeTab =
        tabShortcut[1] === "1"
          ? "piece"
          : tabShortcut[1] === "2"
            ? "sheet"
            : tabShortcut[1] === "3"
              ? "fabric"
              : "notes";
      return;
    }
    if ((helpKey && !editing) || key === "F1") {
      event.preventDefault();
      event.stopPropagation();
      shortcutsOpen = true;
      return;
    }
    if (mod && !editing) {
      if (lower === "z" && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        app.undo();
        return;
      }
      if ((lower === "z" && event.shiftKey) || lower === "y") {
        event.preventDefault();
        event.stopPropagation();
        app.redo();
        return;
      }
    }
  }

  const activeTab = $derived(app.ui.activeTab);
  const logoSrc = `${import.meta.env.BASE_URL}logo.svg`;
  const wikiHref = `${import.meta.env.BASE_URL}wiki/`;
</script>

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

<div class="app-shell" class:engine-pending={!app.engineReady} {@attach hintScope}>
  <header class="topbar">
    <div class="brand">
      <img class="brand-logo" src={logoSrc} alt="" width="28" height="28" />
      myog-patterns <span>editor</span>
    </div>
    <input
      class="project-name"
      type="text"
      aria-label="Project name"
      value={app.project.name}
      oninput={onProjectName}
      data-hint={HINTS["Project name"]}
    />
    <span class="unit-pill" title="Project unit for formulas and inputs; fixed for the life of the project">base {app.project.unit}</span>
    <label class="topbar-label" data-hint={HINTS["Display / export"]}>
      Display / export
      <select value={app.project.displayUnit} onchange={onDisplayUnit}>
        {#each UNIT_OPTIONS as unit (unit)}
          <option value={unit}>{unit}</option>
        {/each}
      </select>
    </label>
    <div class="sep"></div>
    <button class="btn" onclick={() => (modal = { kind: "new" })} title="Start a new project (Ctrl/Cmd+Alt+N)">New</button>
    <button class="btn" onclick={openFilePicker} title="Open a .myogproj file (Ctrl/Cmd+O)">Open</button>
    <button class="btn" onclick={() => app.saveProjectFile()} title="Download the project file (Ctrl/Cmd+S)">Save</button>
    <input
      bind:this={fileInput}
      class="file-input-hidden"
      type="file"
      accept=".myogproj,.json,application/json"
      onchange={onFileChosen}
      tabindex="-1"
    />
    <div class="sep"></div>
    <button class="btn" disabled={!app.canUndo} onclick={() => app.undo()} title="Undo (Ctrl/Cmd+Z)">Undo</button>
    <button class="btn" disabled={!app.canRedo} onclick={() => app.redo()} title="Redo (Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y)">Redo</button>
    <button class="btn" onclick={() => (shortcutsOpen = true)} title="Keyboard shortcuts (?)" aria-keyshortcuts="Shift+/">Shortcuts</button>
    <button
      class="btn"
      onclick={toggleTheme}
      title="Switch between light and dark theme"
      aria-pressed={theme === "dark"}
    >{theme === "light" ? "Dark theme" : "Light theme"}</button>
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
    <button class="tab" class:active={activeTab === "piece"} onclick={() => (app.ui.activeTab = "piece")} title="Piece editor (Ctrl/Cmd+Shift+1)">
      Piece editor <span class="count">{app.project.pieces.length}</span>
    </button>
    <button class="tab" class:active={activeTab === "sheet"} onclick={() => (app.ui.activeTab = "sheet")} title="Sheets (Ctrl/Cmd+Shift+2)">
      Sheets <span class="count">{app.project.sheets.length}</span>
    </button>
    <button class="tab" class:active={activeTab === "fabric"} onclick={() => (app.ui.activeTab = "fabric")} title="Fabric rolls (Ctrl/Cmd+Shift+3)">
      Fabric rolls <span class="count">{app.project.rolls.length}</span>
    </button>
    <button class="tab" class:active={activeTab === "notes"} onclick={() => (app.ui.activeTab = "notes")} title="Notes & lists (Ctrl/Cmd+Shift+4)">
      Notes <span class="count">{app.project.notes.length}</span>
    </button>
    <a class="btn small wiki-link" href={wikiHref} target="_blank" rel="noopener" data-hint={HINTS.wiki} aria-label="Open the user wiki in a new tab">Wiki ↗</a>
  </nav>

  <main class="app-main">
    {#if activeTab === "piece"}
      <PieceTab />
    {:else if activeTab === "sheet"}
      <SheetTab />
    {:else if activeTab === "fabric"}
      <FabricTab />
    {:else}
      <NotesTab />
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
        <div class="error-box issue-list">
          {#each modal.errors as error, index (index)}
            {@const issue = formatSchemaError(error)}
            <div class="issue-item">
              {#if issue.location}<div class="issue-location">{issue.location}</div>{/if}
              <div class="issue-message">{issue.message}</div>
              <div class="issue-hint">{issue.hint}</div>
              <details class="issue-details">
                <summary>Technical details</summary>
                <div class="mono">{error}</div>
              </details>
            </div>
          {/each}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (modal = null)}>Close</button>
      </div>
    </div>
  </div>
{/if}

{#if shortcutsOpen}
  <div
    class="modal-backdrop"
    role="presentation"
    onclick={(event) => {
      if (event.target === event.currentTarget) shortcutsOpen = false;
    }}
  >
    <div class="modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <div class="modal-head">
        <h2>Keyboard shortcuts</h2>
        <button class="btn ghost" onclick={() => (shortcutsOpen = false)} aria-label="Close">✕</button>
      </div>
      <div class="modal-body">
        <p class="muted small mb">
          Shortcuts are ignored while typing in inputs and selects; arrow keys in numeric fields keep their own stepping.
          Use Ctrl on Windows/Linux or Cmd on macOS.
        </p>
        <div class="shortcut-groups">
          {#each SHORTCUT_GROUPS as group (group.title)}
            <section class="shortcut-group">
              <h3>{group.title}</h3>
              <div class="shortcut-list">
                {#each group.shortcuts as item (item.label)}
                  <div class="shortcut-row">
                    <span>{item.label}</span>
                    <span class="shortcut-keys">
                      {#each item.keys as key (key)}
                        <kbd>{key}</kbd>
                      {/each}
                    </span>
                  </div>
                {/each}
              </div>
            </section>
          {/each}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" onclick={() => (shortcutsOpen = false)}>Close</button>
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
