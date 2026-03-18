# Morphing Identity Web

2人のユーザーの顔がリアルタイムでゆっくり溶け合い、最終的に入れ替わるWeb体験。

Based on: Shimizu, Naruse, Nishida, Kasahara — CHI '23

## Quick Start

```bash
# 1. Install dependencies
make setup

# 2. (Optional) Download MediaPipe model for server-side UV computation
make download-models

# 3. Run in development mode
make dev
```

Open http://localhost:5173 in your browser.

## Docker

```bash
docker compose up --build
```

## Architecture

```
Client (Browser)          Server (Python)
├─ MediaPipe Face Mesh    ├─ FastAPI REST API
├─ Three.js WebGL         ├─ WebSocket relay
├─ Expression codec       ├─ GAN Inversion (ReStyle)
└─ React UI               ├─ Morph generation (StyleGAN2)
                          └─ UV pre-computation (MediaPipe)
```

### How it works

1. Two users join a session via shared URL/QR code
2. Each user captures their face (quality-validated)
3. Server generates 101 morph images interpolating between the two faces
4. Client renders morph textures mapped to real-time face mesh via WebGL
5. Expression parameters are exchanged at 30fps over WebSocket (~121 bytes/frame)
6. Morph level auto-progresses: 0% → 100% → 0% over ~100 seconds

### GPU Modes

- **`USE_GPU=0`** (default): CPU-based cross-dissolve morphing. Works everywhere, lower quality.
- **`USE_GPU=1`**: StyleGAN2 latent space interpolation. Requires GPU + model weights. Much higher quality.

## Tech Stack

| Component | Technology |
|-----------|-----------|
| Client Framework | Vite + React 19 + TypeScript |
| Face Tracking | MediaPipe Face Landmarker (WASM/WebGL) |
| 3D Rendering | Three.js (custom GLSL shaders) |
| Communication | WebSocket (binary expression data) |
| Server API | FastAPI (Python 3.12) |
| Morph Generation | StyleGAN2-ADA / CPU cross-dissolve fallback |
| GAN Inversion | ReStyle encoder |
