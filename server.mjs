#!/usr/bin/env node

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildLiveGraph } from "./src/devstoreAnalyzer.js";
import { memoryPackets } from "./src/sampleData.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = __dirname;

loadLocalEnv();

const port = Number(process.env.PORT || 5173);
const datasetName = process.env.COGNEE_DATASET || "default_dataset";
const sessionId = process.env.COGNEE_SESSION_ID || `dev-store-${Math.floor(Date.now() / 1000)}`;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml"
};

const server = createServer(async (request, response) => {
  try {
    const requestUrl = new URL(request.url, `http://${request.headers.host}`);

    if (requestUrl.pathname.startsWith("/api/cognee/")) {
      await handleCogneeApi(request, response, requestUrl);
      return;
    }

    if (requestUrl.pathname.startsWith("/api/devstore/")) {
      await handleDevstoreApi(request, response, requestUrl);
      return;
    }

    await serveStatic(requestUrl.pathname, response);
  } catch (error) {
    console.error(error);
    sendJson(response, error.status || 500, {
      error: error.status ? "Cognee request failed" : "Internal server error",
      message: error.message,
      detail: error.payload,
      code: error.code,
      hostname: error.hostname
    });
  }
});

server.listen(port, () => {
  console.log(`Cognee Dev Store running at http://localhost:${port}`);
  if (!isCogneeConfigured()) {
    console.log("Cognee Cloud is not configured yet. Set COGNEE_BASE_URL and COGNEE_API_KEY to enable memory sync.");
  }
});

async function handleDevstoreApi(request, response, requestUrl) {
  const route = requestUrl.pathname;

  if (request.method === "POST" && route === "/api/devstore/analyze-live") {
    const body = await readJsonBody(request);
    const baselineSource = String(body.baselineSource || "");
    const featureSource = String(body.featureSource || "");
    const includeFeature = body.includeFeature !== false;

    if (!baselineSource.trim()) {
      sendJson(response, 400, {
        error: "Missing baseline source",
        message: "Provide baselineSource with @devstore annotations."
      });
      return;
    }

    const graph = buildLiveGraph({
      baselineSource,
      featureSource,
      includeFeature
    });

    sendJson(response, 200, {
      ok: true,
      graph
    });
    return;
  }

  sendJson(response, 404, {
    error: "Not found"
  });
}

async function handleCogneeApi(request, response, requestUrl) {
  const route = requestUrl.pathname;

  if (request.method === "GET" && route === "/api/cognee/status") {
    sendJson(response, 200, {
      configured: isCogneeConfigured(),
      baseUrl: getSafeBaseUrl(),
      datasetName,
      sessionId
    });
    return;
  }

  if (!isCogneeConfigured()) {
    sendJson(response, 503, {
      error: "Cognee is not configured",
      message: "Set COGNEE_BASE_URL and COGNEE_API_KEY before starting the server."
    });
    return;
  }

  if (request.method === "GET" && route === "/api/cognee/diagnose") {
    const result = await diagnoseCogneeConnection();
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "POST" && route === "/api/cognee/seed-demo") {
    const entries = [
      ...memoryPackets.map((packet) => ({
        type: "qa",
        question: packet.question,
        answer: packet.answer
      })),
      {
        type: "qa",
        question: "What is the Dev Store graph model?",
        answer: "Dev Store stores APIs, functions, services, tables, queues, teams, PRs, incidents, and dependency edges as graph memory for incident response."
      }
    ];
    const result = await rememberEntries(entries);
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "POST" && route === "/api/cognee/remember-entries") {
    const body = await readJsonBody(request);
    const entries = Array.isArray(body.entries) ? body.entries : [];

    if (entries.length === 0) {
      sendJson(response, 400, {
        error: "Missing entries",
        message: "Provide a non-empty entries array."
      });
      return;
    }

    const result = await rememberEntries(entries);
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "POST" && route === "/api/cognee/recall") {
    const body = await readJsonBody(request);
    const query = String(body.query || "").trim();

    if (!query) {
      sendJson(response, 400, {
        error: "Missing query",
        message: "Provide a query to recall from Cognee."
      });
      return;
    }

    const result = await recall(query, body.searchType || "GRAPH_COMPLETION");
    sendJson(response, 200, result);
    return;
  }

  sendJson(response, 404, {
    error: "Not found"
  });
}

async function rememberEntries(entries) {
  const safeEntries = entries.map(normalizeEntry);
  const results = [];

  for (const entry of safeEntries) {
    const result = await callCognee("/api/v1/remember/entry", {
      entry,
      dataset_name: datasetName,
      session_id: sessionId
    });
    results.push(result);
  }

  return {
    ok: true,
    count: safeEntries.length,
    datasetName,
    sessionId,
    results
  };
}

async function recall(query, searchType) {
  const result = await callCognee("/api/v1/recall", {
    query,
    session_id: sessionId,
    search_type: searchType
  });

  return {
    ok: true,
    query,
    datasetName,
    sessionId,
    result
  };
}

async function diagnoseCogneeConnection() {
  const baseUrl = process.env.COGNEE_BASE_URL.replace(/\/$/, "");
  const response = await fetch(`${baseUrl}/api/v1/datasets/?session_id=${encodeURIComponent(sessionId)}`, {
    method: "GET",
    headers: {
      "X-Api-Key": process.env.COGNEE_API_KEY
    }
  }).catch((error) => {
    throw normalizeNetworkError(error);
  });
  const payload = await parseResponsePayload(response);

  if (!response.ok) {
    const error = new Error(`Cognee diagnostic request failed with ${response.status}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return {
    ok: true,
    baseUrl: getSafeBaseUrl(),
    datasetName,
    sessionId,
    payload
  };
}

async function callCognee(apiPath, body) {
  const baseUrl = process.env.COGNEE_BASE_URL.replace(/\/$/, "");
  const response = await fetch(`${baseUrl}${apiPath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Api-Key": process.env.COGNEE_API_KEY
    },
    body: JSON.stringify(body)
  }).catch((error) => {
    throw normalizeNetworkError(error);
  });
  const payload = await parseResponsePayload(response);

  if (!response.ok) {
    const error = new Error(`Cognee request failed with ${response.status}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload;
}

function normalizeNetworkError(error) {
  const cause = error.cause || error;
  const code = cause.code || error.code;
  const hostname = cause.hostname || getConfiguredHostname();

  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    const dnsError = new Error(`Cognee base URL hostname cannot be resolved: ${hostname}`);
    dnsError.status = 502;
    dnsError.code = code;
    dnsError.hostname = hostname;
    dnsError.payload = {
      hint: "Open Cognee Cloud, copy the exact API base URL from Connect to Codex, update COGNEE_BASE_URL, then restart npm run dev."
    };
    return dnsError;
  }

  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ECONNRESET") {
    const connectionError = new Error(`Could not connect to Cognee base URL: ${hostname}`);
    connectionError.status = 502;
    connectionError.code = code;
    connectionError.hostname = hostname;
    connectionError.payload = {
      hint: "Check network/VPN/firewall access and confirm the Cognee base URL is reachable from this machine."
    };
    return connectionError;
  }

  const wrappedError = new Error(error.message || "Cognee network request failed");
  wrappedError.status = 502;
  wrappedError.code = code;
  wrappedError.hostname = hostname;
  wrappedError.payload = {
    hint: "The request failed before Cognee returned an HTTP response."
  };
  return wrappedError;
}

function normalizeEntry(entry) {
  return {
    type: "qa",
    question: String(entry.question || "Untitled Dev Store memory").slice(0, 400),
    answer: String(entry.answer || "").slice(0, 8000)
  };
}

async function parseResponsePayload(response) {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1_000_000) {
      throw new Error("Request body is too large");
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function serveStatic(pathname, response) {
  const cleanPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(rootDir, cleanPath));

  if (!filePath.startsWith(rootDir)) {
    sendJson(response, 403, {
      error: "Forbidden"
    });
    return;
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      throw new Error("Not a file");
    }

    const extension = path.extname(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extension] || "application/octet-stream"
    });
    response.end(await readFile(filePath));
  } catch {
    response.writeHead(404, {
      "Content-Type": "text/plain; charset=utf-8"
    });
    response.end("Not found");
  }
}

function isCogneeConfigured() {
  return Boolean(process.env.COGNEE_BASE_URL && process.env.COGNEE_API_KEY);
}

function getSafeBaseUrl() {
  if (!process.env.COGNEE_BASE_URL) {
    return null;
  }

  try {
    const url = new URL(process.env.COGNEE_BASE_URL);
    return url.origin;
  } catch {
    return "configured";
  }
}

function getConfiguredHostname() {
  if (!process.env.COGNEE_BASE_URL) {
    return null;
  }

  try {
    return new URL(process.env.COGNEE_BASE_URL).hostname;
  } catch {
    return process.env.COGNEE_BASE_URL;
  }
}

function loadLocalEnv() {
  const envPath = path.join(rootDir, ".env");

  try {
    const content = readFileSync(envPath, "utf8");
    for (const rawLine of content.split("\n")) {
      const line = rawLine.trim();

      if (!line || line.startsWith("#")) {
        continue;
      }

      const separator = line.indexOf("=");
      if (separator === -1) {
        continue;
      }

      const key = line.slice(0, separator).trim();
      const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, "");

      if (key && process.env[key] == null) {
        process.env[key] = value;
      }
    }
  } catch {
    // Optional local configuration file.
  }
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(payload, null, 2));
}
