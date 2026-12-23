"use client";

import { useEffect, useState } from "react";
import { getReadingDays } from "@/lib/reading-log";
import { readableMinutes, summarizeReading } from "@/lib/reading-time";

export function ReadingStats({ finished }: { finished: number }) {
  const [stats, setStats] = useState<ReturnType<typeof summarizeReading>>();

  useEffect(() => {
    let active = true;
    getReadingDays().then((days) => {
      if (active) setStats(summarizeReading(days));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!stats || (!stats.minutes && !stats.days && !finished)) return null;
  return (
    <section className="reading-stats" aria-labelledby="stats-heading">
      <h2 id="stats-heading">Your reading</h2>
      <dl>
        <div><dt>Reading time</dt><dd>{readableMinutes(stats.minutes)}</dd></div>
        <div><dt>Days read</dt><dd>{stats.days}</dd></div>
        <div><dt>Books finished</dt><dd>{finished}</dd></div>
      </dl>
      <p>Counted on this device while a book is open and you are using it. Books finished are those in My Shelf under Finished.</p>
    </section>
  );
}
