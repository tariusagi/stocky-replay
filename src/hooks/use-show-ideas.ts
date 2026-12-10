'use client';

import { useCallback, useEffect, useState } from 'react';

const KEY = 'stocky.chart.showIdeas';

/** Whether trade ideas show under the entries on a replay chart: on unless the reader turned them off, which this browser remembers. */
export function useShowIdeas(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(KEY) === '0') setOn(false);
    } catch {
      // Storage blocked: start on.
    }
  }, []);
  const set = useCallback((next: boolean) => {
    setOn(next);
    try {
      localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      // Storage blocked: the choice lasts until the page is left.
    }
  }, []);
  return [on, set];
}
