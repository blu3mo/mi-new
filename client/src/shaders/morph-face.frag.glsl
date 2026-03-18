// Morphing Identity — Face Mesh Fragment Shader
// Integrates all quality improvements from the design doc:
// 1. Continuous blending between adjacent morph frames
// 2. Initial 10% capture-to-GAN blend
// 3. Color correction
// 4. Mouth interior camera blend
// 5. Face boundary feather mask

precision mediump float;

uniform sampler2D atlas;
uniform vec2 atlasOffsetA;   // Current morph frame offset in atlas
uniform vec2 atlasOffsetB;   // Next morph frame offset in atlas
uniform float morphBlend;     // Fractional blend between A and B (0-1)
uniform vec2 tileSize;        // Size of one tile in atlas UV space

uniform sampler2D captureTex; // Original capture photo
uniform sampler2D cameraTex;  // Live camera feed
uniform float morphLevel;     // Overall morph progress (0-1)
uniform vec3 colorCorrection; // Ambient color correction

varying vec2 vMorphUv;
varying vec2 vCameraUv;
varying float vMouthWeight;
varying float vEdgeDist;

void main() {
  // 1. Sample adjacent morph frames and blend continuously
  vec4 morphA = texture2D(atlas, atlasOffsetA + vMorphUv * tileSize);
  vec4 morphB = texture2D(atlas, atlasOffsetB + vMorphUv * tileSize);
  vec4 morphColor = mix(morphA, morphB, morphBlend);

  // 2. Initial 10%: blend from capture photo to GAN reconstruction
  vec4 captureColor = texture2D(captureTex, vCameraUv);
  float ganWeight = smoothstep(0.0, 0.10, morphLevel);
  morphColor = mix(captureColor, morphColor, ganWeight);

  // 3. Color correction (subtle ambient matching)
  morphColor.rgb *= (1.0 + colorCorrection * 0.15);

  // 4. Mouth interior: blend camera feed for realistic teeth/tongue
  vec4 cameraColor = texture2D(cameraTex, vCameraUv);
  float mouthStrength = max(0.0, 1.0 - morphLevel * 2.0);
  float mouthAlpha = vMouthWeight * mouthStrength;
  vec4 faceColor = mix(morphColor, cameraColor, smoothstep(0.3, 0.7, mouthAlpha));

  // 5. Face boundary feather: fade out at silhouette edges
  float edgeAlpha = smoothstep(0.0, 0.04, vEdgeDist);

  gl_FragColor = vec4(faceColor.rgb, edgeAlpha);
}
