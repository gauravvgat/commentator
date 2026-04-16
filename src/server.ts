import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { createComment, createSession, getSession, listSessions, resolveComment } from './lib/db.js';
import { getChangedRanges, listDiffFiles, listRepoFiles } from './lib/git.js';
import { readFileInRepo, safeJoin, snippetFromContent } from './lib/util.js';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(moduleDir, '../web');

export async function startServer(port = 0): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const route = `${req.method} ${url.pathname}`;

      if (route === 'GET /' || url.pathname.startsWith('/session/')) {
        return sendFile(res, path.join(webRoot, 'index.html'), 'text/html; charset=utf-8');
      }
      if (route === 'GET /app.js') {
        return sendFile(res, path.join(webRoot, 'app.js'), 'text/javascript; charset=utf-8');
      }
      if (route === 'GET /styles.css') {
        return sendFile(res, path.join(webRoot, 'styles.css'), 'text/css; charset=utf-8');
      }
      if (route === 'GET /api/health') {
        return sendJson(res, { ok: true });
      }
      if (route === 'GET /api/sessions') {
        return sendJson(res, listSessions());
      }
      if (route === 'POST /api/sessions') {
        const body = await readJson(req);
        return sendJson(res, createSession(body.repoRoot, { mode: body.mode, title: body.title, scope: body.scope }), 201);
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/sessions/')) {
        const id = Number(url.pathname.split('/').pop());
        const payload = getSession(id);
        return payload ? sendJson(res, payload) : sendJson(res, { error: 'Session not found' }, 404);
      }
      if (route === 'GET /api/files') {
        const sessionId = Number(url.searchParams.get('sessionId'));
        const session = getSession(sessionId);
        if (!session) return sendJson(res, { error: 'Session not found' }, 404);
        const files = session.session.mode === 'repo'
          ? listRepoFiles(session.session.repoRoot)
          : listDiffFiles(session.session.repoRoot, session.session.scope!);
        return sendJson(res, files);
      }
      if (route === 'GET /api/file') {
        const sessionId = Number(url.searchParams.get('sessionId'));
        const filePath = url.searchParams.get('path');
        const session = getSession(sessionId);
        if (!session || !filePath) return sendJson(res, { error: 'Invalid request' }, 400);
        const content = readFileInRepo(session.session.repoRoot, filePath);
        const changedRanges = session.session.mode === 'diff' && session.session.scope
          ? getChangedRanges(session.session.repoRoot, filePath, session.session.scope)
          : [];
        return sendJson(res, { path: filePath, content, changedRanges });
      }
      if (route === 'POST /api/comments') {
        const body = await readJson(req);
        const session = getSession(Number(body.sessionId));
        if (!session) return sendJson(res, { error: 'Session not found' }, 404);
        const content = readFileInRepo(session.session.repoRoot, body.filePath);
        const lineStart = Number(body.lineStart);
        const lineEnd = Number(body.lineEnd);
        const comment = createComment({
          sessionId: Number(body.sessionId),
          filePath: body.filePath,
          lineStart,
          lineEnd,
          body: body.body,
          severity: body.severity,
          author: body.author,
          snippet: lineStart > 0 && lineEnd > 0 ? snippetFromContent(content, lineStart, lineEnd) : '',
        });
        return sendJson(res, comment, 201);
      }
      if (req.method === 'PATCH' && url.pathname.startsWith('/api/comments/')) {
        const id = Number(url.pathname.split('/').pop());
        const body = await readJson(req);
        if (body.status === 'resolved') {
          const comment = resolveComment(id);
          return comment ? sendJson(res, comment) : sendJson(res, { error: 'Comment not found' }, 404);
        }
        return sendJson(res, { error: 'Unsupported patch' }, 400);
      }

      sendJson(res, { error: 'Not found' }, 404);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Internal error';
      sendJson(res, { error: message }, 500);
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Failed to bind server');
  return {
    port: address.port,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

function sendJson(res: http.ServerResponse, data: unknown, status = 200): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data, null, 2));
}

function sendFile(res: http.ServerResponse, filePath: string, contentType: string): void {
  const safePath = safeJoin(webRoot, path.relative(webRoot, filePath));
  res.writeHead(200, { 'content-type': contentType });
  res.end(fs.readFileSync(safePath));
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => (body += String(chunk)));
    req.on('end', () => resolve(body ? JSON.parse(body) : {}));
    req.on('error', reject);
  });
}
