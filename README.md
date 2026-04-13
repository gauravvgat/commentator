# commentator

Local-first code review sessions for humans and agents.

## Requirements

- Node.js `>= 22.15.0`

## Install locally for development

```bash
npm install
npm run build
npm link
```

Then use it from any repo:

```bash
commentator review --mode repo
commentator review --mode diff --diff main...HEAD
```

## Storage

Commentator stores data globally in:

- `~/.commentator/commentator.db`

## Session modes

- `repo`: general code hygiene review
- `diff`: review changes from previous commits

## CLI examples

```bash
commentator review --mode repo
commentator review --mode diff --diff main...HEAD
commentator session list --json
commentator session get 1 --json
commentator comment add --session 1 --file src/foo.ts --lines 10-12 --body "Rename this" --author-name review-bot --author-type agent
commentator db-path
```

## Packaging

Create a distributable tarball:

```bash
npm pack
```

This packages:

- compiled CLI/server code in `dist/`
- browser assets in `web/`
- executable CLI launcher in `bin/`
