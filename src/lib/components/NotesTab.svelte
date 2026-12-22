<script lang="ts">
  import { app } from "../state/app.svelte";
  import * as mut from "../project/mutations";
  import { HINTS } from "../hints";
  import type { NoteDef, NoteItemDef, NoteListStyle, NoteStyle } from "../project/types";

  const notes = $derived(app.project.notes);
  const note = $derived(app.activeNote);
  const baseUnit = $derived(app.project.unit);
  const displayUnit = $derived(app.project.displayUnit);

  function editNote(fn: (draft: NoteDef) => void, coalesce?: string): void {
    const id = app.ui.selectedNoteId;
    if (!id) return;
    app.edit(
      (draft) => {
        const target = draft.notes.find((item) => item.id === id);
        if (target) fn(target);
      },
      coalesce ? { coalesce } : {},
    );
  }

  function addNote(): void {
    const created = mut.createNote(app.project.unit, mut.uniqueNoteTitle(app.project));
    app.edit((draft) => {
      draft.notes.push(created);
    });
    app.selectNote(created.id);
  }

  function duplicateNote(): void {
    if (!note) return;
    const copy = mut.duplicateNoteDefinition($state.snapshot(note), app.project);
    app.edit((draft) => {
      draft.notes.push(copy);
    });
    app.selectNote(copy.id);
  }

  function removeNote(): void {
    if (!note) return;
    const id = note.id;
    const index = notes.findIndex((item) => item.id === id);
    const fallback = notes[index + 1] ?? notes[index - 1] ?? null;
    app.edit((draft) => {
      mut.deleteNoteFromProject(draft, id);
    });
    app.selectNote(fallback?.id ?? null);
  }

  function patchTitle(value: string): void {
    editNote((draft) => {
      draft.title = value;
    }, "note-title");
  }

  function patchStyle(patch: Partial<NoteStyle>, key: string): void {
    editNote((draft) => {
      Object.assign(draft.style, patch);
    }, `note-style:${key}`);
  }

  function setStyleNumber(field: "fontSize" | "width" | "lineHeight", value: string): void {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    patchStyle({ [field]: parsed }, field);
  }

  function addItem(): void {
    if (!note) return;
    const item = mut.createNoteItem();
    const index = note.items.length;
    editNote((draft) => {
      draft.items.push(item);
    });
    requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>(`input[data-note-item="${index}"]`)?.focus();
    });
  }

  function patchItem(id: string, patch: Partial<NoteItemDef>, key: string): void {
    editNote((draft) => {
      const item = draft.items.find((entry) => entry.id === id);
      if (item) Object.assign(item, patch);
    }, `note-item:${id}:${key}`);
  }

  function removeItem(id: string): void {
    editNote((draft) => {
      draft.items = draft.items.filter((item) => item.id !== id);
    });
  }

  function moveItem(id: string, delta: number): void {
    editNote((draft) => {
      const index = draft.items.findIndex((item) => item.id === id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= draft.items.length) return;
      const [item] = draft.items.splice(index, 1);
      draft.items.splice(target, 0, item);
    });
  }

  function itemNumber(item: NoteItemDef): number {
    return note ? note.items.findIndex((entry) => entry.id === item.id) : -1;
  }

  function styleToCss(style: NoteStyle): string {
    return `width:${style.width}${baseUnit};font-size:${style.fontSize}${baseUnit};line-height:${style.lineHeight};color:${style.color};`;
  }
</script>

<div class="workspace">
  <aside class="panel">
    <div class="panel-head">
      <h2>Notes &amp; lists</h2>
      <div class="row">
        <button class="btn small" onclick={addNote} title="Create a new note list">+ New</button>
        <button class="btn small" onclick={duplicateNote} disabled={!note} title="Duplicate the active list">Duplicate</button>
        <button class="btn small danger" onclick={removeNote} disabled={!note} title="Delete the active list">Delete</button>
      </div>
    </div>
    <div class="panel-scroll">
      {#if notes.length === 0}
        <div class="empty-state">No note lists yet. Click “+ New” to create a packing list, checklist or materials list.</div>
      {/if}
      {#each notes as item (item.id)}
        <button class="piece-item" class:active={item.id === app.ui.selectedNoteId} onclick={() => app.selectNote(item.id)}>
          <span class="name">
            {item.title || "Untitled list"}
            <span class="sub">{item.style.listStyle === "checklist" ? "checklist" : "bullets"} · {item.items.length} item{item.items.length === 1 ? "" : "s"}</span>
          </span>
        </button>
      {/each}
      <div class="info-box mt tiny">
        Lists are placed on Sheets from the Sheet tab via <strong>Add note…</strong>. Each placed note can override its style directly on that sheet.
      </div>
    </div>
  </aside>

  <section class="center-col">
    <div class="toolbar-row">
      <span class="small muted">Preview at real physical size ({baseUnit}) · edit items and styles on the right.</span>
    </div>
    <div class="canvas-panel plain">
      <div class="notes-stage">
        {#if !note}
          <div class="stage-empty">Create or select a note list in the left panel.</div>
        {:else}
          <div class="notes-paper" style={styleToCss($state.snapshot(note.style))}>
            {#if note.style.showTitle && note.title.trim()}
              <div class="note-preview-title" style="font-size:1.25em">{note.title}</div>
            {/if}
            {#if note.items.length === 0}
              <div class="muted small">No items yet.</div>
            {:else}
              <ul class="note-preview-items" class:checklist={note.style.listStyle === "checklist"}>
                {#each note.items as item (item.id)}
                  <li class:check={item.checked}>
                    {#if note.style.listStyle === "checklist"}
                      <span class="note-preview-box" aria-hidden="true">{item.checked ? "✓" : ""}</span>
                    {:else}
                      <span class="note-preview-dot" aria-hidden="true">•</span>
                    {/if}
                    <span>{item.text || " "}</span>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </section>

  <aside class="panel">
    <div class="panel-head">
      <h2>Note editor</h2>
      {#if note}
        <span class="badge">{note.items.length}</span>
      {/if}
    </div>
    <div class="panel-scroll">
      {#if !note}
        <div class="empty-state">No note selected.</div>
      {:else}
        <div class="card">
          <div class="field">
            <label for="note-title" data-hint={HINTS.noteTitle}>Title</label>
            <input id="note-title" value={note.title} placeholder="e.g. Packing list" data-hint={HINTS.noteTitle} oninput={(event) => patchTitle(event.currentTarget.value)} />
          </div>
          <div class="grid2 mt">
            <div class="field">
              <label for="note-list-style">List style</label>
              <select id="note-list-style" value={note.style.listStyle} onchange={(event) => patchStyle({ listStyle: event.currentTarget.value as NoteListStyle }, "listStyle")}>
                <option value="bullets">bullets</option>
                <option value="checklist">checklist</option>
              </select>
            </div>
            <div class="field">
              <label for="note-color">Color</label>
              <input id="note-color" type="color" value={note.style.color} oninput={(event) => patchStyle({ color: event.currentTarget.value }, "color")} />
            </div>
          </div>
          <div class="grid3 mt">
            <div class="field">
              <label for="note-font-size">Font ({baseUnit})</label>
              <input id="note-font-size" class="mono" type="number" min="0.01" step="0.1" value={note.style.fontSize} oninput={(event) => setStyleNumber("fontSize", event.currentTarget.value)} />
            </div>
            <div class="field">
              <label for="note-width">Width ({baseUnit})</label>
              <input id="note-width" class="mono" type="number" min="0.01" step="0.1" value={note.style.width} oninput={(event) => setStyleNumber("width", event.currentTarget.value)} />
            </div>
            <div class="field">
              <label for="note-line-height">Line height</label>
              <input id="note-line-height" class="mono" type="number" min="0.5" step="0.05" value={note.style.lineHeight} oninput={(event) => setStyleNumber("lineHeight", event.currentTarget.value)} />
            </div>
          </div>
          <label class="check small mt">
            <input type="checkbox" checked={note.style.showTitle} onchange={(event) => patchStyle({ showTitle: event.currentTarget.checked }, "showTitle")} /> show title
          </label>
        </div>

        <div class="card">
          <div class="row wrap mb" style="justify-content:space-between">
            <strong class="small">Items</strong>
            <button class="btn small" onclick={addItem}>+ Item</button>
          </div>
          {#if note.items.length === 0}
            <div class="muted small mb">No items yet. Click “+ Item” to add the first line.</div>
          {/if}
          {#each note.items as item (item.id)}
            {@const index = itemNumber(item)}
            <div class="row wrap" style="margin-bottom:6px">
              {#if note.style.listStyle === "checklist"}
                <input type="checkbox" aria-label="Check item" checked={item.checked} onchange={(event) => patchItem(item.id, { checked: event.currentTarget.checked }, "checked")} />
              {/if}
              <input
                class="grow"
                aria-label="Note item text"
                data-note-item={index}
                placeholder="item text"
                value={item.text}
                oninput={(event) => patchItem(item.id, { text: event.currentTarget.value }, "text")}
              />
              <button class="btn small" disabled={index === 0} onclick={() => moveItem(item.id, -1)} title="Move item up">↑</button>
              <button class="btn small" disabled={index === note.items.length - 1} onclick={() => moveItem(item.id, 1)} title="Move item down">↓</button>
              <button class="btn small danger" onclick={() => removeItem(item.id)} title="Remove item">✕</button>
            </div>
          {/each}
        </div>
        <div class="muted tiny">Display / export unit is currently <strong>{displayUnit}</strong>; note sizes are stored in the project base unit ({baseUnit}).</div>
      {/if}
    </div>
  </aside>
</div>
