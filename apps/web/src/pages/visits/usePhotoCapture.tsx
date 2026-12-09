import { useRef, useState } from 'react';
import CameraCapture from './CameraCapture';

/** Longest side, in pixels, a photo is scaled down to before upload. */
const MAX_DIMENSION = 2048;
const JPEG_QUALITY = 0.85;

/**
 * Phones and tablets: open the OS camera app through a file input with
 * `capture="environment"`. It starts on the main 1x lens, like the audit
 * forms do, whereas a getUserMedia stream often lands on the 0.5x ultra-wide.
 * Desktop browsers ignore `capture` (they'd just open a file picker), so there
 * we keep the in-app webcam view.
 */
const prefersNativeCamera = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

/**
 * Shrink a full-resolution phone photo so it stays well under the upload
 * limit. Returns the original file if it's already small or can't be decoded.
 */
async function downscale(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight);
    if (scale >= 1) return file;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    return blob ? new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Take a photo with the device camera. `open(target)` starts a capture; the
 * resulting file is passed to `onFile` along with that target (e.g. a row id).
 * Render `element` once, anywhere in the component.
 */
export function usePhotoCapture<T = void>(onFile: (file: File, target: T) => void) {
  const inputRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef<T>(undefined as T);
  const [cameraOpen, setCameraOpen] = useState(false);

  const open = (target: T) => {
    targetRef.current = target;
    if (prefersNativeCamera()) inputRef.current?.click();
    else setCameraOpen(true);
  };

  const element = (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // let the same row take another photo later
          if (file) onFile(await downscale(file), targetRef.current);
        }}
      />
      {cameraOpen && (
        <CameraCapture
          onCapture={(file) => { setCameraOpen(false); onFile(file, targetRef.current); }}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </>
  );

  return { open, element };
}
