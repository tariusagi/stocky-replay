'use client';

import { createContext, useContext } from 'react';

const HiddenSymbolContext = createContext(false);

/** Wraps a screen whose symbol must not be shown: the chart, the order ticket and the trade lists below it read this. */
export const HiddenSymbolProvider = HiddenSymbolContext.Provider;

/** True inside a screen that hides its symbol. */
export function useHiddenSymbol(): boolean {
  return useContext(HiddenSymbolContext);
}
