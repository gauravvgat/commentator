# commentator

Local-first code review sessions for humans and agents.

## Storage

Commentator stores data globally in:

- `~/.commentator/commentator.db`

## Session modes

- `repo`: general code hygiene review
- `diff`: review changes from previous commits

## Usage

```bash
commentator review --mode repo
commentator review --mode diff --diff main...HEAD
commentator session list --json
commentator session get 1 --json
commentator comment add --session 1 --file src/foo.ts --lines 10-12 --body "Rename this" --author-name review-bot --author-type agent
```
