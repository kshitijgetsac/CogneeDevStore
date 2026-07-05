// @devstore node fn-apply-debit type=function label=applyDebit owner=Ledger
// @devstore node queue-transfer-events type=queue label=transfer-events owner=Notifications
// @devstore edge fn-apply-debit -> svc-wallet-ledger relation=updates confidence=0.91
// @devstore edge fn-apply-debit -> queue-transfer-events relation=publishes confidence=0.84

export async function applyDebit({ accountId, amount, idempotencyKey }) {
  return {
    id: `debit-${idempotencyKey}`,
    accountId,
    amount,
    remainingBalance: Math.max(0, 250 - amount)
  };
}
