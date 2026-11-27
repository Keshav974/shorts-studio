import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildClaudeArgs, parseClaudeOutput, EDL_SCHEMA } from '../src/claude.js';

const base = { prompt: 'monte ça', schema: { type: 'object' }, addDir: 'C:/a/analysis', systemPrompt: 'SYS' };

test('headless call with structured output, read-only tools and the analysis dir', () => {
  const a = buildClaudeArgs(base);
  assert.deepEqual(a.slice(0, 2), ['-p', 'monte ça']);
  const s = a.join(' ');
  assert.match(s, /--output-format json/);
  assert.match(s, /--json-schema \{"type":"object"\}/);
  assert.match(s, /--allowedTools Read/);
  assert.match(s, /--add-dir C:\/a\/analysis/);
  assert.match(s, /--system-prompt SYS/);
  assert.doesNotMatch(s, /--resume/);
});

test('resumes the previous conversation when a session id is given', () => {
  assert.match(buildClaudeArgs({ ...base, sessionId: 'abc-123' }).join(' '), /--resume abc-123/);
});

test('parseClaudeOutput returns the structured output and session id', () => {
  const out = JSON.stringify({ is_error: false, session_id: 's1', structured_output: { segments: [] }, total_cost_usd: 0.4 });
  assert.deepEqual(parseClaudeOutput(out), { sessionId: 's1', output: { segments: [] }, cost: 0.4 });
});

test('parseClaudeOutput turns "not logged in" into a readable error', () => {
  const out = JSON.stringify({ is_error: true, result: 'Not logged in · Please run /login' });
  assert.throws(() => parseClaudeOutput(out), /claude\.cmd.*\/login/);
});

test('parseClaudeOutput reports other errors and garbage', () => {
  assert.throws(() => parseClaudeOutput(JSON.stringify({ is_error: true, result: 'boom' })), /boom/);
  assert.throws(() => parseClaudeOutput('not json'), /réponse illisible/i);
});

test('EDL schema requires a title and segments with clip, times, points, zoom, speed, caption', () => {
  const seg = EDL_SCHEMA.properties.segments.items;
  assert.deepEqual(seg.required.sort(), ['caption', 'clip', 'end', 'from', 'speed', 'start', 'to', 'zoom']);
  assert.deepEqual(EDL_SCHEMA.required.sort(), ['segments', 'summary', 'title']);
  assert.equal(EDL_SCHEMA.properties.hook, undefined);
  assert.equal(EDL_SCHEMA.additionalProperties, false);
});
