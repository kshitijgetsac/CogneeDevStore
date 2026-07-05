export const baseGraph = {
  nodes: [
    {
      id: "api-get-balance",
      label: "/api/bank/getBalance",
      kind: "api",
      team: "Wallet",
      owner: "Wallet Team",
      risk: "normal",
      summary: "Returns available balance for a customer account before money movement.",
      x: 162,
      y: 146
    },
    {
      id: "api-deduct-money",
      label: "/api/bank/deductMoney",
      kind: "api",
      team: "Ledger",
      owner: "Ledger Team",
      risk: "elevated",
      summary: "Debits money from a sender account and writes the ledger mutation.",
      x: 156,
      y: 404
    },
    {
      id: "fn-load-account",
      label: "loadAccount()",
      kind: "function",
      team: "Accounts",
      owner: "Accounts Platform",
      risk: "normal",
      summary: "Hydrates account status, customer limits, and currency metadata.",
      x: 412,
      y: 92
    },
    {
      id: "fn-read-balance",
      label: "readBalance()",
      kind: "function",
      team: "Wallet",
      owner: "Wallet Team",
      risk: "normal",
      summary: "Reads the current available and pending balance from the wallet ledger.",
      x: 438,
      y: 220
    },
    {
      id: "fn-apply-debit",
      label: "applyDebit()",
      kind: "function",
      team: "Ledger",
      owner: "Ledger Team",
      risk: "hot",
      summary: "Applies an atomic debit and rejects overdraft or duplicate transfer attempts.",
      x: 438,
      y: 384
    },
    {
      id: "svc-wallet-ledger",
      label: "WalletLedgerService",
      kind: "service",
      team: "Ledger",
      owner: "Ledger Team",
      risk: "hot",
      summary: "Shared ledger service for reading balances and committing money movement.",
      x: 680,
      y: 250
    },
    {
      id: "table-wallet-accounts",
      label: "wallet_accounts",
      kind: "table",
      team: "Data",
      owner: "Data Platform",
      risk: "elevated",
      summary: "Stores account balances, pending holds, and idempotency locks.",
      x: 892,
      y: 246
    },
    {
      id: "queue-transfer-events",
      label: "transfer-events",
      kind: "queue",
      team: "Notifications",
      owner: "Notifications Team",
      risk: "watch",
      summary: "Publishes transfer completion events for receipts and fraud monitoring.",
      x: 886,
      y: 432
    }
  ],
  edges: [
    {
      id: "edge-balance-load-account",
      source: "api-get-balance",
      target: "fn-load-account",
      relation: "calls",
      confidence: 0.95,
      introducedBy: "baseline"
    },
    {
      id: "edge-balance-read-balance",
      source: "api-get-balance",
      target: "fn-read-balance",
      relation: "calls",
      confidence: 0.93,
      introducedBy: "baseline"
    },
    {
      id: "edge-read-balance-ledger",
      source: "fn-read-balance",
      target: "svc-wallet-ledger",
      relation: "delegates",
      confidence: 0.9,
      introducedBy: "baseline"
    },
    {
      id: "edge-deduct-apply-debit",
      source: "api-deduct-money",
      target: "fn-apply-debit",
      relation: "calls",
      confidence: 0.92,
      introducedBy: "baseline"
    },
    {
      id: "edge-apply-debit-ledger",
      source: "fn-apply-debit",
      target: "svc-wallet-ledger",
      relation: "updates",
      confidence: 0.91,
      introducedBy: "baseline"
    },
    {
      id: "edge-ledger-wallet-accounts",
      source: "svc-wallet-ledger",
      target: "table-wallet-accounts",
      relation: "reads/writes",
      confidence: 0.89,
      introducedBy: "baseline"
    },
    {
      id: "edge-debit-transfer-events",
      source: "fn-apply-debit",
      target: "queue-transfer-events",
      relation: "publishes",
      confidence: 0.84,
      introducedBy: "baseline"
    }
  ]
};

export const prQueue = [
  {
    id: "pr-42",
    title: "Add send money to friend API",
    author: "Consumer Banking",
    mergedAt: "18 minutes ago",
    risk: "high",
    summary: "Adds friend-to-friend transfer orchestration that checks balance, deducts money, and records the transfer.",
    proposals: [
      {
        id: "proposal-send-money-api",
        confidence: 0.93,
        rationale: "New route handler exports POST /api/bank/sendMoney.",
        node: {
          id: "api-send-money",
          label: "/api/bank/sendMoney",
          kind: "api",
          team: "Transfers",
          owner: "Transfers Team",
          risk: "new",
          summary: "Sends money to a friend after confirming available balance and debit eligibility.",
          x: 164,
          y: 274
        },
        edge: {
          id: "edge-send-money-get-balance",
          source: "api-send-money",
          target: "api-get-balance",
          relation: "checks balance",
          confidence: 0.93,
          introducedBy: "PR #42"
        }
      },
      {
        id: "proposal-send-money-deduct",
        confidence: 0.9,
        rationale: "sendMoney calls deductMoney after the balance check passes.",
        edge: {
          id: "edge-send-money-deduct-money",
          source: "api-send-money",
          target: "api-deduct-money",
          relation: "debits sender",
          confidence: 0.9,
          introducedBy: "PR #42"
        }
      },
      {
        id: "proposal-record-transfer",
        confidence: 0.86,
        rationale: "Transfer orchestration records the outgoing payment and emits a transfer event.",
        node: {
          id: "fn-record-transfer",
          label: "recordTransfer()",
          kind: "function",
          team: "Transfers",
          owner: "Transfers Team",
          risk: "new",
          summary: "Persists transfer audit state and emits a completion event for receipts.",
          x: 432,
          y: 398
        },
        edge: {
          id: "edge-record-transfer-events",
          source: "fn-record-transfer",
          target: "queue-transfer-events",
          relation: "publishes",
          confidence: 0.86,
          introducedBy: "PR #42"
        }
      },
      {
        id: "proposal-send-money-record",
        confidence: 0.84,
        rationale: "sendMoney calls recordTransfer after the debit succeeds.",
        edge: {
          id: "edge-send-money-record-transfer",
          source: "api-send-money",
          target: "fn-record-transfer",
          relation: "records",
          confidence: 0.84,
          introducedBy: "PR #42"
        }
      },
      {
        id: "proposal-shared-ledger-risk",
        confidence: 0.78,
        rationale: "The new transfer API now shares the same wallet ledger path as balance and debit APIs.",
        edge: {
          id: "edge-send-money-shares-ledger",
          source: "api-send-money",
          target: "svc-wallet-ledger",
          relation: "shares ledger path",
          confidence: 0.78,
          introducedBy: "PR #42"
        }
      }
    ]
  }
];

export const incidents = [
  {
    id: "inc-9281",
    title: "Failed transfers after send money launch",
    query: "Failed sendMoney transfers after friend payment launch",
    detectedAt: "6 minutes ago",
    severity: "sev2",
    impacted: ["api-send-money"],
    relatedNodes: [
      "api-send-money",
      "api-get-balance",
      "api-deduct-money",
      "fn-apply-debit",
      "svc-wallet-ledger",
      "table-wallet-accounts"
    ],
    relatedEdges: [
      "edge-send-money-get-balance",
      "edge-send-money-deduct-money",
      "edge-deduct-apply-debit",
      "edge-apply-debit-ledger",
      "edge-ledger-wallet-accounts",
      "edge-send-money-shares-ledger"
    ],
    hypotheses: [
      {
        title: "sendMoney now depends on both balance and debit APIs",
        confidence: 0.85,
        owner: "Transfers Team",
        evidence: "The new feature checks /api/bank/getBalance and then calls /api/bank/deductMoney in one user flow."
      },
      {
        title: "Wallet ledger locking or idempotency conflict",
        confidence: 0.72,
        owner: "Ledger Team",
        evidence: "getBalance and deductMoney both touch WalletLedgerService and wallet_accounts."
      },
      {
        title: "Transfer event publishing is less likely",
        confidence: 0.38,
        owner: "Notifications Team",
        evidence: "The transfer event queue is downstream of the debit and should not block the balance check."
      }
    ],
    nextActions: [
      "Inspect sendMoney orchestration in PR #42.",
      "Compare balance reads and debit writes against wallet_accounts locking behavior.",
      "Ask Ledger Team to validate applyDebit idempotency and overdraft handling.",
      "Consider disabling sendMoney while keeping getBalance and deductMoney available."
    ]
  }
];

export const memoryPackets = [
  {
    question: "What changed in PR #42?",
    answer: "PR #42 added /api/bank/sendMoney and introduced dependencies from sendMoney to getBalance, deductMoney, recordTransfer, and the shared wallet ledger path."
  },
  {
    question: "Why can sendMoney failures affect balance and debit APIs?",
    answer: "/api/bank/sendMoney uses /api/bank/getBalance to check available funds and /api/bank/deductMoney to debit the sender. Both depend on WalletLedgerService and wallet_accounts."
  },
  {
    question: "Who owns failed friend transfers?",
    answer: "Start with Transfers Team for sendMoney orchestration. Escalate to Ledger Team if WalletLedgerService, applyDebit, or wallet_accounts locking appears in the failure path."
  }
];

export const liveDemoSources = {
  baseline: `// Baseline bank APIs already in production.
// @devstore node api-get-balance type=api label=/api/bank/getBalance owner=Wallet risk=normal
// @devstore node fn-read-balance type=function label=readBalance owner=Wallet
// @devstore node api-deduct-money type=api label=/api/bank/deductMoney owner=Ledger risk=elevated
// @devstore node fn-apply-debit type=function label=applyDebit owner=Ledger risk=hot
// @devstore node svc-wallet-ledger type=service label=WalletLedgerService owner=Ledger risk=hot
// @devstore node table-wallet-accounts type=table label=wallet_accounts owner=Data risk=elevated
// @devstore edge api-get-balance -> fn-read-balance relation=calls confidence=0.93
// @devstore edge fn-read-balance -> svc-wallet-ledger relation=delegates confidence=0.90
// @devstore edge api-deduct-money -> fn-apply-debit relation=calls confidence=0.92
// @devstore edge fn-apply-debit -> svc-wallet-ledger relation=updates confidence=0.91
// @devstore edge svc-wallet-ledger -> table-wallet-accounts relation=reads/writes confidence=0.89

export async function getBalance(request) {
  return readBalance(request.accountId);
}

export async function deductMoney(request) {
  return applyDebit(request.accountId, request.amount);
}`,
  feature: `// New feature PR: send money to a friend.
// @devstore node api-send-money type=api label=/api/bank/sendMoney owner=Transfers risk=new
// @devstore node fn-record-transfer type=function label=recordTransfer owner=Transfers risk=new
// @devstore node queue-transfer-events type=queue label=transfer-events owner=Notifications risk=watch
// @devstore edge api-send-money -> api-get-balance relation=checks_balance confidence=0.93
// @devstore edge api-send-money -> api-deduct-money relation=debits_sender confidence=0.90
// @devstore edge api-send-money -> fn-record-transfer relation=records confidence=0.84
// @devstore edge fn-record-transfer -> queue-transfer-events relation=publishes confidence=0.86
// @devstore edge api-send-money -> svc-wallet-ledger relation=shares_ledger_path confidence=0.78

export async function sendMoney(request) {
  const balance = await getBalance({ accountId: request.senderAccountId });
  if (balance.available < request.amount) throw new Error("Insufficient balance");

  const debit = await deductMoney({
    accountId: request.senderAccountId,
    amount: request.amount
  });

  return recordTransfer({
    debitId: debit.id,
    friendAccountId: request.friendAccountId
  });
}`
};
