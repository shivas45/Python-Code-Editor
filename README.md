<p align="center">
  <img src="https://img.shields.io/badge/Python-3.x-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.x" />
  <img src="https://img.shields.io/badge/Pyodide-0.27.7-4B8BBE?style=for-the-badge" alt="Pyodide 0.27.7" />
  <img src="https://img.shields.io/badge/Monaco_Editor-0.52.2-007ACC?style=for-the-badge&logo=visual-studio-code&logoColor=white" alt="Monaco Editor" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="MIT License" />
</p>

<h1 align="center">🐍 Python Playground</h1>

<p align="center">
  <strong>A browser-based Python IDE — write, run, and save Python code entirely in your browser. No server, no installation.</strong>
</p>

<p align="center">
  <a href="#-features">Features</a> •
  <a href="#-quick-start">Quick Start</a> •
  <a href="#️-tech-stack">Tech Stack</a> •
  <a href="#-how-it-works">How It Works</a> •
  <a href="#-keyboard-shortcuts">Shortcuts</a> •
  <a href="#-project-structure">Structure</a> •
  <a href="#-contributing">Contributing</a>
</p>

---

**Python Playground** is a lightweight, zero-install coding environment that lets you write and execute Python directly in your browser. Powered by [Pyodide](https://pyodide.org/) (CPython compiled to WebAssembly) and the [Monaco Editor](https://microsoft.github.io/monaco-editor/) (the engine behind VS Code), it delivers a rich IDE experience — syntax highlighting, autocompletion, `input()` support, code saving — all without a backend server. Just open and code.

---

## ✨ Features

| Feature | Description |
|---|---|
| 🖥️ **Monaco Editor** | VS Code-grade code editor with syntax highlighting, autocomplete, bracket matching, and a custom dark theme |
| ⚡ **Client-Side Execution** | Python runs directly in the browser via [Pyodide](https://pyodide.org/) (WebAssembly) — no backend required |
| 🧵 **Web Worker Isolation** | Code executes in a separate thread, keeping the UI responsive and preventing infinite loops from freezing the page |
| 📥 **Standard Input Support** | Provide `input()` values through a dedicated textarea before running your code |
| 💾 **Save & Load** | Save named code snippets to `localStorage` and load them later from a slide-out drawer |
| ⏱️ **Execution Timer** | Displays how long your code took to run, with a configurable timeout (default 5 s) |
| 🎨 **Premium Dark UI** | Carefully crafted dark theme with glassmorphism, ambient glow effects, and smooth micro-animations |
| 📱 **Fully Responsive** | Two-column layout on desktop, stacked layout on tablets/phones with mobile-optimized controls |
| 🔔 **Toast Notifications** | Non-intrusive notifications for success, error, warning, and info events |

---

## 🚀 Quick Start

**No build tools or dependencies required.** Just open the HTML file in any modern browser.

### Option 1 — Open Locally

```bash
# Clone the repository
git clone https://github.com/<your-username>/python-playground.git
cd python-playground

# Open in your default browser
# Windows
start index.html

# macOS
open index.html

# Linux
xdg-open index.html
```

### Option 2 — Live Server (recommended for development)

```bash
# Using VS Code Live Server extension, or:
npx serve .
```

> [!NOTE]
> An internet connection is required on first load to fetch the Pyodide runtime (~12 MB) and the Monaco Editor from CDN. Subsequent visits may be faster thanks to browser caching.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Editor** | [Monaco Editor](https://microsoft.github.io/monaco-editor/) v0.52.2 (via CDN) |
| **Python Runtime** | [Pyodide](https://pyodide.org/) v0.27.7 — CPython compiled to WebAssembly |
| **Concurrency** | Web Workers (inline blob-based worker for Pyodide isolation) |
| **Styling** | Vanilla CSS with CSS custom properties, responsive grid, and `@keyframes` animations |
| **Fonts** | [Inter](https://fonts.google.com/specimen/Inter) (UI) + [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono) (code) via Google Fonts |
| **Storage** | `localStorage` for persisting saved code snippets |

---

## 🔧 How It Works

```
┌──────────────────────────────────────────────────┐
│                  Main Thread                     │
│                                                  │
│  ┌──────────────┐   ┌────────────────────────┐   │
│  │ Monaco Editor│   │    Output Panel         │   │
│  │  (code input)│   │  (stdout / stderr /     │   │
│  └──────┬───────┘   │   errors / success)     │   │
│         │           └────────────▲───────────┘   │
│         │ postMessage()          │ onmessage()   │
│         ▼                        │               │
│  ┌──────────────────────────────┐│               │
│  │       Web Worker             ││               │
│  │  ┌────────────────────────┐  ││               │
│  │  │   Pyodide (WASM)       │  ││               │
│  │  │   Python 3.x runtime   │──┘│               │
│  │  └────────────────────────┘   │               │
│  └───────────────────────────────┘               │
└──────────────────────────────────────────────────┘
```

1. **Initialization** — On page load, a Web Worker is spawned with an inline Pyodide bootstrap script. The worker downloads and initializes the Pyodide WASM runtime, then sets up a custom `input()` override.
2. **Code Execution** — When you click **Run** (or press `Ctrl+Enter`), the editor contents and any stdin values are sent to the worker via `postMessage()`. Pyodide runs the Python code asynchronously.
3. **Output Streaming** — `stdout` and `stderr` are intercepted by Pyodide callbacks and streamed back to the main thread as messages, which are appended to the output panel in real-time.
4. **Timeout Protection** — A configurable timer (default: 5 seconds) guards against infinite loops. If exceeded, the worker is terminated and a fresh one is spun up automatically.
5. **Persistence** — Saved code snippets are serialized to JSON and stored in `localStorage`, accessible from the slide-out drawer.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + Enter` | Run code |
| `Ctrl + S` | Open save dialog |
| `Escape` | Close modal / drawer |

---

## 📁 Project Structure

```
python-playground/
├── index.html      # Main HTML — header, editor panel, output panel, drawer, modal
├── app.js          # Application logic — Pyodide worker, Monaco setup, save/load, UI
├── styles.css      # Complete styling — dark theme, responsive layout, animations
└── README.md       # This file
```

---

## 🌐 Browser Support

| Browser | Supported |
|---|---|
| Chrome 89+ | ✅ |
| Firefox 89+ | ✅ |
| Safari 15+ | ✅ |
| Edge 89+ | ✅ |
| Opera 75+ | ✅ |

> Requires **WebAssembly** support. The app checks for WASM on startup and shows a friendly error if unavailable.

---

## 🤝 Contributing

Contributions are welcome! Here's how to get started:

1. **Fork** the repository
2. **Create** a feature branch: `git checkout -b feature/amazing-feature`
3. **Commit** your changes: `git commit -m 'Add amazing feature'`
4. **Push** to the branch: `git push origin feature/amazing-feature`
5. **Open** a Pull Request

### Ideas for Contribution

- 🌙 Light/Dark theme toggle
- 📦 Support for installing additional Python packages via `micropip`
- 📤 Export code as `.py` file download
- 🔗 Share code via URL hash encoding
- 📊 Matplotlib / visualization output support

---

## 📄 License

This project is open source and available under the [MIT License](LICENSE).

---

<p align="center">
  Made with ❤️ and Python
  <br />
  <sub>No servers were harmed in the making of this playground.</sub>
</p>
