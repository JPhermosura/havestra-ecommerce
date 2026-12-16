import { describe, expect, it, vi } from "vitest";
import {
  AUTO_CAPTURE_STABLE_MS,
  STABLE_MOTION_THRESHOLD,
  canCaptureFrame,
  getDocumentCandidate,
  getAutoCaptureGuidance,
  getCameraErrorMessage,
  hasUsableVideoFrame,
  requestCameraStream,
  stopCameraStream,
  type ScanQuality,
} from "./IdCameraScanner";
import type { ScannerResult } from "scanic";

const cameraStream = {
  getTracks: () => [],
  getVideoTracks: () => [],
} as MediaStream;

const candidate: NonNullable<ScanQuality["candidate"]> = {
  corners: [
    { x: 0.2, y: 0.2 },
    { x: 0.8, y: 0.2 },
    { x: 0.8, y: 0.8 },
    { x: 0.2, y: 0.8 },
  ],
  sourceCorners: {
    topLeft: { x: 60, y: 50 },
    topRight: { x: 260, y: 50 },
    bottomRight: { x: 260, y: 170 },
    bottomLeft: { x: 60, y: 170 },
  },
  areaRatio: 0.36,
  aspectRatio: 1.586,
  sufficientlyVisible: true,
  confidence: 0.9,
  analysis: {
    luminance: new Uint8Array(4),
    brightness: 120,
    blurScore: 100,
    glareRatio: 0,
    darkRatio: 0,
    detailRatio: 0.1,
    checks: {
      readable: true,
      focused: true,
      lighting: true,
      glare: true,
    },
  },
};

function namedError(name: string) {
  return Object.assign(new Error(name), { name });
}

const failedQuality: ScanQuality = {
  checks: {
    documentFound: true,
    sufficientlyVisible: true,
    readable: false,
    focused: false,
    lighting: false,
    glare: false,
  },
  candidate,
  blurScore: 0,
  brightness: 0,
  glareRatio: 1,
  motion: Number.POSITIVE_INFINITY,
  stableProgress: 0,
};

const passingQuality: ScanQuality = {
  checks: {
    documentFound: true,
    sufficientlyVisible: true,
    readable: true,
    focused: true,
    lighting: true,
    glare: true,
  },
  candidate,
  blurScore: 100,
  brightness: 120,
  glareRatio: 0,
  motion: 0,
  stableProgress: 1,
};

describe("ID scanner capture controls", () => {
  it("uses a short but steady automatic-capture window", () => {
    expect(AUTO_CAPTURE_STABLE_MS).toBe(700);
    expect(STABLE_MOTION_THRESHOLD).toBe(10);
  });

  it("captures only when all automatic quality and stability checks pass", () => {
    expect(canCaptureFrame(null, true, false)).toBe(false);
    expect(canCaptureFrame(failedQuality, true, false)).toBe(false);
    expect(canCaptureFrame(passingQuality, true, false)).toBe(true);
    expect(canCaptureFrame({ ...passingQuality, motion: 10 }, true, false)).toBe(
      true
    );
    expect(canCaptureFrame({ ...passingQuality, motion: 11 }, true, false)).toBe(
      false
    );
    expect(
      canCaptureFrame({ ...passingQuality, stableProgress: 0.99 }, true, false)
    ).toBe(false);
    expect(canCaptureFrame(passingQuality, false, false)).toBe(false);
    expect(canCaptureFrame(passingQuality, true, true)).toBe(false);
  });
});

describe("ID scanner camera initialization", () => {
  it("requires the rear camera on mobile instead of falling back to the front camera", async () => {
    const getUserMedia = vi
      .fn<MediaDevices["getUserMedia"]>()
      .mockResolvedValueOnce(cameraStream);

    await expect(requestCameraStream({ getUserMedia }, true)).resolves.toBe(
      cameraStream
    );
    expect(getUserMedia).toHaveBeenNthCalledWith(1, {
      audio: false,
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: { exact: "environment" },
      },
    });
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("does not silently fall back to another camera when the rear camera is unavailable", async () => {
    const getUserMedia = vi
      .fn<MediaDevices["getUserMedia"]>()
      .mockRejectedValue(namedError("OverconstrainedError"));

    await expect(
      requestCameraStream({ getUserMedia }, true)
    ).rejects.toMatchObject({ name: "OverconstrainedError" });
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("does not assume an environment camera on desktop", async () => {
    const getUserMedia = vi
      .fn<MediaDevices["getUserMedia"]>()
      .mockResolvedValue(cameraStream);

    await requestCameraStream({ getUserMedia }, false);

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: false, video: true });
  });

  it("does not retry after camera permission is denied", async () => {
    const getUserMedia = vi
      .fn<MediaDevices["getUserMedia"]>()
      .mockRejectedValue(namedError("NotAllowedError"));

    await expect(
      requestCameraStream({ getUserMedia }, true)
    ).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("provides distinct messages for permission, missing camera, and busy camera errors", () => {
    expect(
      getCameraErrorMessage(namedError("NotAllowedError"), true, null)
    ).toContain("permission was denied");
    expect(
      getCameraErrorMessage(namedError("NotFoundError"), true, 0)
    ).toContain("No camera was detected");
    expect(
      getCameraErrorMessage(namedError("NotReadableError"), true, 1)
    ).toContain("already in use");
  });

  it("reports insecure contexts and unavailable camera support clearly", () => {
    expect(
      getCameraErrorMessage(namedError("NotFoundError"), false, null)
    ).toContain("secure connection");
    const unsupportedMessage = getCameraErrorMessage(
      namedError("TypeError"),
      true,
      null
    );
    expect(unsupportedMessage).toContain("does not support camera access");
    expect(unsupportedMessage).not.toMatch(/upload|gallery|file/i);
  });
});

describe("Scanic detection result gating", () => {
  const corners = {
    topLeft: { x: 60, y: 50 },
    topRight: { x: 260, y: 50 },
    bottomRight: { x: 260, y: 170 },
    bottomLeft: { x: 60, y: 170 },
  };
  const result: ScannerResult = {
    success: true,
    message: "Document detected",
    confidence: 0.9,
    isValid: true,
    output: null,
    corners,
    contour: null,
    debug: null,
    timings: [],
  };
  const crop = { x: 0, y: 0, width: 320, height: 240 };

  it("accepts valid Scanic corners and maps them to the visible camera view", () => {
    const detected = getDocumentCandidate(result, crop);

    expect(detected?.sufficientlyVisible).toBe(true);
    expect(detected?.corners).toEqual([
      { x: 0.1875, y: 0.20833333333333334 },
      { x: 0.8125, y: 0.20833333333333334 },
      { x: 0.8125, y: 0.7083333333333334 },
      { x: 0.1875, y: 0.7083333333333334 },
    ]);
  });

  it("uses successful corners even when Scanic's optional validity flag is false", () => {
    expect(getDocumentCandidate({ ...result, isValid: false }, crop)).not.toBe(
      null
    );
  });

  it("rejects missing detections and geometrically invalid corners", () => {
    expect(getDocumentCandidate({ ...result, success: false }, crop)).toBe(
      null
    );
    expect(getDocumentCandidate({ ...result, corners: null }, crop)).toBe(null);
    expect(
      getDocumentCandidate(
        {
          ...result,
          corners: {
            topLeft: { x: 10, y: 10 },
            topRight: { x: 20, y: 10 },
            bottomRight: { x: 20, y: 20 },
            bottomLeft: { x: 10, y: 20 },
          },
        },
        crop
      )
    ).toBe(null);
  });

  it("keeps a document partly outside the visible camera crop from capture", () => {
    const clippedResult = {
      ...result,
      corners: {
        topLeft: { x: 10, y: 50 },
        topRight: { x: 210, y: 50 },
        bottomRight: { x: 210, y: 170 },
        bottomLeft: { x: 10, y: 170 },
      },
    };

    expect(
      getDocumentCandidate(clippedResult, {
        x: 20,
        y: 0,
        width: 300,
        height: 240,
      })?.sufficientlyVisible
    ).toBe(false);
  });
});

describe("ID scanner video-frame analysis", () => {
  it("accepts current camera frames with valid dimensions", () => {
    expect(
      hasUsableVideoFrame(
        { readyState: 2, videoWidth: 1280, videoHeight: 720 },
        2
      )
    ).toBe(true);
    expect(
      hasUsableVideoFrame(
        { readyState: 3, videoWidth: 1280, videoHeight: 720 },
        2
      )
    ).toBe(true);
  });

  it("rejects frames below current data or without valid dimensions", () => {
    expect(
      hasUsableVideoFrame(
        { readyState: 1, videoWidth: 1280, videoHeight: 720 },
        2
      )
    ).toBe(false);
    expect(
      hasUsableVideoFrame({ readyState: 2, videoWidth: 0, videoHeight: 720 }, 2)
    ).toBe(false);
    expect(
      hasUsableVideoFrame(
        { readyState: 2, videoWidth: 1280, videoHeight: 0 },
        2
      )
    ).toBe(false);
  });

  it("reports failed quality checks and motion as automatic-capture blockers", () => {
    expect(getAutoCaptureGuidance(null)).toContain(
      "Waiting for a camera frame"
    );
    expect(getAutoCaptureGuidance(failedQuality)).toBe(
      "Adjust: Readable detail, In focus, Good lighting, Low glare."
    );
    expect(
      getAutoCaptureGuidance({
        ...failedQuality,
        checks: { ...failedQuality.checks, sufficientlyVisible: false },
      })
    ).toBe("Keep all four document corners visible.");
    expect(getAutoCaptureGuidance({ ...passingQuality, motion: 8 })).toBe(
      "Hold the ID steady."
    );
    expect(getAutoCaptureGuidance(passingQuality)).toBe("");
  });
});

describe("ID scanner stream cleanup", () => {
  it("stops every camera track when the scanner closes or switches cameras", () => {
    const stop = vi.fn();
    stopCameraStream({
      getTracks: () => [{ stop }],
    });

    expect(stop).toHaveBeenCalledOnce();
    expect(() => stopCameraStream(null)).not.toThrow();
  });
});
