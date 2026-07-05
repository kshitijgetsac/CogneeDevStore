# Cognee Dev Store Hackathon Pitch

## One-Liner

Cognee Dev Store turns every PR into queryable incident memory for large codebases.

## Problem

Modern applications are owned by many teams and built from deep dependency chains. A small API change can affect shared functions, services, tables, queues, and other APIs. When production breaks, the on-call engineer often loses time finding the true owner and the risky dependency path.

## Solution

Dev Store builds a human-confirmed graph of codebase memory:

- APIs
- functions
- services
- data stores
- queues
- teams
- PRs
- incidents
- dependency edges

When a PR changes code, Dev Store proposes new graph edges. The developer confirms them. When an incident happens, an agent queries the graph to explain blast radius, recent changes, owners, and next mitigation steps.

## Why Cognee

Cognee is a strong fit because the product needs persistent graph memory, not just vector search. The same fact can be queried from different angles:

- "What depends on wallet balance and debit?"
- "Which recent PR touched a shared dependency?"
- "Who owns the failing path?"
- "Have we seen a similar incident before?"

## Demo Flow

1. Click "Analyze baseline" to build the graph from the existing bank API annotations.
2. Click "Analyze feature PR" to generate PR #42: "Add send money to friend API."
3. Confirm proposed edges from sendMoney to getBalance, deductMoney, recordTransfer, and the shared wallet ledger.
4. Run incident query: "Failed sendMoney transfers after friend payment launch."
5. Show Dev Store highlighting `/api/bank/sendMoney`, `/api/bank/getBalance`, `/api/bank/deductMoney`, `WalletLedgerService`, `wallet_accounts`, PR #42, and the Transfers/Ledger owner path.

## Differentiator

Dev Store is coverage-aware. It does not pretend to fully understand every codebase automatically. Instead, it combines static analysis, LLM extraction, and developer confirmation so the graph becomes more accurate over time.

## Future Work

- GitHub app for PR comments
- CODEOWNERS ingestion
- AST-based dependency extraction
- OpenTelemetry incident ingest
- Slack incident handoff
- Jira or Linear ownership routing
- Confidence scores that decay when code changes without confirmation
