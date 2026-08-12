/**
 * Starts the account entity workflows (bank ops would do this on account
 * opening). Idempotent: re-running against live accounts is a no-op.
 */
import { Client, Connection, WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { account, accountWorkflowId, type AccountInit } from '../contexts/banking/workflows/account.workflow';
import { TASK_QUEUES } from '../shared/taskQueues';

const ADDRESS = process.env.TEMPORAL_ADDRESS ?? 'localhost:7233';

const ACCOUNTS: AccountInit[] = [
  {
    accountId: 'acct-alice',
    currency: 'USD',
    openingBalanceMinor: 50_000, // $500.00
    overdraftLimitMinor: 0,
    dailyOutgoingLimitMinor: 100_000,
  },
  {
    accountId: 'acct-bob',
    currency: 'EUR',
    openingBalanceMinor: 25_000, // €250.00
    overdraftLimitMinor: 5_000,
    dailyOutgoingLimitMinor: 100_000,
  },
];

async function run(): Promise<void> {
  const connection = await Connection.connect({ address: ADDRESS });
  const client = new Client({ connection });

  for (const init of ACCOUNTS) {
    try {
      await client.workflow.start(account, {
        taskQueue: TASK_QUEUES.banking,
        workflowId: accountWorkflowId(init.accountId),
        args: [init],
      });
      console.log(`started entity ${init.accountId} (${init.openingBalanceMinor} ${init.currency})`);
    } catch (err) {
      if (err instanceof WorkflowExecutionAlreadyStartedError) {
        console.log(`entity ${init.accountId} already running`);
      } else {
        throw err;
      }
    }
  }
  await connection.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
