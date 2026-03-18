/**
 * Face capture quality assessment.
 * Checks brightness, sharpness, and illumination balance.
 */

export interface QualityResult {
  ok: boolean;
  issues: string[];
  brightness: number;
  sharpness: number;
  balanceRatio: number;
}

/**
 * Analyze capture quality from a video frame.
 */
export function analyzeFrameQuality(
  video: HTMLVideoElement,
  faceBox?: { x: number; y: number; w: number; h: number }
): QualityResult {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(video, 0, 0);

  // Region of interest (face area or full frame)
  const x = faceBox ? Math.floor(faceBox.x * canvas.width) : 0;
  const y = faceBox ? Math.floor(faceBox.y * canvas.height) : 0;
  const w = faceBox ? Math.floor(faceBox.w * canvas.width) : canvas.width;
  const h = faceBox ? Math.floor(faceBox.h * canvas.height) : canvas.height;

  const imageData = ctx.getImageData(x, y, Math.max(1, w), Math.max(1, h));
  const pixels = imageData.data;

  const issues: string[] = [];

  // Brightness (average luminance)
  let totalLum = 0;
  const numPixels = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    totalLum += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
  }
  const brightness = totalLum / numPixels;
  if (brightness < 50) issues.push("暗すぎます。照明を明るくしてください");
  if (brightness > 220) issues.push("明るすぎます。照明を調整してください");

  // Sharpness (Laplacian variance approximation)
  const sharpness = computeSharpness(imageData);
  if (sharpness < 50) issues.push("ぼやけています。カメラを安定させてください");

  // Left/right illumination balance
  const halfW = Math.floor(w / 2);
  let leftLum = 0, rightLum = 0;
  let leftCount = 0, rightCount = 0;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const idx = (py * w + px) * 4;
      const lum = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
      if (px < halfW) { leftLum += lum; leftCount++; }
      else { rightLum += lum; rightCount++; }
    }
  }
  const avgLeft = leftCount > 0 ? leftLum / leftCount : 128;
  const avgRight = rightCount > 0 ? rightLum / rightCount : 128;
  const balanceRatio = Math.abs(avgLeft - avgRight) / Math.max(avgLeft, avgRight, 1);
  if (balanceRatio > 0.2) issues.push("左右の照明バランスが不均一です");

  return {
    ok: issues.length === 0,
    issues,
    brightness,
    sharpness,
    balanceRatio,
  };
}

function computeSharpness(imageData: ImageData): number {
  const { width, height, data } = imageData;
  // Convert to grayscale
  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    gray[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
  }

  // Laplacian variance
  let variance = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const laplacian =
        -4 * gray[idx] +
        gray[idx - 1] + gray[idx + 1] +
        gray[idx - width] + gray[idx + width];
      variance += laplacian * laplacian;
      count++;
    }
  }
  return count > 0 ? variance / count : 0;
}

/**
 * Capture a high-quality JPEG from video element.
 */
export function captureFrame(video: HTMLVideoElement, quality = 0.95): Blob {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(video, 0, 0);

  // Convert to blob synchronously via data URL
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const binary = atob(dataUrl.split(",")[1]);
  const array = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    array[i] = binary.charCodeAt(i);
  }
  return new Blob([array], { type: "image/jpeg" });
}
