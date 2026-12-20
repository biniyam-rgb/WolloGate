import { BrowserCodeReader, BrowserMultiFormatReader } from '@zxing/browser';
import { useEffect, useRef, useState } from 'react';

const HINT_TRY_HARDER = 3;

let cameraQueue = Promise.resolve();

function serializeCameraTask(task) {
  const next = cameraQueue.then(task, task);
  cameraQueue = next.then(
    () => {},
    () => {},
  );
  return next;
}

function stopScannerSession(controlsRef, streamRef) {
  try {
    controlsRef.current?.stop();
  } catch {
    // Ignore scanner stop errors.
  }
  controlsRef.current = null;
  stopMediaStream(streamRef.current);
  streamRef.current = null;
}

function stopMediaStream(stream) {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // Ignore already stopped tracks.
    }
  });
}

function friendlyCameraError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera access was denied. Click the camera icon in your browser address bar to allow camera access and try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was detected on this PC. Connect a webcam, use Scan Image, or type the student ID directly.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera is currently in use by another application (such as the Windows Camera app). Close that app and retry.';
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return 'Browser camera access is unavailable on this connection. Open the app via http://localhost:5173.';
  }
  return err?.message || 'Unable to start PC camera scanner.';
}

async function openCameraStream(deviceId) {
  const preferredConstraints = deviceId
    ? {
        video: {
          deviceId: { exact: deviceId },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      }
    : {
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      };

  try {
    return await navigator.mediaDevices.getUserMedia(preferredConstraints);
  } catch (err) {
    if (err?.name === 'OverconstrainedError' || err?.name === 'ConstraintNotSatisfiedError') {
      return navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId } : true,
        audio: false,
      });
    }
    throw err;
  }
}

function createReader() {
  const hints = new Map([[HINT_TRY_HARDER, true]]);
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 120,
    tryPlayVideoTimeout: 5000,
  });
}

export default function CameraBarcodeScanner({ onDetected, onClose }) {
  const videoRef = useRef(null);
  const fileInputRef = useRef(null);
  const handledRef = useRef(false);
  const controlsRef = useRef(null);
  const streamRef = useRef(null);
  const onDetectedRef = useRef(onDetected);

  const [cameras, setCameras] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [starting, setStarting] = useState(true);
  const [cameraError, setCameraError] = useState('');
  const [imageError, setImageError] = useState('');
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    let active = true;
    handledRef.current = false;

    serializeCameraTask(async () => {
      if (!active) return;

      if (!navigator.mediaDevices?.getUserMedia) {
        if (active) {
          setCameraError(friendlyCameraError(new Error('No mediaDevices')));
          setStarting(false);
        }
        return;
      }

      let acquiredStream = null;
      try {
        acquiredStream = await openCameraStream(selectedDeviceId);

        if (!active) {
          stopMediaStream(acquiredStream);
          return;
        }

        const videoElement = videoRef.current;
        if (!videoElement) {
          stopMediaStream(acquiredStream);
          return;
        }

        streamRef.current = acquiredStream;
        const reader = createReader();

        const controls = await reader.decodeFromStream(
          acquiredStream,
          videoElement,
          (result, frameError, scanControls) => {
            if (!active || handledRef.current || !result) {
              if (frameError) {
                // Per-frame NotFoundException is expected until a barcode enters view.
              }
              return;
            }

            const text = result.getText()?.trim();
            if (!text) return;

            handledRef.current = true;
            scanControls.stop();
            stopScannerSession(controlsRef, streamRef);
            onDetectedRef.current?.(text);
          },
        );

        if (!active) {
          controls.stop();
          stopMediaStream(acquiredStream);
          streamRef.current = null;
          return;
        }

        controlsRef.current = controls;
        setCameraError('');

        const videoDevices = await BrowserCodeReader.listVideoInputDevices().catch(() => []);
        if (active) {
          setCameras(videoDevices);
        }
      } catch (err) {
        stopMediaStream(acquiredStream);
        if (!active) return;
        setCameraError(friendlyCameraError(err));
      } finally {
        if (active) {
          setStarting(false);
        }
      }
    });

    return () => {
      active = false;
      stopScannerSession(controlsRef, streamRef);
    };
  }, [selectedDeviceId, retryTick]);

  function handleCameraChange(nextDeviceId) {
    stopScannerSession(controlsRef, streamRef);
    setStarting(true);
    setCameraError('');
    setSelectedDeviceId(nextDeviceId);
  }

  function handleRetry() {
    stopScannerSession(controlsRef, streamRef);
    setStarting(true);
    setCameraError('');
    setImageError('');
    setRetryTick((prev) => prev + 1);
  }

  async function handleImageUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setImageError('');
    const objectUrl = URL.createObjectURL(file);
    try {
      const reader = createReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      const text = result?.getText()?.trim();
      if (!text) {
        setImageError('No readable barcode was found in that image.');
        return;
      }

      handledRef.current = true;
      stopScannerSession(controlsRef, streamRef);
      onDetectedRef.current?.(text);
    } catch {
      setImageError('Could not detect a barcode in that image. Make sure the barcode lines are clear and well-lit.');
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  return (
    <div className="rounded-xl border border-[#2f5d8c] bg-slate-950 text-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-white">
            PC Camera Barcode Scanner
          </p>
          <p className="text-xs text-slate-300">
            Hold the student ID barcode or phone barcode steady inside the frame, or upload a barcode image.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cameras.length > 1 && (
            <select
              value={selectedDeviceId || cameras[0]?.deviceId || ''}
              onChange={(e) => handleCameraChange(e.target.value)}
              aria-label="Select camera device"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
            >
              {cameras.map((cam, index) => (
                <option key={cam.deviceId || index} value={cam.deviceId}>
                  {cam.label || `Camera ${index + 1}`}
                </option>
              ))}
            </select>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            Scan Image
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            Close Camera
          </button>
        </div>
      </div>

      {imageError && (
        <div className="rounded-lg border border-amber-400/40 bg-amber-950/60 px-3 py-2 text-xs text-amber-100">
          {imageError}
        </div>
      )}

      {cameraError ? (
        <div className="rounded-lg border border-rose-400/40 bg-rose-950/60 p-4 text-xs text-rose-100 space-y-2">
          <p>{cameraError}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="rounded-md bg-white/15 hover:bg-white/25 px-3 py-1.5 font-semibold text-white cursor-pointer"
          >
            Retry Camera
          </button>
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-lg bg-black aspect-video max-h-72 mx-auto flex items-center justify-center">
          <video
            ref={videoRef}
            muted
            playsInline
            className="h-full w-full object-contain"
          />
          <div className="pointer-events-none absolute inset-x-10 inset-y-8 rounded-lg border-2 border-[#f5b700]/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
          {starting && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-xs text-slate-200">
              Starting PC camera...
            </div>
          )}
        </div>
      )}
    </div>
  );
}
