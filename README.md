# Cognee Dev Store

Cognee Dev Store is a hackathon MVP for incident-aware codebase memory.

The product idea is simple: every meaningful code change should leave behind graph memory. When an API, function, service, table, or team dependency changes, Dev Store captures that relationship, asks a developer to confirm it, and makes the graph queryable during production incidents.

## Demo Story

1. The existing bank app already has `/api/bank/getBalance` and `/api/bank/deductMoney`.
2. A PR adds `/api/bank/sendMoney`, a friend-transfer feature that uses both existing APIs.
3. Dev Store proposes new graph edges from the PR.
4. The developer confirms the edges.
5. During an incident, an on-call engineer asks why send-money transfers are failing.
6. The incident agent uses graph memory to surface the shared balance/debit dependency, likely owning team, recent PR, and next mitigation steps.

## Live Graph Demo

The app can now generate the demo graph from editable code during the presentation.

1. Open `http://localhost:5173`.
2. In **Live Analyzer**, click **Analyze baseline**.
3. The graph rebuilds from the baseline `@devstore` annotations and shows only `getBalance`, `deductMoney`, and shared ledger nodes.
4. Click **Analyze feature PR**.
5. The app posts the editable PR code to the local server, generates proposed send-money graph edges, and fills the PR review queue.
6. Click **Confirm selected edges**.
7. Run the incident query: `Failed sendMoney transfers after friend payment launch`.

For a live tweak, edit an `@devstore node` or `@devstore edge` line in the text area, then click **Analyze feature PR** again. The graph and PR queue will update from that code.

## How The Graph Is Built Today

The current MVP does **not** use an OpenAI API key to infer dependencies. It uses a deterministic local analyzer that scans `@devstore` annotations in code and converts them into graph nodes and edges.

Current flow:

```text
annotated code
  -> local Dev Store analyzer
  -> dependency graph
  -> proposed PR memories
  -> developer confirmation
  -> Cognee Cloud sync and recall
```

Example annotation:

```js
// @devstore node api-send-money type=api label=/api/bank/sendMoney owner=Transfers risk=new
// @devstore edge api-send-money -> api-get-balance relation=checks_balance confidence=0.93
// @devstore edge api-send-money -> api-deduct-money relation=debits_sender confidence=0.90
```

This lets the demo prove the product workflow end to end without pretending the code understanding layer is complete. The graph is generated live from editable code, but the relationships are supplied through explicit annotations rather than inferred by an LLM.

## What Cognee Does In This MVP

Cognee is used as the memory provider after the graph facts are generated and confirmed. The app stores graph-shaped memories such as:

- `/api/bank/sendMoney` depends on `/api/bank/getBalance`
- `/api/bank/sendMoney` depends on `/api/bank/deductMoney`
- `deductMoney` touches `WalletLedgerService`
- `WalletLedgerService` reads/writes `wallet_accounts`
- Transfers Team owns the new send-money workflow

During incident triage, the app recalls those memories from Cognee and combines them with the local dependency graph to explain likely blast radius, owners, and next actions.

The browser never sees the Cognee API key. The local Node server owns the Cognee calls.

## Future Direction: LLM-Assisted Graph Suggestions

The production version should replace manual `@devstore` annotations with a hybrid extraction pipeline:

```text
feature/API catalog
  + PR diff
  + source files
  + ownership metadata
  -> static analysis
  -> LLM edge suggestion
  -> human review
  -> confirmed Cognee graph memory
```

The feature/API catalog would contain known product surfaces:

- API route
- feature name
- owner/team
- description
- source file paths
- known services, tables, queues, and external dependencies

The scanner would collect code context from a PR:

- changed route handlers
- imports
- function calls
- service calls
- database/table access
- queue or event publishing
- removed or renamed dependencies

An LLM could then propose structured graph updates:

```json
{
  "nodes": [
    {
      "id": "api-send-money",
      "kind": "api",
      "label": "/api/bank/sendMoney",
      "owner": "Transfers Team",
      "risk": "new"
    }
  ],
  "edges": [
    {
      "source": "api-send-money",
      "target": "api-get-balance",
      "relation": "checks balance",
      "confidence": 0.93,
      "rationale": "sendMoney calls getBalance before deducting funds."
    }
  ]
}
```

The important product choice is that the LLM should **suggest** graph changes, not silently write them. Dev Store keeps a developer confirmation step so the graph becomes trustworthy over time.

For the hackathon demo, the honest framing is:

> This MVP uses deterministic annotations to simulate the extraction layer. The production path replaces that with static analysis plus LLM-based node and edge suggestions, while keeping human confirmation before graph memory is persisted to Cognee.

## Run The Functional App

No package install is required. Create a local `.env` file or export the variables in your shell.

`.env`:

```bash
COGNEE_BASE_URL=https://your-cognee-tenant-url
COGNEE_API_KEY=your-cognee-api-key
COGNEE_DATASET=default_dataset
COGNEE_SESSION_ID=hackathon-test
```

Start the app server:

```bash
npm run dev
```

Then open:

```text
http://localhost:5173
```

The browser never receives your Cognee API key. `server.mjs` reads the key locally and exposes small app endpoints under `/api/cognee/*`.

## How It Uses Cognee

This version uses **Cognee Cloud as a provider through REST API calls**, not a browser SDK.

This version also does **not** require `OPENAI_API_KEY`. OpenAI/LLM-based extraction is part of the future direction above, not the current local analyzer.

The local backend calls:

- `POST /api/v1/remember/entry`
- `POST /api/v1/recall`

The frontend calls only the local backend:

- `GET /api/cognee/status`
- `POST /api/cognee/remember-entries`
- `POST /api/cognee/recall`

That split keeps the secret key off the client while making the demo functional.

## Useful Commands

Analyze the sample code annotations:

```bash
npm run analyze
```

Seed demo memories into Cognee Cloud:

```bash
export COGNEE_BASE_URL="https://your-tenant-url"
export COGNEE_API_KEY="your-api-key"
npm run cognee:seed
```

Recall from Cognee Cloud:

```bash
npm run cognee:recall -- "Failed sendMoney transfers after friend payment launch"
```

Diagnose the Cognee connection:

```bash
npm run cognee:diagnose
```

## Troubleshooting Cognee Connection

If sync or recall fails with `ENOTFOUND`, the machine cannot resolve the hostname in `COGNEE_BASE_URL`. That happens before Cognee sees your API key.

Check these first:

- Copy the exact API base URL from Cognee Cloud's **Connect to Codex** setup.
- Make sure `COGNEE_BASE_URL` starts with `https://`.
- Do not include `/api/v1/...` in `COGNEE_BASE_URL`; the app adds API paths itself.
- Restart `npm run dev` after changing `.env`.
- Run `npm run cognee:diagnose` to separate DNS/base URL issues from auth issues.

## Project Structure

```text
.
├── index.html
├── package.json
├── server.mjs
├── src/
│   ├── app.js
│   ├── devstoreAnalyzer.js
│   ├── sampleData.js
│   └── styles.css
├── scripts/
│   ├── analyze-demo-code.mjs
│   └── cognee-devstore.mjs
├── demo-code/
│   ├── routes/
│   └── services/
└── docs/
    └── hackathon-pitch.md
```

## What Makes This Cognee-Shaped

This is not just a static dependency map. The memory unit is a graph edge with human context:

- API depends on function
- Function calls service
- Service reads table
- Team owns service
- PR introduced or changed edge
- Incident touched edge

Cognee can store those nodes, edges, and narrative memories so future agents have context before they inspect logs or source code.

## MVP Scope

Included:

- Interactive dependency graph
- PR graph confirmation workflow
- Incident triage panel
- Browser-to-local-backend Cognee sync and recall
- Ownership and blast-radius view
- Live editable code annotation analyzer
- Cognee Cloud seed and recall CLI

Not included yet:

- OpenAI/LLM-based code scanning
- Real GitHub PR webhook
- Full AST parsing
- Production auth
- Live observability integration
- Automatic team ownership from CODEOWNERS
