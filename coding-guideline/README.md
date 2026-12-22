# coding-guideline

Coding guidelines, one installable plugin per language. Each is a plain `SKILL.md`, so the same file works in every agent that supports skills.

| Language | Plugin / skill name | Details |
|---|---|---|
| C# / .NET | `coding-guideline-dotnet` | [dotnet/README.md](dotnet/README.md) |

## Install

Pick a language from the table and use its name below.

**Claude Code**

```bash
claude plugin marketplace add leotsaiCode/agent-dev-tools-marketplace
claude plugin install coding-guideline-dotnet@agent-dev-tools-marketplace --scope user
```

**Codex**

```bash
codex plugin marketplace add leotsaiCode/agent-dev-tools-marketplace
codex plugin add coding-guideline-dotnet@agent-dev-tools-marketplace
```

**GitHub Copilot CLI**

```bash
copilot plugin marketplace add leotsaiCode/agent-dev-tools-marketplace
copilot plugin install coding-guideline-dotnet@agent-dev-tools-marketplace
```

**Other agents** (opencode, Cursor, Gemini CLI and others), through the [skills CLI](https://github.com/vercel-labs/skills)

```bash
bunx skills add leotsaiCode/agent-dev-tools-marketplace --skill coding-guideline-dotnet --global
```

Use one method per agent; installing the same guideline twice loads it twice.

## Add a language

1. Copy `dotnet/` to `<language>/`. The plugin and skill are both named `coding-guideline-<language>`, and the skill folder has the same name as the skill.
2. List it in `.claude-plugin/marketplace.json` with `"source": "./coding-guideline/<language>"`.
3. Add a row to the table above.
4. Run `bun scripts/validate.ts`.
