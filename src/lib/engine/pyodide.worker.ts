/// <reference lib="webworker" />
import workerCode from "./worker_code.py?raw";

type EngineRequest = { id: number; op: string; payload: unknown };
type InitRequest = { type: "init"; baseUrl: string };

let pyodide: any = null;
let handleFn: ((op: string, payloadJson: string) => string) | null = null;
let ready = false;
let initializing = false;

function post(message: unknown): void {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(message);
}

function status(phase: string, message: string, extra: Record<string, unknown> = {}): void {
  post({ type: "status", phase, message, ...extra });
}

async function initialize(baseUrl: string): Promise<void> {
  initializing = true;
  ready = false;
  status("loading-pyodide", "Loading the Python runtime…");
  const indexURL = new URL("pyodide/", baseUrl).href;
  const moduleUrl = new URL("pyodide/pyodide.mjs", baseUrl).href;
  const module: any = await import(/* @vite-ignore */ moduleUrl);
  pyodide = await module.loadPyodide({ indexURL });

  status("loading-packages", "Loading numpy, svgwrite and micropip…");
  await pyodide.loadPackage(["numpy", "svgwrite", "micropip"]);

  status("installing-library", "Installing myog-patterns…");
  const manifestResponse = await fetch(new URL("wheels/manifest.json", baseUrl));
  if (!manifestResponse.ok) {
    throw new Error(`Could not load wheels/manifest.json (HTTP ${manifestResponse.status})`);
  }
  const manifest = (await manifestResponse.json()) as { version: string; filename: string };
  const wheelUrl = new URL(`wheels/${manifest.filename}`, baseUrl).href;
  await pyodide.runPythonAsync(
    `import micropip\nawait micropip.install(${JSON.stringify(wheelUrl)})\n`,
  );

  pyodide.runPython(workerCode);
  handleFn = pyodide.globals.get("handle");
  ready = true;
  initializing = false;
  post({
    type: "ready",
    libraryVersion: manifest.version,
    pyodideVersion: pyodide.version ?? "unknown",
  });
  status("ready", "Python engine ready");
}

function errorResponse(id: number, message: string, path?: string | null, code?: string): void {
  post({ id, ok: false, error: { message, path: path ?? null, code: code ?? "internal" } });
}

self.onmessage = async (event: MessageEvent<EngineRequest | InitRequest>) => {
  const message = event.data;
  if ("type" in message && message.type === "init") {
    if (initializing || ready) return;
    try {
      await initialize(message.baseUrl);
    } catch (error) {
      initializing = false;
      const text = error instanceof Error ? error.message : String(error);
      post({ type: "initError", message: text });
      status("error", text);
    }
    return;
  }
  if (!("id" in message)) return;
  if (!ready || !handleFn) {
    errorResponse(message.id, "The Python engine is not ready yet.", null, "not-ready");
    return;
  }
  try {
    const payloadJson = JSON.stringify(message.payload ?? {});
    const output = handleFn(message.op, payloadJson);
    const parsed = JSON.parse(output) as
      | { ok: true; result: unknown }
      | { ok: false; error: { message: string; path?: string | null; code?: string } };
    if (parsed.ok) {
      post({ id: message.id, ok: true, result: parsed.result });
    } else {
      post({
        id: message.id,
        ok: false,
        error: {
          message: parsed.error.message,
          path: parsed.error.path ?? null,
          code: parsed.error.code ?? "error",
        },
      });
    }
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    errorResponse(message.id, text);
  }
};
