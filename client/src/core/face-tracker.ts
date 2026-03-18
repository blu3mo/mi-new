/**
 * MediaPipe Face Landmarker integration.
 * Provides 468-point face mesh + 52 blendshapes + transformation matrix.
 */
import {
  FaceLandmarker,
  FilesetResolver,
  type FaceLandmarkerResult,
} from "@mediapipe/tasks-vision";

export interface FaceTrackingResult {
  landmarks: { x: number; y: number; z: number }[];
  blendshapes: { categoryName: string; score: number }[];
  transformationMatrix: number[];
}

let faceLandmarker: FaceLandmarker | null = null;
let initPromise: Promise<void> | null = null;

export async function initFaceTracker(): Promise<void> {
  if (faceLandmarker) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const resolver = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm"
    );
    faceLandmarker = await FaceLandmarker.createFromOptions(resolver, {
      baseOptions: {
        modelAssetPath:
          "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  })();

  return initPromise;
}

export function detectFace(
  video: HTMLVideoElement,
  timestampMs: number
): FaceTrackingResult | null {
  if (!faceLandmarker) return null;

  let result: FaceLandmarkerResult;
  try {
    result = faceLandmarker.detectForVideo(video, timestampMs);
  } catch {
    return null;
  }

  if (!result.faceLandmarks?.[0]) return null;

  return {
    landmarks: result.faceLandmarks[0],
    blendshapes: result.faceBlendshapes?.[0]?.categories ?? [],
    transformationMatrix: result.facialTransformationMatrixes?.[0]?.data
      ? Array.from(result.facialTransformationMatrixes[0].data)
      : [],
  };
}

/** Check face quality for capture (returns issues or empty array if OK). */
export function checkFaceQuality(
  result: FaceTrackingResult,
  videoWidth: number,
  videoHeight: number
): string[] {
  const issues: string[] = [];
  const lm = result.landmarks;

  // Bounding box area check (40-60% of frame)
  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const p of lm) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const faceArea = (maxX - minX) * (maxY - minY);
  if (faceArea < 0.15) issues.push("顔が小さすぎます。もっと近づいてください");
  if (faceArea > 0.85) issues.push("顔が大きすぎます。少し離れてください");

  // Head orientation check (±15° tolerance)
  if (result.transformationMatrix.length >= 16) {
    const m = result.transformationMatrix;
    // Approximate pitch/yaw from rotation matrix
    const yaw = Math.atan2(m[8], m[10]) * (180 / Math.PI);
    const pitch = Math.asin(-m[9]) * (180 / Math.PI);
    if (Math.abs(yaw) > 15) issues.push("正面を向いてください");
    if (Math.abs(pitch) > 15) issues.push("顔を水平にしてください");
  }

  return issues;
}

export function destroyFaceTracker(): void {
  if (faceLandmarker) {
    faceLandmarker.close();
    faceLandmarker = null;
    initPromise = null;
  }
}
