// Morphing Identity — Face Mesh Vertex Shader
attribute vec2 morphUv;      // Pre-computed UV from server (per-frame)
attribute vec2 cameraUv;     // Camera texture UV
attribute float mouthWeight; // Mouth interior weight (0-1)
attribute float edgeDist;    // Distance from face silhouette

varying vec2 vMorphUv;
varying vec2 vCameraUv;
varying float vMouthWeight;
varying float vEdgeDist;

void main() {
  vMorphUv = morphUv;
  vCameraUv = cameraUv;
  vMouthWeight = mouthWeight;
  vEdgeDist = edgeDist;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
