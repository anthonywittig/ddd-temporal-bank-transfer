/**
 * Application-layer activities: authentication, audit, notification.
 * Nothing here is a banking rule — it's all plumbing, and all stubbed.
 */
import { ApplicationFailure } from '@temporalio/activity';
import type { TransferReceipt } from '../../shared/types';

/** STUB: a real implementation calls an identity/authorization service. */
const ACCOUNT_OWNERS: Record<string, string> = {
  'acct-alice': 'alice',
  'acct-bob': 'bob',
};

export interface AuthenticateInput {
  userId: string;
  fromAccountId: string;
}

export interface AuditEntry {
  requestId: string;
  userId: string;
  event: string;
  detail?: string;
}

export const appActivities = {
  async authenticate({ userId, fromAccountId }: AuthenticateInput): Promise<void> {
    const owner = ACCOUNT_OWNERS[fromAccountId];
    if (owner !== userId) {
      throw ApplicationFailure.nonRetryable(
        `user ${userId} does not own account ${fromAccountId}`,
        'NotAuthorized',
      );
    }
    console.log(`[auth STUB] ${userId} authorized for ${fromAccountId}`);
  },

  async writeAuditLog(entry: AuditEntry): Promise<void> {
    // STUB: a real implementation writes to an append-only audit store.
    console.log(`[audit STUB] ${JSON.stringify(entry)}`);
  },

  async sendConfirmationEmail(userId: string, receipt: TransferReceipt): Promise<void> {
    // STUB: a real implementation calls an email provider.
    console.log(`[email STUB] to=${userId} transfer ${receipt.requestId}: ${receipt.status}`);
  },
};
