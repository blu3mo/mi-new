/**
 * Session state management hook.
 */
import { useState, useCallback } from "react";

const API_BASE = "";

export interface SessionState {
  sessionId: string | null;
  userId: string | null;
  state: "idle" | "waiting" | "capturing" | "generating" | "ready" | "active" | "complete";
  userCount: number;
  morphData: MorphData | null;
  error: string | null;
}

export interface MorphData {
  sprite_url: string;
  uv_map_url: string;
  capture_a_url: string;
  capture_b_url: string;
  num_frames: number;
  tile_size: number;
  atlas_cols: number;
  atlas_rows: number;
}

export function useSession() {
  const [session, setSession] = useState<SessionState>({
    sessionId: null,
    userId: null,
    state: "idle",
    userCount: 0,
    morphData: null,
    error: null,
  });

  const createSession = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/sessions`, { method: "POST" });
      const data = await res.json();
      const joinRes = await fetch(`${API_BASE}/api/sessions/${data.session_id}/join`, {
        method: "POST",
      });
      const joinData = await joinRes.json();
      setSession((s) => ({
        ...s,
        sessionId: data.session_id,
        userId: joinData.user_id,
        state: "waiting",
        userCount: 1,
      }));
      return { sessionId: data.session_id, userId: joinData.user_id };
    } catch (e) {
      setSession((s) => ({ ...s, error: "セッション作成に失敗しました" }));
      return null;
    }
  }, []);

  const joinSession = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/sessions/${sessionId}/join`, {
        method: "POST",
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || "参加できません");
      }
      const data = await res.json();
      setSession((s) => ({
        ...s,
        sessionId,
        userId: data.user_id,
        state: "waiting",
      }));
      return { sessionId, userId: data.user_id };
    } catch (e: any) {
      setSession((s) => ({ ...s, error: e.message }));
      return null;
    }
  }, []);

  const uploadCapture = useCallback(
    async (blob: Blob) => {
      if (!session.sessionId || !session.userId) return false;
      try {
        const formData = new FormData();
        formData.append("file", blob, "capture.jpg");
        const res = await fetch(
          `${API_BASE}/api/sessions/${session.sessionId}/capture/${session.userId}`,
          { method: "POST", body: formData }
        );
        if (!res.ok) throw new Error("アップロード失敗");
        const data = await res.json();
        setSession((s) => ({ ...s, state: data.all_captured ? "generating" : "capturing" }));
        return data.all_captured;
      } catch (e: any) {
        setSession((s) => ({ ...s, error: e.message }));
        return false;
      }
    },
    [session.sessionId, session.userId]
  );

  const generateMorph = useCallback(async () => {
    if (!session.sessionId) return false;
    try {
      setSession((s) => ({ ...s, state: "generating" }));
      const res = await fetch(
        `${API_BASE}/api/sessions/${session.sessionId}/generate`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error("生成失敗");
      const morphData = await res.json();
      setSession((s) => ({ ...s, state: "ready", morphData }));
      return true;
    } catch (e: any) {
      setSession((s) => ({ ...s, error: e.message }));
      return false;
    }
  }, [session.sessionId]);

  const fetchMorphData = useCallback(async () => {
    if (!session.sessionId) return false;
    try {
      const res = await fetch(`${API_BASE}/api/sessions/${session.sessionId}/morph`);
      if (!res.ok) return false;
      const morphData = await res.json();
      setSession((s) => ({ ...s, state: "ready", morphData }));
      return true;
    } catch {
      return false;
    }
  }, [session.sessionId]);

  const setState = useCallback((state: SessionState["state"]) => {
    setSession((s) => ({ ...s, state }));
  }, []);

  const setUserCount = useCallback((count: number) => {
    setSession((s) => ({ ...s, userCount: count }));
  }, []);

  return {
    session,
    createSession,
    joinSession,
    uploadCapture,
    generateMorph,
    fetchMorphData,
    setState,
    setUserCount,
  };
}
