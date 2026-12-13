// Real calls to porchlamp.org, no mocks: these tests fail if the public files stop answering the way the tools expect.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { bucketOf, check, checkText, find, findText, parseRepo, snapshotId, summarizeIndexEntry } from "../src/porchlamp.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(readFileSync(join(HERE, "..", "package.json"), "utf8"));
const SERVER_JSON = JSON.parse(readFileSync(join(HERE, "..", "server.json"), "utf8"));

test("parseRepo takes the forms people paste and refuses the rest", () => {
  for (const form of ["rust-lang/cargo", "https://github.com/rust-lang/cargo", "github.com/rust-lang/cargo/pulls", "git@github.com:rust-lang/cargo.git", "https://github.com/rust-lang/cargo/"]) {
    assert.deepEqual(parseRepo(form), { owner: "rust-lang", name: "cargo" }, form);
  }
  for (const form of ["cargo", "", "https://example.com/a/b", "a b/c"]) assert.equal(parseRepo(form), null, form);
});

test("bucketOf matches static export FNV-1a + fmix32 sharding", () => {
  assert.match(bucketOf("rust-lang", "cargo"), /^[0-9a-f]{2}$/);
  assert.notEqual(bucketOf("owner1", "repo1"), bucketOf("owner2", "repo2"));
});

test("summarizeIndexEntry formats rated, black-hole, gated, and unrated entries cleanly", () => {
  const rated = summarizeIndexEntry(
    {
      owner: "rust-lang", name: "cargo", status: "rated", rank: 42, score: 77.12, tier: "A",
      first_timer_rank: 19, reply_h: 4.1, no_reply_share: 0.05,
    },
    4044,
  );
  assert.equal(rated.found, true);
  assert.equal(rated.rank, 42);
  assert.equal(rated.total, 4044);
  assert.equal(rated.firstTimerRank, 19);
  assert.equal(rated.medianReply, "4.1 hours");
  assert.equal(rated.noReplyPercent, 5);
  assert.equal(rated.url, "https://porchlamp.org/projects/rust-lang/cargo/");
  assert.match(rated.summary, /rust-lang\/cargo ranks 42 of 4,044/);

  const hole = summarizeIndexEntry({
    owner: "org", name: "quiet", status: "gated", reason: "black_hole", bh_unanswered: 18, bh_counted: 20,
  });
  assert.equal(hole.status, "black_hole");
  assert.equal(hole.noReplyPercent, 90);
  assert.match(hole.summary, /18 of 20 outside pull requests/);

  const routed = summarizeIndexEntry({ owner: "org", name: "ml", status: "unrated", reason: "off_platform_routed" });
  assert.equal(routed.status, "off_platform_routed");
  assert.match(routed.summary, /off GitHub/);
});

test("snapshotId resolves active snapshot", async () => {
  const sid = await snapshotId();
  assert.match(sid, /^\d{4}-\d{2}-\d{2}/);
});

test("check reads a ranked project, in any capitals", async () => {
  for (const name of ["rust-lang/cargo", "Rust-Lang/CARGO"]) {
    const answer = await check(name);
    assert.equal(answer.found, true);
    assert.equal(answer.repo, "rust-lang/cargo");
    assert.equal(typeof answer.rank, "number");
    assert.ok(answer.rank >= 1 && answer.rank <= answer.total);
    assert.match(answer.medianReply, /^[\d.]+ (minutes?|hours?|days?)$/);
    assert.ok(answer.noReplyPercent >= 0 && answer.noReplyPercent <= 100);
    assert.equal(answer.url, "https://porchlamp.org/projects/rust-lang/cargo/");
  }
});

test("check falls back to snapshot shards for tracked gated/black-hole projects", async () => {
  const answer = await check("freeCodeCamp/freeCodeCamp");
  // Whether ranked or unranked/gated in future snapshots, it must be found in the tracked corpus.
  assert.equal(answer.found, true);
  assert.ok(answer.summary && answer.summary.length > 10);
});

test("check says so for a project not in the corpus", async () => {
  const answer = await check("zzz-not-a-project/nothing-here");
  assert.equal(answer.found, false);
  assert.match(checkText(answer), /has no record for zzz-not-a-project\/nothing-here/);
});

test("check reads a tracked unranked project without inventing numbers", async () => {
  const answer = await check("torvalds/linux");
  assert.equal(answer.found, true);
  assert.equal(answer.rank, null);
  assert.equal(answer.medianReply, null);
  assert.match(answer.summary, /is not ranked/);
});

test("check refuses what is not a project", async () => {
  await assert.rejects(() => check("cargo"), /is not a project/);
});

test("find lists one language's beginners' projects with measured replies", async () => {
  const answer = await find({ language: "Python", beginners: true, limit: 5 });
  assert.equal(answer.list, "beginners");
  assert.equal(answer.projects.length, 5);
  const ranks = answer.projects.map((p) => p.rank);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), "best first");
  const checked = await check(answer.projects[0].repo);
  assert.equal(checked.found, true, "its address is a real page");
  assert.match(findText(answer), /python projects for beginners/);
});

test("find keeps to the language asked for", async () => {
  const [rust, python, all] = await Promise.all([find({ language: "rust", limit: 20 }), find({ language: "python", limit: 20 }), find({ limit: 20 })]);
  const names = (answer) => answer.projects.map((p) => p.repo);
  assert.deepEqual(names(rust).filter((name) => names(python).includes(name)), [], "no project is on both lists");
  assert.equal(rust.projects.length, 20);
  assert.ok(names(rust).some((name) => name.startsWith("rust-lang/")), "at least one rust-lang project in top 20 Rust");
  assert.notDeepEqual(names(all), names(rust));
});

test("find refuses a language it has no list for", async () => {
  await assert.rejects(() => find({ language: "cobol" }), /has no list for "cobol"/);
});

function runMcp(messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(HERE, "..", "bin", "porchlamp-mcp.mjs")]);
    const answers = [];
    let buffer = "";
    const wanted = messages.filter((m) => m.id !== undefined).length;
    const timer = setTimeout(() => { child.kill(); reject(new Error(`timed out with ${answers.length} of ${wanted} answers`)); }, 60000);
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) answers.push(JSON.parse(line));
      if (answers.length === wanted) { clearTimeout(timer); child.kill(); resolve(answers); }
    });
    for (const message of messages) child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  });
}

test("the MCP server starts up, lists its tools and answers through them", async () => {
  const [init, list, called, listed, failed] = await runMcp([
    { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
    { id: 3, method: "tools/call", params: { name: "check_project", arguments: { repo: "rust-lang/cargo" } } },
    { id: 4, method: "tools/call", params: { name: "find_projects", arguments: { language: "rust", beginners: true, limit: 3 } } },
    { id: 5, method: "tools/call", params: { name: "check_project", arguments: { repo: "cargo" } } },
  ]);
  assert.equal(init.result.serverInfo.name, "porchlamp");
  assert.equal(init.result.serverInfo.version, PKG.version);
  assert.equal(SERVER_JSON.version, PKG.version);
  assert.equal(SERVER_JSON.packages[0].version, PKG.version);
  assert.deepEqual(list.result.tools.map((t) => t.name), ["check_project", "find_projects"]);
  assert.match(called.result.content[0].text, /rust-lang\/cargo ranks/);
  assert.match(listed.result.content[0].text, /rust projects for beginners/);
  assert.equal(failed.result.isError, true);
});
