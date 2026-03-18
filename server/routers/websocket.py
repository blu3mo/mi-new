"""WebSocket relay for expression parameters and session events."""
import json
import asyncio
from fastapi import WebSocket, WebSocketDisconnect


class ConnectionManager:
    """Manages WebSocket connections per session."""

    def __init__(self):
        # session_id -> {user_id: WebSocket}
        self.sessions: dict[str, dict[str, WebSocket]] = {}

    async def connect(self, websocket: WebSocket, session_id: str, user_id: str):
        await websocket.accept()
        if session_id not in self.sessions:
            self.sessions[session_id] = {}
        self.sessions[session_id][user_id] = websocket

        # Notify others in session
        await self.broadcast_json(session_id, {
            "type": "user_joined",
            "user_id": user_id,
            "user_count": len(self.sessions[session_id]),
        }, exclude=user_id)

    def disconnect(self, session_id: str, user_id: str):
        if session_id in self.sessions:
            self.sessions[session_id].pop(user_id, None)
            if not self.sessions[session_id]:
                del self.sessions[session_id]

    async def relay_binary(self, session_id: str, data: bytes, sender_id: str):
        """Relay binary expression data to other users in the session."""
        if session_id not in self.sessions:
            return
        for uid, ws in self.sessions[session_id].items():
            if uid != sender_id:
                try:
                    await ws.send_bytes(data)
                except Exception:
                    pass

    async def broadcast_json(self, session_id: str, data: dict, exclude: str | None = None):
        """Broadcast JSON event to all users in session."""
        if session_id not in self.sessions:
            return
        msg = json.dumps(data)
        for uid, ws in self.sessions[session_id].items():
            if uid != exclude:
                try:
                    await ws.send_text(msg)
                except Exception:
                    pass

    async def send_to_user(self, session_id: str, user_id: str, data: dict):
        """Send JSON to a specific user."""
        ws = self.sessions.get(session_id, {}).get(user_id)
        if ws:
            try:
                await ws.send_text(json.dumps(data))
            except Exception:
                pass


manager = ConnectionManager()


async def websocket_endpoint(websocket: WebSocket, session_id: str):
    # Extract user_id from query params
    user_id = websocket.query_params.get("user_id", "unknown")
    await manager.connect(websocket, session_id, user_id)
    try:
        while True:
            message = await websocket.receive()
            if "bytes" in message and message["bytes"]:
                # Binary: expression parameters — relay to others
                await manager.relay_binary(session_id, message["bytes"], user_id)
            elif "text" in message and message["text"]:
                # JSON: session control events — broadcast
                try:
                    data = json.loads(message["text"])
                    data["from_user"] = user_id
                    await manager.broadcast_json(session_id, data, exclude=user_id)
                except json.JSONDecodeError:
                    pass
    except WebSocketDisconnect:
        manager.disconnect(session_id, user_id)
        await manager.broadcast_json(session_id, {
            "type": "user_left",
            "user_id": user_id,
        })
