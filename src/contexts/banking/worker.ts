/**
 * Worker for the RichDomainModel bounded context. Polls only the banking
 * task queue — the context boundary, made physical.
 */
import { NativeConnection, Worker } from '@temporalio/worker';
import { Client, Connection } from '@temporalio/client';
import { TASK_QUEUES } from '../../shared/taskQueues';
import { createBankingActivities } from './activities';

const ADDRESS = process.env.TEMPORAL_ADDRESS ?? 'localhost:7233';

async function run(): Promise<void> {
  const workerConnection = await NativeConnection.connect({ address: ADDRESS });
  const clientConnection = await Connection.connect({ address: ADDRESS });
  const client = new Client({ connection: clientConnection });

  const worker = await Worker.create({
    connection: workerConnection,
    taskQueue: TASK_QUEUES.banking,
    workflowsPath: require.resolve('./workflows'),
    activities: createBankingActivities(client),
  });

  console.log(`[banking worker] polling "${TASK_QUEUES.banking}"`);
  await worker.run();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
