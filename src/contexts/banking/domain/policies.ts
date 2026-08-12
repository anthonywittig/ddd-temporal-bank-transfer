/**
 * Pure banking rules — no I/O, no Temporal, no framework. These are the lines
 * a compliance officer would have opinions about.
 */

export function assertSufficientFunds(
  balanceMinor: number,
  amountMinor: number,
  overdraftLimitMinor: number,
): void {
  if (amountMinor <= 0) {
    throw new Error('transfer amount must be positive');
  }
  if (balanceMinor - amountMinor < -overdraftLimitMinor) {
    throw new Error(
      `insufficient funds: balance ${balanceMinor} minus ${amountMinor} would exceed overdraft limit ${overdraftLimitMinor}`,
    );
  }
}

export function assertWithinDailyLimit(
  dailyOutgoingMinor: number,
  amountMinor: number,
  dailyOutgoingLimitMinor: number,
): void {
  if (dailyOutgoingMinor + amountMinor > dailyOutgoingLimitMinor) {
    throw new Error(
      `daily transfer limit exceeded: ${dailyOutgoingMinor} already sent today, ${amountMinor} more would exceed limit ${dailyOutgoingLimitMinor}`,
    );
  }
}
