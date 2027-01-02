/**
 * Reads raster images chosen with the system picker and turns them into
 * self-contained data URLs. Everything is decoded through the browser's own
 * image pipeline, so PNG, JPEG, WebP, GIF (first frame), BMP and AVIF all work.
 *
 * Large files are downscaled so a saved document stays a reasonable size.
 * JPEG sources stay JPEG; everything else is stored as PNG to keep
 * transparency.
 */

export type RasterImage = {
  dataUrl: string;
  width: number;
  height: number;
};

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 2048;
const JPEG_QUALITY = 0.9;

const RASTER_EXTENSION = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;

/** True for image files that should be placed on the canvas as a layer. */
export function isRasterImageFile(file: File): boolean {
  if (file.type) {
    return file.type.startsWith("image/") && file.type !== "image/svg+xml";
  }
  return RASTER_EXTENSION.test(file.name);
}

function isJpegFile(file: File): boolean {
  return file.type === "image/jpeg" || /\.jpe?g$/i.test(file.name);
}

export type LoadedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

/** Decodes a browser-supported image blob and exposes its natural size. */
export async function loadImage(blob: Blob): Promise<LoadedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          release: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall through to the <img> decoder (older or unusual formats).
    }
  }

  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = "sync";

  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(
          new Error(
            "This image format isn't supported. Try PNG, JPEG, WebP or GIF.",
          ),
        );
      image.src = url;
    });
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }

  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (width === 0 || height === 0) {
    URL.revokeObjectURL(url);
    throw new Error("The image appears to be empty.");
  }

  return {
    source: image,
    width,
    height,
    release: () => URL.revokeObjectURL(url),
  };
}

/** Decodes an image file and re-encodes it as a compact data URL. */
export async function readImageFile(file: File): Promise<RasterImage> {
  if (!isRasterImageFile(file)) {
    throw new Error("Choose a PNG, JPEG, WebP, GIF or other image file.");
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(
      `Images must be smaller than ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`,
    );
  }

  const loaded = await loadImage(file);

  try {
    const scale = Math.min(
      1,
      MAX_IMAGE_DIMENSION / Math.max(loaded.width, loaded.height),
    );
    const width = Math.max(1, Math.round(loaded.width * scale));
    const height = Math.max(1, Math.round(loaded.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas rendering is unavailable.");

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(loaded.source, 0, 0, width, height);

    const dataUrl = isJpegFile(file)
      ? canvas.toDataURL("image/jpeg", JPEG_QUALITY)
      : canvas.toDataURL("image/png");

    return { dataUrl, width, height };
  } finally {
    loaded.release();
  }
}
