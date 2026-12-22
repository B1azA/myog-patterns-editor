import { EngineClient, EngineError, errorText, type EngineInfo, type EngineStatus } from "../engine/client";
import { findExample } from "../examples";
import { createDefaultProject, newId, validateProject } from "../project/schema";
import {
  PROJECT_EXTENSION,
  type EvalError,
  type NoteDef,
  type PieceDef,
  type PieceEval,
  type Project,
  type RollState,
  type SeamEval,
  type SheetState,
  type Unit,
} from "../project/types";

const AUTOSAVE_KEY = "myog-patterns-editor/autosave-v1";
const HISTORY_LIMIT = 100;

export type ActiveTab = "piece" | "sheet" | "fabric" | "notes";

export interface Toast {
  id: string;
  message: string;
  kind: "info" | "error" | "success";
}

export interface UiState {
  activeTab: ActiveTab;
  selectedPieceId: string | null;
  selectedNoteId: string | null;
  selectedSheetId: string | null;
  selectedInstanceId: string | null;
  selectedNotePlacementId: string | null;
  selectedRollId: string | null;
  selectedPlacementId: string | null;
}

export interface LoadResult {
  ok: boolean;
  errors: string[];
}

export interface EditOptions {
  coalesce?: string;
  history?: boolean;
}

class AppState {
  project = $state<Project>(createDefaultProject("cm"));
  revision = $state(0);
  ui = $state<UiState>({
    activeTab: "piece",
    selectedPieceId: null,
    selectedNoteId: null,
    selectedSheetId: null,
    selectedInstanceId: null,
    selectedNotePlacementId: null,
    selectedRollId: null,
    selectedPlacementId: null,
  });

  pieceEvals = $state<Record<string, PieceEval>>({});
  seamEvals = $state<Record<string, SeamEval>>({});
  lastEvaluatedRevision = $state(0);
  globalError = $state<EvalError | null>(null);

  engineReady = $state(false);
  engineStatus = $state<EngineStatus>({ phase: "starting", message: "Starting the Python engine…" });
  engineInfo = $state<EngineInfo>({ libraryVersion: "?", pyodideVersion: "?" });
  engineError = $state<string | null>(null);

  canUndo = $state(false);
  canRedo = $state(false);
  autosaveState = $state<"idle" | "saved" | "error">("idle");
  toasts = $state<Toast[]>([]);

  engine: EngineClient | null = null;
  private undoStack: Project[] = [];
  private redoStack: Project[] = [];
  private coalesceKey: string | null = null;
  private coalesceUntil = 0;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  private evalTimer: ReturnType<typeof setTimeout> | null = null;
  private evalSeq = 0;
  private immediateEvalNext = false;
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    this.restoreAutosave();
    let exampleNotice: { message: string; kind: Toast["kind"] } | null = null;
    const exampleSlug = new URLSearchParams(window.location.search).get("example");
    if (exampleSlug) {
      const result = await this.applyExample(exampleSlug);
      if (result.ok && result.title) {
        exampleNotice = {
          message: `Loaded example “${result.title}”. Use Save to keep your own copy.`,
          kind: "success",
        };
        try {
          window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
        } catch {
          // Ignore history failures (for example sandboxed iframes).
        }
      } else {
        exampleNotice = {
          message: result.errors[0] ?? `Could not load example “${exampleSlug}”.`,
          kind: "error",
        };
      }
    }
    if (!this.ui.selectedPieceId) this.ui.selectedPieceId = this.project.pieces[0]?.id ?? null;
    if (!this.ui.selectedNoteId) this.ui.selectedNoteId = this.project.notes[0]?.id ?? null;
    if (!this.ui.selectedRollId) this.ui.selectedRollId = this.project.rolls[0]?.id ?? null;
    if (!this.ui.selectedSheetId) this.ui.selectedSheetId = this.project.sheets[0]?.id ?? null;
    if (!this.ui.selectedInstanceId) this.ui.selectedInstanceId = this.activeSheet?.instances[0]?.id ?? null;
    if (!this.ui.selectedNotePlacementId) this.ui.selectedNotePlacementId = null;
    if (!this.ui.selectedPlacementId) this.ui.selectedPlacementId = this.project.rolls[0]?.placements[0]?.id ?? null;
    const baseUrl = new URL(import.meta.env.BASE_URL, window.location.origin).href;
    await this.startEngine(baseUrl);
    if (exampleNotice) this.notify(exampleNotice.message, exampleNotice.kind);
  }

  private async applyExample(slug: string): Promise<LoadResult & { title?: string }> {
    const example = findExample(slug);
    if (!example) return { ok: false, errors: [`Unknown example "${slug}".`] };
    let raw: unknown;
    try {
      const base = new URL(import.meta.env.BASE_URL, window.location.origin);
      const response = await fetch(new URL(example.file, base).href);
      if (!response.ok) {
        return {
          ok: false,
          errors: [`Example "${slug}" could not be loaded (HTTP ${response.status}).`],
        };
      }
      raw = await response.json();
    } catch (error) {
      return { ok: false, errors: [`Could not fetch example "${slug}": ${errorText(error)}`] };
    }
    const result = validateProject(raw);
    if (!result.ok) return result;
    this.adoptProject(result.project, { resetHistory: true, autosave: true });
    return { ok: true, errors: [], title: example.title };
  }

  async loadExample(slug: string): Promise<LoadResult> {
    const result = await this.applyExample(slug);
    if (result.ok) {
      this.notify(`Loaded example “${result.title}”. Use Save to keep your own copy.`, "success");
    } else {
      this.notify(result.errors[0] ?? `Could not load example “${slug}”.`, "error");
    }
    return result;
  }

  private restoreAutosave(): void {
    try {
      const raw = window.localStorage.getItem(AUTOSAVE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { project?: unknown };
      const result = validateProject(parsed.project);
      if (result.ok) {
        this.adoptProject(result.project, { resetHistory: true, autosave: false });
        this.autosaveState = "saved";
        this.notify("Restored the last autosaved project.", "info");
      }
    } catch {
      // Ignore corrupt autosave; a fresh default project is already loaded.
    }
  }

  async startEngine(baseUrl: string): Promise<void> {
    this.engineReady = false;
    this.engineError = null;
    this.engineStatus = { phase: "starting", message: "Starting the Python engine…" };
    const client = new EngineClient();
    this.engine = client;
    client.onStatus = (status) => {
      this.engineStatus = { ...status };
    };
    try {
      const info = await client.start(baseUrl);
      this.engineInfo = info;
      this.engineReady = true;
      this.engineStatus = { phase: "ready", message: "Python engine ready" };
      this.schedulePieceEvaluation();
    } catch (error) {
      this.engineReady = false;
      this.engineError = errorText(error);
      this.engineStatus = { phase: "error", message: this.engineError };
    }
  }

  retryEngine(): void {
    const baseUrl = new URL(import.meta.env.BASE_URL, window.location.origin).href;
    void this.startEngine(baseUrl);
  }

  snapshot(): Project {
    return structuredClone($state.snapshot(this.project)) as Project;
  }

  private markHistory(): void {
    this.canUndo = this.undoStack.length > 0;
    this.canRedo = this.redoStack.length > 0;
  }

  private pushUndo(previous: Project): void {
    this.undoStack.push(previous);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.markHistory();
  }

  /** Apply a change to a cloned draft. Components call this for every persistent edit. */
  edit(mutator: (draft: Project) => void, options: EditOptions = {}): void {
    const previous = this.snapshot();
    const draft = this.snapshot();
    mutator(draft);
    this.commitDraft(draft, previous, options);
  }

  /** Replace the project without adding an undo step (used for transient coalesced edits). */
  replaceProject(project: Project, options: EditOptions = {}): void {
    const previous = this.snapshot();
    this.commitDraft(project, previous, options);
  }

  private commitDraft(draft: Project, previous: Project, options: EditOptions): void {
    const history = options.history !== false;
    if (history) {
      const now = Date.now();
      const coalesced =
        options.coalesce !== undefined &&
        options.coalesce === this.coalesceKey &&
        now < this.coalesceUntil;
      if (!coalesced) this.pushUndo(previous);
      if (options.coalesce !== undefined) {
        this.coalesceKey = options.coalesce;
        this.coalesceUntil = now + 1200;
      } else {
        this.coalesceKey = null;
      }
    }
    this.project = draft;
    this.revision += 1;
    this.scheduleAutosave();
  }

  endCoalesce(): void {
    this.coalesceKey = null;
    this.coalesceUntil = 0;
  }

  undo(): void {
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.redoStack.push(this.snapshot());
    this.project = previous;
    this.revision += 1;
    this.coalesceKey = null;
    this.ensureSelectionValid();
    this.markHistory();
    this.scheduleAutosave();
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.snapshot());
    this.project = next;
    this.revision += 1;
    this.coalesceKey = null;
    this.ensureSelectionValid();
    this.markHistory();
    this.scheduleAutosave();
  }

  private ensureSelectionValid(): void {
    if (!this.project.pieces.some((piece) => piece.id === this.ui.selectedPieceId)) {
      this.ui.selectedPieceId = this.project.pieces[0]?.id ?? null;
    }
    if (!this.project.notes.some((note) => note.id === this.ui.selectedNoteId)) {
      this.ui.selectedNoteId = this.project.notes[0]?.id ?? null;
    }
    let sheet = this.project.sheets.find((item) => item.id === this.ui.selectedSheetId);
    if (!sheet) {
      sheet = this.project.sheets[0];
      this.ui.selectedSheetId = sheet?.id ?? null;
    }
    if (!sheet?.instances.some((instance) => instance.id === this.ui.selectedInstanceId)) {
      this.ui.selectedInstanceId = sheet?.instances[0]?.id ?? null;
    }
    if (!sheet?.notePlacements.some((placement) => placement.id === this.ui.selectedNotePlacementId)) {
      this.ui.selectedNotePlacementId = null;
    }
    if (!this.project.rolls.some((roll) => roll.id === this.ui.selectedRollId)) {
      this.ui.selectedRollId = this.project.rolls[0]?.id ?? null;
      this.ui.selectedPlacementId = this.project.rolls[0]?.placements[0]?.id ?? null;
    }
  }

  private adoptProject(project: Project, options: { resetHistory: boolean; autosave: boolean }): void {
    this.project = project;
    this.revision += 1;
    if (options.resetHistory) {
      this.undoStack = [];
      this.redoStack = [];
      this.markHistory();
    }
    this.coalesceKey = null;
    this.pieceEvals = {};
    this.seamEvals = {};
    this.globalError = null;
    this.ui.selectedPieceId = project.pieces[0]?.id ?? null;
    this.ui.selectedNoteId = project.notes[0]?.id ?? null;
    this.ui.selectedSheetId = project.sheets[0]?.id ?? null;
    this.ui.selectedInstanceId = project.sheets[0]?.instances[0]?.id ?? null;
    this.ui.selectedNotePlacementId = null;
    this.ui.selectedRollId = project.rolls[0]?.id ?? null;
    this.ui.selectedPlacementId = project.rolls[0]?.placements[0]?.id ?? null;
    this.evalSeq += 1;
    if (this.evalTimer) clearTimeout(this.evalTimer);
    if (options.autosave) this.scheduleAutosave();
  }

  newProject(unit: Unit): void {
    this.adoptProject(createDefaultProject(unit), { resetHistory: true, autosave: true });
    this.notify(`Created a new project in ${unit}.`, "success");
  }

  loadProjectText(text: string): LoadResult {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (error) {
      return { ok: false, errors: [`The file is not valid JSON: ${errorText(error)}`] };
    }
    const result = validateProject(raw);
    if (!result.ok) return result;
    this.adoptProject(result.project, { resetHistory: true, autosave: true });
    this.notify("Project loaded.", "success");
    return { ok: true, errors: [] };
  }

  async loadProjectFile(file: File): Promise<LoadResult> {
    const text = await file.text();
    return this.loadProjectText(text);
  }

  serializeProject(): string {
    return JSON.stringify(this.snapshot(), null, 2) + "\n";
  }

  async saveProjectFile(): Promise<void> {
    const base = (this.project.name || "untitled").replace(/[^A-Za-z0-9._-]+/g, "_");
    const filename = `${base}${PROJECT_EXTENSION}`;
    const text = this.serializeProject();
    interface SaveFilePickerOptions {
      suggestedName?: string;
      types?: { description?: string; accept: Record<string, string[]> }[];
    }
    interface WritableStreamLike {
      write(data: string | Blob): Promise<void>;
      close(): Promise<void>;
    }
    interface FileHandleLike {
      createWritable(): Promise<WritableStreamLike>;
    }
    const pickerWindow = window as Window & {
      showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileHandleLike>;
    };
    if (typeof pickerWindow.showSaveFilePicker === "function") {
      try {
        const handle = await pickerWindow.showSaveFilePicker({
          suggestedName: filename,
          types: [
            {
              description: "myog-patterns editor project",
              accept: { "application/json": [PROJECT_EXTENSION] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(text);
        await writable.close();
        this.notify("Project saved.", "success");
        return;
      } catch (error) {
        // The user cancelled the native save dialog.
        if ((error as { name?: string } | null)?.name === "AbortError") return;
        // Fall back to a download when the picker is blocked or unavailable.
      }
    }
    this.downloadText(filename, text, "application/json");
  }

  downloadText(filename: string, content: string | Blob, mime = "text/plain"): void {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private scheduleAutosave(): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      try {
        const payload = JSON.stringify({ savedAt: new Date().toISOString(), project: this.snapshot() });
        window.localStorage.setItem(AUTOSAVE_KEY, payload);
        this.autosaveState = "saved";
      } catch {
        this.autosaveState = "error";
      }
    }, 500);
  }

  // --------------------------------------------------------- evaluation ----

  cancelPieceEvaluation(): void {
    if (this.evalTimer) clearTimeout(this.evalTimer);
    this.evalTimer = null;
    this.evalSeq += 1;
  }

  /** Request that the next piece evaluation starts without the typing debounce delay. */
  markNextEvaluationImmediate(): void {
    this.immediateEvalNext = true;
  }

  schedulePieceEvaluation(): void {
    if (this.evalTimer) clearTimeout(this.evalTimer);
    this.evalTimer = null;
    const engine = this.engine;
    if (!engine || !this.engineReady) return;
    const immediate = this.immediateEvalNext;
    this.immediateEvalNext = false;
    const seq = ++this.evalSeq;
    const snapshot = this.snapshot();
    const requestRevision = this.revision;
    this.evalTimer = setTimeout(async () => {
      this.evalTimer = null;
      try {
        const result = await engine.call<{
          globalError: EvalError | null;
          pieces: Record<string, PieceEval>;
          seams: Record<string, SeamEval>;
        }>("evaluateProject", { project: snapshot });
        if (seq !== this.evalSeq) return;
        this.globalError = result.globalError;
        if (result.globalError) return;
        const next: Record<string, PieceEval> = {};
        for (const piece of snapshot.pieces) {
          const evaluated = result.pieces[piece.id];
          if (!evaluated) continue;
          if (evaluated.ok) {
            next[piece.id] = evaluated;
          } else {
            const previous = this.pieceEvals[piece.id];
            // Never keep a stale SVG preview for an invalid piece: the editor
            // canvas draws a schematic sketch from the current points/connections
            // instead, so removed geometry disappears immediately.
            next[piece.id] = {
              ...evaluated,
              preview: null,
              evaluatedPoints: evaluated.evaluatedPoints ?? [],
              edges: previous?.edges ?? evaluated.edges,
            };
          }
        }
        this.pieceEvals = next;
        this.seamEvals = result.seams ?? {};
        this.lastEvaluatedRevision = requestRevision;
      } catch (error) {
        if (seq !== this.evalSeq) return;
        if (error instanceof EngineError && error.code === "not-ready") return;
        this.globalError = { message: errorText(error), code: "engine" };
      }
    }, immediate ? 0 : 140);
  }

  // ------------------------------------------------------------ selection --

  get activePiece(): PieceDef | null {
    return this.project.pieces.find((piece) => piece.id === this.ui.selectedPieceId) ?? null;
  }

  get activeNote(): NoteDef | null {
    return this.project.notes.find((note) => note.id === this.ui.selectedNoteId) ?? null;
  }

  get activeSheet(): SheetState {
    return this.project.sheets.find((sheet) => sheet.id === this.ui.selectedSheetId) ?? this.project.sheets[0];
  }

  get activeRoll(): RollState | null {
    return this.project.rolls.find((roll) => roll.id === this.ui.selectedRollId) ?? null;
  }

  selectPiece(id: string | null): void {
    this.ui.selectedPieceId = id;
  }

  selectNote(id: string | null): void {
    this.ui.selectedNoteId = id;
  }

  selectSheet(id: string | null): void {
    const sheet = this.project.sheets.find((item) => item.id === id) ?? this.project.sheets[0];
    this.ui.selectedSheetId = sheet?.id ?? null;
    this.ui.selectedInstanceId = sheet?.instances[0]?.id ?? null;
    this.ui.selectedNotePlacementId = sheet?.notePlacements[0]?.id ?? null;
  }

  selectInstance(id: string | null): void {
    this.ui.selectedInstanceId = id;
    if (id !== null) this.ui.selectedNotePlacementId = null;
  }

  selectNotePlacement(id: string | null): void {
    this.ui.selectedNotePlacementId = id;
    if (id !== null) this.ui.selectedInstanceId = null;
  }

  selectRoll(id: string | null): void {
    this.ui.selectedRollId = id;
    const roll = this.project.rolls.find((item) => item.id === id);
    this.ui.selectedPlacementId = roll?.placements[0]?.id ?? null;
  }

  selectPlacement(id: string | null): void {
    this.ui.selectedPlacementId = id;
  }

  // --------------------------------------------------------------- toasts --

  notify(message: string, kind: Toast["kind"] = "info"): void {
    const id = newId("toast");
    this.toasts = [...this.toasts, { id, message, kind }];
    setTimeout(() => {
      this.toasts = this.toasts.filter((toast) => toast.id !== id);
    }, 4500);
  }

  dismissToast(id: string): void {
    this.toasts = this.toasts.filter((toast) => toast.id !== id);
  }
}

export const app = new AppState();
