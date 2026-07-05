#!/usr/bin/env node

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { memoryPackets } from "../src/sampleData.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, "..");

loadLocalEnv();

const command = process.argv[2];
const args = process.argv.slice(3);
const baseUrl = process.env.COGNEE_BASE_URL;
const apiKey = process.env.COGNEE_API_KEY;
const datasetName = process.env.COGNEE_DATASET || "default_dataset";
const sessionId = process.env.COGNEE_SESSION_ID || `dev-store-${Math.floor(Date.now() / 1000)}`;

if (!command || command === "help") {
  printHelp();
  process.exit(0);
}

if (!baseUrl || !apiKey) {
  console.error("Missing COGNEE_BASE_URL or COGNEE_API_KEY.");
  console.error("Export both values from Cognee Cloud before running this command.");
  process.exit(1);
}

if (command === "seed-demo") {
  await seedDemo();
} else if (command === "diagnose") {
  await diagnose();
} else if (command === "recall") {
  await recall(args.join(" "));
} else {
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}

async function seedDemo() {
  for (const packet of memoryPackets) {
    await rememberEntry({
      type: "qa",
      question: packet.question,
      answer: packet.answer
    });
  }

  await rememberEntry({
    type: "qa",
    question: "What is the Dev Store graph model?",
    answer: "Dev Store stores APIs, functions, services, tables, queues, teams, PRs, incidents, and dependency edges as graph memory for incident response."
  });

  console.log(`Seeded ${memoryPackets.length + 1} memories into ${datasetName}.`);
  console.log(`Session: ${sessionId}`);
}

async function diagnose() {
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/v1/datasets/?session_id=${encodeURIComponent(sessionId)}`, {
      method: "GET",
      headers: {
        "X-Api-Key": apiKey
      }
    });

    await printResponse(response);
  } catch (error) {
    printNetworkError(error);
    process.exit(1);
  }
}

async function recall(query) {
  if (!query) {
    console.error("Provide a recall query.");
    process.exit(1);
  }

  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/v1/recall`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Api-Key": apiKey
    },
    body: JSON.stringify({
      query,
      session_id: sessionId,
      search_type: "GRAPH_COMPLETION"
    })
  });

  await printResponse(response);
}

async function rememberEntry(entry) {
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/v1/remember/entry`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Api-Key": apiKey
    },
    body: JSON.stringify({
      entry,
      dataset_name: datasetName,
      session_id: sessionId
    })
  });

  if (!response.ok) {
    await printResponse(response);
    process.exit(1);
  }
}

async function printResponse(response) {
  const text = await response.text();
  const output = safeJson(text);

  if (!response.ok) {
    console.error(`Cognee request failed with ${response.status}.`);
    console.error(output);
    return;
  }

  console.log(output);
}

function safeJson(text) {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function printHelp() {
  console.log(`Cognee Dev Store CLI

Commands:
  seed-demo             Store sample Dev Store memories in Cognee
  diagnose             Test Cognee base URL, DNS, and API key
  recall <query>        Recall graph memory for a query

Environment:
  COGNEE_BASE_URL       Cognee tenant base URL
  COGNEE_API_KEY        Cognee API key
  COGNEE_DATASET        Optional dataset name, defaults to default_dataset
  COGNEE_SESSION_ID     Optional session id
`);
}

function printNetworkError(error) {
  const cause = error.cause || error;
  const code = cause.code || error.code || "UNKNOWN";
  const hostname = cause.hostname || getConfiguredHostname();

  console.error(`Cognee network request failed. Code: ${code}`);

  if (hostname) {
    console.error(`Host: ${hostname}`);
  }

  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    console.error("The Cognee base URL hostname cannot be resolved by DNS.");
    console.error("Copy the exact API base URL from Cognee Cloud's Connect to Codex setup, update COGNEE_BASE_URL, then retry.");
  } else {
    console.error(error.message);
  }
}

function getConfiguredHostname() {
  try {
    return new URL(baseUrl).hostname;
  } catch {
    return baseUrl;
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
