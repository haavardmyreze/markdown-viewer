# Quiet Reader

A calm, typography-focused document viewer. Opens Markdown, PDF, CSV, Excel, Word, PowerPoint, images, and code in one consistent reading surface — with contents, search, comments, an AI assistant, and a presentation mode (laser pointer + ink annotation) built in.

Word and PowerPoint render fully client-side — the document never leaves the browser unless you ask Claude about it. Word (.docx) renders with real formatting; PowerPoint (.pptx) has no client-side slide renderer to lean on, so slides show as extracted text and images in reading order, not a faithful reproduction of the deck's layout.

Press the **Present** button in the toolbar (or `L` for laser, `D` to draw) to fade the chrome away and present a document; `Esc` exits. The command palette is on `Ctrl Space`.

## Run locally

```bash
npm install
npm run dev
```

## Tests

```bash
npm test
npm run test:browser
```

The first runs the unit tests. The second builds the app and opens documents of every kind in Chromium; run `npx playwright install chromium` once before it.

## Document library

The `library/` folder ships empty. Add Markdown files to it:

```
markdown-viewer/library/
  your-guide.md
  guides/naming-conventions.md
```

Every `.md` file is picked up automatically and listed in the **Library** menu — no configuration or file picker needed. Titles come from the document's first `#` heading.

Subfolders are supported. Files named `README.md` or starting with `_` are ignored.

You can still use **Load Markdown** to open a one-off file from disk.

### Deep links

Open a library document directly:

```
http://localhost:5173/?doc=your-guide
http://localhost:5173/?doc=guides/naming-conventions
```

The last opened library document is remembered in the browser.

## Windows launcher (Open with)

Use the scripts in `launcher/` to open local files in the hosted viewer from Explorer.

```powershell
cd markdown-viewer/launcher
powershell -ExecutionPolicy Bypass -File .\Register-ViewerAssociations.ps1
```

Then set **Open with → Quiet Reader → Always** for the file types you want. See `launcher/README.md` for details.

## Look up

Right-click a word, or select a short phrase, and choose **Look up** for its dictionary definition. With an API key saved (see below), Claude also explains what the term means in this document. Hold Shift while right-clicking for the browser's own menu.

Definitions come from [Wiktionary](https://www.wiktionary.org/) through [freedictionaryapi.com](https://freedictionaryapi.com/), which receives the word and nothing else. The explanation sends the text around the term to Anthropic, along with the document: whole up to about 60,000 characters, and otherwise its opening and the parts that mention the term. A whole document is cached, so looking up several words in a row stays cheap.

## Ask about this document

Open a document and click **Ask** in the reader toolbar to chat about the current file, powered by Anthropic's Claude API.

1. Create an API key at [console.anthropic.com](https://console.anthropic.com/)
2. In connection settings, paste your API key and pick a model (default **Claude Haiku 5.5**). The connection is tested as you go

Your API key is stored in the browser's local storage on this machine only. The browser talks to `https://api.anthropic.com` directly; neither the key nor the document passes through the site that hosts the app.

**Context mode:** documents up to about 300,000 characters are sent whole. For longer ones, each question brings along the passages that match it.

**Prompt caching (Claude):** The document system prompt is marked for Anthropic prompt caching, so follow-up questions in the same session reuse cached context when the prompt is unchanged.
