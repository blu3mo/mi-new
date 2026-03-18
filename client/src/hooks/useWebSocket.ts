/**
 * WebSocket connection hook for expression parameter relay.
 */
import { useEffect, useRef, useCallback, useState } from "react";

export interface WSMessage {
  type: string;
  [key: string]: any;
}

export function useWebSocket(
  sessionId: string | null,
  userId: string | null,
  onBinaryMessage?: (data: ArrayBuffer) => void,
  onJsonMessage?: (msg: WSMessage) => void
) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);
  const reconnectTimerRef = useRef<number>();

  const connect = useCallback(() => {
    if (!sessionId || !userId) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.host;
    const url = `${protocol}//${host}/ws/sessions/${sessionId}?user_id=${userId}`;

    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";

    ws.onopen = () => {
      setConnected(true);
      console.log("[WS] Connected");
    };

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        onBinaryMessage?.(event.data);
      } else {
        try {
          const msg = JSON.parse(event.data);
          onJsonMessage?.(msg);
        } catch {}
      }
    };

    ws.onclose = () => {
      setConnected(false);
      console.log("[WS] Disconnected, reconnecting...");
      reconnectTimerRef.current = window.setTimeout(connect, 2000);
    };

    ws.onerror = () => {
      ws.close();
    };

    wsRef.current = ws;
  }, [sessionId, userId, onBinaryMessage, onJsonMessage]);

  useEffect(() => {
    connect();
    return () => {
      clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const sendBinary = useCallback((data: ArrayBuffer) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(data);
    }
  }, []);

  const sendJson = useCallback((data: WSMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(data));
    }
  }, []);

  return { connected, sendBinary, sendJson };
}
