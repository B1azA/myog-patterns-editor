export class EngineError extends Error {
  path: string | null;
  code: string;

  constructor(message: string, path: string | null = null, code = "error") {
    super(message);
    this.name = "EngineError";
    this.path = path;
    this.code = code;
  }
}

export interface EngineStatus {
  phase: string;
  message: string;
  libraryVersion?: string;
  pyodideVersion?: string;
}

export interface EngineInfo {
  libraryVersion: string;
  pyodideVersion: string;
}

type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: EngineError) => void;
};

type WorkerResponse =
  | { type: "status"; phase: string; message: string }
  | { type: "ready"; libraryVersion: string; pyodideVersion: string }
  | { type: "initError"; message: string }
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: { message: string; path?: string | null; code?: string } };

export class EngineClient {
  private worker: Worker | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private ready = false;
  private info: EngineInfo = { libraryVersion: "?", pyodideVersion: "?" };

  onStatus: ((status: EngineStatus) => void) | null = null;

  start(baseUrl: string): Promise<EngineInfo> {
    if (this.worker) throw new Error("Engine client already started");
    this.worker = new Worker(new URL("./pyodide.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.handleMessage(event.data);
    this.worker.onerror = (event) => {
      const message = event.message || "The Python worker crashed.";
      this.failAll(new EngineError(message, null, "worker"));
      this.onStatus?.({ phase: "error", message });
    };
    return new Promise<EngineInfo>((resolve, reject) => {
      const originalHandler = this.worker!.onmessage;
      const readyHandler = (event: MessageEvent) => {
        const data = event.data as {
          type?: string;
          phase?: string;
          libraryVersion?: string;
          pyodideVersion?: string;
          message?: string;
          id?: number;
          ok?: boolean;
        };
        if (data.type === "ready") {
          this.worker!.onmessage = originalHandler;
          this.ready = true;
          this.info = {
            libraryVersion: data.libraryVersion ?? "?",
            pyodideVersion: data.pyodideVersion ?? "?",
          };
          resolve(this.info);
        } else if (data.type === "initError") {
          this.worker!.onmessage = originalHandler;
          reject(new EngineError(data.message ?? "Python engine failed to start.", null, "init"));
        } else if (data.type === "status") {
          this.onStatus?.({ phase: data.phase ?? "status", message: data.message ?? "" });
        } else {
          this.handleMessage(event.data as WorkerResponse);
        }
      };
      this.worker!.onmessage = readyHandler as typeof this.worker.onmessage;
      this.worker!.postMessage({ type: "init", baseUrl });
    });
  }

  private handleMessage(data: WorkerResponse): void {
    const message = data as unknown as {
      type?: string;
      phase?: string;
      id?: number;
      ok?: boolean;
      result?: unknown;
      message?: string;
      error?: { message: string; path?: string | null; code?: string };
    };
    if (message.type === "status") {
      this.onStatus?.({ phase: message.phase ?? "status", message: message.message ?? "" });
      return;
    }
    if (message.type === "initError") {
      this.onStatus?.({ phase: "error", message: message.message ?? "Python engine failed to start." });
      return;
    }
    if (message.id === undefined) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    if (message.ok) {
      pending.resolve(message.result);
    } else {
      const error = message.error;
      pending.reject(new EngineError(error?.message ?? "Unknown engine error", error?.path ?? null, error?.code ?? "error"));
    }
  }

  private failAll(error: EngineError): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    this.ready = false;
  }

  call<T>(op: string, payload: unknown): Promise<T> {
    if (!this.worker || !this.ready) {
      return Promise.reject(new EngineError("The Python engine is not ready yet.", null, "not-ready"));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker!.postMessage({ id, op, payload });
    });
  }
}

export function errorText(error: unknown): string {
  if (error instanceof EngineError) {
    return error.path ? `${error.path}: ${error.message}` : error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
