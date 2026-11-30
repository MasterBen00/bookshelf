interface PageEdge {
  index: number;
  displayed: { page: number; total: number };
}

export function readPagePosition(start: PageEdge, end: PageEdge, readableSpine: readonly number[]) {
  const startSection = readableSpine.indexOf(start.index);
  const atStart = startSection === 0 && start.displayed.page === 1;
  const atEnd =
    end.index === readableSpine.at(-1) &&
    end.displayed.total > 0 &&
    end.displayed.page >= end.displayed.total;

  if (startSection === -1) return { atStart, atEnd, percentage: null };

  const sectionProgress = (start.displayed.page - 1) / Math.max(1, start.displayed.total);
  const progress = ((startSection + sectionProgress) / readableSpine.length) * 100;
  const percentage = atEnd ? 100 : Math.min(99, Math.max(0, Math.round(progress)));

  return { atStart, atEnd, percentage };
}
