import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POST_SCHEMA, buildPostPrompt, normalizePost, UPLOAD_URLS } from '../src/post.js';

const version = {
  n: 3, prompt: 'Mon champion est Vi. 15 s max.', summary: 'Teamfight puis kill.',
  title: ['VI NE PARDONNE PAS', 'PERSONNE NE S’ÉCHAPPE'],
  edl: [{ caption: 'Vi plonge' }, { caption: 'Vi plonge' }, { caption: 'Et c’est le KILL !' }, { caption: '' }],
};

test('schema asks for the three platforms', () => {
  assert.deepEqual(POST_SCHEMA.required.sort(), ['instagram', 'tiktok', 'youtube']);
  assert.deepEqual(POST_SCHEMA.properties.youtube.required.sort(), ['description', 'title']);
  assert.equal(POST_SCHEMA.additionalProperties, false);
});

test('prompt carries the title, distinct captions, brief and summary', () => {
  const p = buildPostPrompt(version, 'Duo Lux + Zoé');
  assert.match(p, /VI NE PARDONNE PAS \/ PERSONNE NE S’ÉCHAPPE/);
  assert.equal((p.match(/Vi plonge/g) || []).length, 1);
  assert.match(p, /Et c’est le KILL !/);
  assert.match(p, /Mon champion est Vi/);
  assert.match(p, /Teamfight puis kill/);
  assert.match(p, /Duo Lux \+ Zoé/);
});

test('normalizePost: YouTube title capped at 100 chars and #Shorts guaranteed', () => {
  const out = normalizePost({
    youtube: { title: 'x'.repeat(150), description: 'Super play' },
    tiktok: { caption: ' Légende #lol ' }, instagram: { caption: 'Reel #lol' },
  });
  assert.equal(out.youtube.title.length, 100);
  assert.match(out.youtube.description, /#Shorts/);
  assert.equal(out.tiktok.caption, 'Légende #lol');
});

test('normalizePost keeps #Shorts once if already there, caps captions', () => {
  const out = normalizePost({
    youtube: { title: 'T #Shorts', description: 'D #shorts' },
    tiktok: { caption: 'y'.repeat(3000) }, instagram: { caption: 'z'.repeat(3000) },
  });
  assert.equal((out.youtube.description.match(/#shorts/gi) || []).length, 1);
  assert.equal(out.tiktok.caption.length, 2200);
  assert.equal(out.instagram.caption.length, 2200);
});

test('normalizePost tolerates missing fields', () => {
  const out = normalizePost({});
  assert.equal(out.youtube.title, '');
  assert.match(out.youtube.description, /#Shorts/);
  assert.equal(out.tiktok.caption, '');
});

test('upload pages for the three platforms', () => {
  assert.deepEqual(Object.keys(UPLOAD_URLS).sort(), ['instagram', 'tiktok', 'youtube']);
  Object.values(UPLOAD_URLS).forEach((u) => assert.match(u, /^https:\/\//));
});
