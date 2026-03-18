/**
 * Three.js-based morph face renderer.
 * Takes a Face Mesh (468 vertices) and renders morph textures mapped to it.
 */
import * as THREE from "three";
import { FACE_MESH_TRIANGLES } from "../data/face-mesh-data";

// Inline shaders (will be imported from files in production build)
const VERTEX_SHADER = `
attribute vec2 morphUv;
attribute vec2 cameraUv;
attribute float mouthWeight;
attribute float edgeDist;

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
`;

const FRAGMENT_SHADER = `
precision mediump float;

uniform sampler2D atlas;
uniform vec2 atlasOffsetA;
uniform vec2 atlasOffsetB;
uniform float morphBlend;
uniform vec2 tileSize;

uniform sampler2D captureTex;
uniform sampler2D cameraTex;
uniform float morphLevel;
uniform vec3 colorCorrection;

varying vec2 vMorphUv;
varying vec2 vCameraUv;
varying float vMouthWeight;
varying float vEdgeDist;

void main() {
  vec4 morphA = texture2D(atlas, atlasOffsetA + vMorphUv * tileSize);
  vec4 morphB = texture2D(atlas, atlasOffsetB + vMorphUv * tileSize);
  vec4 morphColor = mix(morphA, morphB, morphBlend);

  vec4 captureColor = texture2D(captureTex, vCameraUv);
  float ganWeight = smoothstep(0.0, 0.10, morphLevel);
  morphColor = mix(captureColor, morphColor, ganWeight);

  morphColor.rgb *= (1.0 + colorCorrection * 0.15);

  vec4 cameraColor = texture2D(cameraTex, vCameraUv);
  float mouthStrength = max(0.0, 1.0 - morphLevel * 2.0);
  float mouthAlpha = vMouthWeight * mouthStrength;
  vec4 faceColor = mix(morphColor, cameraColor, smoothstep(0.3, 0.7, mouthAlpha));

  float edgeAlpha = smoothstep(0.0, 0.04, vEdgeDist);

  gl_FragColor = vec4(faceColor.rgb, edgeAlpha);
}
`;

export interface MorphRendererConfig {
  canvas: HTMLCanvasElement;
  atlasUrl: string;
  captureUrl: string;
  uvMaps: number[][][]; // [frame][vertex][u,v]
  tileSize: number;
  atlasCols: number;
  atlasRows: number;
  numFrames: number;
}

export class MorphRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private geometry: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;
  private mesh: THREE.Mesh;

  private uvMaps: number[][][];
  private numFrames: number;
  private tileSize: number;
  private atlasCols: number;
  private atlasRows: number;

  private cameraTexture: THREE.VideoTexture | null = null;
  private atlasTexture: THREE.Texture;
  private captureTexture: THREE.Texture;

  // Mouth vertices (MediaPipe inner lip landmarks)
  private static MOUTH_INDICES = new Set([
    // Inner lips
    78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308,
    // Outer lips
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291,
  ]);

  // Silhouette indices (face oval)
  private static SILHOUETTE_INDICES = new Set([
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365,
    379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93,
    234, 127, 162, 21, 54, 103, 67, 109,
  ]);

  constructor(config: MorphRendererConfig) {
    this.uvMaps = config.uvMaps;
    this.numFrames = config.numFrames;
    this.tileSize = config.tileSize;
    this.atlasCols = config.atlasCols;
    this.atlasRows = config.atlasRows;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      canvas: config.canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);

    // Scene + Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    this.camera.position.z = 1;

    // Textures
    this.atlasTexture = new THREE.Texture();
    this.atlasTexture.minFilter = THREE.LinearFilter;
    this.atlasTexture.magFilter = THREE.LinearFilter;
    this.captureTexture = new THREE.Texture();

    // Load atlas
    const atlasImg = new Image();
    atlasImg.crossOrigin = "anonymous";
    atlasImg.onload = () => {
      this.atlasTexture.image = atlasImg;
      this.atlasTexture.needsUpdate = true;
    };
    atlasImg.src = config.atlasUrl;

    // Load capture
    const captureImg = new Image();
    captureImg.crossOrigin = "anonymous";
    captureImg.onload = () => {
      this.captureTexture.image = captureImg;
      this.captureTexture.needsUpdate = true;
    };
    captureImg.src = config.captureUrl;

    // Atlas UV tile size
    const atlasWidth = config.atlasCols * config.tileSize;
    const atlasHeight = config.atlasRows * config.tileSize;
    const tileSizeU = config.tileSize / atlasWidth;
    const tileSizeV = config.tileSize / atlasHeight;

    // Geometry
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setIndex(FACE_MESH_TRIANGLES);

    // Material
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        atlas: { value: this.atlasTexture },
        atlasOffsetA: { value: new THREE.Vector2(0, 0) },
        atlasOffsetB: { value: new THREE.Vector2(0, 0) },
        morphBlend: { value: 0.0 },
        tileSize: { value: new THREE.Vector2(tileSizeU, tileSizeV) },
        captureTex: { value: this.captureTexture },
        cameraTex: { value: null },
        morphLevel: { value: 0.0 },
        colorCorrection: { value: new THREE.Vector3(0, 0, 0) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.scene.add(this.mesh);
  }

  /** Set the live camera video element as texture source. */
  setCameraVideo(video: HTMLVideoElement): void {
    this.cameraTexture = new THREE.VideoTexture(video);
    this.cameraTexture.minFilter = THREE.LinearFilter;
    this.cameraTexture.magFilter = THREE.LinearFilter;
    this.material.uniforms.cameraTex.value = this.cameraTexture;
  }

  /** Resize the renderer. */
  setSize(width: number, height: number): void {
    this.renderer.setSize(width, height);
  }

  /** Render one frame with the given face landmarks and morph level. */
  render(
    landmarks: { x: number; y: number; z: number }[],
    morphLevel: number
  ): void {
    if (!landmarks || landmarks.length < 468) return;

    // Update vertex positions
    const positions = new Float32Array(468 * 3);
    for (let i = 0; i < 468; i++) {
      positions[i * 3] = (landmarks[i].x - 0.5) * 2;
      positions[i * 3 + 1] = -(landmarks[i].y - 0.5) * 2;
      positions[i * 3 + 2] = -landmarks[i].z;
    }
    this.geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3)
    );

    // Compute camera UVs (just the landmark positions in texture space)
    const cameraUvs = new Float32Array(468 * 2);
    for (let i = 0; i < 468; i++) {
      cameraUvs[i * 2] = landmarks[i].x;
      cameraUvs[i * 2 + 1] = 1.0 - landmarks[i].y;
    }
    this.geometry.setAttribute(
      "cameraUv",
      new THREE.Float32BufferAttribute(cameraUvs, 2)
    );

    // Set morph UV from pre-computed maps
    const frameIndex = Math.min(
      Math.floor(morphLevel * (this.numFrames - 1)),
      this.numFrames - 1
    );
    const uvData = this.uvMaps[frameIndex];
    if (uvData) {
      const morphUvs = new Float32Array(468 * 2);
      for (let i = 0; i < Math.min(uvData.length, 468); i++) {
        morphUvs[i * 2] = uvData[i][0];
        morphUvs[i * 2 + 1] = uvData[i][1];
      }
      this.geometry.setAttribute(
        "morphUv",
        new THREE.Float32BufferAttribute(morphUvs, 2)
      );
    }

    // Compute mouth weights
    const mouthWeights = new Float32Array(468);
    for (let i = 0; i < 468; i++) {
      if (MorphRenderer.MOUTH_INDICES.has(i)) {
        mouthWeights[i] = 1.0;
      } else {
        // Compute distance to nearest mouth vertex
        let minDist = Infinity;
        for (const mi of MorphRenderer.MOUTH_INDICES) {
          const dx = landmarks[i].x - landmarks[mi].x;
          const dy = landmarks[i].y - landmarks[mi].y;
          minDist = Math.min(minDist, Math.sqrt(dx * dx + dy * dy));
        }
        mouthWeights[i] = Math.max(0, 1 - minDist * 30);
      }
    }
    this.geometry.setAttribute(
      "mouthWeight",
      new THREE.Float32BufferAttribute(mouthWeights, 1)
    );

    // Compute edge distances
    const edgeDists = new Float32Array(468);
    for (let i = 0; i < 468; i++) {
      if (MorphRenderer.SILHOUETTE_INDICES.has(i)) {
        edgeDists[i] = 0.0;
      } else {
        let minDist = Infinity;
        for (const si of MorphRenderer.SILHOUETTE_INDICES) {
          const dx = landmarks[i].x - landmarks[si].x;
          const dy = landmarks[i].y - landmarks[si].y;
          minDist = Math.min(minDist, Math.sqrt(dx * dx + dy * dy));
        }
        edgeDists[i] = minDist;
      }
    }
    this.geometry.setAttribute(
      "edgeDist",
      new THREE.Float32BufferAttribute(edgeDists, 1)
    );

    // Update atlas offsets for continuous blending
    const atlasWidth = this.atlasCols * this.tileSize;
    const atlasHeight = this.atlasRows * this.tileSize;
    const tileSizeU = this.tileSize / atlasWidth;
    const tileSizeV = this.tileSize / atlasHeight;

    const colA = frameIndex % this.atlasCols;
    const rowA = Math.floor(frameIndex / this.atlasCols);
    this.material.uniforms.atlasOffsetA.value.set(
      colA * tileSizeU,
      1.0 - (rowA + 1) * tileSizeV
    );

    const nextIndex = Math.min(this.numFrames - 1, frameIndex + 1);
    const colB = nextIndex % this.atlasCols;
    const rowB = Math.floor(nextIndex / this.atlasCols);
    this.material.uniforms.atlasOffsetB.value.set(
      colB * tileSizeU,
      1.0 - (rowB + 1) * tileSizeV
    );

    // Fractional blend between adjacent frames
    const exactFrame = morphLevel * (this.numFrames - 1);
    this.material.uniforms.morphBlend.value = exactFrame - frameIndex;
    this.material.uniforms.morphLevel.value = morphLevel;

    this.renderer.render(this.scene, this.camera);
  }

  /** Update color correction uniform. */
  setColorCorrection(r: number, g: number, b: number): void {
    this.material.uniforms.colorCorrection.value.set(r, g, b);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.atlasTexture.dispose();
    this.captureTexture.dispose();
    this.cameraTexture?.dispose();
    this.renderer.dispose();
  }
}
