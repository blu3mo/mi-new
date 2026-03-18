/**
 * Remote face mesh reconstruction from blendshape weights.
 * Reconstructs a 468-point face mesh from 52 blendshape coefficients + head pose.
 */
import { CANONICAL_MESH, BLENDSHAPE_BASIS } from "../data/face-mesh-data";

export interface HeadPose {
  pitch: number;
  yaw: number;
  roll: number;
  tx: number;
  ty: number;
  tz: number;
}

/**
 * Reconstruct face mesh from blendshape weights and head pose.
 * Returns 468 landmarks in normalized coordinates.
 */
export function reconstructMesh(
  weights: number[],
  pose: HeadPose
): { x: number; y: number; z: number }[] {
  const numVertices = 468;
  const result = new Float32Array(numVertices * 3);

  // Start from canonical (neutral) mesh
  result.set(CANONICAL_MESH);

  // Add blendshape displacements
  for (let b = 0; b < Math.min(weights.length, 52); b++) {
    const w = weights[b];
    if (Math.abs(w) < 0.005) continue;

    const basis = BLENDSHAPE_BASIS[b];
    if (!basis) continue;

    for (let v = 0; v < numVertices * 3; v++) {
      result[v] += w * basis[v];
    }
  }

  // Apply rigid transformation (rotation + translation)
  applyRigidTransform(result, pose);

  // Convert to landmark objects
  const landmarks: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < numVertices; i++) {
    landmarks.push({
      x: result[i * 3],
      y: result[i * 3 + 1],
      z: result[i * 3 + 2],
    });
  }
  return landmarks;
}

function applyRigidTransform(vertices: Float32Array, pose: HeadPose): void {
  const { pitch, yaw, roll, tx, ty, tz } = pose;

  // Convert degrees to radians
  const p = (pitch * Math.PI) / 180;
  const y = (yaw * Math.PI) / 180;
  const r = (roll * Math.PI) / 180;

  // Rotation matrices
  const cp = Math.cos(p), sp = Math.sin(p);
  const cy = Math.cos(y), sy = Math.sin(y);
  const cr = Math.cos(r), sr = Math.sin(r);

  // Combined rotation matrix (Rz * Ry * Rx)
  const r00 = cy * cr;
  const r01 = -cy * sr;
  const r02 = sy;
  const r10 = sp * sy * cr + cp * sr;
  const r11 = -sp * sy * sr + cp * cr;
  const r12 = -sp * cy;
  const r20 = -cp * sy * cr + sp * sr;
  const r21 = cp * sy * sr + sp * cr;
  const r22 = cp * cy;

  // Center of mesh for rotation pivot
  let cx = 0, ccy = 0, cz = 0;
  const n = vertices.length / 3;
  for (let i = 0; i < n; i++) {
    cx += vertices[i * 3];
    ccy += vertices[i * 3 + 1];
    cz += vertices[i * 3 + 2];
  }
  cx /= n; ccy /= n; cz /= n;

  for (let i = 0; i < n; i++) {
    const vx = vertices[i * 3] - cx;
    const vy = vertices[i * 3 + 1] - ccy;
    const vz = vertices[i * 3 + 2] - cz;

    vertices[i * 3] = r00 * vx + r01 * vy + r02 * vz + cx + tx * 0.001;
    vertices[i * 3 + 1] = r10 * vx + r11 * vy + r12 * vz + ccy + ty * 0.001;
    vertices[i * 3 + 2] = r20 * vx + r21 * vy + r22 * vz + cz + tz * 0.001;
  }
}

/**
 * Expression interpolator for smoothing between received frames.
 */
export class ExpressionInterpolator {
  private prev: { weights: number[]; pose: HeadPose; time: number } | null = null;
  private next: { weights: number[]; pose: HeadPose; time: number } | null = null;

  onReceive(weights: number[], pose: HeadPose): void {
    this.prev = this.next;
    this.next = { weights, pose, time: performance.now() };
  }

  get(now: number): { weights: number[]; pose: HeadPose } | null {
    if (!this.next) return null;
    if (!this.prev) return { weights: this.next.weights, pose: this.next.pose };

    const span = this.next.time - this.prev.time;
    if (span <= 0) return { weights: this.next.weights, pose: this.next.pose };

    const t = Math.min(1, (now - this.prev.time) / span);

    const weights = this.prev.weights.map(
      (p, i) => p + t * ((this.next!.weights[i] ?? 0) - p)
    );

    const pose: HeadPose = {
      pitch: this.prev.pose.pitch + t * (this.next.pose.pitch - this.prev.pose.pitch),
      yaw: this.prev.pose.yaw + t * (this.next.pose.yaw - this.prev.pose.yaw),
      roll: this.prev.pose.roll + t * (this.next.pose.roll - this.prev.pose.roll),
      tx: this.prev.pose.tx + t * (this.next.pose.tx - this.prev.pose.tx),
      ty: this.prev.pose.ty + t * (this.next.pose.ty - this.prev.pose.ty),
      tz: this.prev.pose.tz + t * (this.next.pose.tz - this.prev.pose.tz),
    };

    return { weights, pose };
  }

  /** Get opacity for remote face based on head rotation. */
  getOpacity(): number {
    if (!this.next) return 0;
    const absYaw = Math.abs(this.next.pose.yaw);
    if (absYaw < 30) return 1.0;
    if (absYaw > 50) return 0.0;
    return 1.0 - (absYaw - 30) / 20;
  }
}
