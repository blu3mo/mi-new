"""Session management REST API."""
import uuid
import time
import asyncio
from pathlib import Path

from fastapi import APIRouter, UploadFile, File, HTTPException, Request
from fastapi.responses import JSONResponse

router = APIRouter()

# In-memory session store
sessions: dict[str, dict] = {}


@router.post("/sessions")
async def create_session():
    """Create a new morphing session."""
    session_id = str(uuid.uuid4())[:8]
    sessions[session_id] = {
        "id": session_id,
        "created_at": time.time(),
        "users": {},
        "state": "waiting",  # waiting -> capturing -> generating -> ready -> active -> complete
    }
    return {"session_id": session_id}


@router.get("/sessions/{session_id}")
async def get_session(session_id: str):
    """Get session state."""
    session = sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return {
        "id": session["id"],
        "state": session["state"],
        "user_count": len(session["users"]),
        "users": {
            uid: {"captured": u.get("captured", False)}
            for uid, u in session["users"].items()
        },
    }


@router.post("/sessions/{session_id}/join")
async def join_session(session_id: str):
    """Join a session as a new user."""
    session = sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if len(session["users"]) >= 2:
        raise HTTPException(status_code=400, detail="Session is full")
    user_id = str(uuid.uuid4())[:8]
    session["users"][user_id] = {"captured": False}
    return {"user_id": user_id, "session_id": session_id}


@router.post("/sessions/{session_id}/capture/{user_id}")
async def capture_face(
    session_id: str,
    user_id: str,
    request: Request,
    file: UploadFile = File(...),
):
    """Upload a face capture image for GAN inversion."""
    session = sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if user_id not in session["users"]:
        raise HTTPException(status_code=404, detail="User not found in session")

    morph_service = request.app.state.morph_service
    upload_dir: Path = morph_service.upload_dir

    # Save uploaded image
    image_path = upload_dir / f"{session_id}_{user_id}.jpg"
    content = await file.read()
    image_path.write_bytes(content)

    # Run GAN inversion
    latent = await morph_service.invert(session_id, user_id, image_path)

    session["users"][user_id]["captured"] = True
    session["users"][user_id]["latent"] = latent
    session["users"][user_id]["image_path"] = str(image_path)

    # Check if both users have captured
    captured_users = [uid for uid, u in session["users"].items() if u.get("captured")]
    if len(captured_users) == 2:
        session["state"] = "generating"

    return {
        "status": "ok",
        "user_id": user_id,
        "all_captured": len(captured_users) == 2,
    }


@router.post("/sessions/{session_id}/generate")
async def generate_morph(session_id: str, request: Request):
    """Generate morph images from two captured faces."""
    session = sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    captured_users = [uid for uid, u in session["users"].items() if u.get("captured")]
    if len(captured_users) != 2:
        raise HTTPException(status_code=400, detail="Need 2 captured faces")

    morph_service = request.app.state.morph_service
    user_a, user_b = captured_users

    result = await morph_service.generate_morph(
        session_id=session_id,
        image_a_path=Path(session["users"][user_a]["image_path"]),
        image_b_path=Path(session["users"][user_b]["image_path"]),
        latent_a=session["users"][user_a].get("latent"),
        latent_b=session["users"][user_b].get("latent"),
    )

    session["state"] = "ready"
    session["morph_result"] = result

    return result


@router.get("/sessions/{session_id}/morph")
async def get_morph_data(session_id: str):
    """Get morph data (sprite URL + UV map) for a session."""
    session = sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    result = session.get("morph_result")
    if not result:
        raise HTTPException(status_code=400, detail="Morph not generated yet")

    return result
