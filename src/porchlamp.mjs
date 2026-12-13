// Reads Porchlamp's public, static files (and optionally GitHub's public API only when `live: true`).
import { readFileSync } from "node:fs";

export const PACKAGE_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
export const SITE = "https://porchlamp.org";
const BUCKETS = 256;

const LANGUAGES = {
  python: "pypi",
  javascript: "npm",
  js: "npm",
  typescript: "npm",
  ts: "npm",
  rust: "crates",
  go: "go",
  golang: "go",
  java: "maven",
  c: "systems",
  "c++": "systems",
  cpp: "systems",
};

export const LANGUAGE_NAMES = Object.keys(LANGUAGES);

/** `owner/name` from what a person pastes: `owner/name`, a GitHub address, or a clone address. Null if it is not one. */
export function parseRepo(input) {
  const text = String(input || "").trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const match = text.match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)?([\w.-]+)\/([\w.-]+)(?:\/.*)?$/);
  return match ? { owner: match[1], name: match[2] } : null;
}

/** FNV-1a (32-bit) + murmur3 fmix32 mod 256: matches Porchlamp static shard naming. */
export function bucketOf(owner, name) {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(`${owner}/${name}`)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h % BUCKETS).toString(16).padStart(2, "0");
}

function decodeEntities(text) {
  return text
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function replyText(hours) {
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} minutes`;
  if (hours < 48) return `${Math.round(hours * 10) / 10} hours`;
  return `${Math.round(hours / 24)} days`;
}

const NOT_RANKED_REASONS = {
  archived: "is not ranked (archived).",
  stale: "is not ranked (no recent human maintainer commits).",
  unlicensed: "is not ranked (no OSI open-source license on record).",
  non_software: "is not ranked (classified as non-software).",
  fork: "is not ranked (fork of another repository).",
  mirror: "is not ranked (mirror of another repository).",
  no_external_workflow: "is not ranked (too little outside pull-request workflow).",
  "unrated: no_external_workflow": "is not ranked (too little outside pull-request workflow).",
  off_platform_routed: "is not ranked (reviews contributions off GitHub).",
  "unrated: off_platform_routed": "is not ranked (reviews contributions off GitHub).",
  insufficient_evidence: "is not ranked (measured evidence below the coverage floor).",
};

/** Summarize one entry from `/data/<sid>/repos-index.json` into the standard check() answer shape. */
export function summarizeIndexEntry(entry, totalRated = null) {
  const key = `${entry.owner}/${entry.name}`;
  if (entry.status === "rated") {
    const url = `${SITE}/projects/${entry.owner.toLowerCase()}/${entry.name.toLowerCase()}/`;
    const medianReply = typeof entry.reply_h === "number" ? replyText(entry.reply_h) : null;
    const noReplyPercent = typeof entry.no_reply_share === "number" ? Math.round(entry.no_reply_share * 100) : null;
    const rankPart =
      typeof entry.rank === "number" && typeof totalRated === "number"
        ? `${key} ranks ${entry.rank.toLocaleString("en-US")} of ${totalRated.toLocaleString("en-US")}.`
        : typeof entry.rank === "number"
          ? `${key} ranks #${entry.rank.toLocaleString("en-US")}.`
          : `${key} is ranked on Porchlamp.`;
    const replyPart =
      medianReply !== null && noReplyPercent !== null
        ? ` Outside pull requests get a first human reply in a median of ${medianReply}; ${noReplyPercent}% got none within 14 days.`
        : medianReply !== null
          ? ` Outside pull requests get a first human reply in a median of ${medianReply}.`
          : "";
    return {
      found: true,
      inCorpus: true,
      repo: key,
      url,
      status: "rated",
      summary: `${rankPart}${replyPart}`,
      medianReply,
      noReplyPercent,
      rank: typeof entry.rank === "number" ? entry.rank : null,
      total: typeof totalRated === "number" ? totalRated : null,
      firstTimerRank: typeof entry.first_timer_rank === "number" ? entry.first_timer_rank : null,
      tier: entry.tier || null,
      score: typeof entry.score === "number" ? entry.score : null,
    };
  }
  const url = `${SITE}/?repo=${encodeURIComponent(key)}`;
  const reason = entry.reason || entry.status || "unrated";
  if (reason === "black_hole") {
    const hasCounts = typeof entry.bh_counted === "number" && entry.bh_counted > 0 && typeof entry.bh_unanswered === "number";
    const detailText = hasCounts
      ? `: ${entry.bh_unanswered} of ${entry.bh_counted} outside pull requests got no human reply within 14 days.`
      : ": most outside pull requests received no reply within 14 days.";
    return {
      found: true,
      inCorpus: true,
      repo: key,
      url,
      status: "black_hole",
      summary: `${key} is excluded as a black hole${detailText}`,
      medianReply: null,
      noReplyPercent: hasCounts ? Math.round((entry.bh_unanswered / entry.bh_counted) * 100) : null,
      rank: null,
      total: null,
    };
  }
  return {
    found: true,
    inCorpus: true,
    repo: key,
    url,
    status: reason,
    summary: `${key} ${NOT_RANKED_REASONS[reason] || `is tracked in Porchlamp (${reason}) and not ranked.`}`,
    medianReply: null,
    noReplyPercent: null,
    rank: null,
    total: null,
  };
}

let cachedLatest = null;
let cachedIndex = undefined;

async function fetchLatestMeta() {
  if (cachedLatest) return cachedLatest;
  const latest = await fetch(`${SITE}/data/latest.json`);
  if (latest.ok) {
    const data = await latest.json();
    if (data && data.snapshot_id) {
      cachedLatest = data;
      return cachedLatest;
    }
  }
  return null;
}

async function lookupReposIndex(owner, name) {
  const latest = await fetchLatestMeta();
  const rel = latest?.paths?.repos_index;
  if (!rel) return { checked: false, hit: null };
  if (cachedIndex === undefined) {
    const res = await fetch(`${SITE}${rel.startsWith("/") ? rel : `/${rel}`}`);
    cachedIndex = res.ok ? await res.json() : null;
  }
  if (!cachedIndex || !cachedIndex.repos) return { checked: false, hit: null };
  const entry = cachedIndex.repos[`${owner}/${name}`.toLowerCase()];
  if (!entry) return { checked: true, hit: null };
  const totalRated = typeof latest?.counts?.rated === "number" ? latest.counts.rated : null;
  return { checked: true, hit: summarizeIndexEntry(entry, totalRated) };
}

function summarizeRecord(key, record) {
  const detail = record?.detail || {};
  const gate = detail.gate_reason || null;
  const unrated = detail.unrated_reason || null;
  const url = `${SITE}/?repo=${encodeURIComponent(key)}`;
  if (gate === "black_hole") {
    const bh = detail.black_hole_evidence;
    const detailText = bh && bh.population_n ? `: ${bh.unanswered} of ${bh.population_n} outside pull requests got no human reply within 14 days.` : ": most outside pull requests received no reply within 14 days.";
    return {
      found: true,
      inCorpus: true,
      repo: key,
      url,
      status: "black_hole",
      summary: `${key} is excluded as a black hole${detailText}`,
      medianReply: null,
      noReplyPercent: bh && bh.population_n ? Math.round((bh.unanswered / bh.population_n) * 100) : null,
      rank: null,
      total: null,
    };
  }
  const label = gate || unrated || "unrated";
  return {
    found: true,
    inCorpus: true,
    repo: key,
    url,
    status: label,
    summary: `${key} ${NOT_RANKED_REASONS[label] || `is tracked in Porchlamp (${label}) and not ranked.`}`,
    medianReply: null,
    noReplyPercent: null,
    rank: null,
    total: null,
  };
}

async function lookupCorpusShard(owner, name) {
  const sid = await snapshotId();
  const bucket = bucketOf(owner, name);
  const res = await fetch(`${SITE}/data/${sid}/repos/${bucket}.json`);
  if (!res.ok) return null;
  const shard = await res.json();
  const want = `${owner}/${name}`.toLowerCase();
  const match = Object.keys(shard).find((k) => k.toLowerCase() === want);
  return match ? summarizeRecord(match, shard[match]) : null;
}

async function liveCheckGithub(owner, name) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": `porchlamp-cli/${PACKAGE_VERSION}` };
  const repoRes = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { headers });
  if (repoRes.status === 404) return null;
  if (!repoRes.ok) throw new Error(`GitHub API answered ${repoRes.status} for ${owner}/${name}`);
  const repoMeta = await repoRes.json();
  const canonical = repoMeta.full_name || `${owner}/${name}`;
  if (repoMeta.archived) {
    return { found: false, live: true, repo: canonical, url: `${SITE}/lookup/?repo=${encodeURIComponent(canonical)}`, summary: `${canonical} is archived on GitHub.`, medianReply: null, noReplyPercent: null, rank: null, total: null };
  }
  const pullsRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls?state=all&per_page=15&sort=updated&direction=desc`,
    { headers },
  );
  if (!pullsRes.ok) throw new Error(`GitHub API pulls answered ${pullsRes.status} for ${canonical}`);
  const pulls = await pullsRes.json();
  const outside = pulls.filter((p) => !["MEMBER", "OWNER", "COLLABORATOR"].includes(p.author_association) && p.user?.type === "User");
  const merged = outside.filter((p) => Boolean(p.merged_at)).length;
  const closed = outside.filter((p) => p.state === "closed").length;
  const summary =
    outside.length === 0
      ? `${canonical} is not in Porchlamp's tracked 11k snapshot; its latest ${pulls.length} GitHub PRs had no outside contributor PRs.`
      : `${canonical} is not in Porchlamp's 11k snapshot. Live check over its ${outside.length} latest outside PRs: ${merged} merged, ${closed} closed, ${outside.length - closed} still open.`;
  return {
    found: false,
    live: true,
    repo: canonical,
    url: `${SITE}/lookup/?repo=${encodeURIComponent(canonical)}`,
    summary,
    medianReply: null,
    noReplyPercent: null,
    rank: null,
    total: null,
  };
}

/**
 * What Porchlamp says about one project: checks the compact `repos-index.json` first (covering all 11k tracked repos
 * in one cached GET), falling back to its project page and shard file for snapshots without an index. Set `live: true`
 * to fall back to public GitHub API when untracked.
 */
export async function check(input, { live = false } = {}) {
  const repo = parseRepo(input);
  if (!repo) throw new Error(`"${input}" is not a project. Give it as owner/name, for example rust-lang/cargo.`);
  const indexed = await lookupReposIndex(repo.owner, repo.name);
  if (indexed.hit) return indexed.hit;
  const url = `${SITE}/projects/${repo.owner.toLowerCase()}/${repo.name.toLowerCase()}/`;
  const response = await fetch(url);
  if (response.status === 404) {
    if (!indexed.checked) {
      const shardHit = await lookupCorpusShard(repo.owner, repo.name);
      if (shardHit) return shardHit;
    }
    if (live) {
      const liveHit = await liveCheckGithub(repo.owner, repo.name);
      if (liveHit) return liveHit;
    }
    return { found: false, repo: `${repo.owner}/${repo.name}`, url: `${SITE}/`, summary: null, medianReply: null, noReplyPercent: null, rank: null, total: null };
  }
  if (!response.ok) throw new Error(`porchlamp.org answered ${response.status} for ${url}`);
  const html = await response.text();
  const description = html.match(/<meta name="description" content="([^"]*)"/);
  if (!description) throw new Error(`${url} has no summary to read`);
  const summary = decodeEntities(description[1]);
  const ranked = summary.match(/^(\S+) ranks ([\d,]+) of ([\d,]+)\./);
  const reply = summary.match(/in a median of ([^;]+); (\d+)% got none/);
  return {
    found: true,
    inCorpus: true,
    repo: ranked ? ranked[1] : summary.split(" ")[0],
    url,
    summary,
    medianReply: reply ? reply[1] : null,
    noReplyPercent: reply ? Number(reply[2]) : null,
    rank: ranked ? Number(ranked[2].replace(/,/g, "")) : null,
    total: ranked ? Number(ranked[3].replace(/,/g, "")) : null,
  };
}

export async function snapshotId() {
  const latest = await fetchLatestMeta();
  if (latest && latest.snapshot_id) return latest.snapshot_id;
  const response = await fetch(`${SITE}/data-version.js`);
  if (!response.ok) throw new Error(`porchlamp.org answered ${response.status} for its data version`);
  const match = (await response.text()).match(/DATA_VERSION = "([^"]+)"/);
  if (!match) throw new Error("porchlamp.org's data version could not be read");
  return match[1];
}

/**
 * Projects to contribute to, best first: Porchlamp's ranking for beginners or its balanced one, optionally for one
 * language. Only projects with a measured first reply are listed.
 */
export async function find({ language = null, beginners = false, limit = 10 } = {}) {
  const key = language ? String(language).toLowerCase() : null;
  if (key && !LANGUAGES[key]) throw new Error(`Porchlamp has no list for "${language}". It has: python, javascript, rust, go, java, c++.`);
  const snapshot = await snapshotId();
  const lens = beginners ? "first_timer" : "balanced";
  const response = await fetch(`${SITE}/data/${snapshot}/leaderboard-${lens}.json`);
  if (!response.ok) throw new Error(`porchlamp.org answered ${response.status} for its ${lens} list`);
  const { rows } = await response.json();
  const projects = rows
    .filter((row) => !key || row.ecosystem === LANGUAGES[key])
    .filter((row) => row.first_reply_hours !== null && row.no_reply_14d_share !== null)
    .slice(0, limit)
    .map((row) => ({
      repo: `${row.owner}/${row.name}`,
      rank: row.rank,
      medianReply: replyText(row.first_reply_hours),
      noReplyPercent: Math.round(row.no_reply_14d_share * 100),
      url: `${SITE}/projects/${row.owner.toLowerCase()}/${row.name.toLowerCase()}/`,
    }));
  return { snapshot, list: beginners ? "beginners" : "overall", language: key, projects };
}

/** A find answer as lines a person reads. */
export function findText(answer) {
  const head = `${answer.language ? `${answer.language} p` : "P"}rojects ${answer.list === "beginners" ? "for beginners" : "overall"}, Porchlamp snapshot ${answer.snapshot}:`;
  const lines = answer.projects.map(
    (p, i) => `${String(i + 1).padStart(2)}. ${p.repo}: first reply in ${p.medianReply}, ${p.noReplyPercent}% got none within 14 days\n    ${p.url}`,
  );
  return [head, ...lines].join("\n");
}

/** A check answer as lines a person reads. */
export function checkText(answer) {
  if (!answer.found && !answer.live) {
    return `Porchlamp has no record for ${answer.repo} in its snapshot. Re-run with --live to check recent GitHub PRs.\n${answer.url}`;
  }
  return `${answer.summary}\n${answer.url}`;
}
