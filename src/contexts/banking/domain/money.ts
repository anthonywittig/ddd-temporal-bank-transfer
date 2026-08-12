import type { Currency } from '../../../shared/types';

/**
 * STUB: fixed rates quoted against USD. A real implementation would source
 * rates from a market-data service — but the *decision* to convert at the
 * moment of transfer is a banking rule, so it lives in the domain.
 */
const USD_RATE: Record<Currency, number> = {
  USD: 1,
  EUR: 1.08,
  GBP: 1.27,
};

/** Convert an amount in minor units between currencies, rounding to the nearest minor unit. */
export function convert(amountMinor: number, from: Currency, to: Currency): number {
  if (from === to) return amountMinor;
  const usd = amountMinor * USD_RATE[from];
  return Math.round(usd / USD_RATE[to]);
}
