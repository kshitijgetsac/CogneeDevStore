const KIND_COLUMNS = {
  api: 160,
  function: 420,
  service: 680,
  table: 900,
  queue: 900,
  unknown: 680
};

export function analyzeSources(sources) {
  const graph = {
    nodes: [],
    edges: [],
    warnings: []
  };

  for (const sourceFile of sources) {
    const file = sourceFile.file || "inline.js";
    const source = String(sourceFile.source || "");

    for (const [lineIndex, line] of source.split("\n").entries()) {
      const annotation = parseAnnotation(line);
      if (!annotation) {
        continue;
      }

      if (annotation.kind === "node") {
        graph.nodes.push({
          id: annotation.id,
          type: annotation.fields.type || "unknown",
          label: annotation.fields.label || annotation.id,
          owner: annotation.fields.owner || "unknown",
          team: annotation.fields.team || annotation.fields.owner || "unknown",
          risk: annotation.fields.risk || "normal",
          summary: annotation.fields.summary || `Detected from ${file}:${lineIndex + 1}.`,
          file
        });
      }

      if (annotation.kind === "edge") {
        graph.edges.push({
          id: annotation.fields.id || makeEdgeId(annotation.source, annotation.fields.relation, annotation.target),
          source: annotation.source,
          target: annotation.target,
          relation: displayValue(annotation.fields.relation || "depends_on"),
          confidence: Number(annotation.fields.confidence || 0.75),
          file
        });
      }
    }
  }

  return dedupeGraph(graph);
}

export function buildLiveGraph({ baselineSource = "", featureSource = "", includeFeature = true } = {}) {
  const baselineAnalysis = analyzeSources([
    {
      file: "baseline-bank.js",
      source: baselineSource
    }
  ]);
  const featureAnalysis = includeFeature
    ? analyzeSources([
      {
        file: "feature-pr-send-money.js",
        source: featureSource
      }
    ])
    : {
      nodes: [],
      edges: [],
      warnings: []
    };
  const baseNodeIds = new Set(baselineAnalysis.nodes.map((node) => node.id));
  const allNodes = layoutNodes(mergeNodes(baselineAnalysis.nodes, featureAnalysis.nodes));
  const nodeMap = new Map(allNodes.map((node) => [node.id, node]));
  const baseGraph = {
    nodes: allNodes.filter((node) => baseNodeIds.has(node.id)),
    edges: baselineAnalysis.edges.map((edge) => toRuntimeEdge(edge, "live baseline"))
  };
  const prQueue = includeFeature
    ? [buildLivePr(featureAnalysis, nodeMap, baseNodeIds)].filter((pr) => pr.proposals.length > 0)
    : [];
  const incidents = buildLiveIncidents(allNodes, baseGraph.edges, prQueue);
  const memoryPackets = buildLiveMemoryPackets(prQueue, incidents);

  return {
    baseGraph,
    prQueue,
    incidents,
    memoryPackets,
    analysis: {
      baseline: {
        nodes: baselineAnalysis.nodes.length,
        edges: baselineAnalysis.edges.length
      },
      feature: {
        nodes: featureAnalysis.nodes.length,
        edges: featureAnalysis.edges.length
      },
      warnings: [
        ...baselineAnalysis.warnings,
        ...featureAnalysis.warnings
      ]
    }
  };
}

export function parseAnnotation(line) {
  const marker = "@devstore";
  const index = line.indexOf(marker);

  if (index === -1) {
    return null;
  }

  const content = line.slice(index + marker.length).trim();

  if (content.startsWith("node ")) {
    const [id, ...pairs] = content.slice("node ".length).trim().split(/\s+/);
    return {
      kind: "node",
      id,
      fields: parsePairs(pairs)
    };
  }

  if (content.startsWith("edge ")) {
    const match = content.match(/^edge\s+(\S+)\s+->\s+(\S+)\s*(.*)$/);
    if (!match) {
      return null;
    }

    return {
      kind: "edge",
      source: match[1],
      target: match[2],
      fields: parsePairs(match[3].trim().split(/\s+/).filter(Boolean))
    };
  }

  return null;
}

function buildLivePr(featureAnalysis, nodeMap, baseNodeIds) {
  const attachedNodeIds = new Set();
  const proposals = [];

  for (const edge of featureAnalysis.edges) {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    const newNode = [sourceNode, targetNode].find((node) => {
      return node && !baseNodeIds.has(node.id) && !attachedNodeIds.has(node.id);
    });

    if (newNode) {
      attachedNodeIds.add(newNode.id);
    }

    proposals.push({
      id: `proposal-${edge.id}`,
      confidence: edge.confidence,
      rationale: `Analyzer found ${edge.source} -> ${edge.target} in ${edge.file}.`,
      node: newNode || undefined,
      edge: toRuntimeEdge(edge, "PR #42")
    });
  }

  for (const node of featureAnalysis.nodes) {
    if (!baseNodeIds.has(node.id) && !attachedNodeIds.has(node.id)) {
      proposals.push({
        id: `proposal-${node.id}`,
        confidence: 0.8,
        rationale: `Analyzer found new ${node.type} node ${node.label}.`,
        node: nodeMap.get(node.id)
      });
    }
  }

  return {
    id: "pr-42",
    title: "Add send money to friend API",
    author: "Live analyzer",
    mergedAt: "just now",
    risk: "high",
    summary: "Generated from editable feature PR code in the live analyzer.",
    proposals
  };
}

function buildLiveIncidents(nodes, baseEdges, prQueue) {
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const proposalEdges = prQueue.flatMap((pr) => pr.proposals.map((proposal) => proposal.edge).filter(Boolean));
  const allEdges = [...baseEdges, ...proposalEdges];
  const sendMoney = nodeMap.get("api-send-money") || nodes.find((node) => node.kind === "api" && !node.id.includes("get-balance"));
  const relatedEdges = allEdges.filter((edge) => {
    return edge.source === sendMoney?.id || edge.target === sendMoney?.id || ["api-get-balance", "api-deduct-money", "svc-wallet-ledger"].includes(edge.source) || ["api-get-balance", "api-deduct-money", "svc-wallet-ledger", "table-wallet-accounts"].includes(edge.target);
  });
  const relatedNodeIds = new Set([sendMoney?.id].filter(Boolean));

  for (const edge of relatedEdges) {
    relatedNodeIds.add(edge.source);
    relatedNodeIds.add(edge.target);
  }

  return [
    {
      id: "inc-live-1",
      title: "Failed transfers after send money launch",
      query: "Failed sendMoney transfers after friend payment launch",
      detectedAt: "6 minutes ago",
      severity: "sev2",
      impacted: [sendMoney?.id || "api-send-money"],
      relatedNodes: [...relatedNodeIds],
      relatedEdges: relatedEdges.map((edge) => edge.id),
      hypotheses: [
        {
          title: "sendMoney now depends on both balance and debit APIs",
          confidence: 0.85,
          owner: "Transfers Team",
          evidence: "The live analyzer found sendMoney edges to getBalance and deductMoney."
        },
        {
          title: "Wallet ledger locking or idempotency conflict",
          confidence: 0.72,
          owner: "Ledger Team",
          evidence: "Balance reads and debit writes converge on the shared wallet ledger path."
        },
        {
          title: "Transfer event publishing is less likely",
          confidence: 0.38,
          owner: "Notifications Team",
          evidence: "Transfer events are downstream of the debit path."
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
}

function buildLiveMemoryPackets(prQueue, incidents) {
  const confirmedEdges = prQueue.flatMap((pr) => pr.proposals.map((proposal) => proposal.edge).filter(Boolean));

  return [
    {
      question: "What did the live analyzer generate?",
      answer: `The live analyzer generated ${confirmedEdges.length} proposed dependency edges from the editable feature PR source.`
    },
    {
      question: "Why can sendMoney failures affect balance and debit APIs?",
      answer: "/api/bank/sendMoney uses /api/bank/getBalance before calling /api/bank/deductMoney, so incidents should inspect the shared wallet ledger path."
    },
    {
      question: "What incident query matches this graph?",
      answer: incidents[0]?.query || "Ask about the API changed by the live PR."
    }
  ];
}

function mergeNodes(...nodeGroups) {
  const nodes = new Map();

  for (const group of nodeGroups) {
    for (const node of group) {
      if (!nodes.has(node.id)) {
        nodes.set(node.id, toRuntimeNode(node));
      }
    }
  }

  return [...nodes.values()];
}

function layoutNodes(nodes) {
  const grouped = nodes.reduce((groups, node) => {
    const kind = node.kind || "unknown";
    groups.set(kind, [...(groups.get(kind) || []), node]);
    return groups;
  }, new Map());

  return nodes.map((node) => {
    const group = grouped.get(node.kind || "unknown") || [node];
    const index = group.findIndex((item) => item.id === node.id);
    const span = group.length <= 1 ? 0 : 340 / (group.length - 1);
    const y = group.length <= 1 ? 270 : 100 + span * index;

    return {
      ...node,
      x: KIND_COLUMNS[node.kind] || KIND_COLUMNS.unknown,
      y: Math.round(y)
    };
  });
}

function toRuntimeNode(node) {
  const kind = node.type || node.kind || "unknown";
  const owner = formatOwner(node.owner);

  return {
    id: node.id,
    label: String(node.label || node.id).trim(),
    kind,
    team: displayValue(node.team || node.owner || "unknown"),
    owner,
    risk: node.risk || defaultRisk(kind),
    summary: String(node.summary || `${node.label || node.id} was generated from live analyzer annotations.`).trim()
  };
}

function toRuntimeEdge(edge, introducedBy) {
  return {
    id: edge.id || makeEdgeId(edge.source, edge.relation, edge.target),
    source: edge.source,
    target: edge.target,
    relation: displayValue(edge.relation || "depends_on"),
    confidence: Number.isFinite(edge.confidence) ? edge.confidence : 0.75,
    introducedBy
  };
}

function dedupeGraph(graph) {
  const nodeIds = new Set();
  const edgeIds = new Set();

  return {
    nodes: graph.nodes.filter((node) => {
      if (nodeIds.has(node.id)) {
        return false;
      }
      nodeIds.add(node.id);
      return true;
    }),
    edges: graph.edges.filter((edge) => {
      if (edgeIds.has(edge.id)) {
        return false;
      }
      edgeIds.add(edge.id);
      return true;
    }),
    warnings: graph.warnings
  };
}

function parsePairs(pairs) {
  const fields = {};

  for (const pair of pairs) {
    const separator = pair.indexOf("=");
    if (separator === -1) {
      continue;
    }

    const key = pair.slice(0, separator);
    const value = pair.slice(separator + 1).replace(/^"|"$/g, "");
    fields[key] = value;
  }

  return fields;
}

function makeEdgeId(source, relation, target) {
  return `edge-${slug(source)}-${slug(relation || "depends-on")}-${slug(target)}`;
}

function slug(value) {
  return String(value)
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

function displayValue(value) {
  return String(value || "")
    .replaceAll("_", " ")
    .trim();
}

function formatOwner(owner) {
  const clean = displayValue(owner || "unknown");

  if (clean.toLowerCase().endsWith("team") || clean.toLowerCase().endsWith("platform")) {
    return clean;
  }

  return `${clean} Team`;
}

function defaultRisk(kind) {
  if (kind === "api") {
    return "elevated";
  }

  if (kind === "service") {
    return "watch";
  }

  if (kind === "table" || kind === "queue") {
    return "watch";
  }

  return "normal";
}
