/**
 * Morph level auto-progression hook.
 * Default: 2%/sec → 50s to complete → reverse → 100s total cycle.
 */
import { useState, useRef, useCallback, useEffect } from "react";

export interface MorphLevelState {
  level: number;      // 0.0 to 1.0
  direction: 1 | -1;
  running: boolean;
  phase: "forward" | "reverse" | "done";
}

export function useMorphLevel(ratePerSecond = 0.02) {
  const [state, setState] = useState<MorphLevelState>({
    level: 0,
    direction: 1,
    running: false,
    phase: "forward",
  });
  const rafRef = useRef<number>();
  const lastTimeRef = useRef<number>(0);

  const tick = useCallback(() => {
    const now = performance.now();
    const dt = lastTimeRef.current ? (now - lastTimeRef.current) / 1000 : 0;
    lastTimeRef.current = now;

    setState((s) => {
      if (!s.running) return s;

      let newLevel = s.level + s.direction * ratePerSecond * dt;
      let newDirection = s.direction;
      let newPhase = s.phase;

      if (newLevel >= 1.0) {
        newLevel = 1.0;
        newDirection = -1;
        newPhase = "reverse";
      } else if (newLevel <= 0.0 && s.phase === "reverse") {
        newLevel = 0.0;
        return { ...s, level: newLevel, running: false, phase: "done", direction: 1 };
      }

      return {
        ...s,
        level: newLevel,
        direction: newDirection as 1 | -1,
        phase: newPhase as "forward" | "reverse",
      };
    });

    rafRef.current = requestAnimationFrame(tick);
  }, [ratePerSecond]);

  const start = useCallback(() => {
    lastTimeRef.current = performance.now();
    setState((s) => ({ ...s, running: true, phase: "forward", direction: 1 }));
  }, []);

  const pause = useCallback(() => {
    setState((s) => ({ ...s, running: false }));
  }, []);

  const resume = useCallback(() => {
    lastTimeRef.current = performance.now();
    setState((s) => ({ ...s, running: true }));
  }, []);

  const setLevel = useCallback((level: number) => {
    setState((s) => ({ ...s, level: Math.max(0, Math.min(1, level)) }));
  }, []);

  const reset = useCallback(() => {
    setState({ level: 0, direction: 1, running: false, phase: "forward" });
  }, []);

  useEffect(() => {
    if (state.running) {
      rafRef.current = requestAnimationFrame(tick);
    }
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [state.running, tick]);

  return { ...state, start, pause, resume, setLevel, reset };
}
