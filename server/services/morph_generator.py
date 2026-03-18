"""
Morph generation pipeline.

When USE_GPU=1:
  - Uses ReStyle encoder for GAN inversion
  - Uses StyleGAN2 for morph image generation
  - Uses MediaPipe for UV coordinate computation

When USE_GPU=0 (default, dev mode):
  - Uses OpenCV-based face morphing as a fallback
  - Still produces texture atlas + UV maps for the client
"""
import asyncio
import json
import math
import struct
from pathlib import Path
from io import BytesIO

import numpy as np
from PIL import Image

# MediaPipe for UV computation (works on CPU)
try:
    import mediapipe as mp
    from mediapipe.tasks.python import vision as mp_vision
    from mediapipe.tasks.python.vision import FaceLandmarkerOptions
    HAS_MEDIAPIPE = True
except ImportError:
    HAS_MEDIAPIPE = False


class MorphGeneratorService:
    """Generates morph images and UV maps."""

    NUM_FRAMES = 101
    TILE_SIZE = 256
    ATLAS_COLS = 16
    ATLAS_ROWS = 7  # 16*7 = 112 tiles, enough for 101

    def __init__(self, upload_dir: Path, generated_dir: Path, use_gpu: bool = False):
        self.upload_dir = upload_dir
        self.generated_dir = generated_dir
        self.use_gpu = use_gpu
        self.face_landmarker = None

        if HAS_MEDIAPIPE:
            self._init_mediapipe()

        if use_gpu:
            self._init_gpu_models()

    def _init_mediapipe(self):
        """Initialize MediaPipe Face Landmarker for UV computation."""
        try:
            model_path = Path(__file__).parent.parent / "models" / "face_landmarker.task"
            if not model_path.exists():
                print(f"[WARN] MediaPipe model not found at {model_path}, UV will use fallback")
                return

            options = FaceLandmarkerOptions(
                base_options=mp.tasks.BaseOptions(model_asset_path=str(model_path)),
                running_mode=mp.tasks.vision.RunningMode.IMAGE,
                num_faces=1,
                output_face_blendshapes=False,
                output_facial_transformation_matrixes=False,
            )
            self.face_landmarker = mp_vision.FaceLandmarker.create_from_options(options)
            print("[INFO] MediaPipe Face Landmarker initialized")
        except Exception as e:
            print(f"[WARN] Failed to init MediaPipe: {e}")

    def _init_gpu_models(self):
        """Initialize StyleGAN2 + ReStyle for GPU-based morphing."""
        try:
            import torch
            self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
            print(f"[INFO] GPU mode enabled, device: {self.device}")
            # Model loading would go here:
            # self.restyle_encoder = load_restyle(...)
            # self.stylegan_generator = load_stylegan2(...)
        except ImportError:
            print("[WARN] PyTorch not available, falling back to CPU mode")
            self.use_gpu = False

    async def invert(self, session_id: str, user_id: str, image_path: Path) -> dict | None:
        """GAN inversion: image -> latent vector."""
        if self.use_gpu:
            return await asyncio.to_thread(self._gpu_invert, image_path)
        # In mock mode, no latent needed
        return None

    def _gpu_invert(self, image_path: Path) -> dict:
        """Run ReStyle GAN inversion on GPU."""
        import torch
        # Placeholder for actual ReStyle inference
        # latent = self.restyle_encoder(image)
        # return {"w_plus": latent.cpu().numpy().tolist()}
        return {"w_plus": None}

    async def generate_morph(
        self,
        session_id: str,
        image_a_path: Path,
        image_b_path: Path,
        latent_a: dict | None,
        latent_b: dict | None,
    ) -> dict:
        """Generate morph sequence: 101 images + UV maps."""
        output_dir = self.generated_dir / session_id
        output_dir.mkdir(parents=True, exist_ok=True)

        if self.use_gpu and latent_a and latent_b:
            morph_images = await asyncio.to_thread(
                self._gpu_generate_morph, latent_a, latent_b
            )
        else:
            morph_images = await asyncio.to_thread(
                self._cpu_generate_morph, image_a_path, image_b_path
            )

        # Compute UV maps for each morph image
        uv_maps = await asyncio.to_thread(self._compute_uv_maps, morph_images)

        # Build texture atlas
        atlas_path = output_dir / "atlas.webp"
        await asyncio.to_thread(self._build_atlas, morph_images, atlas_path)

        # Save UV maps
        uv_path = output_dir / "uv_maps.json"
        self._save_uv_maps(uv_maps, uv_path)

        # Save individual capture previews
        img_a = Image.open(image_a_path).resize((self.TILE_SIZE, self.TILE_SIZE))
        img_b = Image.open(image_b_path).resize((self.TILE_SIZE, self.TILE_SIZE))
        img_a.save(output_dir / "capture_a.webp", "WEBP", quality=90)
        img_b.save(output_dir / "capture_b.webp", "WEBP", quality=90)

        return {
            "sprite_url": f"/generated/{session_id}/atlas.webp",
            "uv_map_url": f"/generated/{session_id}/uv_maps.json",
            "capture_a_url": f"/generated/{session_id}/capture_a.webp",
            "capture_b_url": f"/generated/{session_id}/capture_b.webp",
            "num_frames": self.NUM_FRAMES,
            "tile_size": self.TILE_SIZE,
            "atlas_cols": self.ATLAS_COLS,
            "atlas_rows": self.ATLAS_ROWS,
        }

    def _cpu_generate_morph(
        self, image_a_path: Path, image_b_path: Path
    ) -> list[np.ndarray]:
        """CPU fallback: cross-dissolve morphing with optional landmark-based warping."""
        img_a = np.array(
            Image.open(image_a_path).convert("RGB").resize((self.TILE_SIZE, self.TILE_SIZE))
        )
        img_b = np.array(
            Image.open(image_b_path).convert("RGB").resize((self.TILE_SIZE, self.TILE_SIZE))
        )

        # Try landmark-based morphing first
        landmarks_a = self._detect_landmarks_np(img_a)
        landmarks_b = self._detect_landmarks_np(img_b)

        morph_images = []
        for i in range(self.NUM_FRAMES):
            alpha = i / (self.NUM_FRAMES - 1)
            if landmarks_a is not None and landmarks_b is not None:
                morphed = self._warp_and_blend(img_a, img_b, landmarks_a, landmarks_b, alpha)
            else:
                # Simple cross-dissolve fallback
                morphed = ((1 - alpha) * img_a.astype(np.float32) +
                           alpha * img_b.astype(np.float32)).astype(np.uint8)
            morph_images.append(morphed)
        return morph_images

    def _warp_and_blend(
        self,
        img_a: np.ndarray,
        img_b: np.ndarray,
        pts_a: np.ndarray,
        pts_b: np.ndarray,
        alpha: float,
    ) -> np.ndarray:
        """Landmark-based warping + cross-dissolve."""
        try:
            import cv2

            h, w = img_a.shape[:2]

            # Compute intermediate landmark positions
            pts_mid = (1 - alpha) * pts_a + alpha * pts_b

            # Add corner points for full-image triangulation
            corners = np.array([
                [0, 0], [w//2, 0], [w-1, 0],
                [0, h//2], [w-1, h//2],
                [0, h-1], [w//2, h-1], [w-1, h-1],
            ], dtype=np.float32)

            all_a = np.vstack([pts_a, corners])
            all_b = np.vstack([pts_b, corners])
            all_mid = np.vstack([pts_mid, corners])

            # Delaunay triangulation on mid points
            rect = (0, 0, w, h)
            subdiv = cv2.Subdiv2D(rect)
            for p in all_mid:
                px, py = float(p[0]), float(p[1])
                if 0 <= px < w and 0 <= py < h:
                    subdiv.insert((px, py))

            triangles = subdiv.getTriangleList()
            result_a = np.zeros_like(img_a)
            result_b = np.zeros_like(img_b)

            for tri in triangles:
                x1, y1, x2, y2, x3, y3 = tri
                # Find corresponding triangle in source images
                mid_pts = np.array([[x1, y1], [x2, y2], [x3, y3]], dtype=np.float32)

                # Find nearest points in all_mid
                indices = []
                for mp in mid_pts:
                    dists = np.sum((all_mid - mp) ** 2, axis=1)
                    indices.append(int(np.argmin(dists)))

                if len(set(indices)) < 3:
                    continue

                src_tri_a = all_a[indices].astype(np.float32)
                src_tri_b = all_b[indices].astype(np.float32)
                dst_tri = mid_pts.astype(np.float32)

                # Get bounding rects
                r_dst = cv2.boundingRect(dst_tri.astype(np.int32))
                r_a = cv2.boundingRect(src_tri_a.astype(np.int32))
                r_b = cv2.boundingRect(src_tri_b.astype(np.int32))

                # Offset triangles
                dst_tri_r = dst_tri - np.array([r_dst[0], r_dst[1]], dtype=np.float32)
                src_tri_a_r = src_tri_a - np.array([r_a[0], r_a[1]], dtype=np.float32)
                src_tri_b_r = src_tri_b - np.array([r_b[0], r_b[1]], dtype=np.float32)

                # Warp each source to mid
                if r_dst[2] <= 0 or r_dst[3] <= 0:
                    continue

                mask = np.zeros((r_dst[3], r_dst[2], 3), dtype=np.float32)
                cv2.fillConvexPoly(mask, dst_tri_r.astype(np.int32), (1.0, 1.0, 1.0))

                if r_a[2] > 0 and r_a[3] > 0:
                    warp_mat_a = cv2.getAffineTransform(src_tri_a_r, dst_tri_r)
                    patch_a = img_a[r_a[1]:r_a[1]+r_a[3], r_a[0]:r_a[0]+r_a[2]]
                    if patch_a.size > 0:
                        warped_a = cv2.warpAffine(patch_a, warp_mat_a, (r_dst[2], r_dst[3]))
                        y1r, y2r = r_dst[1], r_dst[1]+r_dst[3]
                        x1r, x2r = r_dst[0], r_dst[0]+r_dst[2]
                        if y2r <= h and x2r <= w:
                            result_a[y1r:y2r, x1r:x2r] = (
                                result_a[y1r:y2r, x1r:x2r] * (1 - mask) +
                                warped_a * mask
                            ).astype(np.uint8)

                if r_b[2] > 0 and r_b[3] > 0:
                    warp_mat_b = cv2.getAffineTransform(src_tri_b_r, dst_tri_r)
                    patch_b = img_b[r_b[1]:r_b[1]+r_b[3], r_b[0]:r_b[0]+r_b[2]]
                    if patch_b.size > 0:
                        warped_b = cv2.warpAffine(patch_b, warp_mat_b, (r_dst[2], r_dst[3]))
                        y1r, y2r = r_dst[1], r_dst[1]+r_dst[3]
                        x1r, x2r = r_dst[0], r_dst[0]+r_dst[2]
                        if y2r <= h and x2r <= w:
                            result_b[y1r:y2r, x1r:x2r] = (
                                result_b[y1r:y2r, x1r:x2r] * (1 - mask) +
                                warped_b * mask
                            ).astype(np.uint8)

            # Cross dissolve the warped images
            result = ((1 - alpha) * result_a.astype(np.float32) +
                      alpha * result_b.astype(np.float32)).astype(np.uint8)

            # Fall back to cross-dissolve where warping failed (black areas)
            gray = cv2.cvtColor(result, cv2.COLOR_RGB2GRAY)
            black_mask = (gray < 5).astype(np.float32)
            black_mask = np.expand_dims(black_mask, axis=2)
            simple_blend = ((1 - alpha) * img_a.astype(np.float32) +
                           alpha * img_b.astype(np.float32)).astype(np.uint8)
            result = (result * (1 - black_mask) + simple_blend * black_mask).astype(np.uint8)

            return result

        except ImportError:
            # No OpenCV: simple cross-dissolve
            return ((1 - alpha) * img_a.astype(np.float32) +
                    alpha * img_b.astype(np.float32)).astype(np.uint8)

    def _gpu_generate_morph(self, latent_a: dict, latent_b: dict) -> list[np.ndarray]:
        """GPU: interpolate in StyleGAN2 latent space."""
        import torch

        # Placeholder for actual implementation
        # w_a = torch.tensor(latent_a["w_plus"]).to(self.device)
        # w_b = torch.tensor(latent_b["w_plus"]).to(self.device)
        # images = []
        # for i in range(self.NUM_FRAMES):
        #     alpha = i / (self.NUM_FRAMES - 1)
        #     w = w_a + alpha * (w_b - w_a)
        #     img = self.stylegan_generator(w)
        #     images.append(tensor_to_numpy(img))
        # return images
        raise NotImplementedError("GPU morph generation requires model weights")

    def _detect_landmarks_np(self, image: np.ndarray) -> np.ndarray | None:
        """Detect face landmarks using MediaPipe. Returns Nx2 array of pixel coordinates."""
        if not self.face_landmarker:
            return None
        try:
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=image)
            result = self.face_landmarker.detect(mp_image)
            if not result.face_landmarks:
                return None
            landmarks = result.face_landmarks[0]
            h, w = image.shape[:2]
            points = np.array(
                [[lm.x * w, lm.y * h] for lm in landmarks], dtype=np.float32
            )
            return points
        except Exception as e:
            print(f"[WARN] Landmark detection failed: {e}")
            return None

    def _compute_uv_maps(self, morph_images: list[np.ndarray]) -> list[list[list[float]]]:
        """Compute UV coordinate maps for each morph frame using MediaPipe."""
        uv_maps = []
        last_valid_uvs = None

        for i, img in enumerate(morph_images):
            uvs = self._compute_single_uv(img)
            if uvs is not None:
                last_valid_uvs = uvs
                uv_maps.append(uvs)
            elif last_valid_uvs is not None:
                uv_maps.append(last_valid_uvs)
            else:
                # Generate canonical UV as fallback
                uv_maps.append(self._canonical_uvs())
        return uv_maps

    def _compute_single_uv(self, image: np.ndarray) -> list[list[float]] | None:
        """Compute UV coordinates for a single image."""
        if not self.face_landmarker:
            return None
        try:
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=image)
            result = self.face_landmarker.detect(mp_image)
            if not result.face_landmarks:
                return None
            landmarks = result.face_landmarks[0]
            return [[lm.x, 1.0 - lm.y] for lm in landmarks]
        except Exception:
            return None

    def _canonical_uvs(self) -> list[list[float]]:
        """Generate canonical UV coordinates as fallback (468 points)."""
        # Use a simple grid approximation
        uvs = []
        for i in range(468):
            u = (i % 22) / 21.0
            v = (i // 22) / 21.0
            uvs.append([u, v])
        return uvs

    def _build_atlas(self, morph_images: list[np.ndarray], output_path: Path):
        """Build a texture atlas from morph images."""
        atlas_w = self.ATLAS_COLS * self.TILE_SIZE  # 4096
        atlas_h = self.ATLAS_ROWS * self.TILE_SIZE  # 1792
        atlas = Image.new("RGB", (atlas_w, atlas_h), (0, 0, 0))

        for i, img_arr in enumerate(morph_images):
            col = i % self.ATLAS_COLS
            row = i // self.ATLAS_COLS
            tile = Image.fromarray(img_arr).resize((self.TILE_SIZE, self.TILE_SIZE))
            atlas.paste(tile, (col * self.TILE_SIZE, row * self.TILE_SIZE))

        atlas.save(output_path, "WEBP", quality=85)
        print(f"[INFO] Atlas saved: {output_path} ({atlas_w}x{atlas_h})")

    def _save_uv_maps(self, uv_maps: list[list[list[float]]], output_path: Path):
        """Save UV maps as JSON."""
        with open(output_path, "w") as f:
            json.dump(uv_maps, f)
        print(f"[INFO] UV maps saved: {output_path}")
