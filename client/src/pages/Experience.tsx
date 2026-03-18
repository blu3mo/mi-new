/**
 * Experience page — The core morphing experience.
 * Side-by-side display of self and partner morph faces.
 */
import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useSession } from "../hooks/useSession";
import { useWebSocket } from "../hooks/useWebSocket";
import { useMorphLevel } from "../hooks/useMorphLevel";
import { initFaceTracker, detectFace } from "../core/face-tracker";
import { MorphRenderer } from "../core/morph-renderer";
import { ExpressionInterpolator, reconstructMesh } from "../core/remote-face";
import { encodeExpression, decodeExpression } from "../lib/expression-codec";
import { loadAtlas } from "../core/texture-atlas";

export default function Experience() {
  const navigate = useNavigate();
  const { sessionId } = useParams();
  const { session, fetchMorphData } = useSession();
  const morphLevel = useMorphLevel(0.02); // 2%/sec

  const videoRef = useRef<HTMLVideoElement>(null);
  const myCanvasRef = useRef<HTMLCanvasElement>(null);
  const partnerCanvasRef = useRef<HTMLCanvasElement>(null);
  const myRendererRef = useRef<MorphRenderer | null>(null);
  const partnerRendererRef = useRef<MorphRenderer | null>(null);
  const interpolatorRef = useRef(new ExpressionInterpolator());
  const animRef = useRef<number>();

  const [loading, setLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(0);
  const [showSlider, setShowSlider] = useState(false);
  const [started, setStarted] = useState(false);

  // Handle incoming expression data
  const onBinaryMessage = useCallback((data: ArrayBuffer) => {
    const expr = decodeExpression(data);
    interpolatorRef.current.onReceive(
      expr.blendshapes,
      {
        pitch: expr.headPose[0] ?? 0,
        yaw: expr.headPose[1] ?? 0,
        roll: expr.headPose[2] ?? 0,
        tx: expr.headPose[3] ?? 0,
        ty: expr.headPose[4] ?? 0,
        tz: expr.headPose[5] ?? 0,
      }
    );
  }, []);

  const { sendBinary, sendJson } = useWebSocket(
    session.sessionId || sessionId || null,
    session.userId,
    onBinaryMessage,
    (msg) => {
      if (msg.type === "start") {
        morphLevel.start();
        setStarted(true);
      }
      if (msg.type === "end") {
        navigate(`/session/${sessionId}/complete`);
      }
    }
  );

  // Load morph data + init renderers
  useEffect(() => {
    let cancelled = false;

    async function init() {
      // Fetch morph data from server
      let morphData = session.morphData;
      if (!morphData) {
        const ok = await fetchMorphData();
        if (!ok || cancelled) return;
        morphData = session.morphData;
      }
      if (!morphData || cancelled) return;

      // Load atlas + UV maps
      const atlas = await loadAtlas(
        {
          spriteUrl: morphData.sprite_url,
          uvMapUrl: morphData.uv_map_url,
          numFrames: morphData.num_frames,
          tileSize: morphData.tile_size,
          atlasCols: morphData.atlas_cols,
          atlasRows: morphData.atlas_rows,
        },
        setLoadProgress
      );
      if (cancelled) return;

      // Init face tracker
      await initFaceTracker();
      if (cancelled) return;

      // Init camera
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      // Init my renderer (shows my face morphing toward partner)
      if (myCanvasRef.current) {
        myRendererRef.current = new MorphRenderer({
          canvas: myCanvasRef.current,
          atlasUrl: morphData.sprite_url,
          captureUrl: morphData.capture_a_url,
          uvMaps: atlas.uvMaps,
          tileSize: morphData.tile_size,
          atlasCols: morphData.atlas_cols,
          atlasRows: morphData.atlas_rows,
          numFrames: morphData.num_frames,
        });
        myRendererRef.current.setCameraVideo(videoRef.current!);
        myRendererRef.current.setSize(
          myCanvasRef.current.clientWidth,
          myCanvasRef.current.clientHeight
        );
      }

      // Init partner renderer (shows partner face morphing toward me)
      if (partnerCanvasRef.current) {
        partnerRendererRef.current = new MorphRenderer({
          canvas: partnerCanvasRef.current,
          atlasUrl: morphData.sprite_url,
          captureUrl: morphData.capture_b_url,
          uvMaps: atlas.uvMaps,
          tileSize: morphData.tile_size,
          atlasCols: morphData.atlas_cols,
          atlasRows: morphData.atlas_rows,
          numFrames: morphData.num_frames,
        });
        partnerRendererRef.current.setSize(
          partnerCanvasRef.current.clientWidth,
          partnerCanvasRef.current.clientHeight
        );
      }

      setLoading(false);
    }

    init();

    return () => {
      cancelled = true;
      const video = videoRef.current;
      if (video?.srcObject) {
        (video.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
      }
    };
  }, [session.morphData, fetchMorphData]);

  // Rendering loop
  useEffect(() => {
    if (loading) return;

    let lastSendTime = 0;
    const SEND_INTERVAL = 1000 / 30; // 30fps

    function render() {
      const video = videoRef.current;
      if (!video || video.readyState < 2) {
        animRef.current = requestAnimationFrame(render);
        return;
      }

      const now = performance.now();

      // Detect my face
      const faceResult = detectFace(video, now);

      // Render my morph face
      if (faceResult && myRendererRef.current) {
        myRendererRef.current.render(faceResult.landmarks, morphLevel.level);

        // Send expression to partner at 30fps
        if (now - lastSendTime > SEND_INTERVAL) {
          lastSendTime = now;
          const weights = faceResult.blendshapes.map((b) => b.score);
          const headPose = faceResult.transformationMatrix.length >= 16
            ? extractPoseFromMatrix(faceResult.transformationMatrix)
            : [0, 0, 0, 0, 0, 0];

          sendBinary(
            encodeExpression({
              userId: 0,
              timestamp: now & 0xffffffff,
              blendshapes: weights,
              headPose,
            })
          );
        }
      }

      // Render partner's morph face
      const partnerExpr = interpolatorRef.current.get(now);
      if (partnerExpr && partnerRendererRef.current) {
        const partnerLandmarks = reconstructMesh(partnerExpr.weights, partnerExpr.pose);
        // Partner's morph goes in reverse direction (1 - level)
        partnerRendererRef.current.render(partnerLandmarks, 1 - morphLevel.level);
      }

      animRef.current = requestAnimationFrame(render);
    }

    animRef.current = requestAnimationFrame(render);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [loading, morphLevel.level, sendBinary]);

  // Handle morph completion
  useEffect(() => {
    if (morphLevel.phase === "done") {
      sendJson({ type: "end" });
      navigate(`/session/${sessionId}/complete`);
    }
  }, [morphLevel.phase, sendJson, sessionId, navigate]);

  const handleStart = () => {
    morphLevel.start();
    setStarted(true);
    sendJson({ type: "start" });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <div className="w-48 h-2 bg-neutral-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-white rounded-full transition-all duration-300"
            style={{ width: `${loadProgress}%` }}
          />
        </div>
        <p className="text-neutral-400 text-sm">モーフデータを読み込み中... {loadProgress}%</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full bg-neutral-900">
      {/* Hidden video element */}
      <video ref={videoRef} className="hidden" playsInline muted />

      {/* Side-by-side face display */}
      <div className="flex-1 flex flex-col sm:flex-row gap-1 p-2">
        {/* My face */}
        <div className="flex-1 relative bg-neutral-800 rounded-lg overflow-hidden">
          <canvas
            ref={myCanvasRef}
            className="w-full h-full"
            width={512}
            height={512}
          />
          <div className="absolute bottom-2 left-2 text-xs text-neutral-500 bg-black/50 px-2 py-1 rounded">
            自分
          </div>
        </div>

        {/* Partner's face */}
        <div className="flex-1 relative bg-neutral-800 rounded-lg overflow-hidden">
          <canvas
            ref={partnerCanvasRef}
            className="w-full h-full"
            width={512}
            height={512}
          />
          <div className="absolute bottom-2 left-2 text-xs text-neutral-500 bg-black/50 px-2 py-1 rounded">
            相手
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="p-4 space-y-3">
        {/* Progress bar */}
        <div className="w-full h-1.5 bg-neutral-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-blue-500 to-purple-500 rounded-full transition-all"
            style={{ width: `${morphLevel.level * 100}%` }}
          />
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs text-neutral-500">
            {Math.round(morphLevel.level * 100)}%
            {morphLevel.phase === "reverse" && " (戻り中)"}
          </span>

          {!started ? (
            <button
              onClick={handleStart}
              className="px-6 py-2 bg-white text-black rounded-lg font-medium
                         hover:bg-neutral-200 transition-colors"
            >
              開始
            </button>
          ) : (
            <button
              onClick={morphLevel.running ? morphLevel.pause : morphLevel.resume}
              className="px-4 py-2 bg-neutral-700 rounded-lg text-sm
                         hover:bg-neutral-600 transition-colors"
            >
              {morphLevel.running ? "一時停止" : "再開"}
            </button>
          )}

          <button
            onClick={() => setShowSlider(!showSlider)}
            className="text-xs text-neutral-500 hover:text-neutral-300"
          >
            手動制御
          </button>
        </div>

        {/* Manual slider */}
        {showSlider && (
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(morphLevel.level * 100)}
            onChange={(e) => {
              morphLevel.pause();
              morphLevel.setLevel(parseInt(e.target.value) / 100);
            }}
            className="w-full"
          />
        )}
      </div>
    </div>
  );
}

/** Extract pitch/yaw/roll/tx/ty/tz from a 4x4 transformation matrix. */
function extractPoseFromMatrix(m: number[]): number[] {
  const yaw = Math.atan2(m[8], m[10]) * (180 / Math.PI);
  const pitch = Math.asin(-Math.max(-1, Math.min(1, m[9]))) * (180 / Math.PI);
  const roll = Math.atan2(m[1], m[5]) * (180 / Math.PI);
  return [pitch, yaw, roll, m[12] ?? 0, m[13] ?? 0, m[14] ?? 0];
}
