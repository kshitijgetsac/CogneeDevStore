import {
  baseGraph as sampleBaseGraph,
  incidents as sampleIncidents,
  liveDemoSources,
  memoryPackets as sampleMemoryPackets,
  prQueue as samplePrQueue
} from "./sampleData.js";

let graphModel = {
  baseGraph: sampleBaseGraph,
  incidents: sampleIncidents,
  memoryPackets: sampleMemoryPackets,
  prQueue: samplePrQueue
};

const state = {
  selectedNodeId: "api-send-money",
  activeTeam: "All",
  search: "",
  loadedPrId: "pr-42",
  acceptedProposalIds: new Set(["proposal-send-money-api"]),
  checkedProposalIds: new Set(getCurrentProposalIds()),
  highlightedNodeIds: new Set(["api-send-money", "api-get-balance", "api-deduct-money"]),
  highlightedEdgeIds: new Set(["edge-send-money-get-balance", "edge-send-money-deduct-money"]),
  triage: null,
  liveAnalyzer: {
    baselineSource: liveDemoSources.baseline,
    featureSource: liveDemoSources.feature,
    busy: false,
    mode: "sample",
    message: "Sample graph loaded",
    lastResult: null,
    error: null
  },
  cognee: {
    status: "checking",
    configured: false,
    message: "Checking Cognee connection...",
    datasetName: null,
    sessionId: null,
    baseUrl: null,
    busy: false,
    operation: null,
    lastSync: null,
    recall: null,
    error: null
  }
};

const app = document.querySelector("#app");

function getLoadedPr() {
  return graphModel.prQueue.find((item) => item.id === state.loadedPrId);
}

function getCurrentProposalIds() {
  return graphModel.prQueue[0]?.proposals.map((proposal) => proposal.id) || [];
}

function getRuntimeNodes() {
  const nodes = new Map(graphModel.baseGraph.nodes.map((node) => [node.id, { ...node, status: "confirmed" }]));
  const loadedPr = getLoadedPr();

  if (loadedPr) {
    for (const proposal of loadedPr.proposals) {
      if (proposal.node) {
        nodes.set(proposal.node.id, {
          ...proposal.node,
          status: state.acceptedProposalIds.has(proposal.id) ? "confirmed" : "proposed",
          proposalId: proposal.id
        });
      }
    }
  }

  return [...nodes.values()];
}

function getRuntimeEdges() {
  const edges = graphModel.baseGraph.edges.map((edge) => ({ ...edge, status: "confirmed" }));
  const loadedPr = getLoadedPr();

  if (loadedPr) {
    for (const proposal of loadedPr.proposals) {
      if (proposal.edge) {
        edges.push({
          ...proposal.edge,
          status: state.acceptedProposalIds.has(proposal.id) ? "confirmed" : "proposed",
          proposalId: proposal.id
        });
      }
    }
  }

  return edges;
}

function byId(items) {
  return new Map(items.map((item) => [item.id, item]));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatConfidence(value) {
  return `${Math.round(value * 100)}%`;
}

function getTeams(nodes) {
  return ["All", ...new Set(nodes.map((node) => node.team).sort())];
}

function nodeMatchesFilters(node) {
  const query = state.search.trim().toLowerCase();
  const teamMatches = state.activeTeam === "All" || node.team === state.activeTeam;
  const queryMatches = !query || [node.label, node.kind, node.owner, node.summary].some((field) => {
    return field.toLowerCase().includes(query);
  });

  return teamMatches && queryMatches;
}

async function checkCogneeStatus() {
  try {
    const response = await fetch("/api/cognee/status");
    const payload = await readResponsePayload(response);

    if (!response.ok) {
      throw new Error(payload.message || payload.error || "Cognee status check failed.");
    }

    state.cognee = {
      ...state.cognee,
      status: payload.configured ? "ready" : "missing",
      configured: payload.configured,
      message: payload.configured ? "Cognee Cloud connected" : "Start with Cognee env vars to enable cloud memory",
      datasetName: payload.datasetName,
      sessionId: payload.sessionId,
      baseUrl: payload.baseUrl,
      error: null
    };
  } catch (error) {
    state.cognee = {
      ...state.cognee,
      status: "unavailable",
      configured: false,
      message: "Run npm run dev to enable app-to-Cognee calls",
      error: error.message
    };
  }

  render();
}

async function runTriage() {
  const input = document.querySelector("#incident-query");
  const query = input?.value.trim() || graphModel.incidents[0]?.query || "Investigate live graph incident";
  const normalizedQuery = query.toLowerCase();
  const incident = graphModel.incidents.find((item) => {
    return normalizedQuery.includes("sendmoney") || normalizedQuery.includes("send money") || normalizedQuery.includes("transfer");
  }) || graphModel.incidents[0];
  if (!incident) {
    return;
  }
  const runtimeEdges = getRuntimeEdges();
  const confirmedTransferEdges = incident.relatedEdges.filter((edgeId) => {
    const edge = runtimeEdges.find((item) => item.id === edgeId);
    return edge?.status === "confirmed";
  });
  const hasConfirmedDebitDependency = confirmedTransferEdges.some((edgeId) => {
    const edge = runtimeEdges.find((item) => item.id === edgeId);
    return edge && edge.source === "api-send-money" && (edge.target === "api-deduct-money" || edge.relation.toLowerCase().includes("debit"));
  });
  const confidenceBoost = hasConfirmedDebitDependency ? 0.07 : 0;

  state.triage = {
    ...incident,
    query,
    hypotheses: incident.hypotheses.map((hypothesis, index) => ({
      ...hypothesis,
      confidence: Math.min(0.98, hypothesis.confidence + (index === 0 ? confidenceBoost : 0))
    }))
  };
  state.highlightedNodeIds = new Set(incident.relatedNodes);
  state.highlightedEdgeIds = new Set(incident.relatedEdges);
  state.selectedNodeId = getRuntimeNodes().some((node) => node.id === "api-send-money") ? "api-send-money" : incident.impacted[0];
  render();

  await recallFromCognee(query);
}

async function confirmCheckedProposals() {
  for (const id of state.checkedProposalIds) {
    state.acceptedProposalIds.add(id);
  }
  state.triage = null;
  render();

  if (state.cognee.status === "ready") {
    await syncCurrentGraphToCognee("confirmed PR graph edges");
  }
}

function resetDemo() {
  const nodes = getRuntimeNodes();
  const edges = getRuntimeEdges();
  state.selectedNodeId = nodes.some((node) => node.id === "api-send-money") ? "api-send-money" : nodes[0]?.id;
  state.activeTeam = "All";
  state.search = "";
  state.acceptedProposalIds = new Set();
  state.checkedProposalIds = new Set(getCurrentProposalIds());
  state.highlightedNodeIds = new Set(["api-send-money", "api-get-balance", "api-deduct-money"].filter((id) => nodes.some((node) => node.id === id)));
  state.highlightedEdgeIds = new Set(edges.filter((edge) => state.highlightedNodeIds.has(edge.source) || state.highlightedNodeIds.has(edge.target)).map((edge) => edge.id));
  state.triage = null;
  state.cognee = {
    ...state.cognee,
    recall: null,
    lastSync: null,
    error: null
  };
  render();
}

async function analyzeLiveCode(includeFeature) {
  state.liveAnalyzer = {
    ...state.liveAnalyzer,
    busy: true,
    mode: includeFeature ? "feature" : "baseline",
    message: includeFeature ? "Analyzing baseline plus feature PR..." : "Analyzing baseline code...",
    error: null
  };
  state.triage = null;
  render();

  try {
    const payload = await postJson("/api/devstore/analyze-live", {
      baselineSource: state.liveAnalyzer.baselineSource,
      featureSource: state.liveAnalyzer.featureSource,
      includeFeature
    });

    graphModel = payload.graph;
    state.loadedPrId = graphModel.prQueue[0]?.id || null;
    state.acceptedProposalIds = new Set();
    state.checkedProposalIds = new Set(getCurrentProposalIds());
    state.activeTeam = "All";
    state.search = "";
    state.cognee = {
      ...state.cognee,
      recall: null,
      lastSync: null,
      error: null
    };
    setDefaultSelection(includeFeature);
    state.liveAnalyzer = {
      ...state.liveAnalyzer,
      busy: false,
      mode: includeFeature ? "feature" : "baseline",
      message: includeFeature ? "Feature PR graph generated from live code" : "Baseline graph generated from live code",
      lastResult: payload.graph.analysis,
      error: null
    };
  } catch (error) {
    state.liveAnalyzer = {
      ...state.liveAnalyzer,
      busy: false,
      error: error.message,
      message: "Live analysis failed"
    };
  }

  render();
}

function setDefaultSelection(preferSendMoney = true) {
  const nodes = getRuntimeNodes();
  const edges = getRuntimeEdges();
  const preferredNodeIds = preferSendMoney
    ? ["api-send-money", "api-get-balance", "api-deduct-money"]
    : ["api-get-balance", "api-deduct-money"];
  const selectedNode = preferredNodeIds.find((id) => nodes.some((node) => node.id === id)) || nodes[0]?.id;

  state.selectedNodeId = selectedNode;
  state.highlightedNodeIds = new Set(preferredNodeIds.filter((id) => nodes.some((node) => node.id === id)));
  if (state.highlightedNodeIds.size === 0 && selectedNode) {
    state.highlightedNodeIds.add(selectedNode);
  }
  state.highlightedEdgeIds = new Set(edges.filter((edge) => {
    return state.highlightedNodeIds.has(edge.source) || state.highlightedNodeIds.has(edge.target);
  }).map((edge) => edge.id));
}

async function syncCurrentGraphToCognee(reason = "manual graph sync") {
  if (state.cognee.status !== "ready") {
    state.cognee = {
      ...state.cognee,
      error: "Cognee Cloud is not configured for this local server."
    };
    render();
    return;
  }

  const entries = buildCogneeEntries(reason);

  state.cognee = {
    ...state.cognee,
    busy: true,
    operation: "sync",
    error: null
  };
  render();

  try {
    const payload = await postJson("/api/cognee/remember-entries", { entries });
    state.cognee = {
      ...state.cognee,
      busy: false,
      operation: null,
      lastSync: {
        count: payload.count,
        datasetName: payload.datasetName,
        sessionId: payload.sessionId,
        reason
      },
      error: null
    };
  } catch (error) {
    state.cognee = {
      ...state.cognee,
      busy: false,
      operation: null,
      error: error.message
    };
  }

  render();
}

async function recallFromCognee(query) {
  if (state.cognee.status !== "ready") {
    return;
  }

  state.cognee = {
    ...state.cognee,
    busy: true,
    operation: "recall",
    error: null
  };
  render();

  try {
    const payload = await postJson("/api/cognee/recall", {
      query,
      searchType: "GRAPH_COMPLETION"
    });
    state.cognee = {
      ...state.cognee,
      busy: false,
      operation: null,
      recall: {
        query,
        answer: formatRecallPayload(payload.result),
        datasetName: payload.datasetName,
        sessionId: payload.sessionId
      },
      error: null
    };
  } catch (error) {
    state.cognee = {
      ...state.cognee,
      busy: false,
      operation: null,
      error: error.message
    };
  }

  render();
}

function buildCogneeEntries(reason) {
  const nodes = getRuntimeNodes();
  const edges = getRuntimeEdges().filter((edge) => edge.status === "confirmed");
  const nodeMap = byId(nodes);
  const loadedPr = getLoadedPr();
  const nodeEntries = nodes.map((node) => ({
    type: "qa",
    question: `What is ${node.label} in Dev Store?`,
    answer: [
      `${node.label} is a ${node.kind} owned by ${node.owner} on ${node.team}.`,
      `Risk is ${node.risk}.`,
      node.summary
    ].join(" ")
  }));
  const edgeEntries = edges.map((edge) => {
    const source = nodeMap.get(edge.source);
    const target = nodeMap.get(edge.target);

    return {
      type: "qa",
      question: `How does ${source?.label || edge.source} relate to ${target?.label || edge.target}?`,
      answer: [
        `${source?.label || edge.source} ${edge.relation} ${target?.label || edge.target}.`,
        `Source owner: ${source?.owner || "unknown"}. Target owner: ${target?.owner || "unknown"}.`,
        `Confidence: ${formatConfidence(edge.confidence)}. Introduced by: ${edge.introducedBy}.`,
        `Memory source: ${reason}.`
      ].join(" ")
    };
  });
  const incidentEntries = graphModel.incidents.map((incident) => ({
    type: "qa",
    question: `How should Dev Store triage ${incident.query}?`,
    answer: [
      `${incident.title} impacts ${incident.impacted.join(", ")}.`,
      `Related graph nodes: ${incident.relatedNodes.join(", ")}.`,
      `Recommended actions: ${incident.nextActions.join(" ")}`
    ].join(" ")
  }));

  return [
    ...graphModel.memoryPackets.map((packet) => ({
      type: "qa",
      question: packet.question,
      answer: packet.answer
    })),
    {
      type: "qa",
      question: `What graph memory did ${loadedPr?.id || "live analyzer"} add?`,
      answer: `${loadedPr?.id || "live analyzer"}: ${loadedPr?.summary || "Generated graph memory from live code analysis."} Confirmed proposal count: ${state.acceptedProposalIds.size}.`
    },
    ...nodeEntries,
    ...edgeEntries,
    ...incidentEntries
  ];
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  const payload = await readResponsePayload(response);

  if (!response.ok) {
    const parts = [
      payload.message || payload.error || `Request failed with ${response.status}`,
      payload.code ? `Code: ${payload.code}` : null,
      payload.hostname ? `Host: ${payload.hostname}` : null,
      payload.detail?.hint || payload.hint || null
    ].filter(Boolean);
    throw new Error(parts.join(" "));
  }

  return payload;
}

async function readResponsePayload(response) {
  const text = await response.text();

  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    return {
      message: text
    };
  }
}

function formatRecallPayload(payload) {
  if (typeof payload === "string") {
    return payload;
  }

  if (Array.isArray(payload)) {
    return payload.map((item) => formatRecallPayload(item)).join("\n\n");
  }

  if (payload && typeof payload === "object") {
    const directAnswer = payload.answer || payload.result || payload.completion || payload.response || payload.output;

    if (directAnswer) {
      return formatRecallPayload(directAnswer);
    }

    return JSON.stringify(payload, null, 2);
  }

  return String(payload ?? "No recall content returned.");
}

function render() {
  const nodes = getRuntimeNodes();
  const edges = getRuntimeEdges();
  const selectedNode = nodes.find((node) => node.id === state.selectedNodeId) || nodes[0];
  const teams = getTeams(nodes);
  const filteredNodes = nodes.filter(nodeMatchesFilters);

  app.innerHTML = `
    <header class="topbar">
      <div>
        <p class="eyebrow">Cognee Hackathon MVP</p>
        <h1>Dev Store</h1>
      </div>
      <div class="topbar__meta" aria-label="Graph health">
        <span><strong>${nodes.length}</strong> nodes</span>
        <span><strong>${edges.length}</strong> edges</span>
        <span><strong>${state.acceptedProposalIds.size}</strong> confirmed PR memories</span>
        <span class="cloud-pill cloud-pill--${escapeHtml(state.cognee.status)}"><strong>${escapeHtml(getCogneeStatusLabel())}</strong> Cognee</span>
      </div>
    </header>

    <section class="incident-bar" aria-label="Incident query">
      <label for="incident-query">Incident query</label>
      <input id="incident-query" type="text" value="${escapeHtml(state.triage?.query || graphModel.incidents[0]?.query || "")}">
      <button class="button button--primary" id="run-triage" type="button">
        <span class="button__icon" aria-hidden="true">${iconSearch()}</span>
        Run triage
      </button>
      <button class="button" id="reset-demo" type="button">
        <span class="button__icon" aria-hidden="true">${iconReset()}</span>
        Reset
      </button>
    </section>

    <main class="workspace">
      <aside class="panel index-panel">
        <div class="panel__header">
          <div>
            <p class="eyebrow">Graph Index</p>
            <h2>Runtime memory</h2>
          </div>
        </div>
        <div class="field-stack">
          <label for="node-search">Search</label>
          <input id="node-search" type="search" value="${escapeHtml(state.search)}" placeholder="API, owner, service">
        </div>
        <div class="team-filter" role="group" aria-label="Team filter">
          ${teams.map((team) => `
            <button class="chip ${team === state.activeTeam ? "is-active" : ""}" data-team="${escapeHtml(team)}" type="button">${escapeHtml(team)}</button>
          `).join("")}
        </div>
        <div class="node-list">
          ${filteredNodes.map((node) => renderNodeListItem(node)).join("")}
        </div>
      </aside>

      <section class="graph-panel" aria-label="Dependency graph">
        <div class="graph-panel__header">
          <div>
            <p class="eyebrow">Dependency Graph</p>
            <h2>API blast radius</h2>
          </div>
          <div class="legend" aria-label="Graph legend">
            <span><i class="legend-dot legend-dot--api"></i>API</span>
            <span><i class="legend-dot legend-dot--function"></i>Function</span>
            <span><i class="legend-dot legend-dot--service"></i>Service</span>
            <span><i class="legend-dot legend-dot--data"></i>Data</span>
          </div>
        </div>
        ${renderGraph(nodes, edges)}
      </section>

      <aside class="panel detail-panel">
        ${renderNodeDetails(selectedNode, edges, nodes)}
      </aside>
    </main>

    <section class="panel live-panel">
      ${renderLiveAnalyzer()}
    </section>

    <section class="lower-grid">
      <section class="panel">
        ${renderPrQueue()}
      </section>
      <section class="panel">
        ${renderTriageReport()}
      </section>
      <section class="panel">
        ${renderMemoryPackets()}
      </section>
    </section>
  `;

  bindEvents();
}

function renderNodeListItem(node) {
  const selected = node.id === state.selectedNodeId;
  const highlighted = state.highlightedNodeIds.has(node.id);

  return `
    <button class="node-row ${selected ? "is-selected" : ""} ${highlighted ? "is-highlighted" : ""}" data-node-id="${escapeHtml(node.id)}" type="button">
      <span class="node-kind node-kind--${escapeHtml(node.kind)}">${escapeHtml(node.kind)}</span>
      <span>
        <strong>${escapeHtml(node.label)}</strong>
        <small>${escapeHtml(node.owner)}</small>
      </span>
      <span class="risk risk--${escapeHtml(node.risk)}">${escapeHtml(node.risk)}</span>
    </button>
  `;
}

function renderGraph(nodes, edges) {
  const nodeMap = byId(nodes);
  const edgeMarkup = edges
    .filter((edge) => nodeMap.has(edge.source) && nodeMap.has(edge.target))
    .map((edge) => {
      const source = nodeMap.get(edge.source);
      const target = nodeMap.get(edge.target);
      const highlighted = state.highlightedEdgeIds.has(edge.id);
      const proposed = edge.status === "proposed";
      const midX = (source.x + target.x) / 2;
      const midY = (source.y + target.y) / 2;

      return `
        <g class="graph-edge ${highlighted ? "is-highlighted" : ""} ${proposed ? "is-proposed" : ""}">
          <line x1="${source.x}" y1="${source.y}" x2="${target.x}" y2="${target.y}" marker-end="url(#arrowhead)"></line>
          <text x="${midX}" y="${midY - 8}">${escapeHtml(edge.relation)}</text>
        </g>
      `;
    })
    .join("");

  const nodeMarkup = nodes.map((node) => {
    const selected = node.id === state.selectedNodeId;
    const highlighted = state.highlightedNodeIds.has(node.id);
    const proposed = node.status === "proposed";
    const lines = splitLabel(node.label);

    return `
      <g class="graph-node graph-node--${escapeHtml(node.kind)} ${selected ? "is-selected" : ""} ${highlighted ? "is-highlighted" : ""} ${proposed ? "is-proposed" : ""}" data-node-id="${escapeHtml(node.id)}" transform="translate(${node.x}, ${node.y})" tabindex="0" role="button" aria-label="${escapeHtml(node.label)}">
        <rect x="-72" y="-34" width="144" height="68" rx="8"></rect>
        <text>
          ${lines.map((line, index) => `<tspan x="0" y="${index === 0 ? -4 : 14}">${escapeHtml(line)}</tspan>`).join("")}
        </text>
        <text class="graph-node__team" x="0" y="28">${escapeHtml(node.team)}</text>
      </g>
    `;
  }).join("");

  return `
    <div class="graph-stage">
      <svg viewBox="0 0 1040 540" role="img" aria-label="Dependency graph from APIs to services and data stores">
        <defs>
          <marker id="arrowhead" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
            <path d="M0,0 L0,6 L7,3 z"></path>
          </marker>
        </defs>
        ${edgeMarkup}
        ${nodeMarkup}
      </svg>
    </div>
  `;
}

function splitLabel(label) {
  if (label.length <= 18) {
    return [label];
  }

  if (label.includes("/")) {
    const parts = label.split("/").filter(Boolean);
    return [`/${parts.slice(0, 2).join("/")}`, parts.slice(2).join("/") || parts.at(-1)];
  }

  const midpoint = Math.ceil(label.length / 2);
  const splitAt = label.lastIndexOf(" ", midpoint) > 0 ? label.lastIndexOf(" ", midpoint) : midpoint;
  return [label.slice(0, splitAt), label.slice(splitAt)].map((line) => line.trim());
}

function renderNodeDetails(node, edges, nodes) {
  if (!node) {
    return `
      <div class="panel__header">
        <div>
          <p class="eyebrow">Node Memory</p>
          <h2>No nodes yet</h2>
        </div>
      </div>
      <p class="node-summary">Run the live analyzer with @devstore node annotations to build graph memory.</p>
    `;
  }

  const related = edges.filter((edge) => edge.source === node.id || edge.target === node.id);
  const nodeMap = byId(nodes);
  const relatedRows = related.map((edge) => {
    const otherId = edge.source === node.id ? edge.target : edge.source;
    const other = nodeMap.get(otherId);
    const direction = edge.source === node.id ? "outbound" : "inbound";

    return `
      <li>
        <span class="edge-direction">${direction}</span>
        <strong>${escapeHtml(edge.relation)}</strong>
        <span>${escapeHtml(other?.label || otherId)}</span>
        <em>${formatConfidence(edge.confidence)}</em>
      </li>
    `;
  }).join("");

  return `
    <div class="panel__header">
      <div>
        <p class="eyebrow">Node Memory</p>
        <h2>${escapeHtml(node.label)}</h2>
      </div>
      <span class="node-kind node-kind--${escapeHtml(node.kind)}">${escapeHtml(node.kind)}</span>
    </div>
    <p class="node-summary">${escapeHtml(node.summary)}</p>
    <dl class="detail-list">
      <div>
        <dt>Owner</dt>
        <dd>${escapeHtml(node.owner)}</dd>
      </div>
      <div>
        <dt>Team</dt>
        <dd>${escapeHtml(node.team)}</dd>
      </div>
      <div>
        <dt>Risk</dt>
        <dd><span class="risk risk--${escapeHtml(node.risk)}">${escapeHtml(node.risk)}</span></dd>
      </div>
    </dl>
    <h3>Connected edges</h3>
    <ul class="edge-list">
      ${relatedRows || "<li>No connected edges yet.</li>"}
    </ul>
  `;
}

function renderLiveAnalyzer() {
  const result = state.liveAnalyzer.lastResult;
  const resultText = result
    ? [
      `baseline ${result.baseline.nodes} nodes/${result.baseline.edges} edges`,
      `feature ${result.feature.nodes} nodes/${result.feature.edges} edges`
    ].join(" | ")
    : "ready";

  return `
    <div class="panel__header">
      <div>
        <p class="eyebrow">Live Analyzer</p>
        <h2>Generate graph from code</h2>
      </div>
      <span class="analyzer-status">${escapeHtml(resultText)}</span>
    </div>
    <div class="code-grid">
      <label class="code-editor">
        <span>Baseline code</span>
        <textarea id="baseline-source" spellcheck="false">${escapeHtml(state.liveAnalyzer.baselineSource)}</textarea>
      </label>
      <label class="code-editor">
        <span>Feature PR code</span>
        <textarea id="feature-source" spellcheck="false">${escapeHtml(state.liveAnalyzer.featureSource)}</textarea>
      </label>
    </div>
    <div class="analyzer-actions">
      <button class="button" id="analyze-baseline" type="button" ${state.liveAnalyzer.busy ? "disabled" : ""}>
        <span class="button__icon" aria-hidden="true">${iconCode()}</span>
        Analyze baseline
      </button>
      <button class="button button--primary" id="analyze-feature" type="button" ${state.liveAnalyzer.busy ? "disabled" : ""}>
        <span class="button__icon" aria-hidden="true">${iconGraph()}</span>
        Analyze feature PR
      </button>
      <span class="analyzer-note">${escapeHtml(state.liveAnalyzer.message)}</span>
    </div>
    ${state.liveAnalyzer.error ? `<p class="error-note">${escapeHtml(state.liveAnalyzer.error)}</p>` : ""}
  `;
}

function renderPrQueue() {
  const loadedPr = getLoadedPr();
  if (!loadedPr) {
    return `
      <div class="panel__header">
        <div>
          <p class="eyebrow">PR Review Queue</p>
          <h2>Awaiting feature analysis</h2>
        </div>
      </div>
      <p class="panel-copy">Analyze the feature PR source to generate proposed graph edges for review.</p>
      <button class="button button--primary" id="confirm-proposals" type="button" disabled>
        <span class="button__icon" aria-hidden="true">${iconCheck()}</span>
        Confirm selected edges
      </button>
    `;
  }
  const proposalRows = loadedPr.proposals.map((proposal) => {
    const accepted = state.acceptedProposalIds.has(proposal.id);
    const checked = state.checkedProposalIds.has(proposal.id);
    const edge = proposal.edge;

    return `
      <label class="proposal-row ${accepted ? "is-accepted" : ""}">
        <input type="checkbox" data-proposal-id="${escapeHtml(proposal.id)}" ${checked ? "checked" : ""} ${accepted ? "disabled" : ""}>
        <span>
          <strong>${escapeHtml(edge?.source || proposal.node?.id)} -> ${escapeHtml(edge?.target || proposal.node?.id)}</strong>
          <small>${escapeHtml(proposal.rationale)}</small>
        </span>
        <em>${accepted ? "confirmed" : formatConfidence(proposal.confidence)}</em>
      </label>
    `;
  }).join("");

  return `
    <div class="panel__header">
      <div>
        <p class="eyebrow">PR Review Queue</p>
        <h2>${escapeHtml(loadedPr.title)}</h2>
      </div>
      <span class="risk risk--${escapeHtml(loadedPr.risk)}">${escapeHtml(loadedPr.risk)}</span>
    </div>
    <p class="panel-copy">${escapeHtml(loadedPr.summary)}</p>
    <div class="proposal-list">${proposalRows}</div>
    <button class="button button--primary" id="confirm-proposals" type="button">
      <span class="button__icon" aria-hidden="true">${iconCheck()}</span>
      Confirm selected edges
    </button>
  `;
}

function renderTriageReport() {
  if (!state.triage) {
    return `
      <div class="panel__header">
        <div>
          <p class="eyebrow">Incident Console</p>
          <h2>Awaiting query</h2>
        </div>
      </div>
      <p class="panel-copy">Run the transfer incident query to generate an owner-aware blast-radius report from the current graph memory.</p>
      <div class="empty-state">
        <span class="empty-state__icon" aria-hidden="true">${iconPulse()}</span>
        <strong>Ready for triage</strong>
      </div>
    `;
  }

  return `
    <div class="panel__header">
      <div>
        <p class="eyebrow">Incident Console</p>
        <h2>${escapeHtml(state.triage.title)}</h2>
      </div>
      <span class="severity">${escapeHtml(state.triage.severity)}</span>
    </div>
    <div class="hypothesis-list">
      ${state.triage.hypotheses.map((hypothesis) => `
        <article class="hypothesis">
          <div>
            <strong>${escapeHtml(hypothesis.title)}</strong>
            <small>${escapeHtml(hypothesis.evidence)}</small>
          </div>
          <span>${formatConfidence(hypothesis.confidence)}</span>
        </article>
      `).join("")}
    </div>
    <h3>Next actions</h3>
    <ol class="action-list">
      ${state.triage.nextActions.map((action) => `<li>${escapeHtml(action)}</li>`).join("")}
    </ol>
    ${renderCogneeRecall()}
  `;
}

function renderMemoryPackets() {
  return `
    <div class="panel__header">
      <div>
        <p class="eyebrow">Cognee Memory Packets</p>
        <h2>Seed payload</h2>
      </div>
    </div>
    <div class="memory-list">
      ${graphModel.memoryPackets.map((packet) => `
        <article class="memory-row">
          <strong>${escapeHtml(packet.question)}</strong>
          <p>${escapeHtml(packet.answer)}</p>
        </article>
      `).join("")}
    </div>
    ${renderCogneeControls()}
  `;
}

function renderCogneeControls() {
  const disabled = state.cognee.status !== "ready" || state.cognee.busy;
  const statusMeta = [
    state.cognee.datasetName ? `dataset: ${state.cognee.datasetName}` : null,
    state.cognee.sessionId ? `session: ${state.cognee.sessionId}` : null
  ].filter(Boolean).join(" | ");

  return `
    <div class="cognee-card">
      <div class="cognee-status">
        <span class="status-dot status-dot--${escapeHtml(state.cognee.status)}"></span>
        <span>
          <strong>${escapeHtml(state.cognee.message)}</strong>
          ${statusMeta ? `<small>${escapeHtml(statusMeta)}</small>` : ""}
        </span>
      </div>
      <div class="cognee-actions">
        <button class="button button--primary" id="sync-cognee" type="button" ${disabled ? "disabled" : ""}>
          <span class="button__icon" aria-hidden="true">${iconCloud()}</span>
          ${state.cognee.operation === "sync" ? "Syncing" : "Sync graph"}
        </button>
        <button class="button" id="ask-cognee" type="button" ${disabled ? "disabled" : ""}>
          <span class="button__icon" aria-hidden="true">${iconSearch()}</span>
          Ask Cognee
        </button>
      </div>
      ${state.cognee.lastSync ? `
        <p class="sync-note">${escapeHtml(`${state.cognee.lastSync.count} memories synced from ${state.cognee.lastSync.reason}.`)}</p>
      ` : ""}
      ${state.cognee.error ? `<p class="error-note">${escapeHtml(state.cognee.error)}</p>` : ""}
    </div>
  `;
}

function renderCogneeRecall() {
  if (state.cognee.operation === "recall") {
    return `
      <h3>Cognee recall</h3>
      <div class="recall-box">Recalling graph memory from Cognee...</div>
    `;
  }

  if (!state.cognee.recall) {
    return "";
  }

  return `
    <h3>Cognee recall</h3>
    <div class="recall-box">${escapeHtml(state.cognee.recall.answer)}</div>
  `;
}

function getCogneeStatusLabel() {
  if (state.cognee.status === "ready") {
    return "Connected";
  }

  if (state.cognee.status === "checking") {
    return "Checking";
  }

  if (state.cognee.status === "missing") {
    return "Missing env";
  }

  return "Local only";
}

function bindEvents() {
  document.querySelector("#run-triage")?.addEventListener("click", () => {
    void runTriage();
  });
  document.querySelector("#reset-demo")?.addEventListener("click", resetDemo);
  document.querySelector("#confirm-proposals")?.addEventListener("click", () => {
    void confirmCheckedProposals();
  });
  document.querySelector("#sync-cognee")?.addEventListener("click", () => {
    void syncCurrentGraphToCognee("manual graph sync");
  });
  document.querySelector("#ask-cognee")?.addEventListener("click", () => {
    const input = document.querySelector("#incident-query");
    void recallFromCognee(input?.value.trim() || graphModel.incidents[0]?.query || "Investigate live graph incident");
  });
  document.querySelector("#analyze-baseline")?.addEventListener("click", () => {
    void analyzeLiveCode(false);
  });
  document.querySelector("#analyze-feature")?.addEventListener("click", () => {
    void analyzeLiveCode(true);
  });
  document.querySelector("#baseline-source")?.addEventListener("input", (event) => {
    state.liveAnalyzer.baselineSource = event.target.value;
  });
  document.querySelector("#feature-source")?.addEventListener("input", (event) => {
    state.liveAnalyzer.featureSource = event.target.value;
  });

  document.querySelector("#node-search")?.addEventListener("input", (event) => {
    state.search = event.target.value;
    render();
    requestAnimationFrame(() => {
      const searchInput = document.querySelector("#node-search");
      searchInput?.focus();
      searchInput?.setSelectionRange(state.search.length, state.search.length);
    });
  });

  document.querySelectorAll("[data-team]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeTeam = button.dataset.team;
      render();
    });
  });

  document.querySelectorAll("[data-node-id]").forEach((element) => {
    element.addEventListener("click", () => {
      state.selectedNodeId = element.dataset.nodeId;
      state.highlightedNodeIds = new Set([element.dataset.nodeId]);
      state.highlightedEdgeIds = new Set(
        getRuntimeEdges()
          .filter((edge) => edge.source === element.dataset.nodeId || edge.target === element.dataset.nodeId)
          .map((edge) => edge.id)
      );
      render();
    });
  });

  document.querySelectorAll("[data-proposal-id]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        state.checkedProposalIds.add(checkbox.dataset.proposalId);
      } else {
        state.checkedProposalIds.delete(checkbox.dataset.proposalId);
      }
    });
  });

  document.querySelector("#incident-query")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      void runTriage();
    }
  });
}

function iconSearch() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="11" cy="11" r="7"></circle>
      <path d="M16.5 16.5 21 21"></path>
    </svg>
  `;
}

function iconReset() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.3-5.7"></path>
      <path d="M4 4v6h6"></path>
    </svg>
  `;
}

function iconCheck() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m5 12 4 4L19 6"></path>
    </svg>
  `;
}

function iconPulse() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12h4l3-7 4 14 3-7h4"></path>
    </svg>
  `;
}

function iconCloud() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M17.5 19H8a5 5 0 1 1 1.4-9.8A6 6 0 0 1 21 11.5 3.8 3.8 0 0 1 17.5 19Z"></path>
      <path d="M12 13v5"></path>
      <path d="m9.5 15.5 2.5-2.5 2.5 2.5"></path>
    </svg>
  `;
}

function iconCode() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9 18-6-6 6-6"></path>
      <path d="m15 6 6 6-6 6"></path>
    </svg>
  `;
}

function iconGraph() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="6" cy="7" r="3"></circle>
      <circle cx="18" cy="7" r="3"></circle>
      <circle cx="12" cy="18" r="3"></circle>
      <path d="M8.5 8.6 11 15"></path>
      <path d="M15.5 8.6 13 15"></path>
      <path d="M9 7h6"></path>
    </svg>
  `;
}

render();
void checkCogneeStatus();
