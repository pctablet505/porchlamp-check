# porchlamp

Check what happens to a stranger's pull request at an open-source repository before opening one.

Zero-dependency CLI and [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server reading [Porchlamp](https://porchlamp.org/) measurements across 11,000 open-source repositories.

## CLI

```bash
# Check a repository in the 11,000-project snapshot (ranked, black-hole, or gated)
npx porchlamp rust-lang/cargo
npx porchlamp https://github.com/ant-design/ant-design

# Check an untracked repository live via GitHub's public API
npx porchlamp owner/repo --live

# List responsive repositories by language or for first-time contributors
npx porchlamp list python --beginners --limit 15
npx porchlamp list rust --limit 20
```

## MCP server (`porchlamp-mcp`)

Add `porchlamp` to Claude Desktop, Claude Code, Cursor, or VS Code so an assistant checks whether a project answers outside pull requests before recommending it:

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

### Tools

- `check_project({ repo, live? })`: median time to a first human reply, 14-day no-reply share, Porchlamp rank, or gate status across all 11,000 repositories (optional `live: true` fallback to GitHub's public API).
- `find_projects({ language?, beginners?, limit? })`: ranked repositories filtered by language (`python`, `javascript`, `rust`, `go`, `java`, `c++`) and beginner fit.

## Privacy

Default commands read only Porchlamp's public static files on `https://porchlamp.org/`. No API key is needed and no telemetry is sent. GitHub's public REST API is contacted only when you pass `--live` (or `live: true` in MCP).

## Links

- Rankings and project pages: https://porchlamp.org/
- Static JSON snapshot pointer (CC BY 4.0): https://porchlamp.org/data/latest.json
- Scoring engine (Apache-2.0): https://github.com/pctablet505/porchlamp-engine
