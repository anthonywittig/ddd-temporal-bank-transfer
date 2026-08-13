/**
 * BFF/API for the web UI — the HTTP form of what transfer.ts does from the
 * command line, still outside the DMZ. Its verbs against Temporal are the
 * same narrow surface: StartWorkflow, Query, and visibility reads. No
 * banking rules live here.
 *
 * Zero dependencies beyond the Temporal client: plain node:http, one static
 * page.
 *
 * Usage: npm run api  (then open http://localhost:8081)
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Client, Connection } from '@temporalio/client';
import { getSnapshot, type AccountSnapshot } from '../contexts/banking/workflows/account.workflow';
import { getStatus, handleTransferRequest } from '../apps/workflows/handleTransferRequest.workflow';
import { TASK_QUEUES } from '../shared/taskQueues';
import type { Currency, TransferReceipt, TransferRequest } from '../shared/types';

const ADDRESS = process.env.TEMPORAL_ADDRESS ?? 'localhost:7233';
const PORT = Number.parseInt(process.env.API_PORT ?? '8081', 10);
/** Ends up in links the browser follows — the published address, not an in-network one. */
const TEMPORAL_UI_URL = process.env.TEMPORAL_UI_URL ?? 'http://localhost:8080';
const NAMESPACE = 'default';
const CURRENCIES: Currency[] = ['USD', 'EUR', 'GBP'];

function workflowUrl(workflowId: string, runId?: string): string {
  const base = `${TEMPORAL_UI_URL}/namespaces/${NAMESPACE}/workflows/${encodeURIComponent(workflowId)}`;
  return runId ? `${base}/${encodeURIComponent(runId)}` : base;
}

/** The running account entities, straight from visibility + a Query each. */
async function listAccounts(client: Client): Promise<Array<AccountSnapshot & { workflowUrl: string }>> {
  const accounts: Array<AccountSnapshot & { workflowUrl: string }> = [];
  for await (const info of client.workflow.list({
    query: `WorkflowType = 'account' AND ExecutionStatus = 'Running'`,
  })) {
    const snapshot = await client.workflow.getHandle(info.workflowId).query(getSnapshot);
    accounts.push({ ...snapshot, workflowUrl: workflowUrl(info.workflowId, info.runId) });
  }
  return accounts.sort((a, b) => a.accountId.localeCompare(b.accountId));
}

interface TransferListItem {
  workflowId: string;
  startTime: string;
  /** Live getStatus for running workflows, receipt status for closed ones. */
  status: string;
  failureReason?: string;
  receipt?: TransferReceipt;
  workflowUrl: string;
}

/**
 * Recent transfer use-case executions. A rejected transfer is a workflow
 * that COMPLETED with a FAILED receipt — business outcome and execution
 * status are different things — so the outcome comes from the receipt (or
 * the getStatus Query while still running), not from visibility.
 */
async function listTransfers(client: Client, limit = 20): Promise<TransferListItem[]> {
  const infos = [];
  for await (const info of client.workflow.list({
    query: `WorkflowType = 'handleTransferRequest'`,
  })) {
    infos.push(info);
    if (infos.length >= limit) break;
  }

  return Promise.all(
    infos.map(async (info): Promise<TransferListItem> => {
      const item: TransferListItem = {
        workflowId: info.workflowId,
        startTime: info.startTime.toISOString(),
        status: info.status.name,
        workflowUrl: workflowUrl(info.workflowId, info.runId),
      };
      const handle = client.workflow.getHandle(info.workflowId, info.runId);
      try {
        if (info.status.name === 'RUNNING') {
          item.status = await handle.query(getStatus);
        } else if (info.status.name === 'COMPLETED') {
          const receipt = await handle.result();
          item.receipt = receipt;
          item.status = receipt.status;
          item.failureReason = receipt.failureReason;
        }
      } catch {
        // Query/result unavailable (e.g. worker down): the raw execution
        // status is still an honest answer.
      }
      return item;
    }),
  );
}

async function startTransfer(client: Client, body: unknown): Promise<{ receipt: TransferReceipt; workflowUrl: string }> {
  const { userId, fromAccountId, toAccountId, amountMinor, currency } = (body ?? {}) as Record<string, unknown>;
  if (
    typeof userId !== 'string' || !userId ||
    typeof fromAccountId !== 'string' || !fromAccountId ||
    typeof toAccountId !== 'string' || !toAccountId ||
    typeof currency !== 'string' || !CURRENCIES.includes(currency as Currency) ||
    typeof amountMinor !== 'number' || !Number.isInteger(amountMinor) || amountMinor <= 0
  ) {
    throw new HttpError(400, 'expected { userId, fromAccountId, toAccountId, amountMinor > 0, currency USD|EUR|GBP }');
  }

  const request: TransferRequest = {
    requestId: randomUUID(),
    userId,
    fromAccountId,
    toAccountId,
    amountMinor,
    currency: currency as Currency,
  };
  const workflowId = `transfer-request-${request.requestId}`;

  const receipt = await client.workflow.execute(handleTransferRequest, {
    taskQueue: TASK_QUEUES.apps,
    workflowId,
    args: [request],
  });
  return { receipt, workflowUrl: workflowUrl(workflowId) };
}

class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'request body is not valid JSON');
  }
}

async function run(): Promise<void> {
  const connection = await Connection.connect({ address: ADDRESS });
  const client = new Client({ connection });
  const indexHtml = await readFile(join(__dirname, 'index.html'));

  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url ?? '/', 'http://unused').pathname;
      if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(indexHtml);
      } else if (req.method === 'GET' && path === '/healthz') {
        sendJson(res, 200, { ok: true });
      } else if (req.method === 'GET' && path === '/api/accounts') {
        sendJson(res, 200, { accounts: await listAccounts(client), temporalUiUrl: TEMPORAL_UI_URL });
      } else if (req.method === 'GET' && path === '/api/transfers') {
        sendJson(res, 200, { transfers: await listTransfers(client) });
      } else if (req.method === 'POST' && path === '/api/transfers') {
        sendJson(res, 200, await startTransfer(client, await readJsonBody(req)));
      } else {
        sendJson(res, 404, { error: `no route for ${req.method} ${path}` });
      }
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.statusCode, { error: err.message });
      } else {
        console.error(err);
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    }
  });

  // 0.0.0.0: loopback-only is nothing at all from outside a container.
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`bank transfer UI on http://localhost:${PORT} (temporal at ${ADDRESS})`);
  });
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
