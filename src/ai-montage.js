// AI montage: analyse clips (cached) → ask Claude Code for a montage → render → save a version.
// A version can also be re-rendered with texts edited by hand (no AI call).
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { analyzeClip } from './analysis.js';
import { runClaude, EDL_SCHEMA, SYSTEM_PROMPT } from './claude.js';
import { normalizeEdl, MARGIN, MAX_CAPTION } from './edl.js';
import { renderMontage, textFontSize, captionTimeline, wrapCaption } from './ffmpeg.js';

const CAPTION_LINE = 24; // characters per caption line at ~58 px
import { loadProject, updateProject, projectPath } from './projects.js';

// Outside the app folder on purpose: Claude Code would otherwise load the app's dev CLAUDE.md.
const ANALYSIS_ROOT = path.join(os.tmpdir(), 'shorts-studio', 'analysis');
const projectKey = (vod) => path.basename(projectPath('', vod), '.json');

const clipKey = (clips) => clips.map((c) => `${c.id}:${c.start}:${c.end}`).join('|');
const loudnessLine = (pts) => pts.filter((_, i) => i % 2 === 0).map((p) => `${p.t}:${Math.round(p.db)}`).join(' ');

export function buildFirstPrompt(brief, clips, analyses) {
  const lines = clips.map((c, i) => {
    const a = analyses[i];
    return `Clip ${i + 1} : durée ${a.duration.toFixed(1)} s ; planche : ${a.sheet} (${a.layout.frames} images, ${a.layout.cols} colonnes, de -${MARGIN} s à +${(a.duration + MARGIN).toFixed(1)} s) ; volume t:dB (toutes les 0,5 s) : ${loudnessLine(a.loudness)}`;
  });
  return `Brief : ${brief?.trim() || 'Fais le montage le plus accrocheur possible avec ces clips.'}\n\nClips (dans l'ordre du storyboard) :\n${lines.join('\n')}\n\nLis chaque planche, puis renvoie le montage.`;
}

// Tells the AI about texts the user changed by hand since its last answer.
export function editedTextsNote(version) {
  if (version?.kind !== 'texte') return '';
  const caps = version.edl.map((s, i) => `plan ${i + 1} : « ${s.caption || ''} »`).join(' ; ');
  return `\nL'utilisateur a modifié les textes à la main dans la dernière version : titre « ${version.title.join(' / ')} » ; commentaires ${caps}. Garde-les sauf demande contraire.`;
}

// Writes the text files, renders the video and appends the version to the project.
async function renderVersion({ projectsDir, exportDir, vod, title, segments, summary, prompt, kind, srcW, srcH, fontFile, onProgress, ai = {}, cost = null }) {
  const project = await loadProject(projectsDir, vod);
  const n = (project.ai?.versions?.at(-1)?.n || 0) + 1;
  const dir = path.join(exportDir, 'ai', projectKey(vod));
  await fs.mkdir(dir, { recursive: true });
  const write = async (name, text) => { await fs.writeFile(path.join(dir, name), text); return name; };
  const titleFiles = [];
  for (const [i, line] of title.entries()) titleFiles.push(await write(`v${n}-title${i + 1}.txt`, line));
  const captions = [];
  const captionLines = [];
  for (const [i, c] of captionTimeline(segments).entries()) {
    const lines = wrapCaption(c.text, CAPTION_LINE);
    captionLines.push(...lines);
    for (const [j, line] of lines.entries()) {
      captions.push({ file: await write(`v${n}-cap${i + 1}-${j + 1}.txt`, line), start: c.start, end: c.end, line: j, lines: lines.length });
    }
  }
  const video = path.join(dir, `v${n}.mp4`);
  const encoder = await renderMontage({
    cwd: dir, onProgress, segments, srcW, srcH, fontFile, output: video,
    titleFiles, titleFontSize: textFontSize(title, 72),
    captions, captionFontSize: textFontSize(captionLines, 58),
  });
  const version = {
    id: randomUUID(), n, at: new Date().toISOString(), kind, prompt: prompt || '',
    summary, title, edl: segments, video, encoder, cost,
  };
  await updateProject(projectsDir, vod, (p) => ({
    ...p, ai: { ...(p.ai || {}), ...ai, versions: [...(p.ai?.versions || []), version] },
  }));
  return version;
}

export async function runAiMontage({ projectsDir, exportDir, vod, prompt, reset, srcW, srcH, duration, claudePath, fontFile, onStage = () => {}, onProgress = () => {} }) {
  const project = await loadProject(projectsDir, vod);
  const clips = (project.clips || []).filter((c) => c.included).map((c) => ({ ...c, path: vod }));
  if (!clips.length) throw new Error('Aucun clip coché « dans le Short ».');
  const ai = project.ai || { versions: [] };
  const key = clipKey(clips);
  const sessionId = !reset && ai.sessionId && ai.clipKey === key ? ai.sessionId : null;

  onStage('analyse');
  const analysisDir = path.join(ANALYSIS_ROOT, projectKey(vod));
  const analyses = [];
  for (const c of clips) analyses.push(await analyzeClip({ vod, clip: c, dir: analysisDir, margin: MARGIN, fontFile }));

  onStage('ia');
  const text = sessionId
    ? `Retour de l'utilisateur : ${prompt?.trim() || 'Améliore le montage.'}${editedTextsNote(ai.versions.at(-1))}\nRenvoie le montage COMPLET corrigé.`
    : buildFirstPrompt(prompt, clips, analyses);
  const res = await runClaude({ claudePath, cwd: analysisDir, prompt: text, schema: EDL_SCHEMA, sessionId, addDir: analysisDir, systemPrompt: SYSTEM_PROMPT });

  onStage('rendu');
  const edl = normalizeEdl(res.output, clips, duration);
  return renderVersion({
    projectsDir, exportDir, vod, srcW, srcH, fontFile, onProgress,
    title: edl.title, segments: edl.segments, summary: edl.summary, prompt,
    kind: sessionId ? 'ia' : 'nouveau', cost: res.cost, ai: { sessionId: res.sessionId, clipKey: key },
  });
}

// Re-render an existing version with the title / captions edited in the app (no AI call).
export async function retextVersion({ projectsDir, exportDir, vod, versionId, title, captions, srcW, srcH, fontFile, onProgress = () => {} }) {
  const project = await loadProject(projectsDir, vod);
  const base = project.ai?.versions?.find((v) => v.id === versionId);
  if (!base) throw new Error('Version introuvable');
  const lines = (Array.isArray(title) ? title : []).map((l) => String(l).trim()).filter(Boolean).slice(0, 2);
  const segments = base.edl.map((s, i) => ({ ...s, caption: String(captions?.[i] ?? s.caption ?? '').trim().slice(0, MAX_CAPTION) }));
  return renderVersion({
    projectsDir, exportDir, vod, srcW, srcH, fontFile, onProgress,
    title: lines, segments, summary: `Textes modifiés à la main à partir de la v${base.n}.`,
    prompt: '(textes modifiés à la main)', kind: 'texte',
  });
}
