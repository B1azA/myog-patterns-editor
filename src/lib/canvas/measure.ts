import type { MeasurePathEval } from "../project/types";

export type MeasureSnapKind = "point" | "curve" | "free";

export interface MeasureAnchor {
  x: number;
  y: number;
  snap: MeasureSnapKind;
  label?: string;
  pathId?: string;
  along?: number;
}

export interface PathProjection {
  x: number;
  y: number;
  along: number;
  distance: number;
  total: number;
}

export function pathLength(path: MeasurePathEval): number {
  const points = path.points;
  if (points.length < 2) return 0;
  let total = 0;
  const segmentCount = path.closed ? points.length : points.length - 1;
  for (let index = 0; index < segmentCount; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}

export function straightDistance(a: MeasureAnchor, b: MeasureAnchor): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function nearestPointOnPath(path: MeasurePathEval, x: number, y: number): PathProjection | null {
  const points = path.points;
  if (points.length < 2) return null;
  const segmentCount = path.closed ? points.length : points.length - 1;
  let accumulated = 0;
  let best: { x: number; y: number; along: number; distanceSq: number } | null = null;
  for (let index = 0; index < segmentCount; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSq = dx * dx + dy * dy;
    const length = Math.sqrt(lengthSq);
    if (length < 1e-12) continue;
    const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / lengthSq));
    const px = a[0] + t * dx;
    const py = a[1] + t * dy;
    const distanceSq = (x - px) * (x - px) + (y - py) * (y - py);
    const along = accumulated + t * length;
    if (best === null || distanceSq < best.distanceSq) {
      best = { x: px, y: py, along, distanceSq };
    }
    accumulated += length;
  }
  if (!best) return null;
  return {
    x: best.x,
    y: best.y,
    along: best.along,
    distance: Math.sqrt(best.distanceSq),
    total: accumulated,
  };
}

export interface CurveSnap {
  x: number;
  y: number;
  pathId: string;
  pathLabel: string;
  along: number;
  distance: number;
}

export function nearestCurveSnap(
  paths: MeasurePathEval[],
  x: number,
  y: number,
): CurveSnap | null {
  let best: CurveSnap | null = null;
  for (const path of paths) {
    const projection = nearestPointOnPath(path, x, y);
    if (!projection) continue;
    if (best === null || projection.distance < best.distance) {
      best = {
        x: projection.x,
        y: projection.y,
        pathId: path.id,
        pathLabel: path.label,
        along: projection.along,
        distance: projection.distance,
      };
    }
  }
  return best;
}

export function pointPositionsOnPath(
  path: MeasurePathEval,
  x: number,
  y: number,
  tolerance: number,
): number[] {
  const points = path.points;
  if (points.length < 2) return [];
  const toleranceSq = tolerance * tolerance;
  const segmentCount = path.closed ? points.length : points.length - 1;
  let accumulated = 0;
  let total = 0;
  for (let index = 0; index < segmentCount; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const positions: number[] = [];
  const pushPosition = (value: number) => {
    let normalized = value;
    if (path.closed && Math.abs(normalized - total) < 1e-7) normalized = 0;
    if (!positions.some((existing) => Math.abs(existing - normalized) < 1e-7)) {
      positions.push(normalized);
    }
  };
  for (let index = 0; index < segmentCount; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSq = dx * dx + dy * dy;
    const length = Math.sqrt(lengthSq);
    if (length < 1e-12) continue;
    const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / lengthSq));
    const px = a[0] + t * dx;
    const py = a[1] + t * dy;
    const distanceSq = (x - px) * (x - px) + (y - py) * (y - py);
    if (distanceSq <= toleranceSq) pushPosition(accumulated + t * length);
    accumulated += length;
  }
  return positions;
}

export function anchorPositionsOnPath(
  anchor: MeasureAnchor,
  path: MeasurePathEval,
  tolerance: number,
): number[] {
  if (anchor.snap === "curve") {
    if (anchor.pathId !== path.id || anchor.along === undefined) return [];
    const total = pathLength(path);
    let along = anchor.along;
    if (path.closed && total > 0) along = ((along % total) + total) % total;
    return [along];
  }
  return pointPositionsOnPath(path, anchor.x, anchor.y, tolerance);
}

export function anchorHasCurvePosition(
  anchor: MeasureAnchor,
  paths: MeasurePathEval[],
  tolerance = 1e-3,
): boolean {
  return paths.some((path) => anchorPositionsOnPath(anchor, path, tolerance).length > 0);
}

export interface AlongCurveResult {
  length: number;
  pathId: string;
  pathLabel: string;
}

export function measureAlongSegment(
  a: MeasureAnchor,
  b: MeasureAnchor,
  paths: MeasurePathEval[],
  tolerance = 1e-3,
): AlongCurveResult | null {
  let best: AlongCurveResult | null = null;
  for (const path of paths) {
    const total = pathLength(path);
    if (total <= 1e-12) continue;
    const positionsA = anchorPositionsOnPath(a, path, tolerance);
    if (positionsA.length === 0) continue;
    const positionsB = anchorPositionsOnPath(b, path, tolerance);
    if (positionsB.length === 0) continue;
    for (const pa of positionsA) {
      for (const pb of positionsB) {
        let delta = Math.abs(pa - pb);
        if (path.closed) delta = Math.min(delta, Math.max(0, total - delta));
        if (best === null || delta < best.length - 1e-9) {
          best = { length: delta, pathId: path.id, pathLabel: path.label };
        }
      }
    }
  }
  return best;
}
