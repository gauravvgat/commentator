# commentator

Local-first code review sessions for humans and agents.

## Requirements

- Bun `>= 1.2.22`

## Install locally for development

```bash
bun install
bun run dev -- review --mode repo
bun run dev -- review --mode diff --diff main...HEAD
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

## Server behavior

- Commentator runs a single local HTTP server and reuses it across CLI invocations.
- Server runs in a detached background process (not tied to the first CLI command).
- Default endpoint: `http://127.0.0.1:46321`
- Override port with env var: `COMMENTATOR_SERVER_PORT`

## Packaging

Build local standalone binary:

```bash
bun run build
```

Output: `dist/commentator`

## Cross-platform npm release

Build platform packages + meta package:

```bash
bun run build:platforms
```

Generated dirs:

- `dist/npm/darwin-arm64`
- `dist/npm/darwin-x64`
- `dist/npm/linux-arm64`
- `dist/npm/linux-x64`
- `dist/npm/win32-x64`
- `dist/npm/meta`

Publish order is written to `dist/npm/PUBLISH.md`.
Publish platform packages first, then `meta`.
