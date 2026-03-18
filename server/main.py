"""Morphing Identity — FastAPI Server"""
import os
import uuid
import time
import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, UploadFile, File, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware

from routers.session import router as session_router
from routers.websocket import manager, websocket_endpoint
from services.morph_generator import MorphGeneratorService

UPLOAD_DIR = Path("uploads")
GENERATED_DIR = Path("generated")

@asynccontextmanager
async def lifespan(app: FastAPI):
    UPLOAD_DIR.mkdir(exist_ok=True)
    GENERATED_DIR.mkdir(exist_ok=True)
    app.state.morph_service = MorphGeneratorService(
        upload_dir=UPLOAD_DIR,
        generated_dir=GENERATED_DIR,
        use_gpu=os.environ.get("USE_GPU", "0") == "1",
    )
    yield

app = FastAPI(title="Morphing Identity Server", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(session_router, prefix="/api")

# Serve generated files
app.mount("/generated", StaticFiles(directory="generated"), name="generated")

@app.websocket("/ws/sessions/{session_id}")
async def ws_endpoint(websocket: WebSocket, session_id: str):
    await websocket_endpoint(websocket, session_id)

@app.get("/health")
async def health():
    return {"status": "ok"}
