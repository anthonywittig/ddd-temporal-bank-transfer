# DDD with Temporal: Bank Transfer

A bank transfer implemented with Domain-Driven Design mapped onto Temporal primitives. Every DDD building block becomes a physical Temporal construct, so the layering isn't just convention — it's enforced by task queues and worker fleets.

External integrations (identity, email, audit, FX rates, actual fund movement against a core banking system) are **stubbed**.

## The mapping

| DDD concept | Temporal form | Code |
|---|---|---|
| BFF/API across the DMZ | `StartWorkflow`, nothing else | [src/client/transfer.ts](src/client/transfer.ts) |
| ApplicationService `HandleTransferRequest` | Workflow on `TaskQueue: apps` | [src/apps/workflows/handleTransferRequest.workflow.ts](src/apps/workflows/handleTransferRequest.workflow.ts) |
| DomainService `TransferFunds` | Child workflow on `TaskQueue: banking-context` | [src/contexts/banking/workflows/transferFunds.workflow.ts](src/contexts/banking/workflows/transferFunds.workflow.ts) |
| Entity `Account` (maintains own state via Signal) | Long-lived workflow; Updates mutate, Queries read | [src/contexts/banking/workflows/account.workflow.ts](src/contexts/banking/workflows/account.workflow.ts) |
| Pure banking rules | Plain functions, no I/O | [src/contexts/banking/domain/](src/contexts/banking/domain/) |
| Bounded context boundary | Task queue + dedicated worker | [src/shared/taskQueues.ts](src/shared/taskQueues.ts) |
| Repository / load-mutate-save | **Absent.** Entities are already running; event history is the record | — |

## Where each line of the classic use case went

```
HandleTransferRequest(request)
  authenticate the user            → activity (stub identity service)
  load the two accounts            → dissolved: entities are running workflows
  call TransferFunds(...)          → child workflow on the banking task queue
  persist the result               → dissolved: event history is the record
  emit an audit log entry          → activity (stub)
  send a confirmation email        → activity (stub)
  return a DTO to the API          → workflow return value (+ getStatus Query)
```

The domain service holds the actual banking rules:

```
TransferFunds(from, to, amount)
  sufficient funds + overdraft     → account entity's update validator
  daily transfer limit             → account entity's update validator
  cross-currency conversion        → pure domain function (stub rates)
  debit / credit                   → validated Updates to the two entities
```

## The saga, not a transaction

Debit and credit are two independent durable operations, not one atomic commit. If the credit fails permanently after the debit succeeded, [transferFunds](src/contexts/banking/workflows/transferFunds.workflow.ts) runs an explicit compensating credit back to the source. Temporal guarantees the compensation executes; writing it is on you. Ledger entries carry idempotency keys so retries never double-apply.

## Run it in Docker

Prereqs: Docker with the compose plugin. Nothing runs on the host.

```bash
./run.sh                  # Temporal + both workers + web UI, then seeds the accounts
```

Then open:

| UI | URL | What you'll see |
|---|---|---|
| **Web UI** | **http://localhost:8081** | Account balances, a transfer form, recent transfers |
| Temporal UI | http://localhost:8080 | The workflows behind them |

Transfers can also be made from the CLI:

```bash
./run.sh transfer         # transfer $25.00 from alice to bob
./run.sh transfer acct-alice acct-bob 5000 USD alice     # custom
./run.sh transfer acct-alice acct-bob 999999 USD alice   # rejected: insufficient funds
./run.sh transfer acct-alice acct-bob 2500 USD bob       # rejected: not bob's account

./run.sh logs worker-banking   # tail a service's logs
./run.sh down             # stop (state survives in volumes)
./run.sh destroy          # stop and delete all state
```

The stack lives in [deploy/docker-compose.yml](deploy/docker-compose.yml): Postgres, `temporalio/auto-setup`, the Temporal UI, and one worker container per bounded context — the task-queue boundary stays physical in Docker too.

## The two UIs

**Web UI — http://localhost:8081.** The demo's front door: account balances (read via live `getSnapshot` Queries against the running entity workflows), a form to make transfers — including ones the domain rules will reject — and the recent transfers with their business outcomes. Every account and transfer links to its workflow history. The API behind it ([src/client/api.ts](src/client/api.ts)) is the BFF from the diagram grown an HTTP port: still only StartWorkflow, Query, and visibility reads.

**Temporal UI — http://localhost:8080.** The same objects from the platform's side: the account entities are running `account` workflows, each transfer a `handleTransferRequest` execution with a `transferFunds` child on the banking task queue. Note that a rejected transfer shows as a *Completed* workflow — the business outcome (the `FAILED` receipt) and the execution status are different things, which is why the web UI reads receipts rather than execution status.

In Docker both start with the stack. On the host, the web UI is `npm run api` (see below) and the Temporal UI ships inside `temporal server start-dev` at the same address.

## Run it on the host

Prereqs: Node 20+, [Temporal CLI](https://docs.temporal.io/cli).

```bash
npm install

# 1. local Temporal server
temporal server start-dev

# 2. one worker per context, in separate terminals
npm run worker:banking
npm run worker:apps

# 3. start the account entities (alice: $500 USD, bob: €250 EUR)
npm run seed

# 4. transfer $25.00 from alice to bob
npm run transfer

# custom: from, to, amountMinor, currency, userId
npm run transfer -- acct-alice acct-bob 5000 USD alice

# or use the web UI at http://localhost:8081
npm run api

# watch a business rule reject it: alice only has $500
npm run transfer -- acct-alice acct-bob 999999 USD alice

# watch authorization fail: bob doesn't own alice's account
npm run transfer -- acct-alice acct-bob 2500 USD bob
```

Unit tests cover the pure domain rules (no mocking required — the dependency test in action):

```bash
npm test
```

## Layout

```
src/
  client/                     # BFF stand-in (outside the DMZ)
                              #   api.ts + index.html: the web UI, seed.ts, transfer.ts (CLI)
  apps/                       # application-services layer — TaskQueue: apps
    workflows/                #   handleTransferRequest (orchestration only)
    activities/               #   auth / audit / email stubs
  contexts/banking/           # RichDomainModel bounded context — TaskQueue: banking-context
    domain/                   #   pure rules: policies, currency conversion
    workflows/                #   account entity, transferFunds domain service
    activities/               #   entity gateway (query/update running accounts)
  shared/                     # task queue names, DTOs
```
