// Montage tab: storyboard of the open VOD's clips, 9:16 phone preview with pan/zoom, Short export.
// Uses globals from app.js (state, video, fmt, esc, api, saveProject) and crop.js (cropRect, cropFromRect, clampZoom).
const pv = $('#pv');
const phone = $('#phone');
const m = { active: 0, mode: null, dragFrom: -1 };
window.currentTab = 'select';

// Montage source: the game open in ① Sélection, or an imported-clips Short project.
const P = { kind: 'game', short: null, shorts: [], saveTimer: null };
const clips = () => (P.kind === 'upload' ? P.short?.clips || [] : state.segments);
const aiData = () => (P.kind === 'upload' ? P.short?.ai : state.ai);
const setAiData = (a) => { if (P.kind === 'upload') P.short.ai = a; else state.ai = a; };
const hasSource = () => (P.kind === 'upload' ? !!P.short : !!state.current);
const clipPath = (c) => (P.kind === 'upload' ? c.path : state.current.path);
// Body identifying the project for the AI routes.
const target = () => (P.kind === 'upload'
  ? { shortId: P.short.id }
  : { vod: state.current.path, srcW: video.videoWidth, srcH: video.videoHeight, duration: video.duration });
function saveClips() {
  if (P.kind === 'game') return saveProject();
  clearTimeout(P.saveTimer); P.saveTimer = setTimeout(flushClips, 300);
}
function flushClips() {
  if (P.kind === 'game') return flushSave();
  clearTimeout(P.saveTimer);
  return api(`/api/shorts/${P.short.id}`, { clips: P.short.clips.map(({ id, included, crop }) => ({ id, included, crop })) }, 'PUT');
}
const activeClip = () => clips()[m.active];
const included = () => clips().filter((c) => c.included);
const srcSize = () => [pv.videoWidth, pv.videoHeight];

// ---------- tabs ----------
function showTab(name) {
  window.currentTab = name;
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $('#select').hidden = name !== 'select';
  $('#montage').hidden = name !== 'montage';
  $('#hint-select').hidden = name !== 'select';
  video.pause(); pv.pause(); $('#ai-video').pause(); m.mode = null;
  if (name === 'montage') { enterMontage(); loadShorts(); }
}
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function enterMontage() {
  const has = hasSource() && clips().length > 0;
  $('#m-empty').hidden = has;
  $('#m-empty').textContent = P.kind === 'upload' ? 'Importe des clips ci-contre pour commencer' : 'Ouvre une vidéo et ajoute des clips dans ① Sélection';
  $('#phone').hidden = $('.m-controls').hidden = $('.m-help').hidden = !has;
  $('#drop').hidden = P.kind !== 'upload';
  m.active = Math.min(m.active, Math.max(0, clips().length - 1));
  renderCards();
  renderProjects();
  renderMusic();
  if (has) selectClip(m.active);
}
window.onProjectLoaded = () => {
  if (P.kind !== 'game') return renderProjects();
  m.active = 0; ai.shown = null; ai.reset = false; renderAi();
  if (window.currentTab === 'montage') enterMontage();
};

// ---------- storyboard ----------
function renderCards() {
  $('#cards').innerHTML = clips().map((c, i) => `
    <li draggable="true" data-i="${i}" class="${i === m.active ? 'on' : ''} ${c.included ? '' : 'off'}">
      <img src="/api/thumb?path=${encodeURIComponent(clipPath(c))}&t=${((c.start + c.end) / 2).toFixed(1)}" alt="">
      <div class="c-info">
        <div class="mono c-title">${i + 1}. ${P.kind === 'upload' ? esc(c.name || 'clip') : `${fmt(c.start)} → ${fmt(c.end)}`}</div>
        <div class="muted">${Math.round(c.end - c.start)} s · zoom ×${c.crop.zoom.toFixed(1)}</div>
        <label><input type="checkbox" ${c.included ? 'checked' : ''}> dans le Short</label>
      </div>
      ${P.kind === 'upload' ? '<button class="c-del" data-act="del" title="Retirer ce clip du projet">✕</button>' : ''}
    </li>`).join('');
  const inc = included();
  const total = inc.reduce((t, c) => t + c.end - c.start, 0);
  $('#m-total').textContent = clips().length ? `${inc.length} clip${inc.length > 1 ? 's' : ''} dans le Short · ${Math.round(total)} s` : '';
  $('#m-export-btn').disabled = !inc.length;
  renderAi();
}
const cardIndex = (e) => Number(e.target.closest('li[data-i]')?.dataset.i ?? -1);
$('#cards').addEventListener('click', (e) => {
  const i = cardIndex(e); if (i < 0) return;
  if (e.target.matches('input[type=checkbox]')) {
    clips()[i].included = e.target.checked; saveClips(); renderCards(); return;
  }
  if (e.target.closest('[data-act=del]')) {
    clips().splice(i, 1); m.active = Math.min(m.active, Math.max(0, clips().length - 1));
    saveClips(); enterMontage(); return;
  }
  if (e.target.closest('label')) return;
  m.mode = null; pv.pause(); selectClip(i);
});
$('#cards').addEventListener('dragstart', (e) => { m.dragFrom = cardIndex(e); e.dataTransfer.effectAllowed = 'move'; });
$('#cards').addEventListener('dragover', (e) => {
  e.preventDefault();
  document.querySelectorAll('#cards li').forEach((li) => li.classList.toggle('over', li === e.target.closest('li')));
});
$('#cards').addEventListener('drop', (e) => {
  e.preventDefault();
  const to = cardIndex(e), from = m.dragFrom;
  if (from < 0 || to < 0 || from === to) return renderCards();
  const activeId = activeClip()?.id;
  const [moved] = clips().splice(from, 1);
  clips().splice(to, 0, moved);
  m.active = Math.max(0, clips().findIndex((c) => c.id === activeId));
  saveClips(); renderCards();
});
$('#cards').addEventListener('dragend', () => { m.dragFrom = -1; renderCards(); });

// ---------- preview ----------
// Imported clips live in different files: switch the preview's source when needed.
function ensureSrc(c) {
  const src = `/video?path=${encodeURIComponent(clipPath(c))}`;
  if (pv.dataset.src === src) return Promise.resolve();
  pv.dataset.src = src; pv.src = src;
  return new Promise((r) => pv.addEventListener('loadedmetadata', r, { once: true }));
}
async function selectClip(i) {
  m.active = i;
  const c = activeClip(); if (!c) return;
  renderCards();
  await ensureSrc(c);
  if (pv.currentTime < c.start || pv.currentTime > c.end) pv.currentTime = c.start;
  layoutPreview();
}
// Position the full-size video so the clip's crop rectangle exactly fills the phone.
function layoutPreview() {
  const c = activeClip(); const [W, H] = srcSize();
  if (!c || !W) return;
  const r = cropRect(W, H, c.crop), s = phone.clientHeight / r.h;
  Object.assign(pv.style, { width: `${W * s}px`, height: `${H * s}px`, left: `${-r.x * s}px`, top: `${-r.y * s}px` });
  $('#m-zoom').textContent = `zoom ×${c.crop.zoom.toFixed(2)}`;
}
new ResizeObserver(layoutPreview).observe(phone);

// Drag: the image follows the mouse, the crop moves the other way.
phone.addEventListener('pointerdown', (e) => {
  const c = activeClip(); const [W, H] = srcSize();
  if (!c || !W) return;
  const r0 = cropRect(W, H, c.crop), s = phone.clientHeight / r0.h, x0 = e.clientX, y0 = e.clientY;
  phone.classList.add('drag');
  const move = (ev) => {
    c.crop = cropFromRect(W, H, c.crop.zoom, r0.x - (ev.clientX - x0) / s, r0.y - (ev.clientY - y0) / s);
    layoutPreview();
  };
  const up = () => { phone.classList.remove('drag'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); saveClips(); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
});
// Ctrl+wheel: zoom around the cursor (the source pixel under it stays put).
phone.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  const c = activeClip(); const [W, H] = srcSize();
  if (!c || !W) return;
  const rect = phone.getBoundingClientRect(), px = e.clientX - rect.left, py = e.clientY - rect.top;
  const r = cropRect(W, H, c.crop), s = phone.clientHeight / r.h;
  const sx = r.x + px / s, sy = r.y + py / s;
  const zoom = clampZoom(c.crop.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  const r2 = cropRect(W, H, { x: 0, y: 0, zoom }), s2 = phone.clientHeight / r2.h;
  c.crop = cropFromRect(W, H, zoom, sx - px / s2, sy - py / s2);
  layoutPreview(); renderCards(); saveClips();
}, { passive: false });
$('#m-reset').addEventListener('click', () => {
  const c = activeClip(); if (!c) return;
  c.crop = { x: 0.5, y: 0.5, zoom: 1 }; layoutPreview(); renderCards(); saveClips();
});

// ---------- playback ----------
async function play(mode) {
  const list = mode === 'short' ? included() : [activeClip()];
  if (!list[0]) return;
  m.mode = mode;
  await selectClip(clips().indexOf(list[0]));
  pv.currentTime = list[0].start;
  pv.play();
}
$('#m-play-short').addEventListener('click', () => play('short'));
$('#m-play-clip').addEventListener('click', () => play('clip'));
// Jump to the next clip when the current one ends. Checked every frame for precision,
// and on timeupdate as a fallback (rAF is suspended when the window is in the background).
function checkClipEnd() {
  const c = activeClip();
  if (m.switching || !m.mode || !c || pv.paused || pv.currentTime < c.end) return;
  // Next included clip after the active one (the active one may have been unchecked meanwhile).
  const next = clips().slice(m.active + 1).find((x) => x.included);
  if (m.mode === 'short' && next) {
    m.switching = true; // the next clip may be another file: wait for it to load
    selectClip(clips().indexOf(next)).then(() => { pv.currentTime = next.start; pv.play(); m.switching = false; });
  } else { pv.pause(); m.mode = null; pv.currentTime = c.start; }
}
pv.addEventListener('timeupdate', checkClipEnd);
(function watch() { checkClipEnd(); requestAnimationFrame(watch); })();
document.addEventListener('keydown', (e) => {
  if (window.currentTab !== 'montage' || e.key !== ' ' || e.target.closest?.('input, textarea')) return;
  e.preventDefault();
  if (pv.paused) (m.mode ? pv.play() : play('short')); else pv.pause();
});

// ---------- export ----------
$('#m-export-btn').addEventListener('click', async () => {
  const btn = $('#m-export-btn');
  const [srcW, srcH] = srcSize();
  btn.disabled = true; $('#m-job').hidden = false;
  $('#m-result').hidden = $('#m-reveal').hidden = true;
  $('#m-job-bar').style.width = '0';
  $('#m-job-text').textContent = 'Export en cours…';
  try {
    let job = await api('/api/export-short', {
      name: $('#m-name').value, srcW, srcH,
      clips: included().map((c) => ({ path: clipPath(c), start: c.start, end: c.end, crop: c.crop, srcW: c.width, srcH: c.height })),
    });
    while (job.status === 'running') {
      await new Promise((r) => setTimeout(r, 500));
      job = await api(`/api/jobs/${job.id}`);
      $('#m-job-bar').style.width = `${Math.round(job.progress * 100)}%`;
      $('#m-job-text').textContent = `Export en cours… ${Math.round(job.progress * 100)} %`;
    }
    if (job.status === 'error') throw new Error(job.error);
    $('#m-job-text').textContent = `✓ Short exporté (${job.encoder === 'h264_amf' ? 'GPU AMD' : 'CPU'}) : ${job.output.split(/[\\/]/).pop()}`;
    const res = $('#m-result');
    res.src = `/video?path=${encodeURIComponent(job.output)}&t=${Date.now()}`; res.hidden = false;
    $('#m-reveal').hidden = false;
    $('#m-reveal').onclick = () => api('/api/reveal', { path: job.output });
  } catch (err) {
    $('#m-job-text').textContent = `✕ Erreur : ${err.message}`;
  } finally {
    btn.disabled = !included().length;
  }
});

// ---------- AI montage ----------
// The prompt box drives Claude Code: first message = brief, next ones = feedback on the last version.
const ai = { busy: false, reset: false, shown: null };
const versions = () => aiData()?.versions || [];
const STAGES = { analyse: 'Analyse des clips…', ia: 'L’IA monte ton Short (≈ 30 s à 1 min)…', rendu: 'Rendu de la vidéo…' };

function renderAi() {
  const vs = versions();
  const continuing = !ai.reset && !!aiData()?.sessionId && vs.length > 0;
  $('#ai-go').textContent = ai.busy ? 'En cours…' : continuing ? 'Envoyer le retour' : 'Générer le montage';
  $('#ai-go').disabled = ai.busy || !hasSource() || !included().length;
  $('#ai-reset').disabled = ai.busy || !vs.length;
  $('#ai-versions').innerHTML = vs.slice().reverse().map((v) => `
    <li data-id="${v.id}" class="${v.id === ai.shown ? 'on' : ''}">
      <b>v${v.n}</b> · ${new Date(v.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}${v.reset || v.kind === 'nouveau' ? ' · nouveau' : v.kind === 'texte' ? ' · textes' : ''}
      <div class="v-prompt">${esc(v.prompt ? `« ${v.prompt.slice(0, 90)} »` : '(sans consigne)')}</div>
    </li>`).join('');
  const v = vs.find((x) => x.id === ai.shown) || vs.at(-1);
  if (v && ai.shown !== v.id) showVersion(v);
  $('#ai-empty').hidden = !!v;
  if (!v) $('#ai-video').hidden = $('#ai-info').hidden = true;
}
// The selected version plays in the big phone of the center column.
function showVersion(v) {
  ai.shown = v.id;
  const vid = $('#ai-video');
  vid.src = `/video?path=${encodeURIComponent(v.video)}`; vid.hidden = false;
  $('#ai-hook').textContent = `v${v.n}`;
  $('#ai-summary').textContent = v.summary;
  $('#ai-info').hidden = false; $('#ai-empty').hidden = true;
  $('#ai-reveal').onclick = () => api('/api/reveal', { path: v.video });
  document.querySelectorAll('#ai-versions li').forEach((li) => li.classList.toggle('on', li.dataset.id === v.id));
  fillTexts(v);
  fillPost(v);
  setView('ai');
}

// ---------- editable texts of the shown version (re-render without the AI) ----------
const fmtS = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
function fillTexts(v) {
  const title = v.title || v.hook || []; // first versions stored a short-lived "hook"
  $('#t-line1').value = title[0] || '';
  $('#t-line2').value = title[1] || '';
  let t = 0;
  $('#t-caps').innerHTML = v.edl.map((s, i) => {
    const d = (s.end - s.start) / s.speed;
    const row = `<li class="${i > 0 && v.edl[i - 1].caption && v.edl[i - 1].caption === s.caption ? 'dup' : ''}">
      <span>Plan ${i + 1} · ${fmtS(t)}${s.speed < 1 ? ` · ralenti` : ''}</span>
      <input data-i="${i}" maxlength="60" value="${esc(s.caption || '')}"></li>`;
    t += d;
    return row;
  }).join('');
  $('#t-apply').disabled = true;
  $('#t-status').textContent = '';
}
$('#ai-info').addEventListener('input', (e) => { if (e.target.matches('input')) $('#t-apply').disabled = ai.busy; });
$('#t-apply').addEventListener('click', async () => {
  const v = versions().find((x) => x.id === ai.shown);
  if (!v || ai.busy) return;
  ai.busy = true; renderAi(); $('#t-apply').disabled = true;
  $('#t-status').textContent = 'Rendu avec tes textes…';
  try {
    let job = await api('/api/ai-montage/texts', {
      ...target(), versionId: v.id,
      title: [$('#t-line1').value, $('#t-line2').value],
      captions: [...document.querySelectorAll('#t-caps input')].map((inp) => inp.value),
    });
    while (job.status === 'running') {
      await new Promise((r) => setTimeout(r, 600));
      job = await api(`/api/jobs/${job.id}`);
      $('#t-status').textContent = `Rendu avec tes textes… ${Math.round(job.progress * 100)} %`;
    }
    if (job.status === 'error') throw new Error(job.error);
    setAiData({ ...aiData(), versions: [...versions(), job.version] });
    ai.shown = null;
    ai.busy = false; renderAi(); // shows the new version (refills the editor)
    $('#t-status').textContent = `✓ v${job.version.n} prête (sans appel à l'IA)`;
  } catch (err) {
    ai.busy = false; renderAi();
    $('#t-status').textContent = `✕ ${err.message}`;
    $('#t-apply').disabled = false;
  }
});

// ---------- center view: AI version / manual framing ----------
function setView(name) {
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  $('#view-ai').hidden = name !== 'ai';
  $('#view-manual').hidden = name !== 'manual';
  if (name === 'ai') { pv.pause(); m.mode = null; } else { $('#ai-video').pause(); layoutPreview(); }
}
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
$('#ai-versions').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  const v = li && versions().find((x) => x.id === li.dataset.id);
  if (v) showVersion(v);
});
$('#ai-reset').addEventListener('click', () => { ai.reset = true; renderAi(); $('#ai-prompt').focus(); });
$('#ai-prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); $('#ai-go').click(); } });

$('#ai-go').addEventListener('click', async () => {
  if (ai.busy || !hasSource()) return;
  ai.busy = true; renderAi();
  $('#ai-job').hidden = false; $('#ai-bar').style.width = '0';
  $('#ai-status').textContent = STAGES.analyse;
  try {
    await flushClips(); // the server reads the checked clips from the saved project
    let job = await api('/api/ai-montage', {
      ...target(), prompt: $('#ai-prompt').value, reset: ai.reset,
    });
    while (job.status === 'running') {
      await new Promise((r) => setTimeout(r, 700));
      job = await api(`/api/jobs/${job.id}`);
      $('#ai-status').textContent = job.stage === 'rendu' ? `${STAGES.rendu} ${Math.round(job.progress * 100)} %` : STAGES[job.stage];
      $('#ai-bar').style.width = job.stage === 'rendu' ? `${Math.round(job.progress * 100)}%` : job.stage === 'ia' ? '50%' : '10%';
    }
    if (job.status === 'error') throw new Error(job.error);
    setAiData({ ...aiData(), sessionId: 'active', versions: [...versions(), job.version] });
    ai.reset = false; ai.shown = null;
    $('#ai-prompt').value = '';
    $('#ai-status').textContent = `✓ v${job.version.n} prête`;
    $('#ai-bar').style.width = '100%';
  } catch (err) {
    $('#ai-status').textContent = `✕ ${err.message}`;
  } finally {
    ai.busy = false; renderAi();
  }
});
renderAi();

// Empties every caption field; the user then applies (re-render without the AI).
$('#t-clear').addEventListener('click', () => {
  document.querySelectorAll('#t-caps input').forEach((inp) => (inp.value = ''));
  $('#t-apply').disabled = ai.busy;
  $('#t-status').textContent = 'Commentaires vidés — clique « Appliquer les textes » pour refaire le rendu.';
});

// ---------- Short projects: the open game, or imported clips ----------
async function loadShorts() {
  try { P.shorts = await api('/api/shorts'); } catch { P.shorts = []; }
  renderProjects();
}
function renderProjects() {
  const game = state.current ? `🎮 Game : ${state.current.name}` : '🎮 Game (ouvre une vidéo dans ① Sélection)';
  $('#proj-select').innerHTML = `<option value="game">${esc(game)}</option>` +
    P.shorts.map((s) => `<option value="${s.id}">📁 ${esc(s.name)} (${s.id === P.short?.id ? P.short.clips.length : s.clipCount} clips)</option>`).join('');
  $('#proj-select').value = P.kind === 'upload' ? P.short.id : 'game';
}
async function openProject(value) {
  await flushClips();
  pv.pause(); m.mode = null; m.active = 0; ai.shown = null; ai.reset = false; pv.dataset.src = '';
  if (value === 'game') { P.kind = 'game'; P.short = null; }
  else { P.short = await api(`/api/shorts/${value}`); P.kind = 'upload'; }
  renderAi(); enterMontage();
}
$('#proj-select').addEventListener('change', (e) => openProject(e.target.value).catch((err) => alert(err.message)));
$('#proj-new').addEventListener('click', async () => {
  const name = prompt('Nom du nouveau Short (ex : Best-of semaine) :');
  if (!name?.trim()) return;
  const s = await api('/api/shorts', { name });
  await loadShorts();
  await openProject(s.id);
});

// Upload one file at a time (each becomes a clip of the open Short project).
async function uploadFiles(files) {
  const list = [...files];
  for (const [i, f] of list.entries()) {
    $('#upload-status').textContent = `Import ${i + 1}/${list.length} : ${f.name}…`;
    try {
      const r = await fetch(`/api/shorts/${P.short.id}/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.statusText);
      P.short.clips.push(j);
      enterMontage();
    } catch (err) {
      $('#upload-status').textContent = `✕ ${f.name} : ${err.message}`;
      return;
    }
  }
  $('#upload-status').textContent = `✓ ${list.length} clip${list.length > 1 ? 's' : ''} importé${list.length > 1 ? 's' : ''}`;
  loadShorts();
}
$('#file-in').addEventListener('change', (e) => { if (e.target.files.length) uploadFiles(e.target.files); e.target.value = ''; });
const drop = $('#drop');
drop.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files); });
loadShorts();

// ---------- music of the open project (mixed under the game sound at render time) ----------
const musicData = () => (P.kind === 'upload' ? P.short?.music : state.music) || null;
const setMusicData = (mu) => { if (P.kind === 'upload') P.short.music = mu; else state.music = mu; };
function renderMusic() {
  const mu = musicData();
  $('#music-in').disabled = !hasSource();
  $('#music-name').textContent = mu ? `🎵 ${mu.name}${mu.duration ? ` (${fmt(mu.duration)})` : ''}` : 'Aucune musique (le son du jeu seul)';
  $('#music-del').hidden = !mu;
  $('#music-settings').hidden = !mu;
  if (!mu) return;
  $('#music-vol').value = Math.round((mu.volume ?? 0.25) * 100);
  $('#music-vol-v').textContent = `${$('#music-vol').value} %`;
  $('#music-off').value = mu.offset || 0;
  const src = `/video?path=${encodeURIComponent(mu.path)}`;
  if ($('#music-preview').dataset.src !== src) { $('#music-preview').dataset.src = src; $('#music-preview').src = src; }
}
let musicTimer = null;
function saveMusic(now) {
  clearTimeout(musicTimer);
  const send = () => api('/api/montage-music', { ...target(), music: musicData() }, 'PUT')
    .then(() => ($('#music-status').textContent = musicData() ? 'Musique enregistrée : elle sera mixée dans les prochains rendus.' : 'Musique retirée.'))
    .catch((e) => ($('#music-status').textContent = `✕ ${e.message}`));
  if (now) return send();
  musicTimer = setTimeout(send, 400);
}
$('#music-in').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || !hasSource()) return;
  $('#music-status').textContent = `Import de ${f.name}…`;
  try {
    const r = await fetch(`/api/music/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.statusText);
    setMusicData({ ...j, volume: 0.25, offset: 0 });
    renderMusic(); await saveMusic(true);
  } catch (err) { $('#music-status').textContent = `✕ ${err.message}`; }
});
$('#music-del').addEventListener('click', () => { setMusicData(null); renderMusic(); saveMusic(true); });
$('#music-vol').addEventListener('input', (e) => {
  musicData().volume = Number(e.target.value) / 100; $('#music-vol-v').textContent = `${e.target.value} %`; saveMusic();
});
$('#music-off').addEventListener('change', (e) => {
  musicData().offset = Math.max(0, Number(e.target.value) || 0);
  $('#music-preview').currentTime = musicData().offset; saveMusic();
});
$('#music-preview').addEventListener('play', () => { const mu = musicData(); if (mu && $('#music-preview').currentTime < mu.offset) $('#music-preview').currentTime = mu.offset; });
// Re-render the shown version (same texts) so the new music is mixed in — no AI call.
$('#music-apply').addEventListener('click', async () => {
  if (!versions().length) { $('#music-status').textContent = 'Génère d’abord un montage IA : la musique sera mixée dedans.'; return; }
  if (ai.busy) return;
  await saveMusic(true);
  $('#t-apply').disabled = false;
  $('#t-apply').click();
});

// ---------- publishing (semi-automatic): AI-written texts, copy buttons, upload pages ----------
const UPLOAD_URLS = { youtube: 'https://www.youtube.com/upload', tiktok: 'https://www.tiktok.com/upload', instagram: 'https://www.instagram.com/' };
const shownVersion = () => versions().find((x) => x.id === ai.shown);
function fillPost(v) {
  $('#post-v').textContent = v ? `(v${v.n})` : '';
  const p = v?.post;
  $('#post-fields').hidden = !p;
  $('#post-gen').textContent = p ? '✨ Re-rédiger les textes' : '✨ Rédiger les textes de publication';
  $('#post-status').textContent = '';
  if (!p) return;
  $('#yt-title').value = p.youtube.title; $('#yt-desc').value = p.youtube.description;
  $('#tt-cap').value = p.tiktok.caption; $('#ig-cap').value = p.instagram.caption;
}
const readPost = () => ({
  youtube: { title: $('#yt-title').value, description: $('#yt-desc').value },
  tiktok: { caption: $('#tt-cap').value }, instagram: { caption: $('#ig-cap').value },
});
$('#post-gen').addEventListener('click', async () => {
  const v = shownVersion(); if (!v) return;
  $('#post-gen').disabled = true;
  $('#post-status').textContent = 'L’IA rédige les textes (≈ 10–20 s)…';
  try {
    v.post = await api('/api/post-texts', { ...target(), versionId: v.id });
    fillPost(v);
    $('#post-status').textContent = '✓ Textes prêts : relis, modifie si besoin, puis copie-colle.';
  } catch (err) { $('#post-status').textContent = `✕ ${err.message}`; }
  finally { $('#post-gen').disabled = false; }
});
// Hand edits are saved (debounced) on the version.
let postTimer = null;
$('#post-fields').addEventListener('input', () => {
  const v = shownVersion(); if (!v) return;
  v.post = readPost();
  clearTimeout(postTimer);
  postTimer = setTimeout(() => api('/api/post-texts', { ...target(), versionId: v.id, post: v.post }, 'PUT').catch(() => {}), 600);
});
$('#post-fields').addEventListener('click', async (e) => {
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    const field = $(`#${copy.dataset.copy}`);
    try { await navigator.clipboard.writeText(field.value); } catch {
      field.select(); // fallback when the async clipboard is refused
      if (!document.execCommand('copy')) { copy.textContent = 'Sélectionné : Ctrl+C'; return; }
    }
    copy.classList.add('ok'); copy.textContent = 'Copié ✓';
    setTimeout(() => { copy.classList.remove('ok'); copy.textContent = 'Copier'; }, 1500);
  }
  const open = e.target.closest('[data-open]');
  if (open) window.open(UPLOAD_URLS[open.dataset.open], '_blank', 'noopener');
});
$('#post-file').addEventListener('click', () => { const v = shownVersion(); if (v) api('/api/reveal', { path: v.video }); });
