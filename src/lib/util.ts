import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

export function parseLines(input: string): { lineStart: number; lineEnd: number } {
  const match = input.match(/^(\d+)(?:-(\d+))?$/);
  if (!match) throw new Error('Invalid --lines value. Use start-end or start');
  const lineStart = Number(match[1]);
  const lineEnd = Number(match[2] || match[1]);
  return { lineStart, lineEnd };
}

export function safeJoin(root: string, relPath: string): string {
  const resolvedRoot = path.resolve(root);
  const resolvedFile = path.resolve(root, relPath);
  if (resolvedFile !== resolvedRoot && !resolvedFile.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('Invalid path');
  }
  return resolvedFile;
}

export function readFileInRepo(repoRoot: string, relPath: string): string {
  return fs.readFileSync(safeJoin(repoRoot, relPath), 'utf8');
}

export function snippetFromContent(content: string, lineStart: number, lineEnd: number): string {
  return content.split('\n').slice(lineStart - 1, lineEnd).join('\n');
}

export function openBrowser(url: string): void {
  const platform = process.platform;
  const cmd = platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
  execFile(cmd, args, () => {});
}

export function json(data: unknown): string {
  return JSON.stringify(data, null, 2);
}
