export interface ShortcutItem {
  keys: string[];
  label: string;
}

export interface ShortcutGroup {
  title: string;
  shortcuts: ShortcutItem[];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Project & navigation",
    shortcuts: [
      { keys: ["Ctrl/Cmd", "S"], label: "Save project" },
      { keys: ["Ctrl/Cmd", "O"], label: "Open project" },
      { keys: ["Ctrl/Cmd", "Alt", "N"], label: "New project" },
      { keys: ["Ctrl/Cmd", "Z"], label: "Undo" },
      { keys: ["Ctrl/Cmd", "Shift", "Z"], label: "Redo (also Ctrl/Cmd+Y)" },
      { keys: ["Ctrl/Cmd", "Shift", "1"], label: "Switch to Piece editor" },
      { keys: ["Ctrl/Cmd", "Shift", "2"], label: "Switch to Sheet" },
      { keys: ["Ctrl/Cmd", "Shift", "3"], label: "Switch to Fabric rolls" },
      { keys: ["Ctrl/Cmd", "Shift", "4"], label: "Switch to Notes & lists" },
      { keys: ["?"], label: "Show this shortcut list (also F1)" },
      { keys: ["Esc"], label: "Close dialog or cancel mode / uncommitted gesture" },
    ],
  },
  {
    title: "Canvas (Piece, Sheet, Fabric)",
    shortcuts: [
      { keys: ["+"], label: "Zoom in (also =)" },
      { keys: ["-"], label: "Zoom out" },
      { keys: ["F"], label: "Fit view" },
      { keys: ["Ctrl/Cmd", "Left drag"], label: "Pan canvas (also middle mouse drag)" },
      { keys: ["G"], label: "Toggle grid" },
      { keys: ["S"], label: "Toggle snapping" },
      { keys: ["["], label: "Select previous item" },
      { keys: ["]"], label: "Select next item" },
      { keys: ["Arrows"], label: "Move selected item by one grid step" },
      { keys: ["Ctrl/Cmd", "Arrows"], label: "Move selected item by one tenth of the grid step" },
    ],
  },
  {
    title: "Piece editor",
    shortcuts: [
      { keys: ["P"], label: "Toggle Add point mode" },
      { keys: ["Shift", "P"], label: "Add point at 0, 0" },
      { keys: ["C"], label: "Toggle Add connection mode" },
      { keys: ["M"], label: "Toggle Measure mode" },
      { keys: ["T"], label: "Next connection type" },
      { keys: ["Shift", "T"], label: "Previous connection type" },
      { keys: ["1", "–", "9", "0"], label: "Choose connection type directly (0 = Close)" },
      { keys: ["Shift", "N"], label: "New blank piece" },
      { keys: ["Shift", "D"], label: "Duplicate selected piece" },
      { keys: ["Shift", "A"], label: "Add free annotation" },
      { keys: ["Double-click"], label: "Edit point, connection, annotation, internal seam or hole" },
      { keys: ["Delete", "Backspace"], label: "Delete selected object (unused point only)" },
    ],
  },
  {
    title: "Sheet",
    shortcuts: [
      { keys: ["A"], label: "Add instance of the first piece" },
      { keys: ["Shift", "D"], label: "Duplicate selected instance" },
      { keys: ["R"], label: "Rotate selected instance clockwise by 90°" },
      { keys: ["Shift", "R"], label: "Rotate selected instance counter-clockwise by 90°" },
    ],
  },
  {
    title: "Fabric rolls",
    shortcuts: [
      { keys: ["A"], label: "Auto layout pieces on the active roll" },
      { keys: ["Shift", "N"], label: "Add a new roll" },
      { keys: ["R"], label: "Rotate selected placement clockwise by 90°" },
      { keys: ["Shift", "R"], label: "Rotate selected placement counter-clockwise by 90°" },
    ],
  },
];

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

export function hasOpenModal(): boolean {
  return typeof document !== "undefined" && document.querySelector(".modal-backdrop") !== null;
}
