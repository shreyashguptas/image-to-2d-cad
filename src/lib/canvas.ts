export type CroppedAreaPixels = {
  width: number;
  height: number;
  x: number;
  y: number;
};

export async function loadImageFromBlob(imageBlob: Blob): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(imageBlob);
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to load image from blob"));
      img.src = objectUrl;
    });
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function cropCircleToBlob(
  image: HTMLImageElement,
  area: CroppedAreaPixels,
  options?: { outputMimeType?: string; quality?: number }
): Promise<Blob> {
  const { outputMimeType = "image/png", quality = 0.92 } = options || {};

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(area.width));
  canvas.height = Math.max(1, Math.floor(area.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context not available");

  // Draw circular clipping mask
  ctx.save();
  ctx.beginPath();
  const radius = Math.min(canvas.width, canvas.height) / 2;
  ctx.arc(canvas.width / 2, canvas.height / 2, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  // Draw the selected area of the image
  ctx.drawImage(
    image,
    area.x,
    area.y,
    area.width,
    area.height,
    0,
    0,
    canvas.width,
    canvas.height
  );
  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, outputMimeType, quality)
  );
  if (!blob) throw new Error("Failed to create blob from canvas");
  return blob;
}

export function drawImageToCanvas(image: HTMLImageElement | ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const width = (image as HTMLImageElement).width ?? (image as ImageBitmap).width;
  const height = (image as HTMLImageElement).height ?? (image as ImageBitmap).height;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context not available");
  ctx.drawImage(image as CanvasImageSource, 0, 0);
  return canvas;
}

export function getAlphaChannel(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context not available");
  const { width, height } = canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  const alpha = new Uint8ClampedArray(width * height);
  // RGBA sequentially; pick alpha values only
  for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
    alpha[j] = data[i + 3];
  }
  return alpha;
}

export function createObjectUrl(blob: Blob): string {
  return URL.createObjectURL(blob);
}

export function revokeObjectUrl(url: string) {
  URL.revokeObjectURL(url);
}


