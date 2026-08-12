/**
 * Entity-gateway activities. Workflow code can't hold a Temporal client, so
 * the domain-service workflow reaches the account entity workflows through
 * these thin activities: query for reads, update for validated writes.
 */
import {
  Client,
  WorkflowNotFoundError,
  WorkflowUpdateFailedError,
} from '@temporalio/client';
import { ApplicationFailure } from '@temporalio/activity';
import {
  accountWorkflowId,
  applyCredit,
  applyDebit,
  getSnapshot,
  type AccountSnapshot,
  type LedgerEntry,
} from '../workflows/account.workflow';

export function createBankingActivities(client: Client) {
  const handleFor = (accountId: string) => client.workflow.getHandle(accountWorkflowId(accountId));

  function translateError(accountId: string, err: unknown): never {
    if (err instanceof WorkflowNotFoundError) {
      throw ApplicationFailure.nonRetryable(`account ${accountId} does not exist`, 'AccountNotFound');
    }
    if (err instanceof WorkflowUpdateFailedError) {
      // Update rejected by the entity's validator — a business rule said no.
      // Non-retryable: retrying won't conjure funds.
      const cause = err.cause instanceof Error ? err.cause.message : String(err.cause ?? err.message);
      throw ApplicationFailure.nonRetryable(cause, 'BusinessRuleViolation');
    }
    throw err;
  }

  return {
    async getAccountSnapshot(accountId: string): Promise<AccountSnapshot> {
      try {
        return await handleFor(accountId).query(getSnapshot);
      } catch (err) {
        translateError(accountId, err);
      }
    },

    async debitAccount(accountId: string, entry: LedgerEntry): Promise<AccountSnapshot> {
      try {
        return await handleFor(accountId).executeUpdate(applyDebit, { args: [entry] });
      } catch (err) {
        translateError(accountId, err);
      }
    },

    async creditAccount(accountId: string, entry: LedgerEntry): Promise<AccountSnapshot> {
      try {
        return await handleFor(accountId).executeUpdate(applyCredit, { args: [entry] });
      } catch (err) {
        translateError(accountId, err);
      }
    },
  };
}
