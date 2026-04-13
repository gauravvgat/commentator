import { createComment, createSession, getComment, getDbPath, getSession, listCommentsBySession, listSessions, resolveComment, closeSession } from './lib/db.js';
import { detectRepoRoot } from './lib/git.js';
import { parseLines, readFileInRepo, snippetFromContent, openBrowser, json } from './lib/util.js';
import { startServer } from './server.js';

async function main(): Promise<void> {
  const [command, subcommand, ...rest] = process.argv.slice(2);

  if (!command) return printHelp();

  if (command === 'review') return review(rest);
  if (command === 'session') return sessionCommand(subcommand, rest);
  if (command === 'comment') return commentCommand(subcommand, rest);
  if (command === 'serve') return serve();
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
  const session = createSession(repoRoot, { mode, title: flags.title as string | undefined, scope });
  const server = await startServer(Number(flags.port || 0));
  const url = `http://127.0.0.1:${server.port}/session/${session.id}`;
  console.log(`Session ${session.id} created`);
  console.log(url);
  openBrowser(url);
}

async function serve(): Promise<void> {
  const server = await startServer(0);
  console.log(`http://127.0.0.1:${server.port}`);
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
