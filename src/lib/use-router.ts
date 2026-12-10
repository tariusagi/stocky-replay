'use client';

import { useRouter as useNextRouter } from 'next/navigation';
import { createContext, useContext, useMemo } from 'react';

/** Reloads what the page on screen shows from the browser's storage: the stand-in for a server page being rendered again. */
export const ReloadContext = createContext<() => void>(() => undefined);

/** The router, whose `refresh` reloads the page's data from storage, as there is no server to render it again. */
export function useRouter() {
  const router = useNextRouter();
  const reload = useContext(ReloadContext);
  return useMemo(() => ({ push: router.push, replace: router.replace, back: router.back, refresh: reload }), [router, reload]);
}

/** Where a session opens. */
export function sessionHref(id: string): string {
  return `/session/?id=${encodeURIComponent(id)}`;
}
