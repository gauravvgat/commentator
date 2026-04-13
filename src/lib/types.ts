import type { DiffScope } from './git.js';

export type ReviewMode = 'repo' | 'diff';
export type SessionStatus = 'open' | 'closed';
export type CommentStatus = 'open' | 'resolved';
export type AuthorType = 'human' | 'agent';

export interface Author {
  type: AuthorType;
  name: string;
}

export interface SessionRecord {
  id: number;
  repoRoot: string;
  mode: ReviewMode;
  title: string;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
  gitBranch: string | null;
  gitHeadCommit: string | null;
  scopeType: 'none' | 'diff' | 'staged';
  diffSpec: string | null;
}

export interface CommentRecord {
  id: number;
  sessionId: number;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  body: string;
  status: CommentStatus;
  severity: string;
  authorType: AuthorType;
  authorName: string;
  snippet: string;
  createdAt: string;
  updatedAt: string;
  gitBranch: string | null;
  gitHeadCommit: string | null;
}

export interface SessionPayload {
  session: {
    id: number;
    repoRoot: string;
    mode: ReviewMode;
    title: string;
    status: SessionStatus;
    createdAt: string;
    updatedAt: string;
    git: {
      branch: string | null;
      headCommit: string | null;
    };
    scope?: DiffScope;
  };
  comments: Array<{
    id: number;
    sessionId: number;
    filePath: string;
    lineStart: number;
    lineEnd: number;
    body: string;
    status: CommentStatus;
    severity: string;
    author: Author;
    snippet: string;
    createdAt: string;
    updatedAt: string;
    git: {
      branch: string | null;
      headCommit: string | null;
    };
  }>;
}
