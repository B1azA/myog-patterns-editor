export interface RotationGhostShape {
  /** SVG path data in screen pixels for the rotated piece (holes included, evenodd). */
  d: string;
  /** Top-left screen position of the rotated bounding box. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Build the actual piece shape at a rotation offset, matching the library's
 * commit semantics: the piece is rotated and its new bounding box top-left is
 * kept at (lowX, lowY).
 */
export function buildRotationGhostShape(
  placement: {
    lowX: number;
    lowY: number;
    widthMm: number;
    heightMm: number;
    cutPathsMm?: [number, number][][];
    boundsPointsMm?: [number, number][];
  },
  deltaDeg: number,
  toScreenX: (worldX: number) => number,
  toScreenY: (worldY: number) => number,
): RotationGhostShape {
  const angle = (deltaDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rotate = (x: number, y: number): [number, number] => [x * cos - y * sin, x * sin + y * cos];
  const fallbackRect: [number, number][] = [
    [0, 0],
    [placement.widthMm, 0],
    [placement.widthMm, placement.heightMm],
    [0, placement.heightMm],
  ];
  const boundsPoints =
    placement.boundsPointsMm && placement.boundsPointsMm.length > 0
      ? placement.boundsPointsMm
      : fallbackRect;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y] of boundsPoints) {
    const [rx, ry] = rotate(x, y);
    minX = Math.min(minX, rx);
    minY = Math.min(minY, ry);
    maxX = Math.max(maxX, rx);
    maxY = Math.max(maxY, ry);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    minX = 0;
    minY = 0;
    maxX = placement.widthMm;
    maxY = placement.heightMm;
  }
  const paths =
    placement.cutPathsMm && placement.cutPathsMm.length > 0
      ? placement.cutPathsMm
      : [fallbackRect];
  const d = paths
    .filter((path) => path.length >= 2)
    .map((path) => {
      const commands = path.map(([x, y], index) => {
        const [rx, ry] = rotate(x, y);
        const sx = toScreenX(placement.lowX + rx - minX);
        const sy = toScreenY(placement.lowY + ry - minY);
        return `${index === 0 ? "M" : "L"}${sx.toFixed(2)} ${sy.toFixed(2)}`;
      });
      return `${commands.join(" ")} Z`;
    })
    .join(" ");
  const x = toScreenX(placement.lowX);
  const y = toScreenY(placement.lowY);
  return {
    d,
    x,
    y,
    width: Math.max(
      0,
      toScreenX(placement.lowX + (maxX - minX)) - x,
    ),
    height: Math.max(
      0,
      toScreenY(placement.lowY + (maxY - minY)) - y,
    ),
  };
}
