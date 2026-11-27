// Montage tab: storyboard of the open VOD's clips, 9:16 phone preview with pan/zoom, Short export.
// Uses globals from app.js (state, video, fmt, esc, api, saveProject) and crop.js (cropRect, cropFromRect, clampZoom).
const pv = $('#pv');
const phone = $('#phone');
const m = { active: 0, mode: null, dragFrom: -1 };
window.currentTab = 'select';

const clips = () => state.segments;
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
  if (name === 'montage') enterMontage();
}
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

function enterMontage() {
  const has = !!state.current && clips().length > 0;
  $('#m-empty').hidden = has;
  $('#phone').hidden = $('.m-controls').hidden = $('.m-help').hidden = !has;
  m.active = Math.min(m.active, Math.max(0, clips().length - 1));
  renderCards();
  if (!has) return;
  const src = `/video?path=${encodeURIComponent(state.current.path)}`;
  if (pv.dataset.src !== src) {
    pv.dataset.src = src; pv.src = src;
    pv.addEventListener('loadedmetadata', () => selectClip(m.active), { once: true });
  } else selectClip(m.active);
}
window.onProjectLoaded = () => { m.active = 0; ai.shown = null; ai.reset = false; renderAi(); if (window.currentTab === 'montage') enterMontage(); };

// ---------- storyboard ----------
function renderCards() {
  $('#cards').innerHTML = clips().map((c, i) => `
    <li draggable="true" data-i="${i}" class="${i === m.active ? 'on' : ''} ${c.included ? '' : 'off'}">
      <img src="/api/thumb?path=${encodeURIComponent(c.path)}&t=${((c.start + c.end) / 2).toFixed(1)}" alt="">
      <div class="c-info">
        <div class="mono">${i + 1}. ${fmt(c.start)} → ${fmt(c.end)}</div>
        <div class="muted">${Math.round(c.end - c.start)} s · zoom ×${c.crop.zoom.toFixed(1)}</div>
        <label><input type="checkbox" ${c.included ? 'checked' : ''}> dans le Short</label>
      </div>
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
    clips()[i].included = e.target.checked; saveProject(); renderCards(); return;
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
  saveProject(); renderCards();
});
$('#cards').addEventListener('dragend', () => { m.dragFrom = -1; renderCards(); });

// ---------- preview ----------
function selectClip(i) {
  m.active = i;
  const c = activeClip(); if (!c) return;
  if (pv.currentTime < c.start || pv.currentTime > c.end) pv.currentTime = c.start;
  layoutPreview(); renderCards();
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
  const up = () => { phone.classList.remove('drag'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); saveProject(); };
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
  layoutPreview(); renderCards(); saveProject();
}, { passive: false });
$('#m-reset').addEventListener('click', () => {
  const c = activeClip(); if (!c) return;
  c.crop = { x: 0.5, y: 0.5, zoom: 1 }; layoutPreview(); renderCards(); saveProject();
});

// ---------- playback ----------
function play(mode) {
  const list = mode === 'short' ? included() : [activeClip()];
  if (!list[0]) return;
  m.mode = mode;
  selectClip(clips().indexOf(list[0]));
  pv.currentTime = list[0].start;
  pv.play();
}
$('#m-play-short').addEventListener('click', () => play('short'));
$('#m-play-clip').addEventListener('click', () => play('clip'));
// Jump to the next clip when the current one ends. Checked every frame for precision,
// and on timeupdate as a fallback (rAF is suspended when the window is in the background).
function checkClipEnd() {
  const c = activeClip();
  if (!m.mode || !c || pv.paused || pv.currentTime < c.end) return;
  // Next included clip after the active one (the active one may have been unchecked meanwhile).
  const next = clips().slice(m.active + 1).find((x) => x.included);
  if (m.mode === 'short' && next) { selectClip(clips().indexOf(next)); pv.currentTime = next.start; }
  else { pv.pause(); m.mode = null; pv.currentTime = c.start; }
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
      clips: included().map(({ path, start, end, crop }) => ({ path, start, end, crop })),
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
const versions = () => state.ai?.versions || [];
const STAGES = { analyse: 'Analyse des clips…', ia: 'L’IA monte ton Short (≈ 30 s à 1 min)…', rendu: 'Rendu de la vidéo…' };

function renderAi() {
  const vs = versions();
  const continuing = !ai.reset && !!state.ai?.sessionId && vs.length > 0;
  $('#ai-go').textContent = ai.busy ? 'En cours…' : continuing ? 'Envoyer le retour' : 'Générer le montage';
  $('#ai-go').disabled = ai.busy || !state.current || !included().length;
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
      vod: state.current.path, versionId: v.id, srcW: video.videoWidth, srcH: video.videoHeight,
      title: [$('#t-line1').value, $('#t-line2').value],
      captions: [...document.querySelectorAll('#t-caps input')].map((inp) => inp.value),
    });
    while (job.status === 'running') {
      await new Promise((r) => setTimeout(r, 600));
      job = await api(`/api/jobs/${job.id}`);
      $('#t-status').textContent = `Rendu avec tes textes… ${Math.round(job.progress * 100)} %`;
    }
    if (job.status === 'error') throw new Error(job.error);
    state.ai = { ...state.ai, versions: [...versions(), job.version] };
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
  if (ai.busy || !state.current) return;
  ai.busy = true; renderAi();
  $('#ai-job').hidden = false; $('#ai-bar').style.width = '0';
  $('#ai-status').textContent = STAGES.analyse;
  try {
    await flushSave(); // the server reads the checked clips from the saved project
    let job = await api('/api/ai-montage', {
      vod: state.current.path, prompt: $('#ai-prompt').value, reset: ai.reset,
      srcW: video.videoWidth, srcH: video.videoHeight, duration: video.duration,
    });
    while (job.status === 'running') {
      await new Promise((r) => setTimeout(r, 700));
      job = await api(`/api/jobs/${job.id}`);
      $('#ai-status').textContent = job.stage === 'rendu' ? `${STAGES.rendu} ${Math.round(job.progress * 100)} %` : STAGES[job.stage];
      $('#ai-bar').style.width = job.stage === 'rendu' ? `${Math.round(job.progress * 100)}%` : job.stage === 'ia' ? '50%' : '10%';
    }
    if (job.status === 'error') throw new Error(job.error);
    state.ai = { ...state.ai, sessionId: 'active', versions: [...versions(), job.version] };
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
