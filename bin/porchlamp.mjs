#!/usr/bin/env node
import { check, checkText, find, findText, LANGUAGE_NAMES } from "../src/porchlamp.mjs";

const USAGE = `porchlamp: check how an open-source project answers outside pull requests.

  porchlamp <owner/name> [--live]        what happens to strangers' pull requests there
                                         (--live falls back to public GitHub API when untracked)
  porchlamp list [language] [--beginners] [--limit N]
                                         projects to contribute to, best first

Languages: ${LANGUAGE_NAMES.join(", ")}

Examples:
  porchlamp rust-lang/cargo
  porchlamp acme/new-repo --live
  porchlamp list python --beginners

Data: https://porchlamp.org`;

async function main(args) {
  if (!args.length || args[0] === "--help" || args[0] === "-h") {
    console.log(USAGE);
    return;
  }
  if (args[0] === "list") {
    const rest = args.slice(1);
    const at = rest.indexOf("--limit");
    const limit = at >= 0 ? Number(rest[at + 1]) : 10;
    if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit takes a whole number, for example --limit 20.");
    const words = rest.filter((word, i) => !word.startsWith("--") && !(at >= 0 && i === at + 1));
    console.log(findText(await find({ language: words[0] || null, beginners: rest.includes("--beginners"), limit })));
    return;
  }
  const live = args.includes("--live");
  const repo = args.find((arg) => !arg.startsWith("--"));
  if (!repo) throw new Error("Give a repository as owner/name, or run `porchlamp --help`.");
  console.log(checkText(await check(repo, { live })));
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exit(1);
});
