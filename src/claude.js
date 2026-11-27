// Calls the user's local Claude Code CLI headless (their subscription, no API key).
import { spawn } from 'node:child_process';
import path from 'node:path';

export const defaultClaudePath = () =>
  path.join(process.env.APPDATA || '', 'npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe');

const point = {
  type: 'object',
  properties: { cx: { type: 'number' }, cy: { type: 'number' } },
  required: ['cx', 'cy'], additionalProperties: false,
};
export const EDL_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Ce que tu as fait et pourquoi, en français, 2-4 phrases.' },
    title: {
      type: 'object',
      description: 'Titre affiché pendant toute la vidéo : ligne 1 (jaune) = accroche, ligne 2 (blanc) = complément.',
      properties: { lines: { type: 'array', items: { type: 'string' } } },
      required: ['lines'], additionalProperties: false,
    },
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          clip: { type: 'integer' }, start: { type: 'number' }, end: { type: 'number' },
          from: point, to: point, zoom: { type: 'number' }, speed: { type: 'number' },
          caption: { type: 'string', description: 'Phrase de commentaire affichée pendant ce plan (même texte sur plusieurs plans = une seule phrase), "" si aucune.' },
        },
        required: ['clip', 'start', 'end', 'from', 'to', 'zoom', 'speed', 'caption'], additionalProperties: false,
      },
    },
  },
  required: ['summary', 'title', 'segments'], additionalProperties: false,
};

export const SYSTEM_PROMPT = `Tu es monteur vidéo expert en Shorts gaming (TikTok, YouTube Shorts, Instagram Reels) pour League of Legends.
On te donne des clips d'une VOD 16:9. Pour chaque clip : une planche contact (3 images/s, grille 10 %, horodatage en jaune = secondes depuis le début du clip, négatif = avant) et la courbe de volume.
Mise en page finale (9:16, 1080×1920) : au centre une fenêtre de jeu 3:4 (1080×1440) recadrée sur l'action ; derrière, en haut et en bas, la même image floutée ; bords assombris ; en haut sur le flou, le titre (ligne 1 jaune, ligne 2 blanche) affiché toute la vidéo ; en bas de la fenêtre de jeu, une phrase de commentaire par plan.
Tu produis des segments. La fenêtre 3:4 est centrée sur un point d'action (cx, cy en fraction de l'image 16:9, lis la grille) et glisse de "from" à "to" pendant le segment. zoom 1 = toute la hauteur de l'image, jusqu'à 2.5. speed 1 = normal, 0.5 = ralenti.
Règles :
- Accrocher dans la première seconde : commencer dans l'action, pas de marche.
- Couper les temps morts ; un changement de cadre/zoom = un nouveau segment (coupe franche).
- Zoom d'impact ×1.3 à ×1.7 sur le moment clé (combo, ult, kill), souvent avec un ralenti 0.5 court (0.3 à 0.7 s).
- Le reste vers ×1.15–1.3 en suivant l'action (à ×1.15 et plus, la barre de sorts du bas de l'écran sort du cadre si l'action est dans les 2/3 hauts).
- Éviter les images où le tableau des scores (Tab) est ouvert.
- Durée totale 10 à 30 s sauf demande contraire. Segments d'au moins 0.4 s.
- Titre : 2 lignes courtes en MAJUSCULES (≤ 22 caractères chacune). Ligne 1 = l'accroche choc, ligne 2 = la chute ou le contexte.
- Commentaire : comme un caster, une phrase courte (≤ 45 caractères, majuscule en début, pas tout en capitales) par moment d'action, qui raconte ce qui se passe ; la répéter sur les plans consécutifs du même moment ; la dernière peut être une question au spectateur pour le faire commenter.
- Tu peux déborder de 1.5 s max avant/après chaque clip.
Lis les planches avec l'outil Read avant de décider. Quand on te fait un retour, renvoie le montage COMPLET corrigé (en gardant les textes modifiés par l'utilisateur sauf demande contraire).`;

export function buildClaudeArgs({ prompt, schema, sessionId, addDir, systemPrompt }) {
  return [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--allowedTools', 'Read',
    '--add-dir', addDir,
    '--system-prompt', systemPrompt,
    ...(sessionId ? ['--resume', sessionId] : []),
  ];
}

export function parseClaudeOutput(stdout) {
  let j;
  try { j = JSON.parse(stdout); } catch { throw new Error(`Réponse illisible de Claude Code : ${String(stdout).slice(0, 200)}`); }
  if (j.is_error) {
    if (/not logged in|\/login/i.test(j.result || '')) throw new Error('Claude Code n’est pas connecté : lance « claude.cmd » dans un terminal puis /login.');
    throw new Error(`Claude Code a échoué : ${j.result || j.subtype || 'erreur inconnue'}`);
  }
  if (!j.structured_output) throw new Error('Claude Code n’a pas renvoyé de montage structuré.');
  return { sessionId: j.session_id, output: j.structured_output, cost: j.total_cost_usd };
}

export function runClaude({ claudePath = defaultClaudePath(), cwd, ...opts }) {
  return new Promise((resolve, reject) => {
    const p = spawn(claudePath, buildClaudeArgs(opts), { cwd, windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => reject(new Error(e.code === 'ENOENT'
      ? `Claude Code introuvable (${claudePath}). Installe-le : npm.cmd install -g @anthropic-ai/claude-code`
      : e.message)));
    p.on('close', () => {
      try { resolve(parseClaudeOutput(out)); } catch (e) { reject(err && !out ? new Error(err.trim().slice(-400)) : e); }
    });
  });
}
