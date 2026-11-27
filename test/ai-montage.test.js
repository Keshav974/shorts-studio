import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editedTextsNote } from '../src/ai-montage.js';

test('editedTextsNote tells the AI about hand-edited texts', () => {
  const note = editedTextsNote({ kind: 'texte', title: ['A', 'B'], edl: [{ caption: 'Un' }, { caption: '' }] });
  assert.match(note, /titre « A \/ B »/);
  assert.match(note, /plan 1 : « Un » ; plan 2 : « {2}»/);
  assert.match(note, /Garde-les/);
});

test('editedTextsNote is empty for AI-made versions', () => {
  assert.equal(editedTextsNote({ kind: 'ia', title: [], edl: [] }), '');
  assert.equal(editedTextsNote(undefined), '');
});
