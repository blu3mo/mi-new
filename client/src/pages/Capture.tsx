/**
 * Capture page — Face capture with quality validation.
 */
import { useState, useRef, useEffect, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useSession } from "../hooks/useSession";
import { useWebSocket } from "../hooks/useWebSocket";
import { initFaceTracker, detectFace, checkFaceQuality } from "../core/face-tracker";
import { analyzeFrameQuality, captureFrame } from "../lib/capture-quality";

export default function Capture() {
  const navigate = useNavigate();
  const { sessionId } = useParams();
  const { session, uploadCapture, generateMorph, setState, joinSession } = useSession();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [faceIssues, setFaceIssues] = useState<string[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [captured, setCaptured] = useState(false);
  const [waitingForPartner, setWaitingForPartner] = useState(false);
  const [generating, setGenerating] = useState(false);
  const animRef = useRef<number>();

  // Ensure we have a session
  useEffect(() => {
    if (!session.sessionId && sessionId) {
      joinSession(sessionId);
    }
  }, [session.sessionId, sessionId, joinSession]);

  // WebSocket for partner events
  const { sendJson } = useWebSocket(
    session.sessionId || sessionId || null,
    session.userId,
    undefined,
    async (msg) => {
      if (msg.type === "capture_ready" || msg.type === "both_captured") {
        // Partner has captured, try to generate
        setWaitingForPartner(false);
        setGenerating(true);
        const ok = await generateMorph();
        if (ok) {
          navigate(`/session/${sessionId}/experience`);
        }
      }
      if (msg.type === "morph_ready") {
        navigate(`/session/${sessionId}/experience`);
      }
    }
  );

  // Init camera + face tracker
  useEffect(() => {
    let stream: MediaStream | null = null;

    async function setup() {
      await initFaceTracker();
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }
    }
    setup().catch((e) => console.error("Camera setup failed:", e));

    return () => {
      stream?.getTracks().forEach((t) => t.stop());
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, []);

  // Face tracking loop
  useEffect(() => {
    if (!cameraReady || captured) return;

    function tick() {
      const video = videoRef.current;
      if (!video || video.readyState < 2) {
        animRef.current = requestAnimationFrame(tick);
        return;
      }

      const result = detectFace(video, performance.now());
      if (result) {
        const issues = checkFaceQuality(result, video.videoWidth, video.videoHeight);
        setFaceIssues(issues);

        // Draw face guide overlay
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext("2d")!;
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          // Draw oval guide
          const cx = canvas.width / 2;
          const cy = canvas.height / 2;
          const rx = canvas.width * 0.25;
          const ry = canvas.height * 0.38;

          ctx.strokeStyle = issues.length === 0 ? "#4ade80" : "#facc15";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        setFaceIssues(["顔が検出されません"]);
      }

      animRef.current = requestAnimationFrame(tick);
    }
    animRef.current = requestAnimationFrame(tick);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [cameraReady, captured]);

  const handleCapture = useCallback(async () => {
    if (!videoRef.current || faceIssues.length > 0) return;
    setCapturing(true);

    const blob = captureFrame(videoRef.current);
    const allCaptured = await uploadCapture(blob);

    setCaptured(true);
    setCapturing(false);

    // Notify partner
    sendJson({ type: "capture_ready" });

    if (allCaptured) {
      setGenerating(true);
      const ok = await generateMorph();
      if (ok) {
        sendJson({ type: "morph_ready" });
        navigate(`/session/${sessionId}/experience`);
      }
    } else {
      setWaitingForPartner(true);
    }
  }, [faceIssues, uploadCapture, generateMorph, sendJson, sessionId, navigate]);

  return (
    <div className="flex flex-col items-center justify-center h-full gap-4 p-4">
      <h2 className="text-xl font-semibold">顔をキャプチャ</h2>

      <div className="relative w-full max-w-md aspect-[4/3] bg-black rounded-xl overflow-hidden">
        <video
          ref={videoRef}
          className="absolute inset-0 w-full h-full object-cover"
          style={{ transform: "scaleX(-1)" }}
          playsInline
          muted
        />
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full"
          style={{ transform: "scaleX(-1)" }}
        />

        {captured && (
          <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
            {generating ? (
              <div className="flex flex-col items-center gap-3">
                <div className="animate-spin w-8 h-8 border-2 border-white border-t-transparent rounded-full" />
                <p className="text-sm">モーフ画像を生成中...</p>
              </div>
            ) : waitingForPartner ? (
              <div className="flex flex-col items-center gap-3">
                <div className="animate-pulse w-3 h-3 bg-green-400 rounded-full" />
                <p className="text-sm">相手のキャプチャを待っています...</p>
              </div>
            ) : (
              <p className="text-green-400">キャプチャ完了</p>
            )}
          </div>
        )}
      </div>

      {/* Quality indicators */}
      {!captured && (
        <div className="min-h-[2rem]">
          {faceIssues.length > 0 ? (
            <ul className="text-yellow-400 text-sm space-y-1">
              {faceIssues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          ) : cameraReady ? (
            <p className="text-green-400 text-sm">準備完了</p>
          ) : (
            <p className="text-neutral-400 text-sm">カメラを起動中...</p>
          )}
        </div>
      )}

      {!captured && (
        <button
          onClick={handleCapture}
          disabled={faceIssues.length > 0 || !cameraReady || capturing}
          className="px-8 py-3 bg-white text-black rounded-xl font-medium
                     disabled:opacity-30 disabled:cursor-not-allowed
                     hover:bg-neutral-200 transition-colors"
        >
          {capturing ? "キャプチャ中..." : "キャプチャ"}
        </button>
      )}
    </div>
  );
}
