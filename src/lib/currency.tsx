'use client';

import { createContext, useContext } from 'react';

export type Currency = 'USD' | 'VND';

const CurrencyContext = createContext<Currency>('USD');

/**
 * The currency money is shown in below: a paper session's (dollars for
 * crypto, dong for Vietnamese stocks). Dollars when nothing sets it.
 */
export function CurrencyProvider({ currency, children }: { currency: Currency; children: React.ReactNode }) {
  return <CurrencyContext.Provider value={currency}>{children}</CurrencyContext.Provider>;
}

export function useCurrency(): Currency {
  return useContext(CurrencyContext);
}
