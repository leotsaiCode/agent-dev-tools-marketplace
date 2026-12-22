# coding-guideline-dotnet

A skill with C# / .NET coding rules. The agent loads it when a task involves writing, editing or reviewing C# code.

## Rules

| Rule | Summary |
|---|---|
| Records | Declare `{ get; init; }` properties instead of positional parameters. |

The full rules, with examples, are in [skills/coding-guideline-dotnet/SKILL.md](skills/coding-guideline-dotnet/SKILL.md). To add one, put it there and add a row here.

## Install

See [coding-guideline/README.md](../README.md#install); the language is `dotnet`.

## Limits

- The agent decides from the skill's description whether to load it, so a rule can be missed. Use an analyzer or CI check for anything that must be enforced.
- A repository's own documented conventions take precedence.
