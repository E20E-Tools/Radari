import { useEffect, useRef, useState } from "react";

/** Counts up/down to `value` (600 ms); jumps straight there when motion is off. */
export function AnimatedNumber({ value, motion }: { value: number; motion: boolean }) {
  const [shown, setShown] = useState(motion ? 0 : value);
  const from = useRef(shown);
  useEffect(() => {
    if (!motion) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 600);
      const eased = 1 - (1 - t) ** 3;
      const v = Math.round(a + (value - a) * eased);
      from.current = v;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, motion]);
  return <span className="tabular-nums">{shown}</span>;
}
