/**
 * BFF/API stand-in — the only thing outside the DMZ line. Its sole verb is
 * StartWorkflow: it starts the application service and reads back the DTO.
 *
 * Usage: npm run transfer [-- <from> <to> <amountMinor> <currency> <userId>]
 */
import { randomUUID } from 'node:crypto';
import { Client, Connection } from '@temporalio/client';
import { handleTransferRequest } from '../apps/workflows/handleTransferRequest.workflow';
import { TASK_QUEUES } from '../shared/taskQueues';
import type { Currency, TransferRequest } from '../shared/types';

const ADDRESS = process.env.TEMPORAL_ADDRESS ?? 'localhost:7233';

async function run(): Promise<void> {
  const [
    ,
    ,
    fromAccountId = 'acct-alice',
    toAccountId = 'acct-bob',
    amountArg = '2500',
    currency = 'USD',
    userId = 'alice',
  ] = process.argv;

  const request: TransferRequest = {
    requestId: randomUUID(),
    userId,
    fromAccountId,
    toAccountId,
    amountMinor: Number.parseInt(amountArg, 10),
    currency: currency as Currency,
  };

  const connection = await Connection.connect({ address: ADDRESS });
  const client = new Client({ connection });

  console.log(
    `requesting transfer of ${request.amountMinor} ${request.currency} ` +
      `from ${fromAccountId} to ${toAccountId} as ${userId}...`,
  );

  const receipt = await client.workflow.execute(handleTransferRequest, {
    taskQueue: TASK_QUEUES.apps,
    workflowId: `transfer-request-${request.requestId}`,
    args: [request],
  });

  console.log('receipt:', JSON.stringify(receipt, null, 2));
  await connection.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
