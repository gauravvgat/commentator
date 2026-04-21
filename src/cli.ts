import { spawn } from 'node:child_process';
import { createComment, createSession, getComment, getDbPath, getSession, listCommentsBySession, listSessions, resolveComment, closeSession } from './lib/db.js';
import { detectRepoRoot } from './lib/git.js';
import { parseLines, readFileInRepo, snippetFromContent, openBrowser, json } from './lib/util.js';
import { startServer } from './server.js';

const SERVER_HOST = '127.0.0.1';
const DEFAULT_SERVER_PORT = parseServerPort(process.env.COMMENTATOR_SERVER_PORT);

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);

  if (!command) return printHelp();

  if (command === 'review') return review(rest);
  if (command === 'session') return sessionCommand(rest[0], rest.slice(1));
  if (command === 'comment') return commentCommand(rest[0], rest.slice(1));
  if (command === 'serve') return serve();
  if (command === 'daemon') return daemon(rest);
  if (command === 'db-path') return console.log(getDbPath());

  printHelp(1);
}

async function review(args: string[]): Promise<void> {
  const flags = parseFlags(args);
  const mode = (flags.mode || 'repo') as 'repo' | 'diff';
  const repoRoot = detectRepoRoot();
  const scope = mode === 'diff'
    ? flags.staged
      ? { type: 'staged' as const }
      : flags.diff
        ? { type: 'diff' as const, diffSpec: String(flags.diff) }
        : fail('diff mode requires --diff <range> or --staged')
    : undefined;
  const port = await ensureServer();
  const session = createSession(repoRoot, { mode, title: flags.title as string | undefined, scope });
  const url = `http://${SERVER_HOST}:${port}/session/${session.id}`;
  console.log(`Session ${session.id} created`);
  console.log(url);
  openBrowser(url);
}

async function serve(): Promise<void> {
  const port = await ensureServer();
  console.log(`http://${SERVER_HOST}:${port}`);
}

async function daemon(args: string[]): Promise<void> {
  const flags = parseFlags(args);
  const port = flags.port ? parseServerPort(String(flags.port)) : DEFAULT_SERVER_PORT;
  const server = await startServer(port);

  const shutdown = (): void => {
    server.close().finally(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await new Promise<void>(() => {});
}

function sessionCommand(subcommand: string | undefined, args: string[]): void {
  if (subcommand === 'list') {
    console.log(json(listSessions()));
    return;
  }
  if (subcommand === 'get') {
    const payload = getSession(Number(args[0]));
    if (!payload) fail('Session not found');
    console.log(json(payload));
    return;
  }
  if (subcommand === 'close') {
    const session = closeSession(Number(args[0]));
    if (!session) fail('Session not found');
    console.log(json(session));
    return;
  }
  printHelp(1);
}

function commentCommand(subcommand: string | undefined, args: string[]): void {
  if (subcommand === 'get') {
    const comment = getComment(Number(args[0]));
    if (!comment) fail('Comment not found');
    console.log(json(comment));
    return;
  }
  if (subcommand === 'list') {
    const flags = parseFlags(args);
    if (!flags.session) fail('Missing --session');
    console.log(json(listCommentsBySession(Number(flags.session))));
    return;
  }
  if (subcommand === 'resolve') {
    const comment = resolveComment(Number(args[0]));
    if (!comment) fail('Comment not found');
    console.log(json(comment));
    return;
  }
  if (subcommand === 'add') {
    const flags = parseFlags(args);
    if (!flags.session || !flags.file || !flags.lines || !flags.body) fail('Missing required flags');
    const session = getSession(Number(flags.session));
    if (!session) fail('Session not found');
    const { lineStart, lineEnd } = parseLines(String(flags.lines));
    const content = readFileInRepo(session.session.repoRoot, String(flags.file));
    const comment = createComment({
      sessionId: Number(flags.session),
      filePath: String(flags.file),
      lineStart,
      lineEnd,
      body: String(flags.body),
      severity: String(flags.severity || 'suggestion'),
      author: {
        type: String(flags['author-type'] || 'agent') as 'human' | 'agent',
        name: String(flags['author-name'] || 'agent'),
      },
      snippet: lineStart > 0 && lineEnd > 0 ? snippetFromContent(content, lineStart, lineEnd) : '',
    });
    console.log(json(comment));
    return;
  }
  printHelp(1);
}

async function ensureServer(): Promise<number> {
  if (await isServerHealthy(DEFAULT_SERVER_PORT)) return DEFAULT_SERVER_PORT;

  launchServerDaemon(DEFAULT_SERVER_PORT);

  if (await waitForServer(DEFAULT_SERVER_PORT, 5000)) return DEFAULT_SERVER_PORT;
  throw new Error(`Failed to start commentator server on port ${DEFAULT_SERVER_PORT}`);
}

function launchServerDaemon(port: number): void {
  const entrypoint = process.argv[1];
  const isBunCompiledBinary = Boolean(process.versions.bun && entrypoint?.startsWith('/$bunfs/'));

  const args = isBunCompiledBinary
    ? ['daemon', '--port', String(port)]
    : entrypoint
      ? [...process.execArgv, entrypoint, 'daemon', '--port', String(port)]
      : fail('Cannot determine commentator entrypoint');

  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: 'ignore',
    env: process.env,
  });
  child.unref();
}

async function waitForServer(port: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isServerHealthy(port)) return true;
    await sleep(100);
  }
  return isServerHealthy(port);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isServerHealthy(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://${SERVER_HOST}:${port}/api/health`, {
      signal: AbortSignal.timeout(500),
    });
    if (!response.ok) return false;
    const payload = await response.json() as { ok?: boolean };
    return payload.ok === true;
  } catch {
    return false;
  }
}

function parseServerPort(value: string | undefined): number {
  if (!value) return 46321;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    fail('Invalid COMMENTATOR_SERVER_PORT. Use a value between 1 and 65535');
  }
  return port;
}

function parseFlags(args: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = args[i + 1];
    if (!next || next.startsWith('--')) flags[key] = true;
    else {
      flags[key] = next;
      i++;
    }
  }
  return flags;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function printHelp(exitCode = 0): void {
  console.log(`commentator

Commands:
  commentator review --mode repo
  commentator review --mode diff --diff main...HEAD
  commentator review --mode diff --staged
  commentator serve
  commentator session list --json
  commentator session get <id> --json
  commentator session close <id>
  commentator comment get <id> --json
  commentator comment list --session <id> --json
  commentator comment add --session <id> --file <path> --lines <start>-<end> --body "..."
  commentator comment resolve <id>
  commentator db-path
`);
  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
