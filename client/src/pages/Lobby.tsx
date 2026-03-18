/**
 * Lobby page — Create or join a morphing session.
 */
import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { useSession } from "../hooks/useSession";
import { useWebSocket } from "../hooks/useWebSocket";

export default function Lobby() {
  const navigate = useNavigate();
  const { sessionId: paramSessionId } = useParams();
  const { session, createSession, joinSession, setUserCount } = useSession();
  const [shareUrl, setShareUrl] = useState("");
  const [joining, setJoining] = useState(false);

  // WebSocket to detect when partner joins
  const { connected } = useWebSocket(
    session.sessionId,
    session.userId,
    undefined,
    (msg) => {
      if (msg.type === "user_joined") {
        setUserCount(msg.user_count ?? 2);
      }
    }
  );

  // Auto-join if session ID in URL
  useEffect(() => {
    if (paramSessionId && !session.sessionId) {
      setJoining(true);
      joinSession(paramSessionId).then((result) => {
        setJoining(false);
        if (result) {
          navigate(`/session/${paramSessionId}/capture`);
        }
      });
    }
  }, [paramSessionId, session.sessionId, joinSession, navigate]);

  // Navigate to capture when both users are connected
  useEffect(() => {
    if (session.userCount >= 2 && session.sessionId) {
      navigate(`/session/${session.sessionId}/capture`);
    }
  }, [session.userCount, session.sessionId, navigate]);

  const handleCreate = async () => {
    const result = await createSession();
    if (result) {
      const url = `${window.location.origin}/session/${result.sessionId}`;
      setShareUrl(url);
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareUrl);
  };

  if (joining) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <div className="animate-spin w-8 h-8 border-2 border-white border-t-transparent rounded-full" />
        <p className="text-neutral-400">セッションに参加中...</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full gap-8 p-8">
      <h1 className="text-3xl font-bold tracking-tight">Morphing Identity</h1>
      <p className="text-neutral-400 text-center max-w-md">
        2人の顔がゆっくり溶け合い、入れ替わる体験。
        <br />
        カメラとブラウザだけで動作します。
      </p>

      {!session.sessionId ? (
        <button
          onClick={handleCreate}
          className="px-8 py-4 bg-white text-black rounded-xl text-lg font-medium
                     hover:bg-neutral-200 transition-colors"
        >
          体験を始める
        </button>
      ) : (
        <div className="flex flex-col items-center gap-6">
          <div className="bg-white p-4 rounded-2xl">
            <QRCodeSVG value={shareUrl} size={200} />
          </div>

          <div className="flex items-center gap-2">
            <input
              readOnly
              value={shareUrl}
              className="bg-neutral-800 text-neutral-300 px-4 py-2 rounded-lg text-sm w-64 truncate"
            />
            <button
              onClick={handleCopyLink}
              className="px-4 py-2 bg-neutral-700 rounded-lg text-sm hover:bg-neutral-600 transition-colors"
            >
              コピー
            </button>
          </div>

          <div className="flex items-center gap-3 text-neutral-400">
            <div className="animate-pulse w-2 h-2 bg-green-400 rounded-full" />
            <span>相手の接続を待っています...</span>
            {connected && <span className="text-green-400 text-xs">(WS接続済み)</span>}
          </div>
        </div>
      )}

      {session.error && (
        <p className="text-red-400 text-sm">{session.error}</p>
      )}
    </div>
  );
}
