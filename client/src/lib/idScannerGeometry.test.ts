import { describe, expect, it } from "vitest";
import {
  evaluateDocumentQuadrilateral,
  type DocumentPoint,
} from "./idScannerGeometry";
import { analyzeIdFrame } from "./idScannerQuality";

const width = 320;
const height = 240;

function createSyntheticDocumentImage() {
  const imageWidth = 240;
  const imageHeight = 150;
  const rgba = new Uint8ClampedArray(imageWidth * imageHeight * 4);
  for (let y = 0; y < imageHeight; y += 1) {
    for (let x = 0; x < imageWidth; x += 1) {
      const textLine =
        x > 18 && x < 166 && y > 24 && y < 128 && Math.floor(y / 5) % 3 === 0;
      const photoArea = x > 184 && y > 28 && y < 120;
      const shade = textLine
        ? 38
        : photoArea
          ? 125 + ((x * 7 + y * 11) % 65)
          : 222;
      const offset = (y * imageWidth + x) * 4;
      rgba[offset] = shade;
      rgba[offset + 1] = shade;
      rgba[offset + 2] = shade;
      rgba[offset + 3] = 255;
    }
  }
  return { rgba, width: imageWidth, height: imageHeight };
}

const syntheticPositions: Array<{
  name: string;
  corners: DocumentPoint[];
}> = [
  {
    name: "centered",
    corners: [
      { x: 58, y: 55 },
      { x: 260, y: 55 },
      { x: 260, y: 183 },
      { x: 58, y: 183 },
    ],
  },
  {
    name: "tilted and off-center",
    corners: [
      { x: 95, y: 27 },
      { x: 265, y: 106 },
      { x: 215, y: 213 },
      { x: 45, y: 134 },
    ],
  },
  {
    name: "perspective skewed",
    corners: [
      { x: 35, y: 48 },
      { x: 265, y: 65 },
      { x: 230, y: 198 },
      { x: 53, y: 180 },
    ],
  },
  {
    name: "rotated to portrait orientation",
    corners: [
      { x: 112, y: 23 },
      { x: 250, y: 23 },
      { x: 250, y: 218 },
      { x: 112, y: 218 },
    ],
  },
];

describe("synthetic document geometry", () => {
  it.each(syntheticPositions)(
    "accepts a $name quadrilateral",
    ({ corners }) => {
      const candidate = evaluateDocumentQuadrilateral(corners, width, height);

      expect(candidate).not.toBeNull();
      expect(candidate?.sufficientlyVisible).toBe(true);
      expect(candidate?.aspectRatio).toBeGreaterThan(1.15);
      expect(candidate?.aspectRatio).toBeLessThan(2.6);
    }
  );

  it("rejects clipped corners and square objects", () => {
    const incomplete = [
      { x: 0, y: 55 },
      { x: 230, y: 55 },
      { x: 230, y: 190 },
      { x: 0, y: 190 },
    ];
    const square = [
      { x: 86, y: 45 },
      { x: 214, y: 45 },
      { x: 214, y: 173 },
      { x: 86, y: 173 },
    ];

    expect(
      evaluateDocumentQuadrilateral(incomplete, width, height)
        ?.sufficientlyVisible
    ).toBe(false);
    expect(evaluateDocumentQuadrilateral(square, width, height)).toBeNull();
  });

  it("keeps image readability checks enabled for a synthetic document", () => {
    const image = createSyntheticDocumentImage();
    const analysis = analyzeIdFrame(image.rgba, image.width, image.height);

    expect(analysis.checks.readable).toBe(true);
    expect(analysis.checks.focused).toBe(true);
    expect(analysis.checks.lighting).toBe(true);
    expect(analysis.checks.glare).toBe(true);
  });
});
