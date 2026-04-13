import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getBranch, getHeadCommit, type DiffScope } from './git.ts';
import type { Author, CommentRecord, SessionPayload, SessionRecord } from './types.ts';

const globalDir = path.join(os.homedir(), '.commentator');
const dbPath = path.join(globalDir, 'commentator.db');

function db(): DatabaseSync {
  fs.mkdirSync(globalDir, { recursive: true });
  const database = new DatabaseSync(dbPath);
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS sessions (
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
    CREATE TABLE IF NOT EXISTS comments (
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
    CREATE INDEX IF NOT EXISTS idx_comments_session_id ON comments(session_id);
  `);
  return database;
}

export function getDbPath(): string {
  return dbPath;
}

export function createSession(repoRoot: string, input: { mode: 'repo' | 'diff'; title?: string; scope?: DiffScope }): SessionPayload['session'] {
  const database = db();
  const now = new Date().toISOString();
  const title = input.title || defaultTitle(input.mode, input.scope);
  const scopeType = input.scope ? input.scope.type : 'none';
  const diffSpec = input.scope && input.scope.type === 'diff' ? input.scope.diffSpec : null;
  const stmt = database.prepare(`
    INSERT INTO sessions (repo_root, mode, title, status, created_at, updated_at, git_branch, git_head_commit, scope_type, diff_spec)
    VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)
    RETURNING *
  `);
  const row = stmt.get(
    repoRoot,
    input.mode,
    title,
    now,
    now,
    getBranch(repoRoot),
    getHeadCommit(repoRoot),
    scopeType,
    diffSpec,
  ) as SessionRecordRow;
  database.close();
  return mapSession(row);
}

export function listSessions(): SessionPayload['session'][] {
  const database = db();
  const rows = database.prepare('SELECT * FROM sessions ORDER BY id DESC').all() as SessionRecordRow[];
  database.close();
  return rows.map(mapSession);
}

export function getSession(id: number): SessionPayload | null {
  const database = db();
  const sessionRow = database.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRecordRow | undefined;
  if (!sessionRow) {
    database.close();
    return null;
  }
  const commentRows = database.prepare('SELECT * FROM comments WHERE session_id = ? ORDER BY id ASC').all(id) as CommentRecordRow[];
  database.close();
  return { session: mapSession(sessionRow), comments: commentRows.map(mapComment) };
}

export function closeSession(id: number): SessionPayload['session'] | null {
  const database = db();
  const now = new Date().toISOString();
  const row = database.prepare('UPDATE sessions SET status = ?, updated_at = ? WHERE id = ? RETURNING *').get('closed', now, id) as SessionRecordRow | undefined;
  database.close();
  return row ? mapSession(row) : null;
}

export function createComment(input: {
  sessionId: number;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  body: string;
  severity?: string;
  author?: Author;
  snippet?: string;
}): SessionPayload['comments'][number] {
  const session = getSession(input.sessionId);
  if (!session) throw new Error('Session not found');
  const database = db();
  const now = new Date().toISOString();
  const author = input.author || { type: 'human', name: 'browser' };
  const row = database.prepare(`
    INSERT INTO comments (
      session_id, file_path, line_start, line_end, body, status, severity,
      author_type, author_name, snippet, created_at, updated_at, git_branch, git_head_commit
    ) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING *
  `).get(
    input.sessionId,
    input.filePath,
    input.lineStart,
    input.lineEnd,
    input.body,
    input.severity || 'suggestion',
    author.type,
    author.name,
    input.snippet || '',
    now,
    now,
    session.session.git.branch,
    session.session.git.headCommit,
  ) as CommentRecordRow;
  database.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now, input.sessionId);
  database.close();
  return mapComment(row);
}

export function getComment(id: number): SessionPayload['comments'][number] | null {
  const database = db();
  const row = database.prepare('SELECT * FROM comments WHERE id = ?').get(id) as CommentRecordRow | undefined;
  database.close();
  return row ? mapComment(row) : null;
}

export function listCommentsBySession(sessionId: number): SessionPayload['comments'] {
  const database = db();
  const rows = database.prepare('SELECT * FROM comments WHERE session_id = ? ORDER BY id ASC').all(sessionId) as CommentRecordRow[];
  database.close();
  return rows.map(mapComment);
}

export function resolveComment(id: number): SessionPayload['comments'][number] | null {
  const database = db();
  const now = new Date().toISOString();
  const row = database.prepare('UPDATE comments SET status = ?, updated_at = ? WHERE id = ? RETURNING *').get('resolved', now, id) as CommentRecordRow | undefined;
  database.close();
  return row ? mapComment(row) : null;
}

function defaultTitle(mode: 'repo' | 'diff', scope?: DiffScope): string {
  if (mode === 'repo') return 'Code hygiene review';
  if (scope?.type === 'staged') return 'Review staged changes';
  if (scope?.type === 'diff') return `Review ${scope.diffSpec}`;
  return 'Diff review';
}

interface SessionRecordRow extends Omit<SessionRecord, 'repoRoot' | 'createdAt' | 'updatedAt' | 'gitBranch' | 'gitHeadCommit' | 'scopeType' | 'diffSpec'> {
  repo_root: string;
  created_at: string;
  updated_at: string;
  git_branch: string | null;
  git_head_commit: string | null;
  scope_type: 'none' | 'diff' | 'staged';
  diff_spec: string | null;
}

interface CommentRecordRow extends Omit<CommentRecord, 'sessionId' | 'filePath' | 'lineStart' | 'lineEnd' | 'authorType' | 'authorName' | 'createdAt' | 'updatedAt' | 'gitBranch' | 'gitHeadCommit'> {
  session_id: number;
  file_path: string;
  line_start: number;
  line_end: number;
  author_type: 'human' | 'agent';
  author_name: string;
  created_at: string;
  updated_at: string;
  git_branch: string | null;
  git_head_commit: string | null;
}

function mapSession(row: SessionRecordRow): SessionPayload['session'] {
  const session: SessionPayload['session'] = {
    id: row.id,
    repoRoot: row.repo_root,
    mode: row.mode,
    title: row.title,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    git: {
      branch: row.git_branch,
      headCommit: row.git_head_commit,
    },
  };
  if (row.scope_type === 'diff' && row.diff_spec) session.scope = { type: 'diff', diffSpec: row.diff_spec };
  if (row.scope_type === 'staged') session.scope = { type: 'staged' };
  return session;
}

function mapComment(row: CommentRecordRow): SessionPayload['comments'][number] {
  return {
    id: row.id,
    sessionId: row.session_id,
    filePath: row.file_path,
    lineStart: row.line_start,
    lineEnd: row.line_end,
    body: row.body,
    status: row.status,
    severity: row.severity,
    author: { type: row.author_type, name: row.author_name },
    snippet: row.snippet,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    git: { branch: row.git_branch, headCommit: row.git_head_commit },
  };
}
