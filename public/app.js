const $ = (s) => document.querySelector(s);
const video = $('#video');
const FRAME = 1 / 60;

const state = {
  videos: [],
  current: null,          // { path, name }
  inPt: null, outPt: null,
  segments: [],           // clips of the open VOD: { id, path, name, start, end, included, crop: { x, y, zoom } }
  editingId: null,        // id of the clip being edited (an index would break on reorder/delete)
  detailSpan: 120,        // seconds shown by the detail timeline
  previewEnd: null,
};

// ---------- helpers ----------
const fmt = (t) => {
  if (!isFinite(t)) return '—';
  t = Math.floor(t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), ss = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dur = () => video.duration || 0;
const api = (url, body, method = 'POST') => fetch(url, body ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}).then(async (r) => {
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
});

// ---------- library ----------
async function loadLibrary() {
  const { videos, videoDirs } = await api('/api/videos');
  state.videos = videos;
  $('#dirs').textContent = `Dossiers : ${videoDirs.join(' ; ')} (modifiable dans config.json)`;
  renderLibrary();
}
function renderLibrary() {
  const q = $('#search').value.toLowerCase();
  const list = state.videos.filter((v) => (v.name + v.folder).toLowerCase().includes(q));
  $('#videos').innerHTML = list.length ? list.map((v) => `
    <li data-path="${esc(v.path)}" class="${state.current?.path === v.path ? 'on' : ''}">
      <div class="n">${esc(v.name)}</div>
      <div class="m">${esc(v.folder)} · ${new Date(v.mtime).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · ${(v.size / 1e9).toFixed(2)} Go</div>
    </li>`).join('') : '<li class="muted">Aucune vidéo trouvée.</li>';
}
$('#videos').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-path]');
  if (li) openVideo(state.videos.find((v) => v.path === li.dataset.path));
});
$('#search').addEventListener('input', renderLibrary);
$('#refresh').addEventListener('click', loadLibrary);

function openVideo(v, seekTo) {
  if (!v) return;
  if (state.current?.path !== v.path) {
    flushSave();
    state.current = { path: v.path, name: v.name };
    state.inPt = state.outPt = null;
    state.segments = []; state.editingId = null;
    loadProjectFor(v);
    video.src = `/video?path=${encodeURIComponent(v.path)}`;
    video.addEventListener('loadedmetadata', () => {
      if (state.inPt == null) moveWindow(seekTo ?? 0);
      else if (seekTo != null) video.currentTime = seekTo;
      render();
    }, { once: true });
    $('#empty').hidden = true;
    renderLibrary();
  } else if (seekTo != null) video.currentTime = seekTo;
  render();
}

// ---------- timelines ----------
// Two views of the same selection: overview (whole video) and detail (a lens around the window).
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function drag(onMove, onUp) {
  const up = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', up); onUp?.(); };
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', up);
}
// Selection window: keeps its length, starts at `start`, video jumps to its start.
function moveWindow(start) {
  const len = state.inPt != null && state.outPt != null ? state.outPt - state.inPt : Math.min(DEFAULT_LEN, dur());
  state.inPt = clamp(start, 0, dur() - len);
  state.outPt = state.inPt + len;
  video.currentTime = state.inPt;
  render();
}
function detailView() {
  if (state.inPt == null) return [0, dur()];
  const span = Math.min(dur(), Math.max(state.detailSpan, (state.outPt - state.inPt) * 1.5));
  const s = clamp((state.inPt + state.outPt) / 2 - span / 2, 0, dur() - span);
  return [s, s + span];
}

// Detail: plain click scrubs the video, Ctrl+drag moves the window, edges are draggable.
// Overview: the window is too thin to grab, so any click/drag centres it on the cursor; Shift+click scrubs.
function makeTimeline(el, viewFn, { overview = false } = {}) {
  el.innerHTML = '<div class="tl-segs"></div><div class="tl-lens"></div><div class="tl-range"><span class="tl-dur"></span></div><div class="tl-mark tl-in"></div><div class="tl-mark tl-out"></div><div class="tl-head"></div><div class="tl-hover"></div>';
  const q = (c) => el.querySelector(c);
  const T = { frozen: null };
  // The view is frozen while dragging so the lens doesn't move under the cursor.
  T.view = () => T.frozen || viewFn();
  const tToX = (t) => { const [a, b] = T.view(); return ((t - a) / (b - a)) * 100; };
  const xToT = (cx) => { const r = el.getBoundingClientRect(), [a, b] = T.view(); return clamp(a + ((cx - r.left) / r.width) * (b - a), 0, dur()); };
  const freeze = () => (T.frozen = T.view());
  const unfreeze = () => { T.frozen = null; render(); };

  // Moving the window: grabbing inside it slides it, clicking elsewhere puts its start there.
  el.addEventListener('pointerdown', (e) => {
    if (!dur()) return;
    const t0 = xToT(e.clientX);
    if (overview ? e.shiftKey : !e.ctrlKey) { video.currentTime = t0; return drag((ev) => (video.currentTime = xToT(ev.clientX))); }
    if (!overview) video.pause(); // overview keeps playing so you can scan the game
    state.previewEnd = null;
    const len = state.outPt - state.inPt;
    const offset = overview ? len / 2 : t0 >= state.inPt && t0 <= state.outPt ? t0 - state.inPt : 0;
    freeze();
    moveWindow(t0 - offset);
    drag((ev) => moveWindow(xToT(ev.clientX) - offset), unfreeze);
  });
  // Drag in/out handles; the video follows the handle so you see the exact frame.
  if (!overview) for (const [cls, key] of [['.tl-in', 'inPt'], ['.tl-out', 'outPt']]) {
    const h = q(cls);
    h.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      video.pause(); state.previewEnd = null;
      h.classList.add('drag'); freeze();
      video.currentTime = state[key]; // a plain click on an edge jumps there too
      drag((ev) => {
        let t = xToT(ev.clientX);
        if (key === 'inPt') t = Math.min(t, state.outPt - MIN_LEN);
        else t = Math.max(t, state.inPt + MIN_LEN);
        state[key] = t; video.currentTime = t; render();
      }, () => { h.classList.remove('drag'); unfreeze(); });
    });
  }
  el.addEventListener('pointermove', (e) => {
    if (!dur()) return;
    const h = q('.tl-hover'), r = el.getBoundingClientRect();
    h.style.display = 'block'; h.style.left = `${e.clientX - r.left}px`; h.textContent = fmt(xToT(e.clientX));
  });
  el.addEventListener('pointerleave', () => (q('.tl-hover').style.display = 'none'));

  const place = (node, t) => {
    const [a, b] = T.view(), show = t != null && t >= a && t <= b;
    node.style.display = show ? 'block' : 'none';
    if (show) node.style.left = `${tToX(t)}%`;
  };
  const span = (node, s, e) => {
    const a = Math.max(tToX(s), 0), b = Math.min(tToX(e), 100);
    Object.assign(node.style, { display: b > a ? 'block' : 'none', left: `${a}%`, width: `${Math.max(b - a, 0)}%` });
  };
  T.render = (lens) => {
    place(q('.tl-head'), video.currentTime);
    if (!overview) { place(q('.tl-in'), state.inPt); place(q('.tl-out'), state.outPt); }
    if (state.inPt != null) span(q('.tl-range'), state.inPt, state.outPt); else q('.tl-range').style.display = 'none';
    if (state.inPt != null) q('.tl-dur').textContent = `${Math.round(state.outPt - state.inPt)} s`;
    if (lens) span(q('.tl-lens'), ...lens); else q('.tl-lens').style.display = 'none';
    q('.tl-segs').innerHTML = state.segments.filter((s) => s.path === state.current?.path).map((s) => {
      const a = Math.max(tToX(s.start), 0), b = Math.min(tToX(s.end), 100);
      return b > a ? `<div style="left:${a}%;width:${b - a}%"></div>` : '';
    }).join('');
  };
  return T;
}

const MIN_LEN = 0.1;
const overview = makeTimeline($('#tl-overview'), () => [0, dur()], { overview: true });
const detail = makeTimeline($('#tl-detail'), detailView);
// Show a grab cursor on the window only while Ctrl is held.
for (const ev of ['keydown', 'keyup']) window.addEventListener(ev, (e) => $('#tl-detail').classList.toggle('ctrl', e.ctrlKey));
$('#tl-detail').addEventListener('wheel', (e) => {
  if (!dur()) return;
  e.preventDefault();
  state.detailSpan = clamp(state.detailSpan * (e.deltaY > 0 ? 1.4 : 1 / 1.4), 20, 900);
  renderTimeline();
}, { passive: false });

function renderTimeline() {
  if (!dur()) return;
  const dv = detail.view();
  overview.render(dv);
  detail.render();
  $('#ov-start').textContent = fmt(0);
  $('#ov-end').textContent = fmt(dur());
  $('#dt-start').textContent = fmt(dv[0]);
  $('#dt-end').textContent = fmt(dv[1]);
  $('#dt-span').textContent = `loupe ${fmt(dv[1] - dv[0])}`;
}
// Ctrl+arrows / [ ] slide the window by 1 s (Shift: 5 s).
const nudgeWindow = (d) => { if (dur() && state.inPt != null) { video.pause(); state.previewEnd = null; moveWindow(state.inPt + d); } };

// ---------- transport ----------
const seek = (d) => { video.currentTime = Math.min(dur(), Math.max(0, video.currentTime + d)); };
const togglePlay = () => { if (!dur()) return; state.previewEnd = null; video.paused ? video.play() : video.pause(); };
$('#play').addEventListener('click', togglePlay);
video.addEventListener('play', () => ($('#play').textContent = '❚❚'));
video.addEventListener('pause', () => ($('#play').textContent = '▶'));
video.addEventListener('timeupdate', () => {
  if (state.previewEnd != null && video.currentTime >= state.previewEnd) { video.pause(); state.previewEnd = null; }
});
function tick() {
  if (dur()) { renderTimeline(); $('#time').textContent = `${fmt(video.currentTime)} / ${fmt(dur())}`; }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// One key press creates a full default-length selection; then drag the handles.
const DEFAULT_LEN = 15;
function setIn() {
  if (!dur()) return;
  state.inPt = video.currentTime;
  if (state.outPt == null || state.outPt <= state.inPt) state.outPt = Math.min(dur(), state.inPt + DEFAULT_LEN);
  render();
}
function setOut() {
  if (!dur()) return;
  state.outPt = video.currentTime;
  if (state.inPt == null || state.inPt >= state.outPt) state.inPt = Math.max(0, state.outPt - DEFAULT_LEN);
  render();
}
function preview() {
  if (state.inPt == null || state.outPt == null) return;
  video.currentTime = state.inPt; state.previewEnd = state.outPt; video.play();
}
$('#set-in').addEventListener('click', setIn);
$('#set-out').addEventListener('click', setOut);
document.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => seek(Number(b.dataset.jump))));
$('#preview').addEventListener('click', preview);

// ---------- project persistence (one project per VOD) ----------
const DEFAULT_CROP = { x: 0.5, y: 0.5, zoom: 1 };
// Nothing is saved (and no clip can be added) until the project is loaded:
// saving an empty or partial list would overwrite the clips already on disk.
async function loadProjectFor(v) {
  state.projectLoaded = false; state.projectError = null;
  try {
    const { clips, ai, music } = await api(`/api/project?vod=${encodeURIComponent(v.path)}`);
    if (state.current?.path !== v.path) return; // another VOD was opened meanwhile
    state.segments = clips.map((c) => ({ ...c, path: v.path, name: v.name }));
    state.ai = ai || { versions: [] };
    state.music = music || null;
    state.projectLoaded = true;
    window.onProjectLoaded?.();
  } catch (e) {
    if (state.current?.path === v.path) state.projectError = e.message;
  }
  render();
}
let saveTimer = null, pendingSave = null;
function saveProject() {
  if (!state.current || !state.projectLoaded) return;
  pendingSave = {
    vod: state.current.path,
    clips: state.segments.map(({ id, start, end, included, crop }) => ({ id, start, end, included, crop })),
  };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 300);
}
// Sends the pending save now (VOD switch, tab close). keepalive lets it survive page unload.
function flushSave() {
  clearTimeout(saveTimer);
  if (!pendingSave) return;
  const body = JSON.stringify(pendingSave);
  pendingSave = null;
  return fetch('/api/project', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
    .catch((e) => console.error('save failed', e));
}
window.addEventListener('pagehide', flushSave);

// ---------- segments ----------
function addOrUpdate() {
  if (!state.current || !state.projectLoaded || state.inPt == null || state.outPt == null) return;
  const prev = state.segments.find((s) => s.id === state.editingId) ?? null;
  const seg = {
    id: prev?.id ?? crypto.randomUUID(), path: state.current.path, name: state.current.name,
    start: state.inPt, end: state.outPt, included: prev?.included ?? true, crop: prev?.crop ?? { ...DEFAULT_CROP },
  };
  if (prev) state.segments[state.segments.indexOf(prev)] = seg; else state.segments.push(seg);
  state.editingId = null;
  saveProject();
  render();
}
function cancelEdit() { state.editingId = null; render(); }
$('#add').addEventListener('click', addOrUpdate);
$('#cancel-edit').addEventListener('click', cancelEdit);
$('#segments').addEventListener('click', (e) => {
  const btn = e.target.closest('button'); if (!btn) return;
  const i = Number(btn.closest('li').dataset.i), segs = state.segments, s = segs[i];
  const act = btn.dataset.act;
  if (act === 'del') { if (state.editingId === s.id) cancelEdit(); segs.splice(i, 1); saveProject(); }
  if (act === 'edit' || act === 'play') {
    openVideo(state.videos.find((v) => v.path === s.path) || { path: s.path, name: s.name }, s.start);
    state.inPt = s.start; state.outPt = s.end;
    if (act === 'edit') state.editingId = s.id;
    if (act === 'play') { state.previewEnd = s.end; video.play(); }
  }
  render();
});
function renderSegments() {
  const segs = state.segments;
  $('#segments').innerHTML = segs.map((s, i) => `
    <li data-i="${i}" class="${state.editingId === s.id ? 'editing' : ''}">
      <div class="mono">${fmt(s.start)} → ${fmt(s.end)} <b>(${Math.round(s.end - s.start)} s)</b></div>
      <div class="seg-name">${esc(s.name)}</div>
      <div class="seg-actions">
        <button data-act="play" title="Revoir">▶</button>
        <button data-act="edit" title="Modifier">✎</button>
        <button data-act="del" title="Supprimer">✕</button>
      </div>
    </li>`).join('') || '<p class="muted">Aucun clip. Place la fenêtre sur un moment, puis « Ajouter la sélection » (Entrée).</p>';
  const total = segs.reduce((t, s) => t + s.end - s.start, 0);
  const el = $('#total');
  el.textContent = state.projectError
    ? `✕ Projet illisible (${state.projectError}) : rien ne sera enregistré pour cette vidéo.`
    : segs.length ? `${segs.length} clip${segs.length > 1 ? 's' : ''} · ${Math.round(total)} s au total` : '';
  $('#export').disabled = !segs.length;
}

function render() {
  const ready = state.inPt != null && state.outPt != null;
  $('#sel').textContent = state.inPt != null || state.outPt != null
    ? `${fmt(state.inPt)} → ${fmt(state.outPt)}${ready ? ` (${Math.round(state.outPt - state.inPt)} s)` : ''}` : '—';
  $('#add').disabled = !ready;
  $('#preview').disabled = !ready;
  $('#add').textContent = state.editingId ? '✓ Mettre à jour le clip' : '+ Ajouter la sélection';
  $('#cancel-edit').hidden = !state.editingId;
  renderSegments();
  renderTimeline();
}

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  if (window.currentTab === 'montage') return; // montage.js handles its own keys
  if (e.target.closest?.('input:not([type=range])')) return;
  const k = e.key.toLowerCase();
  const step = e.shiftKey ? 5 : 1;
  // AltGr = Ctrl+Alt on Windows, so '[' / ']' typed on AZERTY still arrive here.
  if (k === '[' || k === '{') { e.preventDefault(); return nudgeWindow(-step); }
  if (k === ']' || k === '}') { e.preventDefault(); return nudgeWindow(step); }
  if (e.ctrlKey && (k === 'arrowleft' || k === 'arrowright')) { e.preventDefault(); return nudgeWindow(k === 'arrowleft' ? -step : step); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const map = {
    ' ': togglePlay,
    arrowleft: () => seek(e.shiftKey ? -5 : -1), arrowright: () => seek(e.shiftKey ? 5 : 1),
    j: () => seek(-10), l: () => seek(10),
    ',': () => { video.pause(); seek(-FRAME); }, '.': () => { video.pause(); seek(FRAME); },
    i: setIn, o: setOut, p: preview, enter: addOrUpdate, escape: cancelEdit,
  };
  if (map[k]) { e.preventDefault(); map[k](); }
});

// ---------- export ----------
// Each selected clip becomes its own 16:9 MP4 (montage/9:16 comes later).
$('#export').addEventListener('click', async () => {
  const btn = $('#export');
  btn.disabled = true; $('#job').hidden = false; $('#reveal').hidden = true;
  $('#job-files').innerHTML = '';
  $('#job-bar').style.width = '0';
  $('#job-text').textContent = 'Export en cours…';
  try {
    let job = await api('/api/export', { name: $('#name').value, segments: state.segments.map(({ path, start, end }) => ({ path, start, end })) });
    while (job.status === 'running') {
      await new Promise((r) => setTimeout(r, 500));
      job = await api(`/api/jobs/${job.id}`);
      $('#job-bar').style.width = `${Math.round(job.progress * 100)}%`;
      $('#job-text').textContent = `Export en cours… ${Math.round(job.progress * 100)} %`;
    }
    if (job.status === 'error') throw new Error(job.error);
    $('#job-text').textContent = `✓ ${job.outputs.length} clip(s) exporté(s) (${job.encoder === 'h264_amf' ? 'GPU AMD' : 'CPU'})`;
    $('#job-files').innerHTML = job.outputs.map((o) => `<li>${esc(o.split(/[\\/]/).pop())}</li>`).join('');
    $('#reveal').hidden = false;
    $('#reveal').onclick = () => api('/api/reveal', { path: job.outputs[0] });
  } catch (err) {
    $('#job-text').textContent = `✕ Erreur : ${err.message}`;
  } finally {
    btn.disabled = !state.segments.length;
  }
});

loadLibrary();
render();
