# porchlamp

**Will this open source project answer your pull request?** Check before you spend an evening on a fix.

Zero-dependency CLI and [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server powered by [Porchlamp](https://porchlamp.org/), measuring 11,000 open-source repositories by what happens to outsiders' pull requests rather than star counts.

## CLI Usage

```bash
# Check any repository in the 11,000-project snapshot (ranked, black-hole, or gated)
npx porchlamp rust-lang/cargo
npx porchlamp https://github.com/ant-design/ant-design

# Check an untracked repository live via GitHub's public API
npx porchlamp owner/repo --live

# Find responsive repositories by language or for first-time contributors
npx porchlamp list python --beginners --limit 15
npx porchlamp list rust --limit 20
```

## MCP Server (`porchlamp-mcp`)

Add `porchlamp` to Claude Desktop, Claude Code, Cursor, or VS Code so AI assistants check whether a repository actually reviews external PRs before suggesting it for contributions:

```json
{
  "mcpServers": {
    "porchlamp": {
      "command": "npx",
      "args": ["-y", "--package=porchlamp", "porchlamp-mcp"]
    }
  }
}
```

### Tools exposed
- `check_project({ repo, live? })` — Returns median first human reply latency, 14-day no-reply rate, Porchlamp rank, or black-hole/gate exclusion status across all 11,000 repositories (with optional `live: true` GitHub API check).
- `find_projects({ language?, beginners?, limit? })` — Lists ranked responsive repositories filtered by language (`python`, `javascript`, `rust`, `go`, `java`, `c++`) and beginner suitability.

## Privacy

By default, commands only read Porchlamp's public static JSON and HTML files on `https://porchlamp.org/` — zero API keys, telemetry, or tracking. GitHub's public REST API is contacted only when you explicitly pass `--live` (or `live: true` in MCP).

## Data & Source

- Rankings & interactive explorer: https://porchlamp.org/
- Static JSON & snapshot archive (CC BY 4.0): https://porchlamp.org/data/latest.json
- Open-source scoring engine (Apache-2.0): https://github.com/pctablet505/porchlamp-engine
