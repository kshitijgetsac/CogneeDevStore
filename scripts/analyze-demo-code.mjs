#!/usr/bin/env node

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { analyzeSources } from "../src/devstoreAnalyzer.js";

const targetDir = process.argv[2] || "demo-code";
const files = await collectFiles(targetDir);
const sources = await Promise.all(files.map(async (file) => ({
  file,
  source: await readFile(file, "utf8")
})));

const graph = analyzeSources(sources);

console.log(JSON.stringify({
  nodes: graph.nodes.map(({ id, type, label, owner, file }) => ({
    id,
    type,
    label,
    owner,
    file
  })),
  edges: graph.edges.map(({ source, target, relation, confidence, file }) => ({
    source,
    target,
    relation,
    confidence,
    file
  }))
}, null, 2));

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const result = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...await collectFiles(fullPath));
    } else if (entry.isFile() && fullPath.endsWith(".js")) {
      result.push(fullPath);
    }
  }

  return result;
}
