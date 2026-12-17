# Vault: Claude AI features (removed 2026-12-17)

The Claude (Anthropic API) features were taken out of Premier Master Tools so the panel runs with no paid
service. Nothing here is installed: the installer copies only `extension/`.

## What is here

| File | What it was |
|---|---|
| `ai.js` | Tools: AI rough cut, Edit with chat, Highlights (Claude mode), Titles and description |
| `claude.js` | The Claude client: streaming HTTPS to the Messages API, models list, JSON schemas, fallbacks |
| `snapshot/` | The whole panel code as it was with AI (js, jsx, css, index.html, manifest, helpers) |

## What the panel does instead

- Highlights and shorts: moved to Cut, finds moments by energy (and sentence edges with a transcript).
- Chapters: topic changes found on this computer.
- B-roll "Match what is said": clip names matched to the transcript.
- Auto edit: the AI rough cut step is gone; every other step is unchanged.
- The AI settings page became Library (folders for music, sound effects, graphics, images).

## Putting it back

1. Copy `ai.js` to `extension/js/tools/` and `claude.js` to `extension/js/engine/`.
2. In `extension/index.html` add `<script src="js/engine/claude.js"></script>` after `transcribe.js`, and
   `<script src="js/tools/ai.js"></script>` after the other tool files. Remove the Highlights tool from
   `js/tools/highlights.js` (ai.js registers its own) or delete that file.
3. Add an `ai` category in `js/tools/registry.js` (`T.CATEGORIES`), an `ai` section in `js/ui/settings.js`
   (`SECTIONS`, `BUILD.ai`, `INDEX`) and `ai: { anthropicKey, model, effort, fallbacks, notes }` in the
   store defaults. All three are in the `snapshot/` copies of those files.
4. For the Claude modes of Chapters and B-roll, and the "uses Claude" notice on tool pages, compare
   `snapshot/js/tools/text.js`, `snapshot/js/tools/visual.js` and `snapshot/js/ui/toolpage.js` with the
   current files.

Claude use is billed per request to an Anthropic Console account (API key), separately from a claude.ai plan.
