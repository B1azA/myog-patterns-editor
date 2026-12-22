export const PROJECT_FORMAT = "myog-patterns-editor";
export const PROJECT_VERSION = 1;
export const PROJECT_EXTENSION = ".myogproj";

export type Unit = "mm" | "cm" | "in";
export type ConnectionType =
  | "line"
  | "parabola"
  | "catenary"
  | "tangent_arc"
  | "biarc"
  | "arc"
  | "polyline"
  | "spline"
  | "arc3"
  | "close";
export type JoinStyle = "miter" | "bevel" | "round";
export type OffsetSide = "left" | "right";
export type Grainline = "vertical" | "horizontal";
export type AnnotationAnchor = "start" | "middle" | "end";
export type RollAxis = "x" | "y";

export interface VariableDef {
  id: string;
  name: string;
  expression: string;
}

export interface PointDef {
  id: string;
  name: string;
  x: string;
  y: string;
}

export interface NotchDef {
  id: string;
  mode: "at" | "distance";
  value: string;
  label: string;
}

export type InternalSeamKind = "line" | "polyline" | "spline" | "arc" | "arc3" | "parabola" | "catenary";

export interface InternalSeamNodeDef {
  id: string;
  x: string;
  y: string;
}

export interface InternalSeamDef {
  id: string;
  label: string;
  kind: InternalSeamKind;
  nodes: InternalSeamNodeDef[];
  bendRadius: string;
  tension: string;
  sag: string;
  arcRadius: string;
  arcSide: "left" | "right";
  arcLarge: boolean;
  notches: NotchDef[];
}

export interface ConnectionDef {
  id: string;
  type: ConnectionType;
  toPointId: string | null;
  /** Ordered target points for multi-point connection types (polyline, spline, arc3). */
  toPointIds?: string[];
  allowance: string;
  cornerRadius: string;
  cornerAllowance: string;
  sag: string;
  split: string;
  bendRadius?: string;
  tension?: string;
  arcRadius?: string;
  arcSide?: "left" | "right";
  arcLarge?: boolean;
  notches: NotchDef[];
  fold: boolean;
  /** Fold widths of a hem, measured from the cut edge inward (widths add up to allowance). */
  folds: string[];
  label: string;
}

export interface HolePointDef {
  id: string;
  x: string;
  y: string;
}

export interface HoleDef {
  id: string;
  kind: "polygon" | "piece";
  points: HolePointDef[];
  pieceId: string | null;
  allowance: string;
  label: string;
  joinStyle: JoinStyle | "";
  miterLimit: string;
}

export interface OperationAddNotch {
  id: string;
  type: "add_notch";
  edge: number;
  mode: "at" | "distance";
  value: string;
  label: string;
}

export interface OperationAddDart {
  id: string;
  type: "add_dart";
  edge: number;
  mode: "at" | "distance";
  value: string;
  width: string;
  apexMode: "depth" | "apex";
  depth: string;
  apexX: string;
  apexY: string;
  label: string;
}

export interface OperationMirrorJoin {
  id: string;
  type: "mirror_join";
  axis: RollAxis;
  at: string;
}

export interface OperationMirror {
  id: string;
  type: "mirror";
  axis: RollAxis;
  at: string;
}

export interface OperationRotate {
  id: string;
  type: "rotate";
  angle: string;
  originX: string;
  originY: string;
}

export interface OperationTranslate {
  id: string;
  type: "translate";
  dx: string;
  dy: string;
}

export interface OperationRename {
  id: string;
  type: "rename";
  name: string;
  label: string;
}

export type OperationDef =
  | OperationAddNotch
  | OperationAddDart
  | OperationMirrorJoin
  | OperationMirror
  | OperationRotate
  | OperationTranslate
  | OperationRename;

export type OperationType = OperationDef["type"];

export interface AnnotationDef {
  id: string;
  text: string;
  x: string;
  y: string;
  size: string;
  rotation: string;
  anchor: AnnotationAnchor;
  color: string;
}

export interface PieceSettings {
  joinStyle: JoinStyle;
  miterLimit: string;
  tolerance: string;
  offsetSide: OffsetSide;
  /** Extend adjacent offset lines to their miter intersection even if allowances differ. */
  miterUnequalAllowances: boolean;
}

export interface PieceMetadata {
  qty: string;
  quantity: number;
  onFold: boolean;
  material: string;
  note: string;
  grainline: Grainline | "";
}

export interface StartDef {
  pointId: string | null;
  cornerRadius: string;
  cornerAllowance: string;
}

export interface PieceDef {
  id: string;
  name: string;
  label: string;
  localVariables: VariableDef[];
  points: PointDef[];
  start: StartDef;
  connections: ConnectionDef[];
  internalSeams: InternalSeamDef[];
  holes: HoleDef[];
  operations: OperationDef[];
  annotations: AnnotationDef[];
  settings: PieceSettings;
  metadata: PieceMetadata;
}

export type NoteListStyle = "bullets" | "checklist";

export interface NoteItemDef {
  id: string;
  text: string;
  checked: boolean;
}

export interface NoteStyle {
  listStyle: NoteListStyle;
  /** Font size in project base units. */
  fontSize: number;
  /** Wrap width in project base units. */
  width: number;
  lineHeight: number;
  color: string;
  showTitle: boolean;
}

export interface NoteDef {
  id: string;
  title: string;
  items: NoteItemDef[];
  style: NoteStyle;
}

export interface NoteStyleOverride {
  listStyle?: NoteListStyle;
  fontSize?: number;
  width?: number;
  lineHeight?: number;
  color?: string;
  showTitle?: boolean;
}

export interface SheetNotePlacement {
  id: string;
  noteId: string;
  x: number;
  y: number;
  rotation: number;
  style: NoteStyleOverride;
}

export interface SheetSettings {
  margin: number;
  gap: number;
  showPoints: boolean;
  showNotches: boolean;
  notchColor: string;
  notchOverhang: number;
  showEdgeLabels: boolean;
  edgeLabelColor: string;
  showLengthTable: boolean;
  showDarts: boolean;
  showFoldLines: boolean;
  showInternalSeams: boolean;
  internalSeamColor: string;
  dartColor: string;
  calibrationSquare: boolean;
  stitchColor: string;
  cutColor: string;
  foldColor: string;
}

export interface PrintSettings {
  page: string;
  orientation: "portrait" | "landscape";
  overlap: number;
  printableMargin: number;
}

export interface SheetInstance {
  id: string;
  pieceId: string;
  x: number;
  y: number;
  rotation: number;
  mirror: boolean;
}

export type SheetSizeMode = "auto" | "fixed";
export type SheetOrientation = "portrait" | "landscape";

export interface SheetSize {
  mode: SheetSizeMode;
  /** Paper preset name ("A4", "Letter", ...) or "custom". */
  preset: string;
  orientation: SheetOrientation;
  /** Fixed sheet dimensions in the project base unit (used when mode is "fixed"). */
  width: number;
  height: number;
}

export interface SheetState {
  id: string;
  title: string;
  size: SheetSize;
  settings: SheetSettings;
  print: PrintSettings;
  instances: SheetInstance[];
  notePlacements: SheetNotePlacement[];
}

export interface RollPlacement {
  id: string;
  pieceId: string;
  /** Position of the placed bounding-box top-left: x across the roll, y along the roll. */
  x: number;
  y: number;
  rotation: number;
  mirror: boolean;
}

export interface RollState {
  id: string;
  name: string;
  width: number;
  spacing: number;
  allowRotation: boolean;
  lockGrainline: boolean;
  includePieceIds: string[] | null;
  placements: RollPlacement[];
}

export interface SeamCheck {
  id: string;
  aPieceId: string;
  aEdge: number;
  aSeamId: string | null;
  bPieceId: string;
  bEdge: number;
  bSeamId: string | null;
  tolerance: string;
  fraction: string;
}

export interface Project {
  format: typeof PROJECT_FORMAT;
  version: typeof PROJECT_VERSION;
  name: string;
  unit: Unit;
  displayUnit: Unit;
  variables: VariableDef[];
  pieces: PieceDef[];
  notes: NoteDef[];
  sheets: SheetState[];
  rolls: RollState[];
  seams: SeamCheck[];
}

export interface EdgeEval {
  index: number;
  letter: string;
  name: string;
  kind: string;
  lengthMm: number;
  allowanceMm: number;
  label: string | null;
  fold: boolean;
  /** Sampled stitch polyline of this edge in piece millimetres. */
  pointsMm: [number, number][];
}

export interface EvalError {
  path?: string | null;
  message: string;
  code?: string;
}

export interface EvaluatedPoint {
  id: string;
  name: string;
  /** Coordinates in preview SVG millimetres. */
  x: number;
  y: number;
}

export interface WorldPoint {
  id: string;
  name: string;
  /** Evaluated point coordinates in the project's base unit. */
  x: number;
  y: number;
}

export interface PiecePreviewInfo {
  svg: string | null;
  viewBox: [number, number];
  marginMm: number;
  boundsLowMm: [number, number];
  points: EvaluatedPoint[];
  edges: EdgeEval[];
}

export interface InternalSeamEval {
  index: number;
  label: string | null;
  kind: string;
  lengthMm: number;
  nodes?: { x: number; y: number }[];
}

export interface AnnotationEval {
  index: number;
  text: string;
  /** Final annotation position and size in project base units. */
  x: number;
  y: number;
  size: number;
  rotation: number;
  anchor: AnnotationAnchor;
  color: string;
}

export interface HoleEval {
  index: number;
  label: string | null;
  kind: "polygon" | "piece";
  /** Evaluated polygon contour points in project base units (polygon holes only). */
  polygonPoints: { x: number; y: number }[];
}

export interface MeasurePathEval {
  id: string;
  kind: "cut" | "stitch" | "holeCut" | "holeStitch" | "internalSeam";
  label: string;
  closed: boolean;
  /** Polyline in project base units. */
  points: [number, number][];
}

export interface PieceEval {
  ok: boolean;
  errors: EvalError[];
  warnings: string[];
  preview: PiecePreviewInfo | null;
  evaluatedPoints?: WorldPoint[];
  internalSeams?: InternalSeamEval[];
  holes?: HoleEval[];
  annotations?: AnnotationEval[];
  measurePaths?: MeasurePathEval[];
  boundsMm?: [number, number, number, number];
  outlineBoundsMm?: [number, number, number, number];
  areaMm2?: number;
  materialAreaMm2?: number;
  closed?: boolean;
  quantity?: number;
  grainline?: Grainline | null;
  edges: EdgeEval[];
  metadata?: {
    label: string;
    qty: string | null;
    material: string | null;
    note: string | null;
  };
}

export interface SeamEval {
  ok: boolean;
  error?: string;
  matched?: boolean;
  lengthAMm?: number;
  lengthBMm?: number;
  differenceMm?: number;
  toleranceMm?: number;
  message?: string;
}

export interface SheetPlacementEval {
  instanceId: string;
  pieceId: string;
  lowMm: [number, number];
  highMm: [number, number];
  widthMm: number;
  heightMm: number;
  label: string;
  /** Local cut polygons (outer + holes) in millimetres relative to the instance bbox. */
  cutPathsMm?: [number, number][][];
  /** Local points determining the transformed bounds (for rotation previews). */
  boundsPointsMm?: [number, number][];
}

export interface SheetNotePlacementEval {
  id: string;
  noteId: string;
  label: string;
  /** Anchor (top-left before rotation) in sheet millimetres. */
  anchorXMm: number;
  anchorYMm: number;
  widthMm: number;
  heightMm: number;
  rotation: number;
  index: number;
}

export interface SheetEval {
  empty: boolean;
  sizeMode?: "auto" | "fixed";
  svg: string | null;
  widthMm: number;
  heightMm: number;
  contentWidthMm: number;
  contentHeightMm: number;
  /** Position of the logical content origin inside the sheet SVG, in millimetres. */
  contentOriginMm: [number, number];
  marginMm: number;
  gapMm: number;
  placements: SheetPlacementEval[];
  notePlacements?: SheetNotePlacementEval[];
  errors: EvalError[];
  warnings: string[];
  materialAreaMm2: number;
  sheetAreaMm2: number;
  utilization: number;
}

export interface RollPlacementEval {
  id: string;
  pieceId: string;
  lowMm: [number, number];
  highMm: [number, number];
  widthMm: number;
  heightMm: number;
  rotation: number;
  mirror: boolean;
  grainline: Grainline | null;
  /** Local cut polygons (outer + holes) in millimetres relative to the placement bbox. */
  cutPathsMm?: [number, number][][];
  /** Local points determining the transformed bounds (for rotation previews). */
  boundsPointsMm?: [number, number][];
}

export interface RollEval {
  rollId: string;
  empty: boolean;
  valid: boolean;
  svg: string | null;
  widthMm: number;
  lengthMm: number;
  spacingMm: number;
  marginMm: number;
  areaMm2: number;
  materialAreaMm2: number;
  utilization: number;
  placements: RollPlacementEval[];
  errors: EvalError[];
  warnings: string[];
}

export interface TiledPageEval {
  index: number;
  column: number;
  row: number;
  x0: number;
  y0: number;
  pageWidthMm: number;
  pageHeightMm: number;
  svg: string;
}
