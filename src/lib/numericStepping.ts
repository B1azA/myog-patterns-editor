const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function activeGridStep(): number {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Grid step"]');
  const value = Number(input?.value ?? "");
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function roundForInput(value: number): string {
  const rounded = Math.round(value * 1e9) / 1e9;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Handles ArrowUp/ArrowDown stepping for any focused numeric or numeric-expression input.
 * Ctrl/Cmd uses a finer step (field step / 10, or data-fine-step).
 * Returns true when the key was handled.
 */
export function handleNumericArrowKey(event: KeyboardEvent): boolean {
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return false;
  if (event.defaultPrevented || event.altKey) return false;
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return false;
  if (target.disabled || target.readOnly) return false;
  const type = (target.getAttribute("type") ?? "text").toLowerCase();
  if (
    type === "color" ||
    type === "checkbox" ||
    type === "radio" ||
    type === "file" ||
    type === "button" ||
    type === "submit" ||
    type === "reset" ||
    type === "hidden" ||
    type === "range"
  ) {
    return false;
  }
  const declaredStep = target.dataset.step;
  const isNumericInput = type === "number";
  if (!isNumericInput && declaredStep === undefined) return false;

  const raw = target.value.trim();
  let current: number;
  if (raw === "") {
    current = 0;
  } else if (NUMBER_RE.test(raw)) {
    current = Number(raw);
  } else {
    // Expressions (e.g. "W + 1") and non-numeric text are left untouched.
    return false;
  }
  if (!Number.isFinite(current)) return false;

  let baseStep: number;
  if (declaredStep === "grid") {
    baseStep = activeGridStep();
  } else if (declaredStep !== undefined && declaredStep !== "") {
    const parsed = Number(declaredStep);
    baseStep = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  } else {
    const attrStep = target.getAttribute("step");
    const parsed = attrStep ? Number(attrStep) : 1;
    baseStep = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  }

  let step = baseStep;
  if (event.ctrlKey || event.metaKey) {
    const fineAttr = target.dataset.fineStep;
    const parsedFine = fineAttr ? Number(fineAttr) : Number.NaN;
    step = Number.isFinite(parsedFine) && parsedFine > 0 ? parsedFine : baseStep / 10;
  }

  let next = current + (event.key === "ArrowUp" ? step : -step);
  const minAttr = target.getAttribute("min");
  if (minAttr !== null && minAttr.trim() !== "") {
    const min = Number(minAttr);
    if (Number.isFinite(min)) next = Math.max(min, next);
  }
  const maxAttr = target.getAttribute("max");
  if (maxAttr !== null && maxAttr.trim() !== "") {
    const max = Number(maxAttr);
    if (Number.isFinite(max)) next = Math.min(max, next);
  }
  if (!Number.isFinite(next)) return false;

  event.preventDefault();
  target.value = roundForInput(next);
  target.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

export function addNumericSteppingListener(target: Window = window): () => void {
  const listener = (event: KeyboardEvent) => {
    handleNumericArrowKey(event);
  };
  target.addEventListener("keydown", listener);
  return () => target.removeEventListener("keydown", listener);
}
