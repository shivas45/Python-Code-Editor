// ===== App State =====
var AppState = {
  worker: null,
  editor: null,
  isRunning: false,
  isLoading: true,
  initFailed: false,
  executionTimeout: 5000,
  wasmSupported: true,
  runStartTime: 0,
  runTimeoutId: null,
};

// ===== Web Worker Code (runs Pyodide in a separate thread) =====
var WORKER_CODE = [
  'var pyodide = null;',
  'var _inputQueue = [];',
  'var _inputIndex = 0;',
  '',
  'importScripts("https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js");',
  '',
  'self._get_input = function() {',
  '  if (_inputIndex < _inputQueue.length) {',
  '    return _inputQueue[_inputIndex++];',
  '  }',
  '  throw new Error("EOFError: No more input available. Add values in the Standard Input panel before running.");',
  '};',
  '',
  'onmessage = function(e) {',
  '  if (e.data.type === "setup" && pyodide) {',
  '    try {',
  '      pyodide.runPython(e.data.code);',
  '      postMessage({ type: "setup-done" });',
  '    } catch(err) {',
  '      postMessage({ type: "init-error", message: "Input setup failed: " + err.message });',
  '    }',
  '  } else if (e.data.type === "run" && pyodide) {',
  '    _inputQueue = e.data.inputs || [];',
  '    _inputIndex = 0;',
  '    pyodide.runPythonAsync(e.data.code)',
  '      .then(function() { postMessage({ type: "done" }); })',
  '      .catch(function(err) { postMessage({ type: "error", message: err.message || String(err) }); });',
  '  }',
  '};',
  '',
  'async function initPyodide() {',
  '  try {',
  '    pyodide = await loadPyodide({',
  '      stdout: function(text) { postMessage({ type: "stdout", text: text }); },',
  '      stderr: function(text) { postMessage({ type: "stderr", text: text }); },',
  '    });',
  '    postMessage({ type: "ready" });',
  '  } catch (err) {',
  '    postMessage({ type: "init-error", message: err.message });',
  '  }',
  '}',
  '',
  'initPyodide();',
].join('\n');

// Python code to override input() — sent to worker after Pyodide loads
var INPUT_SETUP_PY =
  'import builtins, sys\n' +
  'from js import _get_input\n' +
  'def _custom_input(prompt=""):\n' +
  '    if prompt:\n' +
  '        sys.stdout.write(str(prompt))\n' +
  '        sys.stdout.flush()\n' +
  '    val = str(_get_input())\n' +
  '    sys.stdout.write(val + "\\n")\n' +
  '    sys.stdout.flush()\n' +
  '    return val\n' +
  'builtins.input = _custom_input\n';

// ===== Utility =====
function escapeHtml(text) {
  var div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ===== WebAssembly Support Check =====
function checkWasmSupport() {
  try {
    if (typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function') {
      var module = new WebAssembly.Module(
        Uint8Array.of(0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00)
      );
      return module instanceof WebAssembly.Module;
    }
  } catch (_) {}
  return false;
}

// ===== Toast Notifications =====
function showToast(message, type, duration) {
  type = type || 'info';
  duration = duration || 4000;
  var container = document.getElementById('toast-container');
  var toast = document.createElement('div');
  toast.className = 'toast ' + type;
  var icons = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' };
  toast.innerHTML =
    '<span>' + (icons[type] || 'ℹ') + '</span>' +
    '<span style="flex:1">' + escapeHtml(message) + '</span>' +
    '<button class="toast-close" onclick="this.parentElement.remove()">✕</button>';
  container.appendChild(toast);
  setTimeout(function () { if (toast.parentElement) toast.remove(); }, duration);
}

// ===== Status =====
function setStatus(state, text) {
  var pill = document.getElementById('status-pill');
  pill.className = 'status-pill ' + state;
  pill.querySelector('.status-text').textContent = text;
}

// ===== Output =====
function clearOutput() {
  var output = document.getElementById('output-content');
  output.innerHTML =
    '<div class="output-placeholder">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' +
        '<path d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>' +
      '</svg>' +
      '<p>Run your code to see the output</p>' +
      '<span class="hint">Press <span class="kbd">Ctrl+Enter</span> or click Run</span>' +
    '</div>';
  document.getElementById('exec-timer').textContent = '';
}

function removePlaceholder() {
  var p = document.getElementById('output-content').querySelector('.output-placeholder');
  if (p) p.remove();
}

function appendOutput(text, className) {
  className = className || 'stdout';
  removePlaceholder();
  var output = document.getElementById('output-content');
  var line = document.createElement('div');
  line.className = 'output-line ' + className;
  line.textContent = text;
  output.appendChild(line);
  output.scrollTop = output.scrollHeight;
}

function showError(errorText) {
  removePlaceholder();
  var output = document.getElementById('output-content');
  var lines = errorText.trim().split('\n');
  var last = lines[lines.length - 1] || '';
  var match = last.match(/^(\w+Error):\s*(.+)$/);
  var type = match ? match[1] : 'Error';
  var msg = match ? match[2] : errorText.trim();

  var div = document.createElement('div');
  div.className = 'output-error';
  div.innerHTML =
    '<div class="error-title">✕ ' + escapeHtml(type) + '</div>' +
    '<div>' + escapeHtml(msg) + '</div>';
  output.appendChild(div);
  output.scrollTop = output.scrollHeight;
}

function showTimeout() {
  var output = document.getElementById('output-content');
  var div = document.createElement('div');
  div.className = 'output-timeout';
  div.innerHTML =
    '<div class="timeout-title">⏱ Execution Timed Out</div>' +
    '<div>Your code exceeded the ' + (AppState.executionTimeout / 1000) +
    's time limit. This usually happens with infinite loops or very long computations. Please review your code and try again.</div>';
  output.appendChild(div);
  output.scrollTop = output.scrollHeight;
}

function showSuccess(duration) {
  var output = document.getElementById('output-content');
  var div = document.createElement('div');
  div.className = 'output-success';
  div.innerHTML = '<span>✓</span> Executed successfully in ' + duration + 'ms';
  output.appendChild(div);
  output.scrollTop = output.scrollHeight;
}

function showInitError(title, message) {
  document.getElementById('output-content').innerHTML =
    '<div class="init-error">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' +
        '<path d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126z"/>' +
        '<path d="M12 15.75h.007v.008H12v-.008z"/>' +
      '</svg>' +
      '<h3>' + escapeHtml(title) + '</h3>' +
      '<p>' + escapeHtml(message) + '</p>' +
      '<button class="btn btn-primary" onclick="location.reload()">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">' +
          '<path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>' +
        '</svg>' +
        ' Retry' +
      '</button>' +
    '</div>';
}

// ===== Worker Management =====
function createWorker() {
  var blob = new Blob([WORKER_CODE], { type: 'application/javascript' });
  var url = URL.createObjectURL(blob);
  var worker = new Worker(url);
  URL.revokeObjectURL(url);

  worker.onmessage = function (e) {
    var msg = e.data;
    switch (msg.type) {
      case 'ready':
        // Send Python input() override code to worker
        worker.postMessage({ type: 'setup', code: INPUT_SETUP_PY });
        break;
      case 'setup-done':
        AppState.isLoading = false;
        setStatus('ready', 'Ready');
        updateRunButton();
        showToast('Python runtime loaded successfully', 'success');
        break;
      case 'init-error':
        AppState.initFailed = true;
        AppState.isLoading = false;
        setStatus('error', 'Init Failed');
        showInitError('Failed to Load Python Runtime',
          'The Python engine could not be initialized. Error: ' + msg.message);
        showToast('Failed to initialize Python runtime', 'error');
        break;
      case 'stdout':
        appendOutput(msg.text, 'stdout');
        break;
      case 'stderr':
        appendOutput(msg.text, 'stderr');
        break;
      case 'done':
        finishRun(false);
        break;
      case 'error':
        clearTimeout(AppState.runTimeoutId);
        var errDuration = Math.round(performance.now() - AppState.runStartTime);
        document.getElementById('exec-timer').textContent = errDuration + 'ms';
        setStatus('error', 'Error');
        showError(msg.message);
        AppState.isRunning = false;
        updateRunButton();
        setTimeout(function () {
          if (!AppState.isRunning && !AppState.initFailed) setStatus('ready', 'Ready');
        }, 3000);
        break;
    }
  };

  worker.onerror = function (err) {
    if (AppState.isLoading) {
      AppState.initFailed = true;
      AppState.isLoading = false;
      setStatus('error', 'Init Failed');
      showInitError('Failed to Load Python Runtime',
        'Could not initialize the Python worker. Error: ' + (err.message || 'Unknown error'));
    } else if (AppState.isRunning) {
      finishRun(false);
      showError(err.message || 'Worker error');
    }
  };

  return worker;
}

function finishRun(wasTimeout) {
  if (!AppState.isRunning) return;
  clearTimeout(AppState.runTimeoutId);
  var duration = Math.round(performance.now() - AppState.runStartTime);
  document.getElementById('exec-timer').textContent = duration + 'ms';

  if (wasTimeout) {
    setStatus('error', 'Timed Out');
    showTimeout();
  } else {
    setStatus('success', 'Success');
    showSuccess(duration);
  }

  AppState.isRunning = false;
  updateRunButton();
  setTimeout(function () {
    if (!AppState.isRunning && !AppState.initFailed) setStatus('ready', 'Ready');
  }, 3000);
}

function initPyodide() {
  if (!checkWasmSupport()) {
    AppState.wasmSupported = false;
    AppState.initFailed = true;
    showInitError('WebAssembly Not Supported',
      'Your browser does not support WebAssembly, which is required to run Python code. Please use a modern browser like Chrome, Firefox, Safari, or Edge.');
    setStatus('error', 'Not Supported');
    return;
  }

  setStatus('loading', 'Loading Python...');
  AppState.worker = createWorker();
}

// ===== Code Execution =====
function runCode() {
  if (AppState.isLoading || AppState.isRunning || AppState.initFailed || !AppState.worker) return;

  var code = AppState.editor.getValue();
  if (!code.trim()) {
    showToast('Nothing to run — write some code first', 'warning');
    return;
  }

  AppState.isRunning = true;
  AppState.runStartTime = performance.now();
  setStatus('running', 'Running...');
  updateRunButton();
  document.getElementById('output-content').innerHTML = '';

  // Read stdin inputs from the textarea
  var stdinEl = document.getElementById('stdin-input');
  var inputs = stdinEl && stdinEl.value.trim() ? stdinEl.value.split('\n') : [];

  // Send code + inputs to worker
  AppState.worker.postMessage({ type: 'run', code: code, inputs: inputs });

  // Set hard timeout — terminates the worker thread to kill infinite loops
  AppState.runTimeoutId = setTimeout(function () {
    if (!AppState.isRunning) return;
    // Kill the stuck worker
    AppState.worker.terminate();
    finishRun(true);
    // Spin up a fresh worker so the user can run again
    setStatus('loading', 'Reloading Python...');
    AppState.isLoading = true;
    updateRunButton();
    AppState.worker = createWorker();
  }, AppState.executionTimeout);
}

function updateRunButton() {
  var btn = document.getElementById('run-btn');
  btn.disabled = AppState.isLoading || AppState.isRunning || AppState.initFailed;

  if (AppState.isRunning) {
    btn.innerHTML =
      '<div class="spinner" style="width:16px;height:16px;border-width:2px"></div>' +
      '<span class="btn-label">Running...</span>';
  } else {
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M8 5v14l11-7z"/></svg>' +
      '<span class="btn-label">Run</span>';
  }
}

// ===== LocalStorage (Save / Load / Delete) =====
var STORAGE_KEY = 'pyplayground_saved_codes';

function getSavedCodes() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; }
  catch (e) { return []; }
}

function persistCodes(codes) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(codes));
    return true;
  } catch (e) {
    var msg = (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014)
      ? 'Storage is full. Delete some saved codes first.'
      : 'Failed to save: ' + e.message;
    showToast(msg, 'error');
    return false;
  }
}

function saveCode(name) {
  var code = AppState.editor.getValue();
  if (!code.trim()) { showToast('Nothing to save — write some code first', 'warning'); return; }

  var codes = getSavedCodes();
  var idx = -1;
  for (var i = 0; i < codes.length; i++) { if (codes[i].name === name) { idx = i; break; } }
  var entry = { name: name, code: code, date: new Date().toISOString() };
  if (idx >= 0) codes[idx] = entry; else codes.unshift(entry);

  if (persistCodes(codes)) {
    showToast('"' + name + '" saved successfully', 'success');
    closeSaveModal();
    renderSavedList();
  }
}

function loadCode(name) {
  var codes = getSavedCodes();
  for (var i = 0; i < codes.length; i++) {
    if (codes[i].name === name) {
      AppState.editor.setValue(codes[i].code);
      closeDrawer();
      showToast('"' + name + '" loaded', 'info');
      return;
    }
  }
}

function deleteCode(name) {
  var codes = getSavedCodes().filter(function (c) { return c.name !== name; });
  if (persistCodes(codes)) {
    showToast('"' + name + '" deleted', 'info');
    renderSavedList();
  }
}

// ===== Save Modal =====
function openSaveModal() {
  document.getElementById('save-modal').classList.add('open');
  var input = document.getElementById('save-name-input');
  input.value = '';
  input.focus();
}

function closeSaveModal() {
  document.getElementById('save-modal').classList.remove('open');
}

function confirmSave() {
  var name = document.getElementById('save-name-input').value.trim();
  if (!name) { showToast('Please enter a name', 'warning'); return; }
  saveCode(name);
}

// ===== Saved Codes Drawer =====
function openDrawer() {
  document.getElementById('drawer-overlay').classList.add('open');
  document.getElementById('drawer').classList.add('open');
  renderSavedList();
}

function closeDrawer() {
  document.getElementById('drawer-overlay').classList.remove('open');
  document.getElementById('drawer').classList.remove('open');
}

function renderSavedList() {
  var body = document.getElementById('drawer-body');
  var codes = getSavedCodes();

  if (!codes.length) {
    body.innerHTML =
      '<div class="drawer-empty">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">' +
          '<path d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"/>' +
        '</svg>' +
        '<p>No saved codes yet</p>' +
        '<span style="font-size:0.78rem;opacity:0.6">Save your code to access it later</span>' +
      '</div>';
    return;
  }

  var html = '';
  for (var i = 0; i < codes.length; i++) {
    var c = codes[i];
    var date = new Date(c.date).toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
    var safeName = escapeHtml(c.name).replace(/'/g, "\\'");
    var preview = escapeHtml(c.code.split('\n')[0].substring(0, 50));
    html +=
      '<div class="saved-item">' +
        '<div class="saved-item-header">' +
          '<span class="saved-item-name" title="' + escapeHtml(c.name) + '">' + escapeHtml(c.name) + '</span>' +
          '<span class="saved-item-date">' + date + '</span>' +
        '</div>' +
        '<div class="saved-item-preview">' + preview + '</div>' +
        '<div class="saved-item-actions">' +
          '<button class="btn btn-secondary" onclick="loadCode(\'' + safeName + '\')">Load</button>' +
          '<button class="btn btn-danger" onclick="event.stopPropagation();deleteCode(\'' + safeName + '\')">Delete</button>' +
        '</div>' +
      '</div>';
  }
  body.innerHTML = html;
}

// ===== Clear Editor =====
function clearEditor() {
  if (AppState.editor) {
    AppState.editor.setValue('');
  }
}

// ===== Monaco Editor Setup =====
function initEditor() {
  require.config({
    paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs' }
  });

  require(['vs/editor/editor.main'], function () {
    // Define refined light-dark theme
    monaco.editor.defineTheme('playground-light', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'keyword', foreground: 'c084fc', fontStyle: 'bold' },
        { token: 'comment', foreground: '6b6b8d', fontStyle: 'italic' },
        { token: 'string', foreground: '34d399' },
        { token: 'number', foreground: 'fbbf24' },
        { token: 'type', foreground: '60a5fa' },
        { token: 'identifier', foreground: 'e2e8f0' },
        { token: 'delimiter', foreground: '7c7c9a' },
        { token: 'variable', foreground: 'e2e8f0' },
        { token: 'keyword.operator', foreground: 'c084fc' },
      ],
      colors: {
        'editor.background': '#1e1e2e',
        'editor.foreground': '#e2e8f0',
        'editor.lineHighlightBackground': '#2d2d4466',
        'editor.selectionBackground': '#8b5cf633',
        'editor.inactiveSelectionBackground': '#8b5cf61a',
        'editorCursor.foreground': '#8b5cf6',
        'editorLineNumber.foreground': '#4a4a6a',
        'editorLineNumber.activeForeground': '#8b5cf6',
        'editorGutter.background': '#252538',
        'editorWidget.background': '#282840',
        'editorWidget.border': '#363652',
        'input.background': '#1e1e2e',
        'input.border': '#363652',
        'scrollbar.shadow': '#00000000',
        'editorScrollbar.background': '#1e1e2e',
        'editor.lineHighlightBorder': '#36365200',
        'editorBracketMatch.background': '#8b5cf620',
        'editorBracketMatch.border': '#8b5cf650',
      }
    });

    var defaultCode =
      '# 🐍 Welcome to Python Playground!\n' +
      '# Write your Python code here and press Ctrl+Enter to run\n\n' +
      'def greet(name):\n' +
      '    return f"Hello, {name}! Welcome to the playground."\n\n' +
      'print(greet("World"))\n\n' +
      '# Try some more:\n' +
      'numbers = [1, 2, 3, 4, 5]\n' +
      'squares = [n**2 for n in numbers]\n' +
      'print(f"Squares: {squares}")\n' +
      'print(f"Sum: {sum(squares)}")\n';

    AppState.editor = monaco.editor.create(document.getElementById('editor'), {
      value: defaultCode,
      language: 'python',
      theme: 'playground-light',
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', Consolas, monospace",
      fontSize: 14,
      lineHeight: 24,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      padding: { top: 12, bottom: 12 },
      renderLineHighlight: 'all',
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      smoothScrolling: true,
      bracketPairColorization: { enabled: true },
      autoIndent: 'full',
      formatOnPaste: true,
      suggest: { showSnippets: true },
      wordWrap: 'on',
      automaticLayout: true,
      tabSize: 4,
      insertSpaces: true,
    });

    // Ctrl+Enter to run
    AppState.editor.addAction({
      id: 'run-python',
      label: 'Run Python Code',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
      run: function () { runCode(); },
    });

    // Ctrl+S to save
    AppState.editor.addAction({
      id: 'save-code',
      label: 'Save Code',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
      run: function () { openSaveModal(); },
    });

    // Start Pyodide in Web Worker
    initPyodide();
  });
}

// ===== Keyboard Shortcuts (global) =====
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') { closeSaveModal(); closeDrawer(); }
});

// ===== Init on DOM ready =====
document.addEventListener('DOMContentLoaded', function () {
  clearOutput();
  initEditor();
});
