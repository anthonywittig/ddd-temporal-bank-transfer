export type Currency = 'USD' | 'EUR' | 'GBP';

/** All amounts are integer minor units (cents/pence) — never floats. */

/** What the BFF/API sends across the DMZ to start the use case. */
export interface TransferRequest {
  requestId: string;
  userId: string;
  fromAccountId: string;
  toAccountId: string;
  amountMinor: number;
  /** Must match the source account's denomination. */
  currency: Currency;
}

/** DTO returned to the API — the application service's public contract. */
export interface TransferReceipt {
  requestId: string;
  status: 'COMPLETED' | 'FAILED';
  debitedMinor?: number;
  debitedCurrency?: Currency;
  creditedMinor?: number;
  creditedCurrency?: Currency;
  failureReason?: string;
}

export type TransferStatus =
  | 'AUTHENTICATING'
  | 'TRANSFERRING'
  | 'NOTIFYING'
  | 'COMPLETED'
  | 'FAILED';
