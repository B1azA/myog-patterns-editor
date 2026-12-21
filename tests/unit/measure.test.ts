import { describe, expect, it } from "vitest";
import {
  anchorHasCurvePosition,
  measureAlongSegment,
  nearestCurveSnap,
  nearestPointOnPath,
  pathLength,
  pointPositionsOnPath,
  type MeasureAnchor,
} from "../../src/lib/canvas/measure";
import type { MeasurePathEval } from "../../src/lib/project/types";

const openPath: MeasurePathEval = {
  id: "internal:0",
  kind: "internalSeam",
  label: "Strap line",
  closed: false,
  points: [
    [0, 0],
    [10, 0],
    [10, 10],
  ],
};

const closedPath: MeasurePathEval = {
  id: "outline:stitch",
  kind: "stitch",
  label: "Stitch line",
  closed: true,
  points: [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ],
};

describe("measurement geometry", () => {
  it("computes path lengths for open and closed paths", () => {
    expect(pathLength(openPath)).toBeCloseTo(20);
    expect(pathLength(closedPath)).toBeCloseTo(40);
  });

  it("projects points onto the nearest polyline segment", () => {
    const projection = nearestPointOnPath(openPath, 4, 3);
    expect(projection).not.toBeNull();
    expect(projection!.x).toBeCloseTo(4);
    expect(projection!.y).toBeCloseTo(0);
    expect(projection!.along).toBeCloseTo(4);
    expect(projection!.distance).toBeCloseTo(3);
  });

  it("includes the closing segment for closed paths", () => {
    const projection = nearestPointOnPath(closedPath, 2, 12);
    expect(projection!.x).toBeCloseTo(2);
    expect(projection!.y).toBeCloseTo(10);
    expect(projection!.along).toBeCloseTo(28);
    const snap = nearestCurveSnap([openPath, closedPath], 2, 12);
    expect(snap?.pathId).toBe("outline:stitch");
  });

  it("finds all positions of a point on a curve", () => {
    expect(pointPositionsOnPath(closedPath, 0, 0, 1e-3).sort((a, b) => a - b)).toEqual([0]);
    const positions = pointPositionsOnPath(openPath, 10, 5, 1e-3);
    expect(positions).toHaveLength(1);
    expect(positions[0]).toBeCloseTo(15);
  });

  it("measures along a shared curve and rejects points on different curves", () => {
    const pointA: MeasureAnchor = { x: 0, y: 0, snap: "point", label: "1" };
    const pointB: MeasureAnchor = { x: 10, y: 0, snap: "point", label: "2" };
    const along = measureAlongSegment(pointA, pointB, [closedPath]);
    expect(along?.length).toBeCloseTo(10);
    expect(along?.pathLabel).toBe("Stitch line");

    const curveSnapA: MeasureAnchor = {
      x: 0,
      y: 0,
      snap: "curve",
      pathId: "outline:stitch",
      along: 0,
      label: "Stitch line",
    };
    const curveSnapB: MeasureAnchor = {
      x: 10,
      y: 5,
      snap: "curve",
      pathId: "outline:stitch",
      along: 15,
      label: "Stitch line",
    };
    expect(measureAlongSegment(curveSnapA, curveSnapB, [closedPath])?.length).toBeCloseTo(15);
    // Shortest arc around the closed loop (0 -> 35 backwards is 5).
    const closeSnap: MeasureAnchor = {
      x: 0,
      y: 5,
      snap: "curve",
      pathId: "outline:stitch",
      along: 35,
      label: "Stitch line",
    };
    expect(measureAlongSegment(curveSnapA, closeSnap, [closedPath])?.length).toBeCloseTo(5);

    const otherCurve: MeasureAnchor = {
      x: 5,
      y: 0,
      snap: "curve",
      pathId: "internal:0",
      along: 5,
      label: "Strap line",
    };
    expect(measureAlongSegment(curveSnapA, otherCurve, [openPath, closedPath])).toBeNull();
    expect(anchorHasCurvePosition(curveSnapA, [openPath, closedPath])).toBe(true);
    expect(anchorHasCurvePosition({ x: 50, y: 50, snap: "point" }, [openPath, closedPath])).toBe(false);
  });
});
