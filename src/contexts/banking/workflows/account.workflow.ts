/**
 * Entity [noun] — "maintains own state via Signal".
 *
 * An Account is a long-lived workflow. There is no repository and no
 * load-mutate-save cycle: state lives in the running workflow, mutations
 * arrive as Updates (validated signals that can return a result), and reads
 * arrive as Queries. Event history is the persistence.
 */
import * as wf from '@temporalio/workflow';
import type { Currency } from '../../../shared/types';
import { assertSufficientFunds, assertWithinDailyLimit } from '../domain/policies';

export interface AccountInit {
  accountId: string;
  currency: Currency;
  openingBalanceMinor: number;
  /** How far below zero the balance may go. Default: no overdraft. */
  overdraftLimitMinor?: number;
  /** Max total outgoing per calendar day. Default: 100_000 minor units. */
  dailyOutgoingLimitMinor?: number;
  /** Internal: state carried across continue-as-new. */
  carried?: {
    balanceMinor: number;
    dailyOutgoingMinor: number;
    dayKey: string;
    appliedEntryKeys: string[];
  };
}

export interface AccountSnapshot {
  accountId: string;
  currency: Currency;
  balanceMinor: number;
  dailyOutgoingMinor: number;
}

export interface LedgerEntry {
  /** Idempotency key: the same transfer never applies twice. */
  transferId: string;
  amountMinor: number;
}

export const applyDebit = wf.defineUpdate<AccountSnapshot, [LedgerEntry]>('applyDebit');
export const applyCredit = wf.defineUpdate<AccountSnapshot, [LedgerEntry]>('applyCredit');
export const getSnapshot = wf.defineQuery<AccountSnapshot>('getSnapshot');
export const close = wf.defineSignal('close');

export function accountWorkflowId(accountId: string): string {
  return `account-${accountId}`;
}

export async function account(init: AccountInit): Promise<void> {
  const overdraftLimitMinor = init.overdraftLimitMinor ?? 0;
  const dailyOutgoingLimitMinor = init.dailyOutgoingLimitMinor ?? 100_000;

  let balanceMinor = init.carried?.balanceMinor ?? init.openingBalanceMinor;
  let dailyOutgoingMinor = init.carried?.dailyOutgoingMinor ?? 0;
  let dayKey = init.carried?.dayKey ?? currentDayKey();
  const appliedEntryKeys = new Set(init.carried?.appliedEntryKeys ?? []);
  let closed = false;

  // Date.now() is deterministic inside a workflow (backed by history time).
  function currentDayKey(): string {
    return new Date(Date.now()).toISOString().slice(0, 10);
  }

  function rollDayIfNeeded(): void {
    const today = currentDayKey();
    if (today !== dayKey) {
      dayKey = today;
      dailyOutgoingMinor = 0;
    }
  }

  function snapshot(): AccountSnapshot {
    return {
      accountId: init.accountId,
      currency: init.currency,
      balanceMinor,
      dailyOutgoingMinor,
    };
  }

  wf.setHandler(
    applyDebit,
    (entry) => {
      if (appliedEntryKeys.has(`debit:${entry.transferId}`)) return snapshot();
      rollDayIfNeeded();
      balanceMinor -= entry.amountMinor;
      dailyOutgoingMinor += entry.amountMinor;
      appliedEntryKeys.add(`debit:${entry.transferId}`);
      return snapshot();
    },
    {
      // Throwing in the validator rejects the update: the business rules
      // (overdraft policy, daily limit) gate every debit.
      validator: (entry) => {
        if (appliedEntryKeys.has(`debit:${entry.transferId}`)) return;
        rollDayIfNeeded();
        assertSufficientFunds(balanceMinor, entry.amountMinor, overdraftLimitMinor);
        assertWithinDailyLimit(dailyOutgoingMinor, entry.amountMinor, dailyOutgoingLimitMinor);
      },
    },
  );

  wf.setHandler(
    applyCredit,
    (entry) => {
      if (appliedEntryKeys.has(`credit:${entry.transferId}`)) return snapshot();
      balanceMinor += entry.amountMinor;
      appliedEntryKeys.add(`credit:${entry.transferId}`);
      return snapshot();
    },
    {
      validator: (entry) => {
        if (entry.amountMinor <= 0) throw new Error('credit amount must be positive');
      },
    },
  );

  wf.setHandler(getSnapshot, snapshot);
  wf.setHandler(close, () => {
    closed = true;
  });

  await wf.condition(() => closed || wf.workflowInfo().continueAsNewSuggested);

  if (closed) return;

  // History is getting long: carry state into a fresh run.
  await wf.continueAsNew<typeof account>({
    ...init,
    carried: {
      balanceMinor,
      dailyOutgoingMinor,
      dayKey,
      appliedEntryKeys: [...appliedEntryKeys],
    },
  });
}
