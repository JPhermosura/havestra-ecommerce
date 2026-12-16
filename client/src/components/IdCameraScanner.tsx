import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import BrandMark from "@/components/BrandMark";
import {
  analyzeIdFrame,
  extractLuminance,
  measureFrameMotion,
  type IdFrameAnalysis,
} from "@/lib/idScannerQuality";
import {
  evaluateDocumentQuadrilateral,
  type DocumentPoint,
  type DocumentQuadrilateral,
} from "@/lib/idScannerGeometry";
import type {
  CornerPoints,
  Scanner as ScanicScanner,
  ScannerResult,
} from "scanic";

type FrameChecks = {
  documentFound: boolean;
  sufficientlyVisible: boolean;
  readable: boolean;
  focused: boolean;
  lighting: boolean;
  glare: boolean;
};
const qualityCheckItems = [
  { key: "documentFound", label: "Document outline found" },
  { key: "sufficientlyVisible", label: "All corners visible" },
  { key: "readable", label: "Readable detail" },
  { key: "focused", label: "In focus" },
  { key: "lighting", label: "Good lighting" },
  { key: "glare", label: "Low glare" },
] as const;

export type ScanQuality = {
  checks: FrameChecks;
  candidate: DocumentCandidate | null;
  blurScore: number;
  brightness: number;
  glareRatio: number;
  motion: number;
  stableProgress: number;
};

const ANALYSIS_WIDTH = 320;
export const AUTO_CAPTURE_STABLE_MS = 700;
export const STABLE_MOTION_THRESHOLD = 10;
const SCAN_INTERVAL_MS = 200;
const MIN_DETECTION_CONFIDENCE = 0.5;
const MAX_PROCESSING_DIMENSION = 640;

type DocumentCandidate = {
  corners: DocumentQuadrilateral;
  sourceCorners: CornerPoints;
  areaRatio: number;
  aspectRatio: number;
  sufficientlyVisible: boolean;
  confidence: number;
  analysis: IdFrameAnalysis | null;
};

function createScanQuality(
  candidate: DocumentCandidate | null,
  motion: number,
  stableProgress: number
): ScanQuality {
  return {
    checks: {
      documentFound: candidate !== null,
      sufficientlyVisible: candidate?.sufficientlyVisible ?? false,
      readable: candidate?.analysis?.checks.readable ?? false,
      focused: candidate?.analysis?.checks.focused ?? false,
      lighting: candidate?.analysis?.checks.lighting ?? false,
      glare: candidate?.analysis?.checks.glare ?? false,
    },
    candidate,
    blurScore: candidate?.analysis?.blurScore ?? 0,
    brightness: candidate?.analysis?.brightness ?? 0,
    glareRatio: candidate?.analysis?.glareRatio ?? 1,
    motion,
    stableProgress,
  };
}

export function getDocumentCandidate(
  result: ScannerResult,
  crop: { x: number; y: number; width: number; height: number }
): DocumentCandidate | null {
  // Scanic's documented success + corners result is authoritative here.
  // Requiring its internal isValid flag as well can discard usable detections;
  // Havestra applies its own corner geometry, visibility, and image-quality checks.
  if (!result.success || !result.corners) {
    return null;
  }

  const points: DocumentPoint[] = [
    result.corners.topLeft,
    result.corners.topRight,
    result.corners.bottomRight,
    result.corners.bottomLeft,
  ].map(point => ({
    x: point.x - crop.x,
    y: point.y - crop.y,
  }));
  const geometry = evaluateDocumentQuadrilateral(
    points,
    crop.width,
    crop.height
  );
  if (!geometry) return null;

  const normalizedCorners = geometry.corners.map(point => ({
    x: point.x / crop.width,
    y: point.y / crop.height,
  })) as DocumentQuadrilateral;
  const sourceCorners = geometry.corners.map(point => ({
    x: point.x + crop.x,
    y: point.y + crop.y,
  })) as DocumentQuadrilateral;

  return {
    corners: normalizedCorners,
    sourceCorners: {
      topLeft: sourceCorners[0],
      topRight: sourceCorners[1],
      bottomRight: sourceCorners[2],
      bottomLeft: sourceCorners[3],
    },
    areaRatio: geometry.areaRatio,
    aspectRatio: geometry.aspectRatio,
    sufficientlyVisible: geometry.sufficientlyVisible,
    confidence: result.confidence ?? 1,
    analysis: null,
  };
}

function getCanvasImageData(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    throw new Error("Could not check the captured image quality.");
  }
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

export function canCaptureFrame(
  quality: ScanQuality | null,
  cameraReady: boolean,
  isCapturing: boolean
) {
  if (!cameraReady || isCapturing) return false;
  return Boolean(
    quality &&
    Object.values(quality.checks).every(Boolean) &&
    quality.motion <= STABLE_MOTION_THRESHOLD &&
    quality.stableProgress >= 1
  );
}

export function hasUsableVideoFrame(
  video: Pick<HTMLVideoElement, "readyState" | "videoWidth" | "videoHeight">,
  currentDataReadyState: number
) {
  return (
    video.readyState >= currentDataReadyState &&
    video.videoWidth > 0 &&
    video.videoHeight > 0
  );
}

export function getAutoCaptureGuidance(quality: ScanQuality | null) {
  if (!quality) return "Waiting for a camera frame…";
  if (!quality.checks.documentFound) {
    return "Move an accepted document into the camera view.";
  }
  if (!quality.checks.sufficientlyVisible) {
    return "Keep all four document corners visible.";
  }

  const failedChecks = qualityCheckItems
    .filter(
      item =>
        item.key !== "documentFound" &&
        item.key !== "sufficientlyVisible" &&
        !quality.checks[item.key]
    )
    .map(item => item.label);
  if (failedChecks.length) return `Adjust: ${failedChecks.join(", ")}.`;
  if (quality.motion > STABLE_MOTION_THRESHOLD) return "Hold the ID steady.";
  return "";
}

type CameraDevice = {
  deviceId: string;
  label: string;
};

const PERMISSION_DENIED_MESSAGE =
  "Camera permission was denied. Allow camera access in your browser settings, then retry.";
const UNSUPPORTED_CAMERA_MESSAGE =
  "This browser does not support camera access. Use a supported browser and device to scan your ID.";
const INSECURE_CONTEXT_MESSAGE =
  "Camera access requires a secure connection (HTTPS or localhost).";

function getErrorName(error: unknown) {
  return error instanceof Error ? error.name : "";
}

export function getCameraErrorMessage(
  error: unknown,
  secureContext: boolean,
  cameraCount: number | null
) {
  if (!secureContext) return INSECURE_CONTEXT_MESSAGE;

  switch (getErrorName(error)) {
    case "NotAllowedError":
      return PERMISSION_DENIED_MESSAGE;
    case "SecurityError":
      return "Camera access is blocked by browser settings or this site's permissions policy.";
    case "NotFoundError":
      return "No camera was detected. Connect a camera and retry.";
    case "NotReadableError":
    case "AbortError":
      return "The camera is already in use or could not be opened. Close other camera apps and retry.";
    case "OverconstrainedError":
      return cameraCount === 0
        ? "No camera was detected. Connect a camera and retry."
        : "That camera is unavailable. Select another camera or retry.";
    case "TypeError":
      return UNSUPPORTED_CAMERA_MESSAGE;
    default:
      return "Camera could not be started. Retry or check camera permissions.";
  }
}

export async function requestCameraStream(
  mediaDevices: Pick<MediaDevices, "getUserMedia">,
  preferEnvironment: boolean,
  deviceId?: string
) {
  const videoSize = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
  };
  if (deviceId) {
    return mediaDevices.getUserMedia({
      audio: false,
      video: { ...videoSize, deviceId: { exact: deviceId } },
    });
  }

  if (preferEnvironment) {
    return mediaDevices.getUserMedia({
      audio: false,
      video: { ...videoSize, facingMode: { exact: "environment" } },
    });
  }

  return mediaDevices.getUserMedia({ audio: false, video: true });
}

function isMobileDevice() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function stopCameraStream(
  stream: { getTracks: () => Array<Pick<MediaStreamTrack, "stop">> } | null
) {
  stream?.getTracks().forEach(track => track.stop());
}

function mapDisplayRectToSource(
  video: HTMLVideoElement,
  containerRect: DOMRect,
  displayRect: DOMRect
) {
  const scale = Math.max(
    containerRect.width / video.videoWidth,
    containerRect.height / video.videoHeight
  );
  const renderedWidth = video.videoWidth * scale;
  const renderedHeight = video.videoHeight * scale;
  const offsetX = (containerRect.width - renderedWidth) / 2;
  const offsetY = (containerRect.height - renderedHeight) / 2;
  const x = (displayRect.left - containerRect.left - offsetX) / scale;
  const y = (displayRect.top - containerRect.top - offsetY) / scale;
  const width = displayRect.width / scale;
  const height = displayRect.height / scale;
  const left = Math.max(0, Math.min(video.videoWidth, x));
  const top = Math.max(0, Math.min(video.videoHeight, y));
  const right = Math.max(left, Math.min(video.videoWidth, x + width));
  const bottom = Math.max(top, Math.min(video.videoHeight, y + height));
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

export default function IdCameraScanner({
  documentType,
  sideLabel,
  onAccept,
  onClose,
  hideIcons = false,
}: {
  documentType: string;
  sideLabel: string;
  onAccept: (file: File) => Promise<boolean>;
  onClose: () => void;
  hideIcons?: boolean;
}) {
  const isPassport = documentType.toLowerCase() === "passport";
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scannerRef = useRef<ScanicScanner | null>(null);
  const candidateRef = useRef<DocumentCandidate | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const generationRef = useRef(0);
  const frameTimerRef = useRef<number | null>(null);
  const lastLuminanceRef = useRef<Uint8Array | null>(null);
  const stableSinceRef = useRef(0);
  const qualityRef = useRef<ScanQuality | null>(null);
  const captureLockRef = useRef(false);
  const autoCapturePausedRef = useRef(false);
  const [cameraState, setCameraState] = useState<
    "starting" | "ready" | "error"
  >("starting");
  const [cameraError, setCameraError] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraDevices, setCameraDevices] = useState<CameraDevice[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [quality, setQuality] = useState<ScanQuality | null>(null);
  const [detectorLoading, setDetectorLoading] = useState(false);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [capturedPreview, setCapturedPreview] = useState("");
  const [isCapturing, setIsCapturing] = useState(false);
  const [isAccepting, setIsAccepting] = useState(false);

  const clearStream = useCallback((updateState = true) => {
    generationRef.current += 1;
    if (frameTimerRef.current !== null) {
      window.clearTimeout(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    const activeStream = streamRef.current;
    streamRef.current = null;
    scannerRef.current = null;
    stopCameraStream(activeStream);
    if (updateState) setStream(null);
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      clearStream();
      const requestId = ++generationRef.current;
      setCameraState("starting");
      setCameraError("");
      setQuality(null);
      setDetectorLoading(false);
      qualityRef.current = null;
      candidateRef.current = null;
      lastLuminanceRef.current = null;
      stableSinceRef.current = 0;
      captureLockRef.current = false;
      autoCapturePausedRef.current = false;

      const secureContext =
        typeof window !== "undefined" && window.isSecureContext;
      if (!secureContext) {
        setCameraState("error");
        setCameraError(INSECURE_CONTEXT_MESSAGE);
        return;
      }
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== "function"
      ) {
        setCameraState("error");
        setCameraError(UNSUPPORTED_CAMERA_MESSAGE);
        return;
      }

      try {
        if (navigator.permissions?.query) {
          try {
            const permission = await navigator.permissions.query({
              name: "camera" as PermissionName,
            });
            if (requestId !== generationRef.current) return;
            if (permission.state === "denied") {
              setCameraState("error");
              setCameraError(PERMISSION_DENIED_MESSAGE);
              return;
            }
          } catch {
            // Permission queries are optional; getUserMedia remains authoritative.
          }
        }

        const nextStream = await requestCameraStream(
          navigator.mediaDevices,
          !deviceId && isMobileDevice(),
          deviceId
        );
        if (requestId !== generationRef.current) {
          stopCameraStream(nextStream);
          return;
        }
        if (
          !nextStream
            .getVideoTracks()
            .some(track => track.readyState === "live")
        ) {
          stopCameraStream(nextStream);
          throw new DOMException(
            "No live video track was returned.",
            "NotFoundError"
          );
        }
        streamRef.current = nextStream;
        setStream(nextStream);

        const activeDeviceId =
          nextStream.getVideoTracks()[0]?.getSettings().deviceId ||
          deviceId ||
          "";
        setSelectedCameraId(activeDeviceId);
        if (typeof navigator.mediaDevices.enumerateDevices === "function") {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            if (
              requestId !== generationRef.current ||
              streamRef.current !== nextStream
            ) {
              return;
            }
            const cameras = devices
              .filter(device => device.kind === "videoinput")
              .map((device, index) => ({
                deviceId: device.deviceId,
                label: device.label || `Camera ${index + 1}`,
              }));
            setCameraDevices(cameras);
            if (
              activeDeviceId &&
              cameras.some(camera => camera.deviceId === activeDeviceId)
            ) {
              setSelectedCameraId(activeDeviceId);
            }
          } catch {
            // A live stream remains usable when device enumeration is unavailable.
          }
        }
      } catch (error) {
        if (requestId !== generationRef.current) return;
        setCameraState("error");
        let cameraCount: number | null = null;
        if (typeof navigator.mediaDevices.enumerateDevices === "function") {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const cameras = devices
              .filter(device => device.kind === "videoinput")
              .map((device, index) => ({
                deviceId: device.deviceId,
                label: device.label || `Camera ${index + 1}`,
              }));
            cameraCount = cameras.length;
            setCameraDevices(cameras);
          } catch {
            cameraCount = null;
          }
        }
        if (requestId !== generationRef.current) return;
        setCameraError(
          getCameraErrorMessage(error, secureContext, cameraCount)
        );
      }
    },
    [clearStream]
  );

  useEffect(() => {
    void startCamera();
    return () => {
      clearStream(false);
    };
  }, [clearStream, startCamera]);

  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video) return;
    const videoTracks = stream.getVideoTracks();
    let frameReadyTimeout = 0;
    const onVideoReady = () => {
      if (
        streamRef.current !== stream ||
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        !video.videoWidth ||
        !video.videoHeight
      ) {
        return;
      }
      window.clearTimeout(frameReadyTimeout);
      setCameraState("ready");
    };
    const onTrackEnded = () => {
      if (streamRef.current !== stream) return;
      clearStream();
      setCameraState("error");
      setCameraError("The camera disconnected. Retry the camera scan.");
    };
    videoTracks.forEach(track => track.addEventListener("ended", onTrackEnded));
    frameReadyTimeout = window.setTimeout(() => {
      if (
        streamRef.current !== stream ||
        (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0 &&
          video.videoHeight > 0)
      ) {
        return;
      }
      clearStream();
      setCameraState("error");
      setCameraError(
        "The camera preview could not start. Retry the camera scan."
      );
    }, 5000);
    video.addEventListener("loadeddata", onVideoReady);
    video.srcObject = stream;
    void video
      .play()
      .then(() => {
        if (streamRef.current !== stream) return;
        if (!videoTracks.some(track => track.readyState === "live")) {
          clearStream();
          setCameraState("error");
          setCameraError(
            "No active camera stream is available. Retry the camera scan."
          );
          return;
        }
        onVideoReady();
      })
      .catch(() => {
        if (streamRef.current !== stream) return;
        clearStream();
        setCameraState("error");
        setCameraError(
          "The camera preview could not start. Retry the camera scan."
        );
      });
    return () => {
      videoTracks.forEach(track =>
        track.removeEventListener("ended", onTrackEnded)
      );
      video.removeEventListener("loadeddata", onVideoReady);
      window.clearTimeout(frameReadyTimeout);
      video.srcObject = null;
    };
  }, [clearStream, stream]);

  useEffect(() => {
    if (!capturedPreview) return;
    return () => URL.revokeObjectURL(capturedPreview);
  }, [capturedPreview]);

  const captureFrame = useCallback(async () => {
    const video = videoRef.current;
    const preview = previewRef.current;
    const scanner = scannerRef.current;
    const candidate = candidateRef.current;
    const latestQuality = qualityRef.current;
    if (
      captureLockRef.current ||
      !video ||
      !preview ||
      !scanner ||
      !candidate ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      !video.videoWidth ||
      !video.videoHeight ||
      !canCaptureFrame(latestQuality, cameraState === "ready", false)
    ) {
      return;
    }

    captureLockRef.current = true;
    setIsCapturing(true);
    try {
      const previewRect = preview.getBoundingClientRect();
      const crop = mapDisplayRectToSource(video, previewRect, previewRect);
      if (crop.width < 24 || crop.height < 24) {
        throw new Error("The visible camera area is too small to scan.");
      }

      const captureResult = await scanner.scan(video, {
        detector: "classical",
        maxProcessingDimension: MAX_PROCESSING_DIMENSION,
        minDetectionConfidence: MIN_DETECTION_CONFIDENCE,
        mode: "extract",
        output: "canvas",
      });
      if (!captureResult.success || !captureResult.corners) {
        const retryQuality = createScanQuality(
          null,
          Number.POSITIVE_INFINITY,
          0
        );
        candidateRef.current = null;
        lastLuminanceRef.current = null;
        stableSinceRef.current = 0;
        qualityRef.current = retryQuality;
        setQuality(retryQuality);
        captureLockRef.current = false;
        return;
      }

      const freshCandidate = getDocumentCandidate(captureResult, crop);
      if (!freshCandidate?.sufficientlyVisible) {
        const retryQuality = createScanQuality(
          freshCandidate,
          Number.POSITIVE_INFINITY,
          0
        );
        candidateRef.current = freshCandidate;
        lastLuminanceRef.current = null;
        stableSinceRef.current = 0;
        qualityRef.current = retryQuality;
        setQuality(retryQuality);
        captureLockRef.current = false;
        return;
      }

      const outputCanvas = captureResult.output;
      if (!(outputCanvas instanceof HTMLCanvasElement)) {
        throw new Error("The perspective-corrected image is unavailable.");
      }
      const imageData = getCanvasImageData(outputCanvas);
      freshCandidate.analysis = analyzeIdFrame(
        imageData.data,
        imageData.width,
        imageData.height
      );

      const analysisCanvas = analysisCanvasRef.current;
      const analysisContext =
        analysisCanvas?.getContext("2d", { willReadFrequently: true }) ?? null;
      if (!analysisCanvas || !analysisContext) {
        throw new Error("Automatic image checks are unavailable.");
      }
      analysisCanvas.width = ANALYSIS_WIDTH;
      analysisCanvas.height = Math.max(
        24,
        Math.round(ANALYSIS_WIDTH / (crop.width / crop.height))
      );
      analysisContext.drawImage(
        video,
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        0,
        0,
        analysisCanvas.width,
        analysisCanvas.height
      );
      const motionLuminance = extractLuminance(
        analysisContext.getImageData(
          0,
          0,
          analysisCanvas.width,
          analysisCanvas.height
        ).data,
        analysisCanvas.width,
        analysisCanvas.height
      );
      const previousLuminance = lastLuminanceRef.current;
      const currentMotion = previousLuminance
        ? measureFrameMotion(motionLuminance, previousLuminance)
        : Number.POSITIVE_INFINITY;
      lastLuminanceRef.current = motionLuminance;

      const freshQuality = createScanQuality(
        freshCandidate,
        currentMotion,
        latestQuality?.stableProgress ?? 0
      );
      if (!canCaptureFrame(freshQuality, true, false)) {
        const retryQuality = { ...freshQuality, stableProgress: 0 };
        qualityRef.current = retryQuality;
        setQuality(retryQuality);
        stableSinceRef.current = 0;
        captureLockRef.current = false;
        return;
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        outputCanvas.toBlob(
          (result: Blob | null) =>
            result
              ? resolve(result)
              : reject(new Error("Could not create the captured ID image.")),
          "image/jpeg",
          0.92
        );
      });
      const file = new File([blob], `id-${Date.now()}.jpg`, {
        type: "image/jpeg",
      });
      const objectUrl = URL.createObjectURL(file);
      setCapturedFile(file);
      setCapturedPreview(objectUrl);
      clearStream();
    } catch (error) {
      captureLockRef.current = false;
      autoCapturePausedRef.current = true;
      clearStream();
      setCameraState("error");
      setCameraError(
        error instanceof Error
          ? `Automatic capture failed: ${error.message} Retry the scan.`
          : "Automatic capture failed. Retry the scan."
      );
    } finally {
      setIsCapturing(false);
    }
  }, [cameraState, clearStream]);

  useEffect(() => {
    if (cameraState !== "ready" || !stream || capturedFile) return;
    let active = true;
    setDetectorLoading(true);

    const startAnalysis = async () => {
      try {
        const { Scanner } = await import("scanic");
        const scanner = new Scanner({
          detector: "classical",
          maxProcessingDimension: MAX_PROCESSING_DIMENSION,
        });
        await scanner.initialize();
        if (!active) return;
        scannerRef.current = scanner;
        const canvas = analysisCanvasRef.current;
        const context =
          canvas?.getContext("2d", { willReadFrequently: true }) ?? null;
        if (!canvas || !context) {
          throw new Error("Automatic image checks are unavailable.");
        }
        setDetectorLoading(false);

        const scheduleNextFrame = () => {
          if (!active || autoCapturePausedRef.current) return;
          frameTimerRef.current = window.setTimeout(
            () => void analyzeNextFrame(),
            SCAN_INTERVAL_MS
          );
        };

        const analyzeNextFrame = async () => {
          if (!active || autoCapturePausedRef.current) return;
          if (document.visibilityState === "hidden") {
            scheduleNextFrame();
            return;
          }
          const video = videoRef.current;
          const preview = previewRef.current;
          if (
            !video ||
            !preview ||
            !hasUsableVideoFrame(video, HTMLMediaElement.HAVE_CURRENT_DATA)
          ) {
            scheduleNextFrame();
            return;
          }

          try {
            const previewRect = preview.getBoundingClientRect();
            const crop = mapDisplayRectToSource(
              video,
              previewRect,
              previewRect
            );
            if (crop.width < 24 || crop.height < 24) {
              const nextQuality = createScanQuality(
                null,
                Number.POSITIVE_INFINITY,
                0
              );
              candidateRef.current = null;
              lastLuminanceRef.current = null;
              stableSinceRef.current = 0;
              qualityRef.current = nextQuality;
              setQuality(nextQuality);
              scheduleNextFrame();
              return;
            }

            const detection = await scanner.scan(video, {
              detector: "classical",
              maxProcessingDimension: MAX_PROCESSING_DIMENSION,
              minDetectionConfidence: MIN_DETECTION_CONFIDENCE,
              mode: "detect",
            });
            if (!active) return;

            const candidate = getDocumentCandidate(detection, crop);
            if (candidate?.sufficientlyVisible) {
              const extraction = await scanner.extract(
                video,
                candidate.sourceCorners,
                { output: "canvas" }
              );
              if (!active) return;
              if (
                !extraction.success ||
                !(extraction.output instanceof HTMLCanvasElement)
              ) {
                throw new Error(
                  extraction.message || "Document quality could not be checked."
                );
              }
              const imageData = getCanvasImageData(extraction.output);
              candidate.analysis = analyzeIdFrame(
                imageData.data,
                imageData.width,
                imageData.height
              );
            }

            let motion = Number.POSITIVE_INFINITY;
            if (
              candidate?.sufficientlyVisible &&
              candidate.analysis &&
              crop.width >= 24 &&
              crop.height >= 24
            ) {
              canvas.width = ANALYSIS_WIDTH;
              canvas.height = Math.max(
                24,
                Math.round(ANALYSIS_WIDTH / (crop.width / crop.height))
              );
              context.drawImage(
                video,
                crop.x,
                crop.y,
                crop.width,
                crop.height,
                0,
                0,
                canvas.width,
                canvas.height
              );
              const imageData = context.getImageData(
                0,
                0,
                canvas.width,
                canvas.height
              );
              const luminance = extractLuminance(
                imageData.data,
                canvas.width,
                canvas.height
              );
              const previous = lastLuminanceRef.current;
              motion = previous
                ? measureFrameMotion(luminance, previous)
                : Number.POSITIVE_INFINITY;
              lastLuminanceRef.current = luminance;
            } else {
              lastLuminanceRef.current = null;
            }

            const checksPass =
              candidate !== null &&
              candidate.sufficientlyVisible &&
              candidate.analysis !== null &&
              Object.values(candidate.analysis.checks).every(Boolean);
            const stable = motion <= STABLE_MOTION_THRESHOLD;
            const now = performance.now();
            if (checksPass && stable) {
              if (!stableSinceRef.current) stableSinceRef.current = now;
            } else {
              stableSinceRef.current = 0;
            }
            const stableDuration = stableSinceRef.current
              ? now - stableSinceRef.current
              : 0;
            const nextQuality = createScanQuality(
              candidate,
              motion,
              Math.min(1, stableDuration / AUTO_CAPTURE_STABLE_MS)
            );
            candidateRef.current = candidate;
            qualityRef.current = nextQuality;
            setQuality(nextQuality);

            if (
              checksPass &&
              stable &&
              stableDuration >= AUTO_CAPTURE_STABLE_MS &&
              !captureLockRef.current
            ) {
              void captureFrame();
            }
          } catch (error) {
            if (!active) return;
            autoCapturePausedRef.current = true;
            clearStream();
            setCameraState("error");
            setCameraError(
              error instanceof Error
                ? `Automatic document detection failed: ${error.message} Retry the scan.`
                : "Automatic document detection failed. Retry the scan."
            );
            return;
          }
          scheduleNextFrame();
        };

        void analyzeNextFrame();
      } catch (error) {
        if (!active) return;
        autoCapturePausedRef.current = true;
        setDetectorLoading(false);
        clearStream();
        setCameraState("error");
        setCameraError(
          error instanceof Error
            ? `Automatic document detection is unavailable: ${error.message} Retry the scan.`
            : "Automatic document detection is unavailable. Retry the scan."
        );
      }
    };

    void startAnalysis();
    return () => {
      active = false;
      if (frameTimerRef.current !== null) {
        window.clearTimeout(frameTimerRef.current);
        frameTimerRef.current = null;
      }
      if (scannerRef.current) scannerRef.current = null;
    };
  }, [cameraState, capturedFile, captureFrame, clearStream, stream]);

  const acceptCapture = async () => {
    if (!capturedFile || isAccepting) return;
    setIsAccepting(true);
    try {
      if (await onAccept(capturedFile)) onClose();
    } finally {
      setIsAccepting(false);
    }
  };

  const checksPass =
    quality !== null && Object.values(quality.checks).every(Boolean);
  const autoCaptureGuidance = getAutoCaptureGuidance(quality);
  const countdownSeconds = quality
    ? Math.max(
        0,
        (AUTO_CAPTURE_STABLE_MS * (1 - quality.stableProgress)) / 1000
      )
    : AUTO_CAPTURE_STABLE_MS / 1000;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#f5f7ef]/95 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={event => {
        if (event.target === event.currentTarget) {
          clearStream();
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="id-camera-title"
        className={`relative my-auto w-full overflow-hidden rounded-[22px] shadow-[0_18px_50px_rgba(27,48,31,0.2)] ${
          capturedFile
            ? "max-w-md border border-[#e1e4d8] bg-[#fffefa]"
            : "max-w-md border border-[#3b4738] bg-[#20271e] text-white"
        }`}
      >
        {capturedFile ? (
          <div className="relative overflow-hidden px-5 pb-5 pt-8 text-center sm:px-7 sm:pb-7">
            {!hideIcons && (
              <>
                <BrandMark className="pointer-events-none absolute -bottom-5 -right-4 h-28 w-28 rotate-[20deg] text-[#4d8b55]/10" />
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#21814a] to-[#48a160] text-white shadow-[0_6px_18px_rgba(33,129,74,0.25)]">
                  <CheckCircle className="h-9 w-9" strokeWidth={2.5} />
                </div>
              </>
            )}
            <h2
              id="id-camera-title"
              className="mt-3 text-2xl font-bold tracking-tight text-[#17231b]"
            >
              Photo Captured!
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Please review your {sideLabel}.
            </p>
            <div className="mt-5 flex aspect-[16/10] items-center justify-center overflow-hidden rounded-xl border border-[#e4e6de] bg-[#f3f4ee] p-2">
              <img
                src={capturedPreview}
                alt={`Captured ${sideLabel} preview`}
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            </div>
            <p className="sr-only" role="status">
              The image will not be uploaded until you accept it and submit your
              registration.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={isAccepting}
                onClick={() => {
                  setCapturedFile(null);
                  setCapturedPreview("");
                  void startCamera();
                }}
                className="min-h-11 rounded-xl border-[#c9cec2] bg-white text-[#202920]"
              >
                {!hideIcons && <RefreshCw className="h-4 w-4" />}
                Scan Again
              </Button>
              <Button
                type="button"
                disabled={isAccepting}
                onClick={() => void acceptCapture()}
                className="min-h-11 rounded-xl bg-[#205b35] text-white hover:bg-[#17472a]"
              >
                {!hideIcons &&
                  (isAccepting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle className="h-4 w-4" />
                  ))}
                Use Photo
              </Button>
            </div>
            <button
              type="button"
              disabled={isAccepting}
              onClick={() => {
                clearStream();
                onClose();
              }}
              className="relative mt-3 min-h-8 px-3 text-xs font-semibold text-slate-500 hover:text-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <header className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                {!hideIcons && (
                  <BrandMark className="h-8 w-8 shrink-0 text-[#76bd63]" />
                )}
                <h2
                  id="id-camera-title"
                  className="truncate text-sm font-bold tracking-tight text-white sm:text-base"
                >
                  Havestra ID Scanner
                </h2>
              </div>
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#287b3d] px-3 py-1.5 text-xs font-semibold text-white shadow-[0_0_16px_rgba(58,220,108,0.25)]">
                {!hideIcons && (
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#9cffb1] shadow-[0_0_9px_#8cffaa]" />
                )}
                Auto Scan
              </span>
            </header>

            <p className="mb-4 mt-4 text-center text-sm font-semibold text-white sm:text-base">
              {sideLabel.toLowerCase().includes("back")
                ? "Now scan the back side of your ID"
                : isPassport
                  ? "Show your passport information page to the camera"
                  : "Show your ID to the camera"}
            </p>
            <p className="mb-4 text-center text-xs leading-5 text-white/75">
              Place the document naturally anywhere in view. Keep all four
              corners visible, hold steady, and avoid blur or glare. Capture is
              automatic after the quality checks pass.
            </p>

            {cameraDevices.length > 1 && (
              <label className="mb-3 flex items-center gap-3 text-xs font-medium text-white/85">
                <span className="shrink-0">Camera</span>
                <select
                  aria-label="Select camera"
                  value={selectedCameraId}
                  onChange={event => {
                    const deviceId = event.currentTarget.value;
                    setSelectedCameraId(deviceId);
                    void startCamera(deviceId);
                  }}
                  className="min-h-9 min-w-0 flex-1 rounded-lg border border-white/20 bg-[#18221a] px-3 text-white outline-none focus:border-[#8bf18e]"
                >
                  {cameraDevices.map((camera, index) => (
                    <option
                      key={camera.deviceId || index}
                      value={camera.deviceId}
                    >
                      {camera.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div
              ref={previewRef}
              className="relative mx-auto aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#172019]"
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="absolute inset-0 h-full w-full object-cover"
              />
              {quality?.candidate && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  <polygon
                    points={quality.candidate.corners
                      .map(point => `${point.x * 1000},${point.y * 1000}`)
                      .join(" ")}
                    fill={
                      checksPass
                        ? "rgba(19,241,141,0.12)"
                        : "rgba(240,198,116,0.12)"
                    }
                    stroke={checksPass ? "#13f18d" : "#f0c674"}
                    strokeWidth="5"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              )}
              {cameraState === "starting" && (
                <div
                  role="status"
                  className="absolute inset-0 flex items-center justify-center bg-[#10251a]/55 text-sm font-medium text-white"
                >
                  {!hideIcons && (
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  )}
                  Starting camera…
                </div>
              )}
              {cameraState === "error" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#172019]/90 px-5 text-center">
                  {!hideIcons && (
                    <AlertTriangle className="h-7 w-7 text-[#f4d28a]" />
                  )}
                  <p className="text-sm font-semibold text-white">
                    Scanner unavailable
                  </p>
                  <p className="text-xs leading-5 text-white/75">
                    {cameraError || "Allow camera access and retry the scan."}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-4 flex min-h-7 items-center justify-center gap-2 text-center text-xs text-white/90 sm:text-sm">
              {checksPass ? (
                !hideIcons && (
                  <CheckCircle className="h-5 w-5 shrink-0 text-[#78e59b]" />
                )
              ) : (
                !hideIcons && (
                  <span className="h-4 w-4 shrink-0 rounded-full border-2 border-white/40" />
                )
              )}
              <p aria-live="polite">
                {isCapturing
                  ? "Capturing your ID…"
                  : detectorLoading
                    ? "Loading automatic document detection…"
                    : autoCaptureGuidance ||
                      (quality && quality.stableProgress < 1
                        ? `Document outline found • Capturing in ${countdownSeconds.toFixed(1)}…`
                        : "Document outline found • Capturing now…")}
              </p>
            </div>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/20"
              role="progressbar"
              aria-label="Automatic capture stability"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((quality?.stableProgress || 0) * 100)}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#18d678] to-[#8bf18e] transition-[width] duration-200"
                style={{
                  width: `${(quality?.stableProgress || 0) * 100}%`,
                }}
              />
            </div>
            <ul className="sr-only" aria-label="Live image quality checks">
              {qualityCheckItems.map(item => (
                <li key={item.key}>
                  {item.label}:{" "}
                  {quality?.checks[item.key] ? "passed" : "not passed"}
                </li>
              ))}
              <li>
                Stable for 0.7 seconds:{" "}
                {quality?.stableProgress === 1 ? "yes" : "no"}
              </li>
            </ul>

            {cameraError && cameraState !== "error" && (
              <p
                role="alert"
                className="mt-2 text-center text-xs text-[#ffd4b8]"
              >
                {cameraError}
              </p>
            )}

            {(cameraState === "error" || cameraError) && (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    void startCamera(selectedCameraId || undefined)
                  }
                  className="min-h-10 w-full rounded-xl border-white/25 bg-white/5 text-white hover:bg-white/10"
                >
                  {!hideIcons && <RefreshCw className="h-4 w-4" />}
                  {cameraState === "error"
                    ? "Retry Camera"
                    : "Retry Automatic Scan"}
                </Button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                clearStream();
                onClose();
              }}
              className="mt-2 min-h-8 w-full text-xs font-medium text-white/60 hover:text-white"
            >
              Cancel scan
            </button>
            <canvas ref={analysisCanvasRef} className="hidden" />
          </div>
        )}
      </section>
    </div>
  );
}
