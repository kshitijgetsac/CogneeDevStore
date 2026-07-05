// @devstore node api-deduct-money type=api label=/api/bank/deductMoney owner=Ledger
// @devstore edge api-deduct-money -> fn-apply-debit relation=calls confidence=0.92
// @devstore node api-send-money type=api label=/api/bank/sendMoney owner=Transfers
// @devstore edge api-send-money -> api-get-balance relation=checks_balance confidence=0.93
// @devstore edge api-send-money -> api-deduct-money relation=debits_sender confidence=0.90
// @devstore edge api-send-money -> fn-record-transfer relation=records confidence=0.84

import { getBalance } from "./balance.js";
import { applyDebit } from "../services/ledger.js";
import { recordTransfer } from "../services/transfers.js";

export async function deductMoney(request) {
  const debit = await applyDebit({
    accountId: request.accountId,
    amount: request.amount,
    idempotencyKey: request.idempotencyKey
  });

  return {
    accountId: request.accountId,
    debitId: debit.id,
    remainingBalance: debit.remainingBalance
  };
}

export async function sendMoney(request) {
  const balance = await getBalance({
    accountId: request.senderAccountId
  });

  if (balance.available < request.amount) {
    throw new Error("Insufficient available balance");
  }

  const debit = await deductMoney({
    accountId: request.senderAccountId,
    amount: request.amount,
    idempotencyKey: request.transferId
  });

  const transfer = await recordTransfer({
    transferId: request.transferId,
    senderAccountId: request.senderAccountId,
    friendAccountId: request.friendAccountId,
    amount: request.amount,
    debitId: debit.debitId
  });

  return {
    transferId: transfer.id,
    status: "sent",
    remainingBalance: debit.remainingBalance
  };
}
