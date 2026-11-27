// Publishing helper (semi-automatic): per-platform title / description / caption written by the AI
// from a montage version, editable, then copied by the user into each platform's upload page.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runClaude } from './claude.js';

export const UPLOAD_URLS = {
  youtube: 'https://www.youtube.com/upload',
  tiktok: 'https://www.tiktok.com/upload',
  instagram: 'https://www.instagram.com/',
};

const text = (description) => ({ type: 'string', description });
export const POST_SCHEMA = {
  type: 'object',
  properties: {
    youtube: {
      type: 'object',
      properties: {
        title: text('Titre YouTube Shorts, ≤ 70 caractères idéalement, accrocheur, sans hashtag.'),
        description: text('2-3 phrases + hashtags (#Shorts #LeagueOfLegends …).'),
      },
      required: ['title', 'description'], additionalProperties: false,
    },
    tiktok: {
      type: 'object',
      properties: { caption: text('Légende TikTok courte (1-2 phrases, une question pour faire commenter) + 3 à 6 hashtags.') },
      required: ['caption'], additionalProperties: false,
    },
    instagram: {
      type: 'object',
      properties: { caption: text('Légende Instagram Reels (1-3 phrases, appel à commenter/suivre) + 5 à 10 hashtags.') },
      required: ['caption'], additionalProperties: false,
    },
  },
  required: ['youtube', 'tiktok', 'instagram'], additionalProperties: false,
};

const POST_SYSTEM = `Tu es community manager pour une chaîne de Shorts League of Legends (un duo de joueurs français).
À partir de la description d'un Short déjà monté, tu écris les textes de publication pour YouTube Shorts, TikTok et Instagram Reels, en français, dans le ton de la vidéo.
Règles : accroche dès les premiers mots ; pas de fausse promesse ; hashtags pertinents et populaires (#leagueoflegends #lol #shorts/#fyp selon la plateforme, + champions) ; emojis avec parcimonie ; pas de liens.
Réponds uniquement via la sortie structurée.`;

export function buildPostPrompt(version, channel = '') {
  const captions = [...new Set((version.edl || []).map((s) => String(s.caption || '').trim()).filter(Boolean))];
  return [
    channel && `Chaîne / duo : ${channel}`,
    `Titre incrusté dans la vidéo : ${(version.title || version.hook || []).join(' / ')}`,
    `Commentaires affichés pendant la vidéo : ${captions.map((c) => `« ${c} »`).join(' ; ') || '(aucun)'}`,
    version.prompt && `Brief du montage : ${version.prompt}`,
    version.summary && `Résumé du montage : ${version.summary}`,
    'Écris les textes de publication pour les trois plateformes.',
  ].filter(Boolean).join('\n');
}

const clean = (v, max) => String(v ?? '').trim().slice(0, max);

// Caps lengths to each platform's limits and makes sure YouTube gets #Shorts.
export function normalizePost(p) {
  let description = clean(p?.youtube?.description, 4900);
  if (!/#shorts\b/i.test(description)) description = `${description}${description ? '\n\n' : ''}#Shorts`;
  return {
    youtube: { title: clean(p?.youtube?.title, 100), description },
    tiktok: { caption: clean(p?.tiktok?.caption, 2200) },
    instagram: { caption: clean(p?.instagram?.caption, 2200) },
  };
}

const saveOnVersion = (store, versionId, post) => store.update((proj) => ({
  ...proj,
  ai: { ...proj.ai, versions: (proj.ai?.versions || []).map((v) => (v.id === versionId ? { ...v, post } : v)) },
}));

export async function generatePostTexts({ store, versionId, claudePath, channel }) {
  const project = await store.load();
  const version = project.ai?.versions?.find((v) => v.id === versionId);
  if (!version) throw new Error('Version introuvable');
  // Text only: a neutral folder outside the app so Claude Code doesn't load the app's CLAUDE.md.
  const dir = path.join(os.tmpdir(), 'shorts-studio', 'post');
  await fs.mkdir(dir, { recursive: true });
  const res = await runClaude({ claudePath, cwd: dir, addDir: dir, prompt: buildPostPrompt(version, channel), schema: POST_SCHEMA, systemPrompt: POST_SYSTEM });
  const post = normalizePost(res.output);
  await saveOnVersion(store, versionId, post);
  return post;
}

export async function savePostTexts({ store, versionId, post }) {
  const clean = normalizePost(post);
  await saveOnVersion(store, versionId, clean);
  return clean;
}
