import { useEffect, useRef } from "react";
import { addReadingTime } from "@/lib/reading-log";
import { createReadingClock, localDay } from "@/lib/reading-time";

const checkEvery = 15_000;

// Returns a function to call for activity inside the book, whose pages are separate documents.
export function useReadingTime(reading: boolean) {
  const clock = useRef<ReturnType<typeof createReadingClock>>(undefined);

  useEffect(() => {
    if (!reading) return;
    const current = createReadingClock(Date.now());
    clock.current = current;
    const visible = () => document.visibilityState === "visible";
    if (!visible()) current.check(Date.now(), false);

    function save(stillVisible: boolean) {
      const now = Date.now();
      const time = current.check(now, stillVisible);
      // Statistics must never interrupt reading, so a blocked database is ignored.
      if (time) void addReadingTime(localDay(new Date(now)), time).catch(() => undefined);
    }
    function onVisibility() {
      if (visible()) current.activity(Date.now());
      save(visible());
    }
    function onActivity() {
      current.activity(Date.now());
    }

    const timer = window.setInterval(() => save(visible()), checkEvery);
    const events = ["pointerdown", "pointermove", "keydown", "wheel"] as const;
    document.addEventListener("visibilitychange", onVisibility);
    for (const name of events) window.addEventListener(name, onActivity, { passive: true });
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const name of events) window.removeEventListener(name, onActivity);
      save(false);
      clock.current = undefined;
    };
  }, [reading]);

  return () => clock.current?.activity(Date.now());
}
