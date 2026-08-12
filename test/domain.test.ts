/**
 * The domain rules are pure functions — unit-testable with zero mocking,
 * which is the dependency test for "is this really domain logic?".
 */
import { describe, expect, it } from 'vitest';
import { convert } from '../src/contexts/banking/domain/money';
import { assertSufficientFunds, assertWithinDailyLimit } from '../src/contexts/banking/domain/policies';

describe('convert', () => {
  it('is identity for same currency', () => {
    expect(convert(2500, 'USD', 'USD')).toBe(2500);
  });

  it('converts USD to EUR at the stub rate', () => {
    // 2500 US cents * 1.0 / 1.08 ≈ 2315 euro cents
    expect(convert(2500, 'USD', 'EUR')).toBe(2315);
  });

  it('rounds to the nearest minor unit', () => {
    expect(Number.isInteger(convert(3333, 'GBP', 'EUR'))).toBe(true);
  });
});

describe('assertSufficientFunds', () => {
  it('allows a debit down to exactly the overdraft limit', () => {
    expect(() => assertSufficientFunds(1000, 1500, 500)).not.toThrow();
  });

  it('rejects a debit past the overdraft limit', () => {
    expect(() => assertSufficientFunds(1000, 1501, 500)).toThrow(/insufficient funds/);
  });

  it('rejects non-positive amounts', () => {
    expect(() => assertSufficientFunds(1000, 0, 0)).toThrow(/positive/);
    expect(() => assertSufficientFunds(1000, -50, 0)).toThrow(/positive/);
  });
});

describe('assertWithinDailyLimit', () => {
  it('allows spending up to exactly the limit', () => {
    expect(() => assertWithinDailyLimit(90_000, 10_000, 100_000)).not.toThrow();
  });

  it('rejects spending past the limit', () => {
    expect(() => assertWithinDailyLimit(90_000, 10_001, 100_000)).toThrow(/daily transfer limit/);
  });
});
