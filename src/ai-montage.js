// One AI montage generation: analyse clips (cached) → ask Claude Code for a montage → render → save a version.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { analyzeClip } from './analysis.js';
import { runClaude, EDL_SCHEMA, SYSTEM_PROMPT } from './claude.js';
import { normalizeEdl, MARGIN } from './edl.js';
import { renderMontage, hookFontSize } from './ffmpeg.js';
import { loadProject, updateProject, projectPath } from './projects.js';

// Outside the app folder on purpose: Claude Code would otherwise load the app's dev CLAUDE.md.
const ANALYSIS_ROOT = path.join(os.tmpdir(), 'shorts-studio', 'analysis');

const clipKey = (clips) => clips.map((c) => `${c.id}:${c.start}:${c.end}`).join('|');
const loudnessLine = (pts) => pts.filter((_, i) => i % 2 === 0).map((p) => `${p.t}:${Math.round(p.db)}`).join(' ');

export function buildFirstPrompt(brief, clips, analyses) {
  const lines = clips.map((c, i) => {
    const a = analyses[i];
    return `Clip ${i + 1} : durée ${a.duration.toFixed(1)} s ; planche : ${a.sheet} (${a.layout.frames} images, ${a.layout.cols} colonnes, de -${MARGIN} s à +${(a.duration + MARGIN).toFixed(1)} s) ; volume t:dB (toutes les 0,5 s) : ${loudnessLine(a.loudness)}`;
  });
  return `Brief : ${brief?.trim() || 'Fais le montage le plus accrocheur possible avec ces clips.'}\n\nClips (dans l'ordre du storyboard) :\n${lines.join('\n')}\n\nLis chaque planche, puis renvoie le montage.`;
}

export async function runAiMontage({ projectsDir, exportDir, vod, prompt, reset, srcW, srcH, duration, claudePath, fontFile, onStage = () => {}, onProgress = () => {} }) {
  const project = await loadProject(projectsDir, vod);
  const clips = (project.clips || []).filter((c) => c.included).map((c) => ({ ...c, path: vod }));
  if (!clips.length) throw new Error('Aucun clip coché « dans le Short ».');
  const ai = project.ai || { versions: [] };
  const key = clipKey(clips);
  const sessionId = !reset && ai.sessionId && ai.clipKey === key ? ai.sessionId : null;

  onStage('analyse');
  const analysisDir = path.join(ANALYSIS_ROOT, path.basename(projectPath('', vod), '.json'));
  const analyses = [];
  for (const c of clips) analyses.push(await analyzeClip({ vod, clip: c, dir: analysisDir, margin: MARGIN, fontFile }));

  onStage('ia');
  const text = sessionId
    ? `Retour de l'utilisateur : ${prompt?.trim() || 'Améliore le montage.'}\nRenvoie le montage COMPLET corrigé.`
    : buildFirstPrompt(prompt, clips, analyses);
  const res = await runClaude({ claudePath, cwd: analysisDir, prompt: text, schema: EDL_SCHEMA, sessionId, addDir: analysisDir, systemPrompt: SYSTEM_PROMPT });

  onStage('rendu');
  const edl = normalizeEdl(res.output, clips, duration);
  const n = (ai.versions.at(-1)?.n || 0) + 1;
  const dir = path.join(exportDir, 'ai', path.basename(projectPath('', vod), '.json'));
  await fs.mkdir(dir, { recursive: true });
  const hookFiles = [];
  for (const [i, line] of edl.hook.lines.entries()) {
    const f = `v${n}-hook${i + 1}.txt`;
    await fs.writeFile(path.join(dir, f), line);
    hookFiles.push(f);
  }
  const video = path.join(dir, `v${n}.mp4`);
  const encoder = await renderMontage({
    cwd: dir, onProgress, segments: edl.segments, srcW, srcH, hookFiles,
    hookDuration: edl.hook.duration, hookFontSize: hookFontSize(edl.hook.lines), fontFile, output: video,
  });

  const version = {
    id: randomUUID(), n, at: new Date().toISOString(), prompt: prompt || '', reset: !sessionId,
    summary: edl.summary, hook: edl.hook.lines, edl: edl.segments, video, encoder, cost: res.cost,
  };
  await updateProject(projectsDir, vod, (p) => ({
    ...p,
    ai: { sessionId: res.sessionId, clipKey: key, versions: [...(p.ai?.versions || []), version] },
  }));
  return version;
}
