/**
 * Worker for the application-services layer. Polls only the apps task queue.
 */
import { NativeConnection, Worker } from '@temporalio/worker';
import { TASK_QUEUES } from '../shared/taskQueues';
import { appActivities } from './activities';

const ADDRESS = process.env.TEMPORAL_ADDRESS ?? 'localhost:7233';

async function run(): Promise<void> {
  const connection = await NativeConnection.connect({ address: ADDRESS });

  const worker = await Worker.create({
    connection,
    taskQueue: TASK_QUEUES.apps,
    workflowsPath: require.resolve('./workflows'),
    activities: appActivities,
  });

  console.log(`[apps worker] polling "${TASK_QUEUES.apps}"`);
  await worker.run();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
