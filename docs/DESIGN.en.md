# Echo design notes

**English** · [简体中文](DESIGN.md)

These notes record the design decisions behind the MVP, how they serve the original motivation, the known limitations, and the questions that only real use can answer.

## Starting point

> Reflecting after writing is, frankly, no different from pasting my finished text in here.

So what Echo tests is not "can AI help people write better", but: **while writing, can one feel the presence of another stream of thought, without giving up the continuity, autonomy and privacy of one's own thinking?**

## Design tensions (and the trade-offs chosen)

### 1. "Flowing while writing" and "not interrupting" conflict

Any **motion** at the edge of vision is captured automatically by the attention system. That is physiology, and it does not depend on how quiet the interface looks. If echoes appear while someone writes, there will always be some cost. What can be done is to keep that cost as low as possible:

- Echoes have **no movement animation**, only a very slow fade-in of about 4 seconds (fully static with `prefers-reduced-motion`).
- They sit outside the paper on either side (merged to the right in narrow windows), in a smaller, lighter sans-serif, clearly on a different layer from the body text.
- No notifications, sounds, badges or counters, and they never take focus.
- State is shown only by a **still** dot in the bottom left (filled while observing, hollow while paused). A "thinking" state is deliberately not shown: it makes people start waiting.

### 2. Timing: avoiding hidden turn-taking

The original proposal's fixed rhythm of "every 30 seconds, at least 50 characters" had a problem: people learn the rhythm and start **waiting for it to speak**, which turns it back into taking turns. "Respond when I stop typing" would make the turn-taking even more obvious.

Echo splits this into two questions:

1. **Should it consider at all?** (`src/shared/scheduler.ts`, pure functions, testable)
2. **Having considered, should anything appear?** (the model decides; silence is a valid output, and `parseReply` filters again)

The core scheduling rules:

- **While writing, by default only settled text is considered.** Completed sentences of a long paragraph may enter the context. The unfinished-paragraph experiment and rereading each have their own rules.
- **Newly settled material + a minimum interval** triggers one consideration (not a pause).
- **Stimulation budget**: each visible echo adds 1 to a "pressure" that decays with a half-life. Above the cap, Echo does not even consider. This keeps echoes from clustering.
- **Delayed association**: after 3 minutes or more of quiet, one "lingering" consideration is allowed, in which the model may connect an earlier paragraph with later writing (recollection). At most once per quiet period.
- At most one request is in flight at a time. Pausing, switching pages or changing source cancels the request in progress, and late replies are discarded.

The parameters for the three levels of presence:

| | Min. interval | Newly settled chars | Half-life | Pressure cap | Silence hint to the model |
|---|---|---|---|---|---|
| Sparse | 75 s | 120 | 6 min | 0.5 | silent about three times in four |
| Present | 45 s | 70 | 4 min | 0.6 | silent about half the time |
| Lively | 25 s | 40 | 2.5 min | 0.8 | speak when something comes to mind |

These are starting values, waiting to be tuned by real experience.

### 3. Psychological interruption: the sense of obligation

Visual quiet is not the same as psychological quiet. Questions, interpretations of the writer, and a pile of unread messages all create a pressure to "respond". What Echo does about it:

- The instructions require the model **not to address the writer** (no "you"), not to praise, comfort, summarise or advise, and not to interpret through a psychological or therapeutic frame. `parseReply` checks the entire reply for specified English and Chinese second-person terms and discards matches. Quotations are checked separately.
- Statements and images are preferred; questions should be rare. Questions are set in italics, so they read more like something left hanging in the air.
- **Echoes fade on their own** (10 minutes by default; 3 or 30 can be chosen). Not responding is the norm, and nothing piles up. Clicking an echo "keeps" it; clicking again lets it fade.
- There is no reply box. The AI never modifies the body text.

### 4. Spatial anchoring, not a chat stream

Echoes are not lined up in time order. Each is **anchored beside the passage it responds to**, like a margin note. The model must quote a piece of the text as the anchor; if the quote does not match, the echo lands beside the last settled paragraph. Hovering an echo softly highlights its passage. After the text is edited, anchors are relocated to "the same text nearest its original position", and echoes avoid overlapping one another.

This is closer than a two-column chat to "two people thinking separately in the same room": an echo belongs to a place on the page, not to a moment in a conversation.

### 5. The observer effect

Knowing someone is reading changes how one writes (one starts "writing for it"). This cannot be removed entirely. What can be done is to keep "is it watching?" always clear and under control:

- Press `Ctrl+.` (`⌘.` on macOS) to pause. During a pause Echo keeps saving locally and starts no new inference. After resuming, earlier text may still enter the context.
- "**What was sent**" in the menu lists the last 20 considerations one by one: time, source, result (silence / echo / error / skipped) and the **full text** that left the computer.
- The default source is the local mock: unless a real model is connected, nothing leaves the computer.

### 6. What counts as "new" (updated 2026-12)

- **Rereading is separate from new writing.** Text already present when a page opens counts as seen. After staying at least a minute without editing, with the window in front, one rereading may happen, still subject to the frequency budget. Within the current process, rereadings of the same page are at least 30 minutes apart, and are skipped if there was an echo in the last 30 minutes. Editing, switching pages or pausing prevents a late rereading result from being shown.
- **Paragraph fingerprints.** Freshness is computed per paragraph, compared against every paragraph already seen (`src/shared/paragraphs.ts`). Typo-level edits (changes of up to about 6%, or a few scattered small edits) do not count. Continuing or rewriting an old paragraph counts by the number of changed characters, and only once the cursor leaves that paragraph. Moving the cursor among old paragraphs does not make them "new".
- **New content is marked in the prompt.** Newly settled paragraphs are wrapped in `<new>…</new>`, and the model is asked to start from the new content, using older text only as background and occasionally looking back as a recollection. When the context limit is exceeded, new paragraphs are fitted first; within the remaining budget up to 480 characters are kept for the opening, and the rest is filled from the most recent passages backwards.
- **Echoes fade early after rewriting.** Each echo remembers the whole paragraph it was anchored in. If the anchor disappears and that paragraph has been heavily rewritten or deleted, the echo fades within about 40 seconds (kept echoes are unaffected).

### 7. Natural mode and preferences

v0.2.1 counts deliberate silence by the model separately from format failures, repetition, unmatched quotes, cancellations and errors. Only considerations that were actually started are counted; scheduled checks that did not meet the conditions are not in the denominator. A successful quote check only means the text matched; the echo may still be cancelled because the page changed.

Edits to the text update valid anchors through CodeMirror's position mapping, and an anchor that was edited is matched again. Locating returns the actual start and end of the passage, so hovering can mark both an earlier and a later passage at once. Layout is computed in batches per frame; an echo keeps its side when it can and switches sides to avoid overlap when needed. The delayed-reveal experiment is off by default. While it waits, no second request is added, and timing and the stimulation budget start when the echo is shown.

Natural mode uses the intervals and budget of "present". When a single paragraph is written quickly, the character threshold rises; after a longer gap, short complete sentences are enough. Each time only one model task is started, given the available perspectives and the last five echoes. Perspectives have no separate model sessions. A real person's perspective can only inspire the generated text; genuine quotations go through a separate edition-checking flow.

Optional online quotations may only access the Project Gutenberg catalog and the texts of book numbers in it; redirects are refused, and each check is limited to 20 s. The public catalog download has its own 10-minute limit and is shared within a process. On success the disk cache is replaced atomically with a checksummed temporary file. On reload, a cache 30 days old or more triggers a refresh attempt; if that fails, the old catalog can still be used. With no valid cache and a failed download, the process waits 5 minutes before allowing another try. Up to three editions are tried per normalised title, each text capped at 8 MB. The reader perspective can only propose a quotation or stay silent. A failure never falls back to an AI imitation. See the README for details.

The following are adjusted in a submenu.

- **Echo style**: default / quieter / more poetic / sharper, plus an optional custom voice. These are only added as "tone" after the core rules. The custom text is explicitly marked as unable to override the core rules (do not address the writer, give no advice, do not complete sentences, JSON format), and is limited to 600 characters. The full instructions sent to the model can be viewed in the menu.
- **Experiment: respond to the paragraph being written** (off by default). It may be considered only once a paragraph reaches about 60 characters and the writer has paused for 8 seconds or more; at least 2 minutes after the previous one, using only half the budget, and never twice for the same paragraph. Only association / refraction are allowed. The instructions forbid completing or continuing the text, and a further check drops other kinds and echoes that read like continuations. These echoes are fainter, smaller, italic and fade in more slowly; while the experiment is on, the dot in the bottom left turns blue-grey.

## Authentication: Sign in with ChatGPT

Checked on 2026-12-01, using only OpenAI's official documentation:

- https://developers.openai.com/siwc/token-sharing-open-source/sign-in
- https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference
- https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt
- https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites

Conclusion: **there is an officially supported route**, the *token sharing* route for open-source apps, which fits a local open-source desktop app. The implementation is in `src/main/providers/chatgpt.ts`:

- OAuth 2 authorization code + PKCE (S256), public client, no client secret.
- The first sign-in uses `client_id=dynamic_agent_client` together with `agent_name_hint=Echo` and a stable `ext_agent_host_id` (`urn:uuid:…`, one per machine) for dynamic registration. The callback returns the issued `client_id`, which is reused from then on.
- Loopback redirect: `http://127.0.0.1:1455/auth/callback`. If 1455 is taken, a random port is used; as the docs require, `localhost` is never used.
- Scopes: `openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`; resource: `https://api.openai.com/v1`.
- ID token validation: signature checked against the JWKS, plus `iss` / `aud` / `exp` / `nonce`. Inference only runs if the granted scopes include `chatgpt.tokens.use.direct`.
- Refresh tokens rotate, and refreshes are serialised. `invalid_grant` or `refresh_token_reused` asks for a new sign-in. Signing out revokes the refresh token.
- Inference: `POST https://api.openai.com/v1/responses`, always with `store: false, stream: true`; only `response.completed` counts as success.
- No undocumented endpoints are used (the docs explicitly forbid ChatGPT's `backend-api`), and no credentials of other apps (such as Codex CLI's `~/.codex/auth.json`) are reused.
- Background use: the Sign in with ChatGPT terms require express consent before background use of the plan. Echo asks for it before signing in, and makes no requests until it is given.

**What could not be verified at the time (2026-12-01):**

1. The build container could not reach `auth.openai.com` or `api.openai.com`, so real sign-in and inference were **not tested end to end** there. (They were later verified on a real machine.)
2. Echo tries a developer message first. If HTTP 400 specifically indicates an unsupported role or developer message, it retries with a single user message. A successful fallback is remembered for that model for the current run.
3. The docs say Sign in with ChatGPT is "currently available to select commercial partners, with a waitlist", while the cookbook says open-source and personal local projects can use plan usage at launch. Whether a personal local app still needs to apply is not clear. An `invalid_client` at sign-in, or a rejected registration, would most likely be the reason.
4. Only Plus and Pro can share plan usage. When usage runs out, the API returns `subscription_sharing_usage_limit_exceeded`, which shows up in "What was sent".

Other sources: API keys for OpenAI, Anthropic Claude and a range of OpenAI-compatible services (see the README), and the offline **mock** source.

## Technical choices

- **Electron + React + TypeScript**: cross-platform, a familiar stack, a mature ecosystem.
- **CodeMirror 6** as the editor: plain text, reliable, handles Chinese IME composition well, and gives exact character positions for anchoring echoes. The editor manages its own state; React is not on the keystroke path.
- **Plain .md + JSONL storage instead of SQLite**: what you write is your own file, readable in any editor and independent of this app; no native modules to rebuild for Electron; for one person, the file system is plenty. If search or long-term memory is needed later, an SQLite index can be added on top of these files without migrating data.
- **Inference runs in the main process**, separate from the renderer. In the smoke test, p95 keystroke latency while inference runs is 4 ms.
- The renderer runs with sandbox and contextIsolation on, talks only through a narrow preload API, and is prevented from navigating or opening new windows.

## Known limitations

- The mock's echoes are assembled from templates. They convey rhythm and placement but **cannot be used to judge content quality**.
- An echo can only be anchored to a quote from the text as it was when the echo was made. If the passage is heavily rewritten and the quote disappears, the echo falls back to an approximate position.
- In narrow windows the margins become very narrow; there is no dedicated narrow or single-column layout yet.
- Windows x64 has an unsigned portable ZIP. Other platforms require running from source.
- No long-term memory or cross-page association; recollection only happens within a single page.
- The interface supports Simplified Chinese and English.

## Open questions (to be answered by real use)

1. **Does fading lighten the load, or create a fear of missing out?** Is 10 minutes the right default?
2. **Is delayed resonance too slow?** If only settled paragraphs get responses, will it feel like it is always talking about "a moment ago"? Should it occasionally touch the paragraph still taking shape?
3. **Do margin echoes pull the eyes away?** If so, one could try a variant that hides them entirely while writing and lets them surface when the gaze leaves the editor (though that comes close to pause-triggered turn-taking again).
4. **Which kinds of echo are most valuable?** Resonance, association, refraction, counterpoint, question, recollection: which make people want to come back, and which are annoying? The share of "kept" echoes can be counted from echoes/*.jsonl.
5. **The proportion of silence**: in sparse mode, how many echoes per writing session make it feel like "someone is here" without feeling "watched"?
6. **The observer effect**: is pausing used often? Does "What was sent" make people feel safer?
7. **Should people be able to "reply" to echoes?** Deliberately not built now. If it is ever needed, the lightest way might be to quote the echo in the text rather than adding a reply box.
