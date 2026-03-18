/**
 * Texture atlas loader with progressive loading support.
 * Loads key frames first, then fills in the rest.
 */

export interface AtlasConfig {
  spriteUrl: string;
  uvMapUrl: string;
  numFrames: number;
  tileSize: number;
  atlasCols: number;
  atlasRows: number;
}

export interface AtlasData {
  image: HTMLImageElement;
  uvMaps: number[][][]; // [frame][vertex][u, v]
  loaded: boolean;
}

/**
 * Load texture atlas and UV maps.
 * Calls onProgress with loading percentage.
 */
export async function loadAtlas(
  config: AtlasConfig,
  onProgress?: (pct: number) => void
): Promise<AtlasData> {
  // Load atlas image and UV maps in parallel
  const [image, uvMaps] = await Promise.all([
    loadImage(config.spriteUrl, onProgress),
    loadUvMaps(config.uvMapUrl),
  ]);

  return { image, uvMaps, loaded: true };
}

function loadImage(
  url: string,
  onProgress?: (pct: number) => void
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      onProgress?.(100);
      resolve(img);
    };
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

async function loadUvMaps(url: string): Promise<number[][][]> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load UV maps: ${response.status}`);
  return response.json();
}

/**
 * Extract a single tile from the atlas as ImageData.
 */
export function extractTile(
  atlas: HTMLImageElement,
  frameIndex: number,
  config: AtlasConfig
): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = config.tileSize;
  canvas.height = config.tileSize;
  const ctx = canvas.getContext("2d")!;

  const col = frameIndex % config.atlasCols;
  const row = Math.floor(frameIndex / config.atlasCols);

  ctx.drawImage(
    atlas,
    col * config.tileSize,
    row * config.tileSize,
    config.tileSize,
    config.tileSize,
    0,
    0,
    config.tileSize,
    config.tileSize
  );

  return ctx.getImageData(0, 0, config.tileSize, config.tileSize);
}
