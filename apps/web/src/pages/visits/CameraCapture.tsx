import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent, type TouchList as ReactTouchList } from 'react';
import { useTranslation } from 'react-i18next';

interface CameraCaptureProps {
  onCapture: (file: File) => void;
  onClose: () => void;
}

/** Camera warm-up + auto-exposure calibration time before the shutter arms. */
const SETTLE_DELAY_MS = 700;
/** How many times to silently retry a capture that comes back blank. Mobile
 *  rear cameras can take noticeably longer than a laptop webcam to finish
 *  auto-exposure/focus, so this budget (up to ~4.5s) is generous on purpose. */
const MAX_RETRIES = 15;
const RETRY_DELAY_MS = 300;

/** Zoom range used when the camera has no hardware zoom: the preview is scaled
 *  and the captured frame cropped to match. */
const DIGITAL_ZOOM: ZoomRange = { min: 1, max: 4, step: 0.1 };
/** Cap on hardware zoom so the slider stays usable on 30x+ periscope phones. */
const MAX_HARDWARE_ZOOM = 10;

/** The rear camera that worked last time, so later opens skip lens probing. */
const PREFERRED_CAMERA_KEY = 'camera.preferredRearDeviceId';
/** Device labels (only readable once permission is granted) of rear cameras. */
const REAR_LABEL = /back|rear|environment|arri[eè]re|خلفي/i;
/** Rear modules that aren't the main 1x lens: ultra-wide, telephoto, and iOS
 *  virtual multi-lens devices that start on the ultra-wide. */
const NOT_MAIN_LENS_LABEL = /ultra|tele|triple|dual wide|double grand/i;

interface ZoomRange { min: number; max: number; step: number }
type CameraCapabilities = MediaTrackCapabilities & {
  zoom?: { min: number; max: number; step?: number };
  torch?: boolean;
};

const clamp = (v: number, { min, max }: ZoomRange) => Math.min(max, Math.max(min, v));
const capabilitiesOf = (track: MediaStreamTrack | undefined): CameraCapabilities =>
  (track?.getCapabilities?.() ?? {}) as CameraCapabilities;
const stopStream = (stream: MediaStream) => stream.getTracks().forEach((tr) => tr.stop());
const openCamera = (video: MediaTrackConstraints) =>
  navigator.mediaDevices.getUserMedia({ video, audio: false });

/** Android Chrome labels cameras "camera2 N, facing back"; the main rear lens
 *  is the lowest-numbered one. */
function camera2Index(label: string): number {
  const m = /camera2 (\d+)/.exec(label);
  return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
}

/**
 * Open the phone's main (1x) rear camera.
 *
 * Phones with several rear lenses expose each one as a separate camera, and
 * `facingMode: 'environment'` lets the browser pick any of them. On many
 * Android phones that pick is the ultra-wide, which shows up as a stuck "0.5x"
 * view. So when the browser's pick looks like a secondary lens, try the other
 * rear cameras. The main lens is the one with the flash (torch); ultra-wide
 * and telephoto modules don't report one.
 */
async function openMainRearCamera(): Promise<MediaStream> {
  const saved = localStorage.getItem(PREFERRED_CAMERA_KEY);
  if (saved) {
    try {
      return await openCamera({ deviceId: { exact: saved } });
    } catch {
      localStorage.removeItem(PREFERRED_CAMERA_KEY);
    }
  }

  const initial = await openCamera({ facingMode: { ideal: 'environment' } });
  const track = initial.getVideoTracks()[0];
  if (!track || !navigator.mediaDevices.enumerateDevices) return initial;

  const rear = (await navigator.mediaDevices.enumerateDevices())
    .filter((d) => d.kind === 'videoinput' && REAR_LABEL.test(d.label));
  if (rear.length < 2) return initial; // desktop webcam or single rear lens

  const lowestIndex = Math.min(...rear.map((d) => camera2Index(d.label)));
  const looksSecondary =
    NOT_MAIN_LENS_LABEL.test(track.label) ||
    capabilitiesOf(track).torch === false ||
    camera2Index(track.label) > lowestIndex;
  if (!looksSecondary) return initial;

  const currentId = track.getSettings().deviceId;
  const candidates = rear
    .filter((d) => d.deviceId !== currentId && !NOT_MAIN_LENS_LABEL.test(d.label))
    .sort((a, b) => camera2Index(a.label) - camera2Index(b.label))
    .slice(0, 3);

  // Many phones can only have one camera open at a time.
  stopStream(initial);
  for (const device of candidates) {
    let stream: MediaStream;
    try {
      stream = await openCamera({ deviceId: { exact: device.deviceId } });
    } catch {
      continue;
    }
    if (capabilitiesOf(stream.getVideoTracks()[0]).torch !== false) {
      localStorage.setItem(PREFERRED_CAMERA_KEY, device.deviceId);
      return stream;
    }
    stopStream(stream);
  }
  return openCamera({ facingMode: { ideal: 'environment' } });
}

/**
 * A real photo has some contrast; a camera still calibrating exposure hands
 * back a uniformly bright/blank frame. Sample a small grid of pixels rather
 * than the whole frame — cheap, and enough to catch that case without
 * false-positiving on a genuinely bright, low-contrast subject.
 */
function looksBlank(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const gridSize = 5;
  let min = 255;
  let max = 0;
  for (let i = 0; i < gridSize; i++) {
    for (let j = 0; j < gridSize; j++) {
      const x = Math.min(width - 1, Math.floor((width * (i + 0.5)) / gridSize));
      const y = Math.min(height - 1, Math.floor((height * (j + 0.5)) / gridSize));
      const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
      min = Math.min(min, r, g, b);
      max = Math.max(max, r, g, b);
    }
  }
  return min > 248 && max - min < 6;
}

/**
 * A live camera feed captured via getUserMedia, snapshotted to a File.
 * Used instead of `<input type="file">` for the required first photo: a plain
 * file input's `capture` attribute is only honored by mobile browsers (it opens
 * the OS camera app there), but is silently ignored on desktop, where it just
 * opens the normal file/gallery picker. Driving the camera directly through
 * getUserMedia works the same way on both laptop and phone.
 *
 * Zoom: pinch on the preview or use the slider. It drives the camera's own
 * zoom when the browser exposes it, and falls back to a digital crop otherwise.
 */
export default function CameraCapture({ onCapture, onClose }: CameraCaptureProps) {
  const { t } = useTranslation('visits');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const unsupported = !navigator.mediaDevices?.getUserMedia;
  const [accessError, setAccessError] = useState('');
  const error = unsupported ? t('supervisorFlow.report.camera.unsupported') : accessError;
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [zoomRange, setZoomRange] = useState<ZoomRange | null>(null);
  const [hardwareZoom, setHardwareZoom] = useState(false);
  const zoomRef = useRef(1);
  const pendingZoomRef = useRef<number | null>(null);
  const zoomInFlightRef = useRef(false);
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (unsupported) return;

    openMainRearCamera()
      .then((stream) => {
        if (cancelled) { stopStream(stream); return; }
        streamRef.current = stream;

        const track = stream.getVideoTracks()[0];
        const caps = capabilitiesOf(track).zoom;
        if (track && caps && caps.max > caps.min) {
          const range = { min: caps.min, max: Math.min(caps.max, MAX_HARDWARE_ZOOM), step: caps.step || 0.1 };
          const start = clamp(1, range);
          setHardwareZoom(true);
          setZoomRange(range);
          zoomRef.current = start;
          setZoom(start);
          track.applyConstraints({ advanced: [{ zoom: start } as MediaTrackConstraintSet] }).catch(() => {});
        } else {
          setZoomRange(DIGITAL_ZOOM);
        }

        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => { if (!cancelled) setAccessError(t('supervisorFlow.report.camera.accessDenied')); });

    return () => {
      cancelled = true;
      if (streamRef.current) stopStream(streamRef.current);
    };
  }, [t, unsupported]);

  /** Send the latest requested zoom to the camera, one request at a time, so a
   *  fast pinch doesn't queue up dozens of applyConstraints calls. */
  const flushHardwareZoom = () => {
    const track = streamRef.current?.getVideoTracks()[0];
    const next = pendingZoomRef.current;
    if (!track || next === null || zoomInFlightRef.current) return;
    pendingZoomRef.current = null;
    zoomInFlightRef.current = true;
    track
      .applyConstraints({ advanced: [{ zoom: next } as MediaTrackConstraintSet] })
      .catch(() => {})
      .finally(() => { zoomInFlightRef.current = false; flushHardwareZoom(); });
  };

  const changeZoom = (value: number) => {
    if (!zoomRange) return;
    const next = clamp(value, zoomRange);
    zoomRef.current = next;
    setZoom(next);
    if (hardwareZoom) {
      pendingZoomRef.current = next;
      flushHardwareZoom();
    }
  };

  const touchDistance = (touches: ReactTouchList) =>
    Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

  const handleTouchStart = (e: ReactTouchEvent) => {
    if (e.touches.length === 2) pinchRef.current = { distance: touchDistance(e.touches), zoom: zoomRef.current };
  };
  const handleTouchMove = (e: ReactTouchEvent) => {
    const pinch = pinchRef.current;
    if (!pinch || e.touches.length !== 2 || !pinch.distance) return;
    changeZoom(pinch.zoom * (touchDistance(e.touches) / pinch.distance));
  };
  const handleTouchEnd = (e: ReactTouchEvent) => {
    if (e.touches.length < 2) pinchRef.current = null;
  };

  const handleLoadedData = () => {
    // Don't arm the shutter the instant a frame decodes — real camera hardware
    // is still finishing auto-exposure/white-balance calibration at that point,
    // so an immediate capture frequently comes back blank/overexposed (a solid
    // white photo). Give it a beat to settle.
    setTimeout(() => setReady(true), SETTLE_DELAY_MS);
  };

  const attemptCapture = (attemptsLeft: number) => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || video.readyState < video.HAVE_CURRENT_DATA) { setCapturing(false); return; }

    // With digital zoom, keep only the centre of the frame, matching the preview.
    const crop = hardwareZoom ? 1 : zoomRef.current;
    const width = Math.round(video.videoWidth / crop);
    const height = Math.round(video.videoHeight / crop);
    const sx = Math.round((video.videoWidth - width) / 2);
    const sy = Math.round((video.videoHeight - height) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) { setCapturing(false); return; }
    ctx.drawImage(video, sx, sy, width, height, 0, 0, width, height);

    if (attemptsLeft > 0 && looksBlank(ctx, canvas.width, canvas.height)) {
      setTimeout(() => attemptCapture(attemptsLeft - 1), RETRY_DELAY_MS);
      return;
    }

    canvas.toBlob((blob) => {
      setCapturing(false);
      if (!blob) return;
      onCapture(new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
    }, 'image/jpeg', 0.9);
  };

  const capture = () => {
    setCapturing(true);
    attemptCapture(MAX_RETRIES);
  };

  return (
    <div className="sf-camera-overlay">
      <div
        className="sf-camera-frame"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        {error ? (
          <div className="sf-camera-error">{error}</div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="sf-camera-video"
            style={hardwareZoom || zoom === 1 ? undefined : { transform: `scale(${zoom})` }}
            onLoadedData={handleLoadedData}
          />
        )}
      </div>
      {!error && zoomRange && (
        <div className="sf-camera-zoom">
          <input
            type="range"
            min={zoomRange.min}
            max={zoomRange.max}
            step={zoomRange.step}
            value={zoom}
            onChange={(e) => changeZoom(Number(e.target.value))}
            aria-label={t('supervisorFlow.report.camera.zoom')}
          />
          <span className="sf-camera-zoom-value">{zoom.toFixed(1)}x</span>
        </div>
      )}
      <div className="sf-camera-actions">
        <button type="button" className="sf-camera-cancel" onClick={onClose}>
          {t('supervisorFlow.report.camera.cancel')}
        </button>
        {!error && (
          <button
            type="button"
            className="sf-camera-shutter"
            onClick={capture}
            disabled={!ready || capturing}
            aria-label={t('supervisorFlow.report.camera.capture')}
          />
        )}
      </div>
    </div>
  );
}
