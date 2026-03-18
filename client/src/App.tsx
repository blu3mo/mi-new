import { Routes, Route } from "react-router-dom";
import Lobby from "./pages/Lobby";
import Capture from "./pages/Capture";
import Experience from "./pages/Experience";
import Complete from "./pages/Complete";

export default function App() {
  return (
    <div className="h-full w-full flex flex-col items-center justify-center bg-neutral-900">
      <Routes>
        <Route path="/" element={<Lobby />} />
        <Route path="/session/:sessionId" element={<Lobby />} />
        <Route path="/session/:sessionId/capture" element={<Capture />} />
        <Route path="/session/:sessionId/experience" element={<Experience />} />
        <Route path="/session/:sessionId/complete" element={<Complete />} />
      </Routes>
    </div>
  );
}
