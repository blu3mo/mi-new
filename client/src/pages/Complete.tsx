/**
 * Complete page — Post-experience summary and feedback.
 */
import { useNavigate, useParams } from "react-router-dom";
import { useState } from "react";

export default function Complete() {
  const navigate = useNavigate();
  const { sessionId } = useParams();
  const [feedback, setFeedback] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);

  const questions = [
    { key: "enjoyment", label: "体験を楽しめましたか？" },
    { key: "self_change", label: "自分の顔が変化したと感じましたか？" },
    { key: "partner_change", label: "相手の顔が変化したと感じましたか？" },
    { key: "closeness", label: "親密感に変化はありましたか？" },
  ];

  const handleRate = (key: string, value: number) => {
    setFeedback((f) => ({ ...f, [key]: value }));
  };

  const handleSubmit = () => {
    // In a real implementation, this would POST to the server
    console.log("Feedback:", { sessionId, ...feedback });
    setSubmitted(true);
  };

  const handleRestart = () => {
    navigate("/");
  };

  return (
    <div className="flex flex-col items-center justify-center h-full gap-8 p-8 max-w-lg mx-auto">
      <h2 className="text-2xl font-bold">体験完了</h2>

      {!submitted ? (
        <>
          <p className="text-neutral-400 text-sm text-center">
            体験についてフィードバックをお聞かせください（任意）
          </p>

          <div className="w-full space-y-6">
            {questions.map(({ key, label }) => (
              <div key={key} className="space-y-2">
                <p className="text-sm">{label}</p>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <button
                      key={n}
                      onClick={() => handleRate(key, n)}
                      className={`flex-1 py-2 rounded text-sm transition-colors ${
                        feedback[key] === n
                          ? "bg-white text-black"
                          : "bg-neutral-800 text-neutral-400 hover:bg-neutral-700"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-xs text-neutral-600">
                  <span>全くそう思わない</span>
                  <span>非常にそう思う</span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-4">
            <button
              onClick={handleSubmit}
              className="px-6 py-3 bg-white text-black rounded-xl font-medium
                         hover:bg-neutral-200 transition-colors"
            >
              送信
            </button>
            <button
              onClick={handleRestart}
              className="px-6 py-3 bg-neutral-800 rounded-xl font-medium
                         hover:bg-neutral-700 transition-colors"
            >
              スキップ
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-neutral-400">ありがとうございました！</p>
          <button
            onClick={handleRestart}
            className="px-8 py-3 bg-white text-black rounded-xl font-medium
                       hover:bg-neutral-200 transition-colors"
          >
            もう一度体験する
          </button>
        </>
      )}
    </div>
  );
}
