// History lands whole (ADR 0010): a page of older messages reaches the list in several changes
// (the engine's diffs, then the page after it while the screen isn't full yet). Drawn as they
// come, rows appear one by one and the list lays itself out again under the reader. Until the
// paging stops and the changes settle, the list keeps drawing what it had.

import { useEffect, useState } from 'react';

import { bringsHistory, type Row } from '../../state/plan';

/** How long history has to stop changing before it lands. */
export const SETTLE_MS = 120;

/**
 * The rows to draw: `rows` as they are, but for history arriving above what is drawn, held back
 * while `paging` (a page on its way, or the timeline opening) and until it has stopped changing
 * for `SETTLE_MS`, then shown at once.
 */
export function useLandedRows(rows: Row[], paging: boolean): Row[] {
  const [landed, setLanded] = useState(rows);
  const holds = landed !== rows && bringsHistory(landed, rows);

  if (landed !== rows && !holds) setLanded(rows);

  useEffect(() => {
    if (!holds || paging) return;
    const timer = setTimeout(() => setLanded(rows), SETTLE_MS);

    return () => clearTimeout(timer);
  }, [holds, paging, rows]);

  return holds ? landed : rows;
}
