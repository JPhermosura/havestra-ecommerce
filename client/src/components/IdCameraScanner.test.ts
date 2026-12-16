import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import IdCameraScanner, {
  createSerialCameraRequestQueue,
  captureReviewReducer,
  captureVideoFrame,
  confirmCapturedPhoto,
  getCameraErrorMessage,
  hasUsableVideoFrame,
  requestCameraStream,
  retakeCapturedPhoto,
  stopCameraStream,
  type CaptureReviewState,
} from "./IdCameraScanner";

const syntheticPhoto = () =>
  new File([new Uint8Array([1, 2, 3])], "synthetic-id.jpg", {
    type: "image/jpeg",
  });

function namedError(name: string) {
  return Object.assign(new Error(name), { name });
}

describe("manual ID camera capture", () => {
  it("requests the rear camera on mobile and never requests audio", async () => {
    const stream = {
      getTracks: () => [],
      getVideoTracks: () => [],
    } as MediaStream;
    const getUserMedia = vi
      .fn<MediaDevices["getUserMedia"]>()
      .mockResolvedValue(stream);

    await expect(requestCameraStream({ getUserMedia }, true)).resolves.toBe(
      stream
    );
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: { exact: "environment" },
      },
    });
  });

  it("serializes camera requests to prevent overlapping streams", async () => {
    const queue = createSerialCameraRequestQueue();
    let activeRequests = 0;
    let maximumActiveRequests = 0;
    let releaseFirst: () => void = () => undefined;
    let markFirstEntered: () => void = () => undefined;
    const firstEntered = new Promise<void>(resolve => {
      markFirstEntered = resolve;
    });

    const first = queue(async () => {
      activeRequests += 1;
      maximumActiveRequests = Math.max(maximumActiveRequests, activeRequests);
      markFirstEntered();
      await new Promise<void>(resolve => {
        releaseFirst = resolve;
      });
      activeRequests -= 1;
      return "first";
    });
    const second = queue(async () => {
      activeRequests += 1;
      maximumActiveRequests = Math.max(maximumActiveRequests, activeRequests);
      activeRequests -= 1;
      return "second";
    });

    await firstEntered;
    expect(activeRequests).toBe(1);
    releaseFirst();
    await expect(Promise.all([first, second])).resolves.toEqual([
      "first",
      "second",
    ]);
    expect(maximumActiveRequests).toBe(1);
  });

  it("reports rear-camera permission failures without retrying another camera", async () => {
    const getUserMedia = vi
      .fn<MediaDevices["getUserMedia"]>()
      .mockRejectedValue(namedError("NotAllowedError"));

    await expect(
      requestCameraStream({ getUserMedia }, true)
    ).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(
      getCameraErrorMessage(namedError("NotAllowedError"), true, null)
    ).toContain("permission was denied");
  });

  it("captures a synthetic image frame only through the manual capture helper", async () => {
    const drawImage = vi.fn();
    const context = { drawImage };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => context),
      toBlob: (callback: BlobCallback) =>
        callback(new Blob(["synthetic image bytes"], { type: "image/jpeg" })),
    } as unknown as HTMLCanvasElement;
    const video = {
      videoWidth: 1280,
      videoHeight: 720,
    } as HTMLVideoElement;

    const file = await captureVideoFrame(video, canvas);

    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 1280, 720);
    expect(canvas.width).toBe(1280);
    expect(canvas.height).toBe(720);
    expect(file.type).toBe("image/jpeg");
    expect(file.name).toMatch(/^id-\d+\.jpg$/);
    expect(file.size).toBeGreaterThan(0);
  });

  it("reports unusable camera frames and failed image encoding", async () => {
    const canvas = {
      getContext: () => ({ drawImage: vi.fn() }),
      toBlob: (callback: BlobCallback) => callback(null),
    } as unknown as HTMLCanvasElement;

    await expect(
      captureVideoFrame(
        { videoWidth: 0, videoHeight: 720 } as HTMLVideoElement,
        canvas
      )
    ).rejects.toThrow("Wait for the camera preview");
    await expect(
      captureVideoFrame(
        { videoWidth: 640, videoHeight: 480 } as HTMLVideoElement,
        canvas
      )
    ).rejects.toThrow("Could not create the captured ID photo");
  });

  it("shows a captured photo, then clears it when Retake returns to the camera", () => {
    const file = syntheticPhoto();
    const captured = captureReviewReducer(
      { file: null, previewUrl: "" },
      { type: "captured", file, previewUrl: "blob:synthetic-preview" }
    );

    expect(captured).toEqual({
      file,
      previewUrl: "blob:synthetic-preview",
    });
    expect(captureReviewReducer(captured, { type: "retake" })).toEqual({
      file: null,
      previewUrl: "",
    } satisfies CaptureReviewState);
  });

  it("reopens the camera preview when Retake is selected", async () => {
    const resetReview = vi.fn();
    const clearSubmissionError = vi.fn();
    const reopenCamera = vi.fn().mockResolvedValue(undefined);

    await retakeCapturedPhoto(resetReview, clearSubmissionError, reopenCamera);

    expect(resetReview).toHaveBeenCalledOnce();
    expect(clearSubmissionError).toHaveBeenCalledOnce();
    expect(reopenCamera).toHaveBeenCalledOnce();
  });

  it("hands the confirmed synthetic photo to the existing ID submission callback", async () => {
    const file = syntheticPhoto();
    const onAccept = vi.fn().mockResolvedValue(true);

    await expect(confirmCapturedPhoto(file, onAccept)).resolves.toBe(true);
    expect(onAccept).toHaveBeenCalledOnce();
    expect(onAccept).toHaveBeenCalledWith(file);
  });

  it("keeps the photo available when ID submission declines it", async () => {
    const file = syntheticPhoto();
    const onAccept = vi.fn().mockResolvedValue(false);

    await expect(confirmCapturedPhoto(file, onAccept)).resolves.toBe(false);
    expect(onAccept).toHaveBeenCalledWith(file);
  });

  it("renders a live preview and explicit Capture ID action without automatic scanning", () => {
    const markup = renderToStaticMarkup(
      createElement(IdCameraScanner, {
        documentType: "National ID",
        sideLabel: "front side",
        onAccept: async () => true,
        onClose: () => undefined,
      })
    );

    expect(markup).toContain('aria-label="Live camera preview"');
    expect(markup).toContain(">Capture ID</button>");
    expect(markup).not.toContain('type="file"');
    expect(markup).not.toMatch(
      /auto scan|automatic capture|stability|document detection/i
    );
  });
});

describe("camera errors and cleanup", () => {
  it("explains permission, missing-camera, and insecure-context errors", () => {
    expect(
      getCameraErrorMessage(namedError("NotAllowedError"), true, null)
    ).toContain("permission was denied");
    expect(
      getCameraErrorMessage(namedError("NotFoundError"), true, 0)
    ).toContain("No camera was detected");
    expect(
      getCameraErrorMessage(namedError("NotFoundError"), false, null)
    ).toContain("secure connection");
  });

  it("does not capture before the live camera frame is ready", () => {
    expect(
      hasUsableVideoFrame(
        { readyState: 1, videoWidth: 1280, videoHeight: 720 },
        2
      )
    ).toBe(false);
    expect(
      hasUsableVideoFrame(
        { readyState: 2, videoWidth: 1280, videoHeight: 720 },
        2
      )
    ).toBe(true);
    expect(
      hasUsableVideoFrame({ readyState: 2, videoWidth: 0, videoHeight: 720 }, 2)
    ).toBe(false);
  });

  it("stops every camera track when the scanner closes", () => {
    const stop = vi.fn();
    stopCameraStream({ getTracks: () => [{ stop }] });

    expect(stop).toHaveBeenCalledOnce();
    expect(() => stopCameraStream(null)).not.toThrow();
  });
});
