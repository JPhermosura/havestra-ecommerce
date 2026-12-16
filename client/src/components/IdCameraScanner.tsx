import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  CheckCircle,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";

type CameraState = "starting" | "ready" | "error";
type CameraDevice = Pick<MediaDeviceInfo, "deviceId" | "label">;

export type CaptureReviewState = {
  file: File | null;
  previewUrl: string;
};

type CaptureReviewAction =
  | { type: "captured"; file: File; previewUrl: string }
  | { type: "retake" };

const EMPTY_CAPTURE_REVIEW: CaptureReviewState = {
  file: null,
  previewUrl: "",
};

export function captureReviewReducer(
  state: CaptureReviewState,
  action: CaptureReviewAction
): CaptureReviewState {
  switch (action.type) {
    case "captured":
      return { file: action.file, previewUrl: action.previewUrl };
    case "retake":
      return EMPTY_CAPTURE_REVIEW;
  }
}

export function confirmCapturedPhoto(
  file: File,
  onAccept: (file: File) => Promise<boolean>
) {
  return onAccept(file);
}

export function retakeCapturedPhoto(
  resetReview: () => void,
  clearSubmissionError: () => void,
  reopenCamera: () => Promise<void>
) {
  resetReview();
  clearSubmissionError();
  return reopenCamera();
}

export function createSerialCameraRequestQueue() {
  let tail = Promise.resolve();
  return function queueCameraRequest<T>(request: () => Promise<T>) {
    const result = tail.then(request);
    tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  };
}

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
        : "The rear camera is unavailable. Check your camera permissions and retry.";
    case "TypeError":
      return UNSUPPORTED_CAMERA_MESSAGE;
    default:
      return "Camera could not be started. Retry or check camera permissions.";
  }
}

export async function requestCameraStream(
  mediaDevices: Pick<MediaDevices, "getUserMedia">,
  preferEnvironment: boolean
) {
  const video = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    ...(preferEnvironment ? { facingMode: { exact: "environment" } } : {}),
  };
  return mediaDevices.getUserMedia({ audio: false, video });
}

export function stopCameraStream(
  stream: { getTracks: () => Array<Pick<MediaStreamTrack, "stop">> } | null
) {
  stream?.getTracks().forEach(track => track.stop());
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

export async function captureVideoFrame(
  video: Pick<HTMLVideoElement, "videoWidth" | "videoHeight">,
  canvas: HTMLCanvasElement
) {
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error("Wait for the camera preview before capturing your ID.");
  }

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not capture a photo from the camera.");
  }

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  context.drawImage(
    video as HTMLVideoElement,
    0,
    0,
    canvas.width,
    canvas.height
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      result =>
        result
          ? resolve(result)
          : reject(new Error("Could not create the captured ID photo.")),
      "image/jpeg",
      0.92
    );
  });

  return new File([blob], `id-${Date.now()}.jpg`, { type: "image/jpeg" });
}

function isMobileDevice() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const generationRef = useRef(0);
  const cameraRequestQueue = useMemo(createSerialCameraRequestQueue, []);
  const captureLockRef = useRef(false);
  const [cameraState, setCameraState] = useState<CameraState>("starting");
  const [cameraError, setCameraError] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraDevices, setCameraDevices] = useState<CameraDevice[]>([]);
  const [captureReview, dispatchCaptureReview] = useReducer(
    captureReviewReducer,
    EMPTY_CAPTURE_REVIEW
  );
  const [isCapturing, setIsCapturing] = useState(false);
  const [isAccepting, setIsAccepting] = useState(false);
  const [submissionError, setSubmissionError] = useState("");

  const clearStream = useCallback((updateState = true) => {
    generationRef.current += 1;
    const activeStream = streamRef.current;
    streamRef.current = null;
    stopCameraStream(activeStream);
    if (videoRef.current) videoRef.current.srcObject = null;
    if (updateState) setStream(null);
  }, []);

  const startCamera = useCallback(async () => {
    clearStream();
    const requestId = ++generationRef.current;
    const secureContext =
      typeof window !== "undefined" && window.isSecureContext;
    setCameraState("starting");
    setCameraError("");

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
          // getUserMedia remains authoritative when permission queries are unavailable.
        }
      }

      const nextStream = await cameraRequestQueue(async () => {
        if (requestId !== generationRef.current) return null;
        const openedStream = await requestCameraStream(
          navigator.mediaDevices,
          isMobileDevice()
        );
        if (requestId !== generationRef.current) {
          stopCameraStream(openedStream);
          return null;
        }
        if (
          !openedStream
            .getVideoTracks()
            .some(track => track.readyState === "live")
        ) {
          stopCameraStream(openedStream);
          throw new DOMException(
            "No live video track was returned.",
            "NotFoundError"
          );
        }

        streamRef.current = openedStream;
        setStream(openedStream);
        return openedStream;
      });
      if (!nextStream) return;

      if (typeof navigator.mediaDevices.enumerateDevices === "function") {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (
            requestId !== generationRef.current ||
            streamRef.current !== nextStream
          ) {
            return;
          }
          setCameraDevices(
            devices
              .filter(device => device.kind === "videoinput")
              .map((device, index) => ({
                deviceId: device.deviceId,
                label: device.label || `Camera ${index + 1}`,
              }))
          );
        } catch {
          setCameraDevices([]);
        }
      }
    } catch (error) {
      if (requestId !== generationRef.current) return;
      setCameraState("error");
      setCameraError(getCameraErrorMessage(error, secureContext, null));
    }
  }, [clearStream]);

  useEffect(() => {
    void startCamera();
    return () => clearStream(false);
  }, [clearStream, startCamera]);

  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video) return;

    const videoTracks = stream.getVideoTracks();
    let frameReadyTimeout = 0;
    const onVideoReady = () => {
      if (
        streamRef.current !== stream ||
        !hasUsableVideoFrame(video, HTMLMediaElement.HAVE_CURRENT_DATA)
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
      setCameraError("The camera disconnected. Retry the camera preview.");
    };

    videoTracks.forEach(track => track.addEventListener("ended", onTrackEnded));
    frameReadyTimeout = window.setTimeout(() => {
      if (
        streamRef.current === stream &&
        !hasUsableVideoFrame(video, HTMLMediaElement.HAVE_CURRENT_DATA)
      ) {
        clearStream();
        setCameraState("error");
        setCameraError("The camera preview could not start. Retry the camera.");
      }
    }, 8000);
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
            "No active camera stream is available. Retry the camera."
          );
          return;
        }
        onVideoReady();
      })
      .catch(() => {
        if (streamRef.current !== stream) return;
        clearStream();
        setCameraState("error");
        setCameraError("The camera preview could not start. Retry the camera.");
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
    if (!captureReview.previewUrl) return;
    return () => URL.revokeObjectURL(captureReview.previewUrl);
  }, [captureReview.previewUrl]);

  const captureId = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (
      captureLockRef.current ||
      cameraState !== "ready" ||
      !video ||
      !canvas ||
      !hasUsableVideoFrame(video, HTMLMediaElement.HAVE_CURRENT_DATA)
    ) {
      return;
    }

    captureLockRef.current = true;
    setIsCapturing(true);
    setCameraError("");
    try {
      const file = await captureVideoFrame(video, canvas);
      dispatchCaptureReview({
        type: "captured",
        file,
        previewUrl: URL.createObjectURL(file),
      });
      clearStream();
    } catch (error) {
      setCameraError(
        error instanceof Error
          ? error.message
          : "Could not capture the ID photo. Retry the camera."
      );
    } finally {
      captureLockRef.current = false;
      setIsCapturing(false);
    }
  }, [cameraState, clearStream]);

  const retake = () => {
    void retakeCapturedPhoto(
      () => dispatchCaptureReview({ type: "retake" }),
      () => setSubmissionError(""),
      startCamera
    );
  };

  const acceptCapture = async () => {
    const file = captureReview.file;
    if (!file || isAccepting) return;

    setIsAccepting(true);
    setSubmissionError("");
    try {
      if (await confirmCapturedPhoto(file, onAccept)) {
        onClose();
      } else {
        setSubmissionError(
          "Could not use this photo. Review it and try again."
        );
      }
    } catch {
      setSubmissionError("Could not use this photo. Review it and try again.");
    } finally {
      setIsAccepting(false);
    }
  };

  const closeScanner = () => {
    clearStream();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#f5f7ef]/95 p-3 backdrop-blur-sm sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="id-camera-title"
        className="relative my-auto w-full max-w-md overflow-hidden rounded-[22px] border border-[#3b4738] bg-[#20271e] text-white shadow-[0_18px_50px_rgba(27,48,31,0.2)]"
      >
        {captureReview.file ? (
          <div className="px-5 pb-5 pt-6 sm:px-7 sm:pb-7">
            <header className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="id-camera-title"
                  className="text-xl font-bold tracking-tight text-white"
                >
                  Review captured photo
                </h2>
                <p className="mt-1 text-sm text-white/75">
                  Check the {sideLabel} before using this photo.
                </p>
              </div>
              <button
                type="button"
                onClick={closeScanner}
                aria-label="Close camera"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="mt-4 flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-black">
              <img
                src={captureReview.previewUrl}
                alt={`Captured ${sideLabel} preview`}
                className="h-full w-full object-contain"
              />
            </div>
            <p className="mt-3 text-center text-xs leading-5 text-white/70">
              This photo is not submitted until you choose it and complete your
              registration.
            </p>
            {submissionError && (
              <p
                role="alert"
                className="mt-3 text-center text-sm text-[#ffd4b8]"
              >
                {submissionError}
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={isAccepting}
                onClick={retake}
                className="min-h-11 rounded-xl border-white/25 bg-white/5 text-white hover:bg-white/10"
              >
                {!hideIcons && <RefreshCw className="h-4 w-4" />}
                Retake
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
                {isAccepting ? "Preparing..." : "Use This Photo"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <header className="flex items-center justify-between gap-3">
              <div>
                <h2
                  id="id-camera-title"
                  className="text-base font-bold tracking-tight text-white sm:text-lg"
                >
                  Capture your {isPassport ? "passport" : "ID"}
                </h2>
                <p className="mt-1 text-xs text-white/70">{sideLabel}</p>
              </div>
              <button
                type="button"
                onClick={closeScanner}
                aria-label="Close camera"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <p className="mb-3 mt-4 text-center text-sm leading-5 text-white/80">
              Position the full ID in view, then tap Capture ID when you are
              ready.
            </p>
            <div className="relative mx-auto aspect-[3/4] w-full overflow-hidden rounded-xl bg-black sm:aspect-[4/3]">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                aria-label="Live camera preview"
                className="absolute inset-0 h-full w-full object-contain"
              />
              {cameraState === "starting" && (
                <div
                  role="status"
                  className="absolute inset-0 flex items-center justify-center bg-[#10251a]/70 text-sm font-medium text-white"
                >
                  {!hideIcons && (
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  )}
                  Starting camera…
                </div>
              )}
              {cameraState === "error" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#172019]/95 px-5 text-center">
                  {!hideIcons && (
                    <AlertTriangle className="h-7 w-7 text-[#f4d28a]" />
                  )}
                  <p className="text-sm font-semibold text-white">
                    Camera unavailable
                  </p>
                  <p role="alert" className="text-xs leading-5 text-white/75">
                    {cameraError || "Allow camera access and retry."}
                  </p>
                </div>
              )}
            </div>

            {cameraDevices.length > 1 && (
              <p className="mt-2 text-center text-xs text-white/60">
                Rear camera is selected on supported phones.
              </p>
            )}
            {cameraError && cameraState !== "error" && (
              <p
                role="alert"
                className="mt-2 text-center text-xs text-[#ffd4b8]"
              >
                {cameraError}
              </p>
            )}

            <div className="mt-4 grid gap-2">
              {cameraState === "error" ? (
                <Button
                  type="button"
                  onClick={() => void startCamera()}
                  className="min-h-11 w-full rounded-xl bg-[#205b35] text-white hover:bg-[#17472a]"
                >
                  {!hideIcons && <RefreshCw className="h-4 w-4" />}
                  Retry Camera
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={cameraState !== "ready" || isCapturing}
                  onClick={() => void captureId()}
                  className="min-h-12 w-full rounded-xl bg-[#205b35] text-base text-white hover:bg-[#17472a]"
                >
                  {isCapturing ? (
                    <>
                      {!hideIcons && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      Capturing...
                    </>
                  ) : (
                    "Capture ID"
                  )}
                </Button>
              )}
            </div>
            <button
              type="button"
              onClick={closeScanner}
              className="mt-2 min-h-9 w-full text-xs font-medium text-white/60 hover:text-white"
            >
              Cancel
            </button>
            <canvas ref={canvasRef} className="hidden" />
          </div>
        )}
      </section>
    </div>
  );
}
