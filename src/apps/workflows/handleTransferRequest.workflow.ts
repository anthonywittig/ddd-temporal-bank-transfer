/**
 * ApplicationService [verb] — "Orchestrates Use Case across N Bounded Contexts".
 *
 * Contains no banking rules: it authenticates, delegates the actual transfer
 * to the banking context's domain service (a child workflow on that context's
 * task queue), audits, and notifies. Swap the bank for an airline and this
 * shape barely changes.
 *
 * "load the accounts" and "persist the result" from the classic layered
 * version have dissolved: entities are already running, and event history is
 * the record.
 */
import * as wf from '@temporalio/workflow';
// `import type` only: the apps layer knows the banking context's contract,
// never its code. The call crosses the boundary via task-queue name.
import type { transferFunds } from '../../contexts/banking/workflows/transferFunds.workflow';
import type { appActivities } from '../activities';
import { TASK_QUEUES } from '../../shared/taskQueues';
import type { TransferReceipt, TransferRequest, TransferStatus } from '../../shared/types';

const plumbing = wf.proxyActivities<typeof appActivities>({
  startToCloseTimeout: '10 seconds',
});

/** The only public surface: start it, or query it. */
export const getStatus = wf.defineQuery<TransferStatus>('getStatus');

/** Failures arrive wrapped (ActivityFailure/ChildWorkflowFailure); the business reason is the root cause. */
function rootMessage(err: unknown): string {
  let current: unknown = err;
  while (current instanceof Error && current.cause) {
    current = current.cause;
  }
  return current instanceof Error ? current.message : String(err);
}

export async function handleTransferRequest(req: TransferRequest): Promise<TransferReceipt> {
  let status: TransferStatus = 'AUTHENTICATING';
  wf.setHandler(getStatus, () => status);

  try {
    await plumbing.authenticate({ userId: req.userId, fromAccountId: req.fromAccountId });

    status = 'TRANSFERRING';
    const result = await wf.executeChild<typeof transferFunds>('transferFunds', {
      taskQueue: TASK_QUEUES.banking,
      workflowId: `transfer-funds-${req.requestId}`,
      args: [
        {
          transferId: req.requestId,
          fromAccountId: req.fromAccountId,
          toAccountId: req.toAccountId,
          amountMinor: req.amountMinor,
          currency: req.currency,
        },
      ],
    });

    const receipt: TransferReceipt = {
      requestId: req.requestId,
      status: 'COMPLETED',
      debitedMinor: result.debitedMinor,
      debitedCurrency: result.debitedCurrency,
      creditedMinor: result.creditedMinor,
      creditedCurrency: result.creditedCurrency,
    };

    status = 'NOTIFYING';
    await plumbing.writeAuditLog({
      requestId: req.requestId,
      userId: req.userId,
      event: 'TRANSFER_COMPLETED',
      detail: `${result.debitedMinor} ${result.debitedCurrency} -> ${result.creditedMinor} ${result.creditedCurrency}`,
    });
    await plumbing.sendConfirmationEmail(req.userId, receipt);

    status = 'COMPLETED';
    return receipt;
  } catch (err) {
    status = 'FAILED';
    const reason = rootMessage(err);
    const receipt: TransferReceipt = {
      requestId: req.requestId,
      status: 'FAILED',
      failureReason: reason,
    };
    await plumbing.writeAuditLog({
      requestId: req.requestId,
      userId: req.userId,
      event: 'TRANSFER_FAILED',
      detail: reason,
    });
    await plumbing.sendConfirmationEmail(req.userId, receipt);
    return receipt;
  }
}
