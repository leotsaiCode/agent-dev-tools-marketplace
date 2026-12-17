# agent-dev-tools-marketplace

Personal developer tools for coding agents, grouped by the agent that runs them.

| Folder | Agent | Contents |
|---|---|---|
| `claude/` | Claude Code | Plugins and mods, listed in `.claude-plugin/marketplace.json` |
| `coding-guideline/` | Any agent with skills support | Coding guidelines, one plugin per language |

Claude Code reads the marketplace file only from `.claude-plugin/` at the repository root, so it stays there and points into `claude/` and `coding-guideline/`.

## Plugins

Each plugin's README covers what it does, how to configure it, and its limits.

| Plugin | Summary | Details |
|---|---|---|
| `blast-radius-whitelist-mod` | Holds risky shell commands (`rm -rf`, `git reset --hard`, force push, migrations) and shows what they would change; lets `rm` through when an allowlist rule in `~/.claude/settings.json` covers every target. | [claude/blast-radius-whitelist-mod/README.md](claude/blast-radius-whitelist-mod/README.md) |
| `statusline-mod` | Draws a statusline of model, git, usage and cache-countdown elements, with a position chosen per surface. | [claude/statusline-mod/README.md](claude/statusline-mod/README.md) |
| `coding-guideline-<language>` | Coding guidelines as skills, one plugin per language, for Claude Code, Codex, Copilot and other agents. Available: `dotnet`. | [coding-guideline/README.md](coding-guideline/README.md) |

## Install (Claude Code)

```bash
# add marketplace
claude plugin marketplace add leotsaiCode/agent-dev-tools-marketplace

# install plugin
claude plugin install blast-radius-whitelist-mod@agent-dev-tools-marketplace --scope user
claude plugin install statusline-mod@agent-dev-tools-marketplace --scope user
claude plugin install coding-guideline-dotnet@agent-dev-tools-marketplace --scope user
```

For Codex, Copilot and other agents, see [coding-guideline/README.md](coding-guideline/README.md#install). The `-mod` plugins work only in Claude Code.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Run `bun run format:check` and `bun scripts/validate.ts` before you push; the GitHub Action runs both on every pull request and on `main`.

## License

Each plugin carries its own license in its folder. `blast-radius-whitelist-mod` is Apache-2.0, as is the upstream it was copied from.

Shared as-is; no support or maintenance is implied.
