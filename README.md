# Echo

**English** · [简体中文](README.zh-CN.md)

[![Download for Windows x64](https://img.shields.io/badge/Download-Windows%20x64-31514e?style=flat)](https://github.com/HZWZ01/echo/releases/download/v0.3.1/Echo-0.3.1-win-x64.zip)
[![v0.3.1 Public Preview](https://img.shields.io/badge/preview-v0.3.1-805529)](https://github.com/HZWZ01/echo/releases/tag/v0.3.1)
[![Windows CI](https://github.com/HZWZ01/echo/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/HZWZ01/echo/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-56677a)](LICENSE)

Write for yourself. A thought may surface in the margin.

![Writing in Echo while a margin note appears and fades](docs/media/echo.gif)

*20 seconds in the real editor. The writing and echo are scripted, with faster fading for the demo.*

Echo is a local-first desktop writing environment for trying out an "ambient" kind of thinking alongside AI. You write for yourself. The AI is not something you ask questions; it is more like another person sitting in the same room. Most of the time it stays silent. Now and then it leaves a sentence in the margin. The sentence needs no reply, and after a while it fades on its own.

> This is an experimental instrument, not a product. Design reasoning, trade-offs and open questions are in [docs/DESIGN.en.md](docs/DESIGN.en.md).

Echo follows your system language. Choose **Menu → General → Language** for English or Simplified Chinese. Echoes follow the writing.

[English page](docs/media/page-en.png) · [中文示例](docs/media/page-zh.png) · [Source view](docs/media/source.png)

The screenshots pair an illustrative note with a passage from Lewis Carroll’s [Alice’s Adventures in Wonderland](https://www.gutenberg.org/files/11/11-h/11-h.htm#chap10).

## Windows x64 preview

[Download the Windows x64 ZIP](https://github.com/HZWZ01/echo/releases/download/v0.3.1/Echo-0.3.1-win-x64.zip) · [SHA-256 checksum](https://github.com/HZWZ01/echo/releases/download/v0.3.1/Echo-0.3.1-win-x64.zip.sha256)

The executable is unsigned. Check the digest in PowerShell from your download folder.

```powershell
(Get-FileHash .\Echo-0.3.1-win-x64.zip -Algorithm SHA256).Hash -eq ((Get-Content .\Echo-0.3.1-win-x64.zip.sha256 -Raw) -split '\s+')[0]
```

If the result is `True`, extract the entire ZIP and open **Echo.exe**. Close other copies first. No Node.js installation is needed. Writing and preferences use the local application data folder.

The empty home page has a replayable offline example. Try **Write your first page** and keep writing across paragraphs. You can pause with the dot in the lower left. The demo uses local rules and requires no account.

## Run from source

Use Node.js 24 LTS. The supported version ranges are in `package.json`.

[Changes in 0.3.1](CHANGELOG.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md)

```bash
npm ci
npm run dev      # development mode (hot reload)
npm start        # build, then run
```

On first launch Echo uses the **local mock** source: it stays offline and sends nothing anywhere, so you can get a feel for the rhythm, placement and fading right away.

## Saving and recovery

Edits schedule a save within about half a second, including during continuous typing. If a write fails, copy the text somewhere safe, check storage and select **Retry**. Echo blocks normal closing when the final write fails. A hard stop can lose edits since the last successful save. After an interrupted file replacement, check the home page for a separate recovered copy. Its filename ends in `-recovered.md` or a variant with trailing `x` characters. Compare the two before discarding either.

## Using it

| Action | How |
|---|---|
| Home | Echo opens on the home page. Each page is its own card, newest first. Click a card to open it; hover and click `×` to move it to the trash (undoable) |
| New page | `Ctrl+N` (macOS: `⌘N`), on the home page or inside a page |
| Back to home | `Ctrl+H`, or click `Echo` in the top left. A page with nothing written on it is discarded when you leave |
| Write | Just write. There is no send button; Echo saves every 0.5 s |
| Pause / resume observing | `⌘.` (Windows/Linux: `Ctrl+.`; `Ctrl+Shift+O` if your input method takes that key), or click the small dot in the bottom left |
| Menu (pages, echo settings, what was sent) | `⌘,` (Windows/Linux: `Ctrl+,`; `Ctrl+Shift+M` if your input method takes that key), or click `···` in the top right |
| Keep an echo (stop it fading) | Click it; click again to let it fade |
| See where an echo came from | Hover it: the passage it responds to is softly highlighted |

## Paper and margins

Menu → General (常规) → Appearance (外观) lets you choose the body font and size (14–40 px), or load a font installed on your computer. The choice is stored locally and applies to every page; echoes keep their own size. By default the body text uses LXGW WenKai and Caveat, which ship with the app and work offline. The top right shows the creation date from the page's file name; the date and the ruled lines are never written into the Markdown. In wide windows each echo goes to whichever margin has room near its passage; at 960 CSS px wide or less, all echoes move to the right margin. Zoom adjusts the layout accordingly.

## v0.2.1 echoes and diagnostics

- When an echo links back to an earlier passage and the model gave a locatable quote from it, hovering highlights both passages. Right-click an echo to dismiss it. With "Echo → Review faded or dismissed echoes" on, click one to keep it again. Dismissing only hides an echo; history is never deleted.
- "Echo → Echo preferences → Experimental · delayed reveal" is off by default. When on, an echo appears after a random 4–12 s delay, unrelated to when you stop typing. Pausing or switching pages while it waits cancels it.
- "What was sent → Local diagnostics · totals" counts deliberate silences, filtered replies, skips, errors and echoes shown. Mock and remote sources are counted separately, with the trigger, the perspective, the quote check result and the average time of each stage. Custom perspectives are counted together. Timing stops when the main process finishes, before rendering and fade-in.
- Local diagnostics keep only totals; they never store text, replies, perspective descriptions, book titles or page identifiers. Keeps and dismissals are counted per action, and fades only while a page is open and not being reviewed. None of these directly measure how valuable an echo was.
- In long pages, new writing is kept in context first, along with the opening and the recent passages as far as possible. The model is asked to avoid aphorisms, clichés and repeating itself. Locally Echo only catches recognisable textual repetition and direct address; it cannot catch every paraphrase.

## v0.2 natural mode

By default you just write. A remote model gets one shared task each time: it may stay silent, or pick one of several perspectives. Text written from a real person's perspective is still written by the AI. Hover to see the perspective; click an echo to keep it. The offline mock only demonstrates rhythm and layout.

- **Echo → Echo preferences → Custom** lets you choose perspectives, add your own, and adjust tone and pace. Switching back to natural keeps these preferences. Users of earlier versions who changed tone, frequency, fade time or experimental switches stay in custom mode.
- **Allow a new echo on rereading** is off by default (it was on in 0.2.1 and earlier; users who already saved settings keep their value). When on, opening an old page and leaving it unedited for about a minute, with the window in front, may bring one fresh reading. Saved text may then be sent to the chosen model without any typing, including the paragraph at the cursor. The switch is on the Echo tab.
- **Allow online checking of book quotations** is off by default. When it is on and a remote model is connected, the model may propose a book title and a passage. The first check downloads the Project Gutenberg catalog (about 21 MB, cached locally and reused after restarts); titles are looked up locally and texts are fetched by book number. The book site sees the connection and the book number, never your writing or search words. Each quote waits at most 20 s; after a timeout the public catalog may keep downloading for up to 10 minutes. Pausing, turning off online checking or switching sources stops the download.
- A quotation is shown only if it matches the edition word for word (Chinese layout whitespace is removed, spaces between English words are kept, punctuation must match; Han-only quotes need at least 6 characters after removing punctuation, others at least 10 meaningful characters). Author, title and translator, when available, come from the edition header. Click the title to see the surrounding text, or open the full text in your browser. A match only shows that the words appear in that edition; a narrator, a character, a preface or a quotation inside the book does not necessarily speak for the author. Books outside the catalog, translation differences, no match or a timeout all mean silence.

## Connecting a real model

Choose in Menu → Echoes → Source (来源):

1. **ChatGPT account (Plus / Pro)**: uses OpenAI's official *Sign in with ChatGPT* (the token-sharing route for open-source apps). Before signing in, Echo explains that it sends text in the background; the browser opens only after you click "Agree and sign in with ChatGPT" (同意并用 ChatGPT 登录). Without that agreement Echo skips ChatGPT model discovery and generation. Usage counts against your ChatGPT plan. Only Plus and Pro can share plan usage; you can set a weekly limit per app in ChatGPT under Settings → Usage.
2. **API key**: your own key, billed to that platform's API account. Available sources:

   | Source | Interface | Default model |
   |---|---|---|
   | OpenAI | Official Responses API | `gpt-5-mini` |
   | Anthropic Claude | Official Anthropic SDK | `claude-opus-5-5` |
   | Google Gemini | Gemini's OpenAI-compatible endpoint | First model in your account's list |
   | Qwen (Alibaba Cloud Model Studio) | DashScope compatible mode; international site selectable | `qwen-plus` |
   | MiniMax | OpenAI-compatible endpoint; international site selectable | `MiniMax-M4` |
   | DeepSeek | OpenAI-compatible endpoint | `deepseek-chat` |
   | Kimi (Moonshot AI) | OpenAI-compatible endpoint; international site selectable | First model in your account's list |
   | Zhipu GLM | OpenAI-compatible endpoint; Z.ai selectable | First model in your account's list |
   | OpenRouter | OpenAI-compatible endpoint | First model in your account's list |
   | Any other OpenAI-compatible endpoint | Your own URL, e.g. local Ollama `http://127.0.0.1:11434/v1` (key optional) | First model in your account's list |

   Check the destination and click **Apply address** before entering a key. Use HTTPS except on loopback. Only custom loopback servers can omit the key. Each provider keeps a separate key per origin (scheme, host and port). Paths on one origin share a key. Re-enter compatible keys saved before 0.2.2. Fixed OpenAI and Anthropic keys are unaffected.

You can pick a model from your account's list (`GET /models`) or type a model name. For ChatGPT, "default" means the first model in your account's list. `<think>…</think>` output from reasoning models is removed, so only the echo itself remains.

Echo uses Electron `safeStorage` for credentials and requests file mode 0600 where supported. If OS encryption is unavailable, credentials are kept in memory for the current run only and never written in plain text.

## Where your data lives

These files are local. Remote models receive writing excerpts and context automatically while observing. See [Privacy](PRIVACY.md) for details.

```
macOS:   ~/Library/Application Support/echo/
Windows: %APPDATA%\echo\
Linux:   ~/.config/echo/

  writing/<timestamp>.md     what you wrote, plain text, opens in any editor
  echoes/<timestamp>.jsonl   echo records
  trash/                     pages moved to the trash (move back to writing/ to restore)
  gutenberg-catalog-v1.cache optional public book catalog cache, no private writing
  diagnostics.json           local totals and timings
  settings.json
  credentials/               encrypted credentials
```

No telemetry, no cloud sync. Menu → **What was sent** (发送了什么) lists the model input and checked URLs of the last 20 considerations. While you write, the paragraph still taking shape is left out by default, though the first part of a long paragraph may enter the context. A custom experimental switch allows sending unfinished text when you pause. Pausing stops new inference; after resuming, what you wrote during the pause may still become context.

## License

Echo is released under the [MIT License](LICENSE). Bundled fonts: LXGW WenKai and Caveat are licensed under the SIL Open Font License 1.1, and the lxgw-wenkai-webfont packaging under MIT; the full texts are in `src/renderer/public/licenses/`.

## Development

Run `npm run verify:win` after packaging to check the archive and test the extracted app in disposable profiles. Run `npm run package:win` on Windows x64 to create a ZIP and checksum in `out/`. To test an extracted build, run `node tests/language.mjs "C:\path\to\Echo.exe"`. Regenerate the icon files with `npm run icons` after editing the SVG. Run `node scripts/media.mjs` after a build with FFmpeg on PATH to reproduce the demo.

```bash
npm test           # unit tests: scheduler, parsing, storage, async behaviour
npm run typecheck
npm run build && node tests/paper.mjs  # isolated pages: Chinese/English fonts, ruling, echoes in both margins
node tests/long.mjs  # after a build: continuous typing and saving in the middle of a long page
npm run smoke      # end-to-end smoke test (headless Linux: xvfb-run -a npm run smoke)
node tests/live.mjs --fixture  # offline loopback provider, after build
```

Layout:

```
src/shared/scheduler.ts   attention scheduling: when to "consider" (pure functions, testable)
src/shared/prompt.ts      instructions for the model, and strict parsing of its reply
src/shared/providers.ts   the list of API-key sources and their default endpoints
src/main/companion.ts     the main-process loop: snapshot → schedule → inference → echo
src/main/providers/       mock / chatgpt (Sign in with ChatGPT) / openaiKey / anthropic / compat (OpenAI-compatible)
src/main/store.ts         local storage (.md + .jsonl, atomic writes)
src/renderer/             React + CodeMirror 6 interface
```

CodeMirror manages text independently of React. The desktop tests measure input latency while typing.
