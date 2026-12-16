export type IdFrameAnalysis = {
  luminance: Uint8Array;
  brightness: number;
  blurScore: number;
  glareRatio: number;
  darkRatio: number;
  detailRatio: number;
  checks: {
    readable: boolean;
    focused: boolean;
    lighting: boolean;
    glare: boolean;
  };
};

const MIN_BLUR_SCORE = 38;
const MIN_READABILITY_DETAIL_RATIO = 0.015;

function average(values: number[]) {
  return values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : 0;
}

function validateFrameDimensions(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 24 ||
    height < 24 ||
    rgba.length !== width * height * 4
  ) {
    throw new RangeError("The camera analysis frame has invalid dimensions.");
  }
}

export function extractLuminance(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
) {
  validateFrameDimensions(rgba, width, height);
  const luminance = new Uint8Array(width * height);
  for (
    let source = 0, target = 0;
    source < rgba.length;
    source += 4, target += 1
  ) {
    luminance[target] = Math.round(
      0.299 * rgba[source] + 0.587 * rgba[source + 1] + 0.114 * rgba[source + 2]
    );
  }
  return luminance;
}

function measureBlur(luminance: Uint8Array, width: number, height: number) {
  let laplacianTotal = 0;
  let laplacianSquaredTotal = 0;
  let sampleCount = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      const laplacian =
        4 * luminance[index] -
        luminance[index - 1] -
        luminance[index + 1] -
        luminance[index - width] -
        luminance[index + width];
      laplacianTotal += laplacian;
      laplacianSquaredTotal += laplacian * laplacian;
      sampleCount += 1;
    }
  }
  if (!sampleCount) return 0;
  const mean = laplacianTotal / sampleCount;
  return Math.max(0, laplacianSquaredTotal / sampleCount - mean * mean);
}

function measureDetailRatio(
  luminance: Uint8Array,
  width: number,
  height: number
) {
  const left = Math.floor(width * 0.08);
  const right = Math.ceil(width * 0.92);
  const top = Math.floor(height * 0.08);
  const bottom = Math.ceil(height * 0.92);
  let detailedPixels = 0;
  let sampleCount = 0;

  for (let y = top + 1; y < bottom - 1; y += 1) {
    for (let x = left + 1; x < right - 1; x += 1) {
      const index = y * width + x;
      const horizontal = Math.abs(luminance[index - 1] - luminance[index + 1]);
      const vertical = Math.abs(
        luminance[index - width] - luminance[index + width]
      );
      if (horizontal + vertical >= 40) detailedPixels += 1;
      sampleCount += 1;
    }
  }

  return sampleCount ? detailedPixels / sampleCount : 0;
}

export function analyzeIdFrame(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): IdFrameAnalysis {
  const luminance = extractLuminance(rgba, width, height);
  let brightnessTotal = 0;
  let darkPixels = 0;
  let glarePixels = 0;

  for (let index = 0; index < luminance.length; index += 1) {
    const light = luminance[index];
    brightnessTotal += light;
    if (light < 45) darkPixels += 1;
    if (light >= 250) glarePixels += 1;
  }

  const brightness = brightnessTotal / luminance.length;
  const darkRatio = darkPixels / luminance.length;
  const glareRatio = glarePixels / luminance.length;
  const blurScore = measureBlur(luminance, width, height);
  const detailRatio = measureDetailRatio(luminance, width, height);

  return {
    luminance,
    brightness,
    blurScore,
    glareRatio,
    darkRatio,
    detailRatio,
    checks: {
      readable: detailRatio >= MIN_READABILITY_DETAIL_RATIO,
      focused: blurScore >= MIN_BLUR_SCORE,
      lighting: brightness >= 65 && brightness <= 235 && darkRatio <= 0.35,
      glare: glareRatio <= 0.18,
    },
  };
}

export function measureFrameMotion(
  current: Uint8Array,
  previous: Uint8Array
): number {
  if (current.length !== previous.length || current.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  let differenceTotal = 0;
  let sampleCount = 0;
  for (let index = 0; index < current.length; index += 4) {
    differenceTotal += Math.abs(current[index] - previous[index]);
    sampleCount += 1;
  }
  return differenceTotal / sampleCount;
}
