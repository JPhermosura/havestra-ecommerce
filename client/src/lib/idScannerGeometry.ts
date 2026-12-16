export type DocumentPoint = { x: number; y: number };
export type DocumentQuadrilateral = [
  DocumentPoint,
  DocumentPoint,
  DocumentPoint,
  DocumentPoint,
];

export type GeometricCandidate = {
  corners: DocumentQuadrilateral;
  areaRatio: number;
  aspectRatio: number;
  sufficientlyVisible: boolean;
};

const MIN_DOCUMENT_AREA_RATIO = 0.075;
const MAX_DOCUMENT_AREA_RATIO = 0.85;
const MIN_DOCUMENT_LONG_EDGE = 68;
const MIN_DOCUMENT_SHORT_EDGE = 36;
const MIN_DOCUMENT_ASPECT_RATIO = 1.15;
const MAX_DOCUMENT_ASPECT_RATIO = 2.6;
const MIN_CORNER_ANGLE = 38;
const MAX_CORNER_ANGLE = 142;

function distance(first: DocumentPoint, second: DocumentPoint) {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

function orderCorners(points: DocumentPoint[]): DocumentQuadrilateral {
  const center = points.reduce(
    (result, point) => ({
      x: result.x + point.x / points.length,
      y: result.y + point.y / points.length,
    }),
    { x: 0, y: 0 }
  );
  const clockwise = [...points].sort(
    (first, second) =>
      Math.atan2(first.y - center.y, first.x - center.x) -
      Math.atan2(second.y - center.y, second.x - center.x)
  );
  const start = clockwise.reduce(
    (bestIndex, point, index) =>
      point.x + point.y < clockwise[bestIndex].x + clockwise[bestIndex].y
        ? index
        : bestIndex,
    0
  );
  const rotated = [
    ...clockwise.slice(start),
    ...clockwise.slice(0, start),
  ] as DocumentQuadrilateral;
  return rotated;
}

function cornerAngle(
  previous: DocumentPoint,
  current: DocumentPoint,
  next: DocumentPoint
) {
  const firstX = previous.x - current.x;
  const firstY = previous.y - current.y;
  const secondX = next.x - current.x;
  const secondY = next.y - current.y;
  const denominator = Math.hypot(firstX, firstY) * Math.hypot(secondX, secondY);
  if (!denominator) return 0;
  const cosine = Math.max(
    -1,
    Math.min(1, (firstX * secondX + firstY * secondY) / denominator)
  );
  return (Math.acos(cosine) * 180) / Math.PI;
}

function polygonArea(points: DocumentPoint[]) {
  let twiceArea = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    twiceArea += current.x * next.y - next.x * current.y;
  }
  return Math.abs(twiceArea) / 2;
}

export function evaluateDocumentQuadrilateral(
  points: DocumentPoint[],
  width: number,
  height: number
): GeometricCandidate | null {
  if (
    points.length !== 4 ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < MIN_DOCUMENT_LONG_EDGE ||
    height < MIN_DOCUMENT_SHORT_EDGE ||
    points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))
  ) {
    return null;
  }

  const orderedCorners = orderCorners(points);
  const areaRatio = polygonArea(orderedCorners) / (width * height);
  if (
    areaRatio < MIN_DOCUMENT_AREA_RATIO ||
    areaRatio > MAX_DOCUMENT_AREA_RATIO
  ) {
    return null;
  }

  const sideLengths = orderedCorners.map((corner, index) =>
    distance(corner, orderedCorners[(index + 1) % orderedCorners.length])
  );
  const firstOppositeSideAverage = (sideLengths[0] + sideLengths[2]) / 2;
  const secondOppositeSideAverage = (sideLengths[1] + sideLengths[3]) / 2;
  const longSide = Math.max(
    firstOppositeSideAverage,
    secondOppositeSideAverage
  );
  const shortSide = Math.min(
    firstOppositeSideAverage,
    secondOppositeSideAverage
  );
  const aspectRatio = longSide / shortSide;
  if (
    longSide < MIN_DOCUMENT_LONG_EDGE ||
    shortSide < MIN_DOCUMENT_SHORT_EDGE ||
    aspectRatio < MIN_DOCUMENT_ASPECT_RATIO ||
    aspectRatio > MAX_DOCUMENT_ASPECT_RATIO
  ) {
    return null;
  }

  const corners =
    firstOppositeSideAverage >= secondOppositeSideAverage
      ? orderedCorners
      : ([
          orderedCorners[1],
          orderedCorners[2],
          orderedCorners[3],
          orderedCorners[0],
        ] as DocumentQuadrilateral);

  for (let index = 0; index < corners.length; index += 1) {
    const angle = cornerAngle(
      corners[(index + corners.length - 1) % corners.length],
      corners[index],
      corners[(index + 1) % corners.length]
    );
    if (angle < MIN_CORNER_ANGLE || angle > MAX_CORNER_ANGLE) return null;
  }

  const margin = Math.max(3, Math.round(Math.min(width, height) * 0.015));
  const sufficientlyVisible = corners.every(
    point =>
      point.x >= margin &&
      point.y >= margin &&
      point.x <= width - 1 - margin &&
      point.y <= height - 1 - margin
  );

  return { corners, areaRatio, aspectRatio, sufficientlyVisible };
}
