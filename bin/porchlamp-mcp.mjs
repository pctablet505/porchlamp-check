#!/usr/bin/env node
// An MCP server over stdio, with no dependencies: lets an AI assistant ask Porchlamp about a project.
import { createInterface } from "node:readline";
import { check, checkText, find, findText, PACKAGE_VERSION } from "../src/porchlamp.mjs";

const TOOLS = [
  {
    name: "check_project",
    description:
      "What happens to pull requests from outsiders at one GitHub project: its median time to a first human reply, the share that got no reply within 14 days, black-hole/gate status across 11,000 repositories, and its Porchlamp rank. Use it before recommending a project to contribute to.",
    inputSchema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "owner/name or a GitHub address, for example rust-lang/cargo" },
        live: { type: "boolean", description: "fall back to GitHub's public API if absent from the 11k snapshot (default false)" },
      },
      required: ["repo"],
    },
  },
  {
    name: "find_projects",
    description:
      "Open source projects to contribute to, ranked by what happens to a stranger's pull request, not by stars. Optionally for one language, or the ranking for beginners and first-time contributors.",
    inputSchema: {
      type: "object",
      properties: {
        language: { type: "string", description: "python, javascript, rust, go, java or c++" },
        beginners: { type: "boolean", description: "the ranking for beginners and first-time contributors" },
        limit: { type: "integer", description: "how many projects, 10 if left out", minimum: 1, maximum: 50 },
      },
    },
  },
];

async function callTool(name, args = {}) {
  if (name === "check_project") return checkText(await check(args.repo, { live: Boolean(args.live) }));
  if (name === "find_projects") return findText(await find({ language: args.language, beginners: args.beginners, limit: args.limit ?? 10 }));
  throw new Error(`no tool named ${name}`);
}

function send(message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

async function handle({ id, method, params }) {
  if (id === undefined) return; // a notification needs no answer
  if (method === "initialize") {
    send({
      id,
      result: {
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "porchlamp", version: PACKAGE_VERSION },
      },
    });
  } else if (method === "ping") {
    send({ id, result: {} });
  } else if (method === "tools/list") {
    send({ id, result: { tools: TOOLS } });
  } else if (method === "tools/call") {
    try {
      send({ id, result: { content: [{ type: "text", text: await callTool(params.name, params.arguments) }] } });
    } catch (error) {
      send({ id, result: { content: [{ type: "text", text: error.message }], isError: true } });
    }
  } else {
    send({ id, error: { code: -32601, message: `no method ${method}` } });
  }
}

let pending = Promise.resolve();
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ id: null, error: { code: -32700, message: "not JSON" } });
    return;
  }
  pending = pending.then(() => handle(message));
});
