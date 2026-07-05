// @devstore node fn-record-transfer type=function label=recordTransfer owner=Transfers
// @devstore edge fn-record-transfer -> queue-transfer-events relation=publishes confidence=0.86

export async function recordTransfer(transfer) {
  return {
    id: transfer.transferId,
    senderAccountId: transfer.senderAccountId,
    friendAccountId: transfer.friendAccountId,
    amount: transfer.amount,
    debitId: transfer.debitId
  };
}
