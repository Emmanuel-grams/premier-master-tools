/* Claude (Anthropic Messages API) for AI editing.
 * Raw HTTPS is used because the panel's runtime (CEP's embedded Node) is older than
 * the official SDK supports. Requests stream (SSE), use adaptive thinking, structured
 * JSON output, prompt caching for the transcript, and server-side refusal fallbacks. */
(function (root) {
  'use strict';
  const PMT = root.PMT;
  const C = PMT.claude = {};

  C.MODELS = [
    { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', note: 'Best balance of quality and speed (recommended)' },
    { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', note: 'Most capable, slower and costs more' },
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', note: 'Faster, lower cost' },
    { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', note: 'Fastest, lowest cost' }
  ];
  const API = 'https://api.anthropic.com/v1/messages';
  const VERSION = '2026-10-21';

  const supportsFallback = (m) => /^claude-(opus-5|sonnet-5-5|fable-5)/.test(m);

  C.ready = () => !!PMT.store.anthropicKey();

  /*
   * ask({ system, transcript, task, history, schema, effort, maxTokens, token, onStatus })
   * Returns { data (parsed JSON when a schema is given), text, model, usage, stop }.
   */
  C.ask = async function (o) {
    const key = PMT.store.anthropicKey();
    if (!key) throw new Error('Add your Anthropic API key in Settings > AI to use AI editing.');
    const model = o.model || PMT.store.get('ai.model') || 'claude-opus-5-5';
    const useFallback = PMT.store.get('ai.fallbacks') !== false && supportsFallback(model);
    const content = [];
    const history = o.history || [];
    /* The transcript goes only in the first turn; later turns reuse it from the cached history. */
    if (o.transcript && !history.length) content.push({ type: 'text', text: 'TRANSCRIPT (numbered sentences, [id] m:ss text):\n' + o.transcript, cache_control: { type: 'ephemeral' } });
    content.push({ type: 'text', text: o.task });
    const messages = history.concat([{ role: 'user', content }]);
    const body = {
      model,
      max_tokens: o.maxTokens || 32000,
      stream: true,
      thinking: { type: 'adaptive' },
      output_config: { effort: o.effort || PMT.store.get('ai.effort') || 'medium' },
      system: [{ type: 'text', text: o.system, cache_control: { type: 'ephemeral' } }],
      messages
    };
    if (o.schema) body.output_config.format = { type: 'json_schema', schema: o.schema };
    if (useFallback) body.fallbacks = 'default';
    const headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': VERSION };
    if (useFallback) headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    if (!PMT.node) headers['anthropic-dangerous-direct-browser-access'] = 'true';

    let text = '', stop = null, servedBy = model, usage = {}, thinkingShown = false, chars = 0;
    /* Every content block is rebuilt exactly (thinking and its signature included), so a
     * follow-up turn can send the assistant message back unchanged. */
    const blocks = [];
    if (o.onStatus) o.onStatus('Sending to ' + model + '…');
    try {
      await PMT.net.sse({ url: API, method: 'POST', headers, body: JSON.stringify(body), timeout: 15 * 60 * 1000, token: o.token }, (ev, d) => {
        if (d.type === 'message_start' && d.message) { servedBy = d.message.model || servedBy; usage = d.message.usage || usage; }
        else if (d.type === 'content_block_start' && d.content_block) {
          blocks[d.index] = JSON.parse(JSON.stringify(d.content_block));
          if (d.content_block.type === 'thinking' && !thinkingShown) { thinkingShown = true; if (o.onStatus) o.onStatus('Claude is thinking…'); }
        }
        else if (d.type === 'content_block_delta' && d.delta) {
          const b = blocks[d.index];
          if (d.delta.type === 'text_delta') {
            if (b) b.text = (b.text || '') + d.delta.text;
            text += d.delta.text; chars += d.delta.text.length;
            if (o.onStatus && chars % 400 < d.delta.text.length) o.onStatus('Writing the edit list… (' + Math.round(text.length / 4) + ' tokens)');
            if (o.onText) o.onText(text);
          } else if (b && d.delta.type === 'thinking_delta') b.thinking = (b.thinking || '') + d.delta.thinking;
          else if (b && d.delta.type === 'signature_delta') b.signature = d.delta.signature;
          else if (b && d.delta.type === 'input_json_delta') b._json = (b._json || '') + d.delta.partial_json;
        } else if (d.type === 'message_delta') {
          if (d.delta && d.delta.stop_reason) stop = d.delta.stop_reason;
          if (d.usage) usage = Object.assign({}, usage, d.usage);
        } else if (d.type === 'error') {
          const e = new Error((d.error && d.error.message) || 'Claude reported an error.');
          e.status = d.error && d.error.type === 'overloaded_error' ? 529 : 500;
          throw e;
        }
      });
    } catch (e) {
      if (e.cancelled) throw e;
      throw C.explain(e);
    }
    if (stop === 'refusal') throw new Error('Claude declined to work on this request. Try rewording your instructions.');
    let data = null;
    if (o.schema) {
      data = C.parseJSON(text);
      if (!data) {
        if (stop === 'max_tokens') throw new Error("Claude's answer was cut off. Try a shorter part of the timeline.");
        throw new Error("Claude's answer couldn't be read. Try again.");
      }
    }
    const content2 = blocks.filter(Boolean).map(b => {
      if (b._json !== undefined) { try { b.input = JSON.parse(b._json); } catch (e) { b.input = {}; } delete b._json; }
      return b;
    });
    /* history for a follow-up turn: what was sent plus Claude's full answer */
    const nextHistory = messages.concat([{ role: 'assistant', content: content2 }]);
    return { data, text, model: servedBy, usage, stop, history: nextHistory };
  };

  C.parseJSON = function (text) {
    try { return JSON.parse(text); } catch (e) { /* fall through */ }
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(text.slice(a, b + 1)); } catch (e) { return null; } }
    return null;
  };

  C.explain = function (e) {
    const s = e.status || 0;
    const msg = (e.data && e.data.error && e.data.error.message) || e.message || '';
    if (s === 401) return new Error("The Anthropic API key wasn't accepted. Check it in Settings > AI.");
    if (s === 403) return new Error('This API key is not allowed to use that model. Pick another model in Settings > AI.');
    if (s === 404) return new Error('That Claude model is not available to your account. Pick another model in Settings > AI.');
    if (s === 429) return new Error('Too many requests right now. Wait a minute and try again.');
    if (s === 529 || /overloaded/i.test(msg)) return new Error('Claude is very busy at the moment. Try again shortly.');
    if (s === 400 && /credit balance/i.test(msg)) return new Error('Your Anthropic account has no credits left. Add some in the Claude Console under Billing.');
    if (s >= 400) return new Error('Claude answered with an error: ' + msg);
    return e;
  };

  /* ----------------------------------------------------- prompts & schemas */
  const ID = { type: 'integer', description: 'Sentence id from the transcript' };
  C.SCHEMAS = {
    roughCut: {
      type: 'object', additionalProperties: false, required: ['summary', 'removals'],
      properties: {
        summary: { type: 'string', description: 'Two or three sentences on what was cut and why' },
        removals: {
          type: 'array', items: {
            type: 'object', additionalProperties: false, required: ['from_id', 'to_id', 'kind', 'reason'],
            properties: { from_id: ID, to_id: ID, kind: { type: 'string', enum: ['false_start', 'repeated_take', 'mistake', 'filler', 'tangent', 'off_topic', 'slow', 'redundant', 'other'] }, reason: { type: 'string' } }
          }
        }
      }
    },
    chat: {
      type: 'object', additionalProperties: false, required: ['reply', 'operations'],
      properties: {
        reply: { type: 'string', description: 'Short answer to the editor in plain words' },
        operations: {
          type: 'array', items: {
            type: 'object', additionalProperties: false, required: ['type', 'from_id', 'to_id', 'label'],
            properties: {
              type: { type: 'string', enum: ['remove', 'keep_only', 'marker', 'chapter', 'zoom', 'highlight'] },
              from_id: ID, to_id: ID, label: { type: 'string' }
            }
          }
        }
      }
    },
    highlights: {
      type: 'object', additionalProperties: false, required: ['clips'],
      properties: {
        clips: {
          type: 'array', items: {
            type: 'object', additionalProperties: false, required: ['title', 'from_id', 'to_id', 'hook', 'score', 'reason'],
            properties: { title: { type: 'string' }, from_id: ID, to_id: ID, hook: { type: 'string', description: 'On-screen hook text, max 8 words' }, score: { type: 'integer', description: '0-100 viral potential' }, reason: { type: 'string' } }
          }
        }
      }
    },
    chapters: {
      type: 'object', additionalProperties: false, required: ['chapters'],
      properties: { chapters: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['at_id', 'title'], properties: { at_id: ID, title: { type: 'string' } } } } }
    },
    metadata: {
      type: 'object', additionalProperties: false, required: ['titles', 'description', 'tags', 'hashtags', 'thumbnail_text'],
      properties: {
        titles: { type: 'array', items: { type: 'string' } }, description: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } }, hashtags: { type: 'array', items: { type: 'string' } },
        thumbnail_text: { type: 'array', items: { type: 'string' } }
      }
    },
    broll: {
      type: 'object', additionalProperties: false, required: ['placements'],
      properties: {
        placements: {
          type: 'array', items: {
            type: 'object', additionalProperties: false, required: ['from_id', 'to_id', 'asset', 'reason'],
            properties: { from_id: ID, to_id: ID, asset: { type: 'string', description: 'Exact asset name from the list' }, reason: { type: 'string' } }
          }
        }
      }
    }
  };

  C.SYSTEM = [
    'You are a senior video editor working inside Adobe Premiere Pro through the Premier Master Tools panel.',
    'You receive a transcript split into numbered sentences, one per line: "[id] m:ss text". The time is where the sentence starts on the timeline.',
    'You answer only with the requested JSON. You refer to the footage only by sentence ids; the panel turns ids into frame-accurate edits.',
    'Ranges are inclusive: from_id..to_id. Never invent ids. Keep ranges inside the transcript.',
    'Editing principles: protect meaning, story and context; keep setups that later payoffs need; when a line is said several times keep the best, usually the last complete take;',
    'remove false starts, stumbles the speaker corrects, and dead repetitions; keep natural rhythm; do not cut mid-thought.',
    'Write reasons and replies in short, plain sentences.'
  ].join('\n');

  C.STYLE_NOTES = {
    cinematic: 'Cinematic: unhurried pacing, keep breathing room and emotional beats, cut only clear mistakes.',
    gaming: 'Gaming: energetic, keep reactions and hype moments, cut downtime, menus and waiting.',
    informative: 'Tutorial or explainer: clear and tight, keep every step needed to follow along, cut tangents.',
    podcast: 'Podcast: conversational, keep banter that has a point, cut crosstalk mistakes and long tangents.',
    shorts: 'Short-form (TikTok, Reels, Shorts): very tight, hook in the first 2 seconds, no slow lines.',
    vlog: 'Vlog: personal and lively, keep personality, cut repeated takes and filler.',
    documentary: 'Documentary or interview: keep complete thoughts and emotion, remove interviewer cross-talk and retakes.',
    youtube: 'YouTube talking head: tight but natural, cut every repeated take and stumble.',
    corporate: 'Corporate: polished and concise, keep key messages, cut hesitations.',
    music: 'Music video: focus on performance moments.',
    event: 'Event recap: keep the best moments and reactions.',
    sports: 'Sports highlights: keep the action peaks and reactions.'
  };
})(window);
