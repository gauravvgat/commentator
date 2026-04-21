const sessionId = Number(location.pathname.split('/').pop());
let session;
let files = [];
let currentFile = null;
let currentContent = '';
let currentChangedRanges = [];
let comments = [];
let editor;
let monacoApi;
let lineDecorations = [];
let focusDecorations = [];
let focusHighlightTimer = null;
let activeCommentId = null;
let selection = null;
let leftCollapsed = loadLeftCollapsed();
let rightCollapsed = loadRightCollapsed();
const expandedFolders = new Set(loadExpandedFolders());

const $ = (id) => document.getElementById(id);

init();

async function init() {
  await loadMonaco();
  createEditor();
  await loadSession();
  updateDocumentTitle();
  await loadFiles();
  renderHeader();
  applyLayoutState();
  renderFiles();
  $('file-search').addEventListener('input', renderFiles);
  $('add-comment').addEventListener('click', addComment);
  $('cancel-comment').addEventListener('click', hideInlineComment);
  $('add-file-comment').addEventListener('click', () => {
    selection = null;
    renderSelection();
    showInlineComment();
  });
  $('toggle-left').addEventListener('click', toggleLeftPanel);
  $('toggle-right').addEventListener('click', toggleRightPanel);
}

function loadMonaco() {
  return new Promise((resolve) => {
    window.require.config({ paths: { vs: 'https://unpkg.com/monaco-editor@0.52.2/min/vs' } });
    window.require(['vs/editor/editor.main'], (monaco) => {
      monacoApi = monaco;
      resolve();
    });
  });
}

function createEditor() {
  editor = monacoApi.editor.create($('code'), {
    value: '',
    language: 'plaintext',
    readOnly: true,
    minimap: { enabled: false },
    glyphMargin: true,
    folding: false,
    lineNumbersMinChars: 4,
    scrollBeyondLastLine: false,
    automaticLayout: true,
    theme: 'vs',
  });

  editor.onDidChangeCursorSelection((event) => {
    const start = event.selection.startLineNumber;
    const end = event.selection.endLineNumber;
    if (!start || !end || (start === 1 && end === 1 && event.selection.isEmpty())) {
      selection = null;
      hideInlineComment();
    } else {
      selection = { start: Math.min(start, end), end: Math.max(start, end) };
      showInlineComment();
    }
    renderSelection();
  });
}

async function loadSession() {
  const res = await fetch(`/api/sessions/${sessionId}`);
  const data = await res.json();
  session = data.session;
  comments = data.comments;
}

async function loadFiles() {
  const res = await fetch(`/api/files?sessionId=${sessionId}`);
  files = await res.json();
  if (files[0]) {
    expandPath(files[0]);
    await openFile(files[0]);
  }
}

function renderHeader() {
  $('session-header').innerHTML = `<h1>Session #${session.id} · ${escapeHtml(session.title)}</h1>
    <div>${session.mode} · ${escapeHtml(session.git.branch || 'detached')} · ${escapeHtml(session.git.headCommit || '')}</div>`;
}

function updateDocumentTitle() {
  const repoName = session?.repoRoot ? repoNameFromPath(session.repoRoot) : 'commentator';
  document.title = `${repoName} · commentator`;
}

function renderFiles() {
  const filter = $('file-search').value.toLowerCase();
  const filtered = files.filter((file) => file.toLowerCase().includes(filter));
  const tree = buildTree(filtered);
  $('files').innerHTML = renderTree(tree, '');

  document.querySelectorAll('[data-file]').forEach((el) => {
    el.addEventListener('click', () => openFile(el.dataset.file));
  });

  document.querySelectorAll('[data-folder]').forEach((el) => {
    el.addEventListener('click', () => {
      const folder = el.dataset.folder;
      if (expandedFolders.has(folder)) expandedFolders.delete(folder);
      else expandedFolders.add(folder);
      persistExpandedFolders();
      renderFiles();
    });
  });
}

function buildTree(paths) {
  const root = {};
  for (const filePath of paths) {
    const parts = filePath.split('/');
    let node = root;
    let currentPath = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      if (!node[part]) node[part] = { __children: {}, __file: null, __path: currentPath };
      if (i === parts.length - 1) node[part].__file = filePath;
      node = node[part].__children;
    }
  }
  return root;
}

function renderTree(node, parentPath) {
  return Object.keys(node).sort().map((name) => {
    const entry = node[name];
    const folderPath = entry.__path || (parentPath ? `${parentPath}/${name}` : name);

    if (entry.__file) {
      const count = countCommentsForFile(entry.__file);
      return `<div class="tree-node tree-file"><button class="tree-label ${entry.__file === currentFile ? 'active' : ''}" data-file="${escapeAttr(entry.__file)}"><span class="tree-name">📄 <span>${escapeHtml(name)}</span></span>${count ? `<span class="tree-count">${count}</span>` : ''}</button></div>`;
    }

    const expanded = expandedFolders.has(folderPath);
    const count = countCommentsForFolder(folderPath);
    return `<div class="tree-node tree-folder-node">
      <button class="tree-folder-toggle" data-folder="${escapeAttr(folderPath)}"><span class="tree-name"><span>${expanded ? '▾' : '▸'}</span><span>📁</span><span>${escapeHtml(name)}</span></span>${count ? `<span class="tree-count">${count}</span>` : ''}</button>
      <div class="tree-children ${expanded ? '' : 'hidden'}">${renderTree(entry.__children, folderPath)}</div>
    </div>`;
  }).join('');
}

function expandPath(filePath) {
  const parts = filePath.split('/');
  let current = '';
  for (let i = 0; i < parts.length - 1; i++) {
    current = current ? `${current}/${parts[i]}` : parts[i];
    expandedFolders.add(current);
  }
  persistExpandedFolders();
}

async function openFile(file) {
  currentFile = file;
  selection = null;
  hideInlineComment();
  expandPath(file);
  renderFiles();
  const res = await fetch(`/api/file?sessionId=${sessionId}&path=${encodeURIComponent(file)}`);
  const data = await res.json();
  currentContent = data.content;
  currentChangedRanges = data.changedRanges || [];
  $('file-title').textContent = file;
  setEditorContent(file, currentContent);
  applyDecorations();
  renderSelection();
  renderComments();
}

function setEditorContent(file, content) {
  const language = detectLanguage(file);
  const model = monacoApi.editor.createModel(content, language);
  const oldModel = editor.getModel();
  editor.setModel(model);
  if (oldModel) oldModel.dispose();
}

function applyDecorations() {
  const decorations = [];
  for (const [start, end] of currentChangedRanges) {
    decorations.push({
      range: new monacoApi.Range(start, 1, end, 1),
      options: { isWholeLine: true, className: 'changed-line', linesDecorationsClassName: 'changed-gutter' },
    });
  }
  for (const comment of comments.filter((c) => c.filePath === currentFile && c.status === 'open')) {
    const start = comment.lineStart > 0 ? comment.lineStart : 1;
    const end = comment.lineEnd > 0 ? comment.lineEnd : start;
    decorations.push({
      range: new monacoApi.Range(start, 1, end, 1),
      options: {
        isWholeLine: true,
        glyphMarginClassName: 'comment-glyph',
        glyphMarginHoverMessage: { value: comment.body },
      },
    });
  }
  lineDecorations = editor.deltaDecorations(lineDecorations, decorations);
}

function renderSelection() {
  if (!currentFile) {
    $('selection').textContent = 'No file selected';
    return;
  }
  $('selection').textContent = selection
    ? `Selected lines: ${selection.start}-${selection.end}`
    : `File comment: ${currentFile}`;
}

function renderComments() {
  $('comments').innerHTML = comments
    .filter((comment) => !currentFile || comment.filePath === currentFile)
    .map((comment) => {
      const location = comment.lineStart > 0 ? `${comment.filePath}:${comment.lineStart}-${comment.lineEnd}` : `${comment.filePath} (file-level)`;
      return `<div class="comment comment-link ${comment.id === activeCommentId ? 'active' : ''}" data-comment-id="${comment.id}">
        <div><strong>#${comment.id}</strong> ${escapeHtml(location)}</div>
        <div>${escapeHtml(comment.body)}</div>
        <div class="meta">${escapeHtml(comment.author.name)} · ${comment.status}</div>
        ${comment.status === 'open' ? `<button data-resolve="${comment.id}">Resolve</button>` : ''}
      </div>`;
    })
    .join('');
  document.querySelectorAll('[data-resolve]').forEach((el) => {
    el.addEventListener('click', (event) => {
      event.stopPropagation();
      resolveComment(Number(el.dataset.resolve));
    });
  });
  document.querySelectorAll('[data-comment-id]').forEach((el) => {
    el.addEventListener('click', () => {
      navigateToComment(Number(el.dataset.commentId));
    });
  });
}

async function addComment() {
  const body = $('comment-body').value.trim();
  if (!currentFile || !body) return;

  const lineStart = selection ? selection.start : 0;
  const lineEnd = selection ? selection.end : 0;

  const res = await fetch('/api/comments', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sessionId,
      filePath: currentFile,
      lineStart,
      lineEnd,
      body,
      author: { type: 'human', name: 'browser' }
    })
  });
  const comment = await res.json();
  comments.push(comment);
  $('comment-body').value = '';
  selection = null;
  hideInlineComment();
  await openFile(currentFile);
}

async function resolveComment(id) {
  await fetch(`/api/comments/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'resolved' })
  });
  await loadSession();
  await openFile(currentFile);
}

function showInlineComment() {
  if (!currentFile) return;
  renderSelection();
  $('inline-comment').classList.remove('hidden');
  $('comment-body').focus();
}

function hideInlineComment() {
  $('inline-comment').classList.add('hidden');
  $('comment-body').value = '';
}

function toggleLeftPanel() {
  leftCollapsed = !leftCollapsed;
  persistLeftCollapsed();
  applyLayoutState();
  if (editor) editor.layout();
}

function toggleRightPanel() {
  rightCollapsed = !rightCollapsed;
  persistRightCollapsed();
  applyLayoutState();
  if (editor) editor.layout();
}

function applyLayoutState() {
  $('layout').classList.toggle('left-collapsed', leftCollapsed);
  $('layout').classList.toggle('right-collapsed', rightCollapsed);
}

async function navigateToComment(commentId) {
  const comment = comments.find((entry) => entry.id === commentId);
  if (!comment) return;

  activeCommentId = commentId;
  renderComments();

  if (comment.filePath !== currentFile) await openFile(comment.filePath);

  const start = comment.lineStart > 0 ? comment.lineStart : 1;
  const end = comment.lineEnd >= start ? comment.lineEnd : start;

  editor.revealLineInCenter(start);
  editor.setPosition({ lineNumber: start, column: 1 });
  highlightCommentRange(start, end);
}

function highlightCommentRange(start, end) {
  if (focusHighlightTimer) {
    clearTimeout(focusHighlightTimer);
    focusHighlightTimer = null;
  }

  focusDecorations = editor.deltaDecorations(focusDecorations, [{
    range: new monacoApi.Range(start, 1, end, 1),
    options: { isWholeLine: true, className: 'comment-focus-line' },
  }]);

  focusHighlightTimer = window.setTimeout(() => {
    focusDecorations = editor.deltaDecorations(focusDecorations, []);
    focusHighlightTimer = null;
    activeCommentId = null;
    renderComments();
  }, 2200);
}

function countCommentsForFile(filePath) {
  return comments.filter((comment) => comment.filePath === filePath && comment.status === 'open').length;
}

function countCommentsForFolder(folderPath) {
  return comments.filter((comment) => comment.filePath.startsWith(`${folderPath}/`) && comment.status === 'open').length;
}

function loadLeftCollapsed() {
  try {
    return localStorage.getItem('commentator:left-collapsed') === 'true';
  } catch {
    return false;
  }
}

function persistLeftCollapsed() {
  try {
    localStorage.setItem('commentator:left-collapsed', String(leftCollapsed));
  } catch {}
}

function loadRightCollapsed() {
  try {
    return localStorage.getItem('commentator:right-collapsed') === 'true';
  } catch {
    return false;
  }
}

function persistRightCollapsed() {
  try {
    localStorage.setItem('commentator:right-collapsed', String(rightCollapsed));
  } catch {}
}

function loadExpandedFolders() {
  try {
    const raw = localStorage.getItem(`commentator:expanded:${sessionId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function persistExpandedFolders() {
  try {
    localStorage.setItem(`commentator:expanded:${sessionId}`, JSON.stringify([...expandedFolders]));
  } catch {}
}

function detectLanguage(file) {
  if (file.endsWith('.ts')) return 'typescript';
  if (file.endsWith('.js')) return 'javascript';
  if (file.endsWith('.json')) return 'json';
  if (file.endsWith('.md')) return 'markdown';
  if (file.endsWith('.css')) return 'css';
  if (file.endsWith('.html')) return 'html';
  return 'plaintext';
}

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', '&quot;');
}

function repoNameFromPath(repoRoot) {
  const parts = String(repoRoot).split('/').filter(Boolean);
  return parts[parts.length - 1] || 'commentator';
}
