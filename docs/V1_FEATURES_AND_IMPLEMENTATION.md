# Commentator V1 Features and Implementation Details

## Goal

Build `commentator` as a local-first review tool that:

- launches from the CLI
- opens a browser UI
- creates a new review session each time review starts
- supports two session modes:
  - `repo`: general code hygiene comments across a repo
  - `diff`: comments on changes from previous commits
- lets humans and LLM review agents both add comments
- lets agents fetch all comments for a session
- stores data globally, not inside each repo
- uses SQLite, not JSON
- uses TypeScript for CLI/server/storage code
- uses plain browser JS for the web UI
- is buildable and distributable as a reusable package for other repos

---

## Current Implementation Summary

Implemented so far:

- global SQLite DB at `~/.commentator/commentator.db`
- TypeScript CLI and server
- plain HTML/CSS/JS browser UI
- session-first review model
- `repo` and `diff` session modes
- agent-authored comments through CLI/API
- Monaco-based code viewer
- collapsible file tree in the left panel
- inline comment composer in the code area
- file-level comments when no lines are selected
- changed-line highlighting in diff sessions
- build output targeted at `dist/`
- package layout suitable for `npm link` / `npm pack`

---

## Core Model

### Session-first

Every review happens inside a session.

Each session has:

- `id`
- `repoRoot`
- `mode`: `repo | diff`
- `title`
- `status`: `open | closed`
- git metadata
- optional diff scope metadata

Each comment belongs to exactly one session.

### Comments

Comments support:

- line-range comments
- file-level comments
- human authors
- agent authors

### File-level comments

There is no separate UI toggle for file-level comments.

Behavior:

- if lines are selected, create a line-range comment
- if no lines are selected, create a file-level comment

In storage, file-level comments use:

- `lineStart = 0`
- `lineEnd = 0`

---

## Review Modes

## 1. Repo mode

Used for general code hygiene review.

```bash
commentator review --mode repo
```

Behavior:

- shows all repo files
- allows comments on any file
- supports line comments and file-level comments

## 2. Diff mode

Used for reviewing changes from previous commits.

```bash
commentator review --mode diff --diff main...HEAD
commentator review --mode diff --staged
```

Behavior:

- shows changed files only
- highlights changed lines in the editor
- supports comments in changed files

---

## Storage

## Global storage

Data is stored globally at:

```text
~/.commentator/commentator.db
```

Why:

- supports multiple repos in one DB
- stable location for agent workflows
- avoids repo-local metadata clutter

## SQLite

SQLite is the V1 source of truth.

Why:

- stable IDs
- easy querying by session/repo/status
- better fit than JSON for global multi-repo storage

Implementation currently uses Node's built-in SQLite API, so packaged usage requires Node `>= 22.15.0`.

---

## CLI

## Review creation

```bash
commentator review --mode repo
commentator review --mode diff --diff main...HEAD
commentator review --mode diff --staged
```

This should:

- detect the current git repo root
- create a new session in SQLite
- start a local server
- open the browser to that session

## Session commands

```bash
commentator session list --json
commentator session get <sessionId> --json
commentator session close <sessionId>
```

## Comment commands

```bash
commentator comment get <commentId> --json
commentator comment list --session <sessionId> --json
commentator comment add --session <sessionId> --file <path> --lines <start>-<end> --body "..."
commentator comment resolve <commentId>
```

### Agent usage

Primary read command:

```bash
commentator session get <sessionId> --json
```

Primary write command:

```bash
commentator comment add --session <sessionId> --file <path> --lines <start>-<end> --body "..." --author-type agent --author-name review-bot
```

Note:
- CLI add currently expects `--lines`
- browser UI supports file-level comments via no selection
- CLI file-level comment support can be added by allowing `0-0` or a dedicated flag

---

## Browser UI

Use plain HTML/CSS/JS.

No React.

### Layout

- left: collapsible file tree
- center: Monaco code viewer with inline comment composer
- right: comments list for the current file/session context

### Left panel

Implemented:

- collapsible file tree
- folder expand/collapse state persisted in `localStorage`
- file/folder comment counts
- auto-expand to current file
- file search/filter
- whole panel collapse toggle

### Center panel

Implemented with Monaco.

Features:

- read-only code viewer
- syntax highlighting by file extension
- line selection support
- changed-line highlighting in diff mode
- gutter markers for open comments
- inline comment composer
- file-level comment action

### Right panel

Features:

- comments list
- resolve action

### Comment behavior

- selected lines => line comment
- no selected lines => file-level comment
- add file comment action opens inline composer without selection

---

## Git Integration

### Repo root

```bash
git rev-parse --show-toplevel
```

### Repo mode files

```bash
git ls-files --cached --others --exclude-standard
```

### Diff mode files

```bash
git diff --name-only main...HEAD
git diff --staged --name-only
```

### Diff mode changed lines

```bash
git diff --unified=0 main...HEAD -- <path>
git diff --staged --unified=0 -- <path>
```

### Session metadata captured

- repo root
- current branch
- current HEAD commit
- mode
- diff spec or staged scope if applicable

---

## SQLite Schema

## sessions

```sql
CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_root TEXT NOT NULL,
  mode TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  git_branch TEXT,
  git_head_commit TEXT,
  scope_type TEXT NOT NULL DEFAULT 'none',
  diff_spec TEXT
);
```

## comments

```sql
CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  file_path TEXT NOT NULL,
  line_start INTEGER NOT NULL,
  line_end INTEGER NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  severity TEXT NOT NULL,
  author_type TEXT NOT NULL,
  author_name TEXT NOT NULL,
  snippet TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  git_branch TEXT,
  git_head_commit TEXT,
  FOREIGN KEY(session_id) REFERENCES sessions(id)
);
```

Recommended index:

```sql
CREATE INDEX idx_comments_session_id ON comments(session_id);
```

---

## Data Shapes

## Session payload

```json
{
  "session": {
    "id": 8,
    "repoRoot": "/path/to/repo",
    "mode": "diff",
    "title": "Review main...HEAD",
    "status": "open",
    "git": {
      "branch": "feature/foo",
      "headCommit": "abc123"
    },
    "scope": {
      "type": "diff",
      "diffSpec": "main...HEAD"
    }
  },
  "comments": []
}
```

## Comment payload

```json
{
  "id": 42,
  "sessionId": 8,
  "filePath": "src/auth/login.ts",
  "lineStart": 0,
  "lineEnd": 0,
  "body": "Consider renaming this file/module.",
  "status": "open",
  "severity": "warning",
  "author": {
    "type": "agent",
    "name": "review-bot"
  },
  "snippet": ""
}
```

---

## Distribution / Packaging

V1 should be usable from other repos without running from source.

### Packaging approach

- compile TypeScript into `dist/`
- keep browser assets in `web/`
- ship a thin executable launcher in `bin/`
- install globally with `npm link` or `npm install -g`

### Scripts

```bash
npm run build
npm run typecheck
npm pack
npm link
```

### Runtime requirements

- Node `>= 22.15.0`

### Installed package layout

```text
bin/
  commentator.js
dist/
  cli.js
  server.js
  lib/
web/
  index.html
  app.js
  styles.css
```

### Important implementation details

- compiled runtime imports `.js` files from `dist/`
- server resolves `web/` relative to its own installed module path, not `process.cwd()`
- data remains global in `~/.commentator/commentator.db`

---

## Implementation

## Stack

- Node.js
- TypeScript for CLI/server/lib code
- built-in HTTP server
- plain HTML/CSS/JS for the browser UI
- Monaco Editor in the browser
- SQLite via Node runtime API

## File structure

```text
bin/
  commentator.js
src/
  cli.ts
  server.ts
  lib/
    db.ts
    git.ts
    types.ts
    util.ts
web/
  index.html
  app.js
  styles.css
docs/
  V1_FEATURES_AND_IMPLEMENTATION.md
```

## Important decisions

- DB path is global: `~/.commentator/commentator.db`
- sessions include `repoRoot` so multiple repos can coexist in one DB
- browser UI remains plain JS
- Monaco is used only for the code viewer, not the file tree
- file tree is custom DOM-based and collapsible
- comments can be authored by `human` or `agent`
- distributable package uses compiled output in `dist/`

---

## API Shape

- `GET /api/sessions`
- `POST /api/sessions`
- `GET /api/sessions/:id`
- `GET /api/files?sessionId=...`
- `GET /api/file?sessionId=...&path=...`
- `POST /api/comments`
- `PATCH /api/comments/:id`

`POST /api/comments` supports both browser-created and agent-created comments.

---

## Current Gaps / Next Improvements

- CLI support for file-level comments without requiring `--lines`
- cleaner error handling in the browser UI
- richer diff review UX
- better session browsing across repos
- improved Monaco comment interactions
- consider switching from built-in SQLite to a non-experimental library for broader runtime compatibility

---

## Final V1 Definition

V1 is complete when:

1. `commentator review --mode repo` creates a repo review session
2. `commentator review --mode diff --diff ...` creates a diff review session
3. sessions and comments are stored in global SQLite
4. humans can add comments from the browser UI
5. agents can add comments from the CLI
6. file-level comments work when no lines are selected
7. the left panel shows a collapsible file tree
8. Monaco is used for code viewing
9. the package can be built and used from other repos
10. `commentator session get <id> --json` returns the full review session
