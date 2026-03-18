/**
 * Binary encoder/decoder for expression parameters.
 *
 * Format: [user_id: u8] [timestamp: u32] [blendshapes: f16×52] [head_pose: f16×6]
 * Total: 1 + 4 + 104 + 12 = 121 bytes
 */

// Float16 encode/decode helpers
const float16Buffer = new ArrayBuffer(4);
const float16View = new DataView(float16Buffer);

function encodeFloat16(value: number): number {
  float16View.setFloat32(0, value);
  const f32 = float16View.getUint32(0);
  const sign = (f32 >> 16) & 0x8000;
  const exponent = ((f32 >> 23) & 0xff) - 127 + 15;
  const mantissa = (f32 >> 13) & 0x3ff;

  if (exponent <= 0) return sign;
  if (exponent >= 31) return sign | 0x7c00;
  return sign | (exponent << 10) | mantissa;
}

function decodeFloat16(h: number): number {
  const sign = (h & 0x8000) >> 15;
  const exponent = (h & 0x7c00) >> 10;
  const mantissa = h & 0x03ff;

  if (exponent === 0) {
    return (sign ? -1 : 1) * Math.pow(2, -14) * (mantissa / 1024);
  }
  if (exponent === 31) {
    return mantissa ? NaN : (sign ? -Infinity : Infinity);
  }
  return (sign ? -1 : 1) * Math.pow(2, exponent - 15) * (1 + mantissa / 1024);
}

export interface ExpressionData {
  userId: number;
  timestamp: number;
  blendshapes: number[]; // 52 values
  headPose: number[]; // 6 values: pitch, yaw, roll, tx, ty, tz
}

export function encodeExpression(data: ExpressionData): ArrayBuffer {
  const buffer = new ArrayBuffer(121);
  const view = new DataView(buffer);
  let offset = 0;

  // user_id: u8
  view.setUint8(offset, data.userId);
  offset += 1;

  // timestamp: u32
  view.setUint32(offset, data.timestamp, true);
  offset += 4;

  // blendshapes: f16 × 52
  for (let i = 0; i < 52; i++) {
    view.setUint16(offset, encodeFloat16(data.blendshapes[i] ?? 0), true);
    offset += 2;
  }

  // head_pose: f16 × 6
  for (let i = 0; i < 6; i++) {
    view.setUint16(offset, encodeFloat16(data.headPose[i] ?? 0), true);
    offset += 2;
  }

  return buffer;
}

export function decodeExpression(buffer: ArrayBuffer): ExpressionData {
  const view = new DataView(buffer);
  let offset = 0;

  const userId = view.getUint8(offset);
  offset += 1;

  const timestamp = view.getUint32(offset, true);
  offset += 4;

  const blendshapes: number[] = [];
  for (let i = 0; i < 52; i++) {
    blendshapes.push(decodeFloat16(view.getUint16(offset, true)));
    offset += 2;
  }

  const headPose: number[] = [];
  for (let i = 0; i < 6; i++) {
    headPose.push(decodeFloat16(view.getUint16(offset, true)));
    offset += 2;
  }

  return { userId, timestamp, blendshapes, headPose };
}
