import { execFileSync } from 'node:child_process';

export type DiffScope = { type: 'diff'; diffSpec: string } | { type: 'staged' };

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function detectRepoRoot(cwd: string = process.cwd()): string {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function getBranch(repoRoot: string): string | null {
  try {
    return runGit(repoRoot, ['branch', '--show-current']) || null;
  } catch {
    return null;
  }
}

export function getHeadCommit(repoRoot: string): string | null {
  try {
    return runGit(repoRoot, ['rev-parse', 'HEAD']) || null;
  } catch {
    return null;
  }
}

export function listRepoFiles(repoRoot: string): string[] {
  const out = runGit(repoRoot, ['ls-files', '--cached', '--others', '--exclude-standard']);
  return out ? out.split('\n').filter(Boolean) : [];
}

export function listDiffFiles(repoRoot: string, scope: DiffScope): string[] {
  const args = scope.type === 'staged'
    ? ['diff', '--staged', '--name-only']
    : ['diff', '--name-only', scope.diffSpec];
  const out = runGit(repoRoot, args);
  return out ? out.split('\n').filter(Boolean) : [];
}

export function getChangedRanges(repoRoot: string, filePath: string, scope: DiffScope): Array<[number, number]> {
  try {
    const args = scope.type === 'staged'
      ? ['diff', '--staged', '--unified=0', '--', filePath]
      : ['diff', '--unified=0', scope.diffSpec, '--', filePath];
    const patch = runGit(repoRoot, args);
    return parseChangedRanges(patch);
  } catch {
    return [];
  }
}

function parseChangedRanges(patch: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const line of patch.split('\n')) {
    const match = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (!match) continue;
    const start = Number(match[1]);
    const count = match[2] ? Number(match[2]) : 1;
    if (count <= 0) continue;
    ranges.push([start, start + count - 1]);
  }
  return ranges;
}
