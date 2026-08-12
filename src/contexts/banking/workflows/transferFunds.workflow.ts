/**
 * DomainService [verb] — "Transaction Boundary across N Aggregate Roots".
 *
 * TransferFunds inherently spans two accounts, so neither entity owns it.
 * Every line here is a banking rule; there is no auth, persistence, logging,
 * or notification — that's the application service's job.
 *
 * The "transaction" across two entities is a saga: debit and credit are two
 * independent durable operations, and a permanent credit failure triggers an
 * explicit compensating credit back to the source.
 */
import * as wf from '@temporalio/workflow';
import type { Currency } from '../../../shared/types';
import type { createBankingActivities } from '../activities';
import { convert } from '../domain/money';

const entities = wf.proxyActivities<ReturnType<typeof createBankingActivities>>({
  startToCloseTimeout: '10 seconds',
});

export interface TransferFundsCommand {
  transferId: string;
  fromAccountId: string;
  toAccountId: string;
  amountMinor: number;
  currency: Currency;
}

export interface TransferFundsResult {
  transferId: string;
  debitedMinor: number;
  debitedCurrency: Currency;
  creditedMinor: number;
  creditedCurrency: Currency;
}

export async function transferFunds(cmd: TransferFundsCommand): Promise<TransferFundsResult> {
  const [from, to] = await Promise.all([
    entities.getAccountSnapshot(cmd.fromAccountId),
    entities.getAccountSnapshot(cmd.toAccountId),
  ]);

  if (cmd.currency !== from.currency) {
    throw wf.ApplicationFailure.nonRetryable(
      `transfer must be denominated in the source account's currency (${from.currency}), got ${cmd.currency}`,
      'CurrencyMismatch',
    );
  }

  // Cross-currency conversion at the moment of transfer (stubbed rates).
  const creditAmountMinor = convert(cmd.amountMinor, from.currency, to.currency);

  // Overdraft policy and daily limit are enforced by the account entity's
  // update validator — the rules live with the state they protect.
  await entities.debitAccount(cmd.fromAccountId, {
    transferId: cmd.transferId,
    amountMinor: cmd.amountMinor,
  });

  try {
    await entities.creditAccount(cmd.toAccountId, {
      transferId: cmd.transferId,
      amountMinor: creditAmountMinor,
    });
  } catch (err) {
    // Saga compensation: the debit already happened durably; reverse it.
    await entities.creditAccount(cmd.fromAccountId, {
      transferId: `${cmd.transferId}:compensation`,
      amountMinor: cmd.amountMinor,
    });
    throw wf.ApplicationFailure.nonRetryable(
      `credit to ${cmd.toAccountId} failed; debit compensated: ${
        err instanceof Error ? err.message : String(err)
      }`,
      'TransferFailed',
    );
  }

  return {
    transferId: cmd.transferId,
    debitedMinor: cmd.amountMinor,
    debitedCurrency: from.currency,
    creditedMinor: creditAmountMinor,
    creditedCurrency: to.currency,
  };
}
