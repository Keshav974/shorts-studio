const $ = (s) => document.querySelector(s);
const video = $('#video');
const FRAME = 1 / 60;

const state = {
  videos: [],
  current: null,          // { path, name }
  inPt: null, outPt: null,
  cropX: 0.5,
  segments: [],           // { path, name, start, end, cropX }
  editing: -1,            // index of segment being edited
  view: [0, 0],           // visible timeline window [start, end] in seconds
  previewEnd: null,
};

// ---------- helpers ----------
const fmt = (t) => {
  if (!isFinite(t)) return '—';
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const ss = s.toFixed(2).padStart(5, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dur = () => video.duration || 0;
const api = (url, body) => fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}).then(async (r) => {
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
    state.current = { path: v.path, name: v.name };
    state.inPt = state.outPt = null;
    video.src = `/video?path=${encodeURIComponent(v.path)}`;
    video.addEventListener('loadedmetadata', () => {
      state.view = [0, dur()];
      if (seekTo != null) video.currentTime = seekTo;
      layoutCrop(); render();
    }, { once: true });
    $('#empty').hidden = true;
    renderLibrary();
  } else if (seekTo != null) video.currentTime = seekTo;
  render();
}

// ---------- crop box ----------
function videoRect() {
  const W = video.clientWidth, H = video.clientHeight, vw = video.videoWidth, vh = video.videoHeight;
  if (!vw) return null;
  const s = Math.min(W / vw, H / vh);
  return { x: (W - vw * s) / 2, y: (H - vh * s) / 2, w: vw * s, h: vh * s };
}
function layoutCrop() {
  const r = videoRect(), box = $('#cropbox');
  if (!r) { box.style.display = 'none'; return; }
  const bw = r.h * 9 / 16;
  Object.assign(box.style, { display: 'block', top: `${r.y}px`, height: `${r.h}px`, width: `${bw}px`, left: `${r.x + (r.w - bw) * state.cropX}px` });
  $('#cropx').value = state.cropX;
}
function setCrop(x) { state.cropX = Math.min(1, Math.max(0, x)); layoutCrop(); }
$('#cropx').addEventListener('input', (e) => setCrop(Number(e.target.value)));
$('#cropbox').addEventListener('pointerdown', (e) => {
  const r = videoRect(); if (!r) return;
  const bw = r.h * 9 / 16, startX = e.clientX, start = state.cropX;
  const move = (ev) => setCrop(start + (ev.clientX - startX) / (r.w - bw));
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  e.preventDefault();
});
new ResizeObserver(layoutCrop).observe($('#stage'));

// ---------- timeline ----------
const tl = $('#timeline');
const tToX = (t) => ((t - state.view[0]) / (state.view[1] - state.view[0])) * 100;
const xToT = (clientX) => {
  const r = tl.getBoundingClientRect();
  return Math.min(dur(), Math.max(0, state.view[0] + ((clientX - r.left) / r.width) * (state.view[1] - state.view[0])));
};
function place(el, t) {
  const show = t != null && t >= state.view[0] && t <= state.view[1];
  el.style.display = show ? 'block' : 'none';
  if (show) el.style.left = `${tToX(t)}%`;
}
function renderTimeline() {
  if (!dur()) return;
  place($('#tl-head'), video.currentTime);
  place($('#tl-in'), state.inPt);
  place($('#tl-out'), state.outPt);
  const rg = $('#tl-range');
  if (state.inPt != null && state.outPt != null) {
    const a = Math.max(tToX(state.inPt), 0), b = Math.min(tToX(state.outPt), 100);
    Object.assign(rg.style, { display: b > a ? 'block' : 'none', left: `${a}%`, width: `${b - a}%` });
  } else rg.style.display = 'none';
  $('#tl-segs').innerHTML = state.segments.filter((s) => s.path === state.current?.path).map((s) => {
    const a = Math.max(tToX(s.start), 0), b = Math.min(tToX(s.end), 100);
    return b > a ? `<div style="left:${a}%;width:${b - a}%"></div>` : '';
  }).join('');
  $('#tl-start').textContent = fmt(state.view[0]);
  $('#tl-end').textContent = fmt(state.view[1]);
  const z = dur() / (state.view[1] - state.view[0]);
  $('#tl-zoom').textContent = z > 1.01 ? `zoom ×${z.toFixed(1)} (molette pour dézoomer)` : '';
}
// keep playhead visible when zoomed
function followHead() {
  const [a, b] = state.view, t = video.currentTime, w = b - a;
  if (t < a || t > b) { const s = Math.min(Math.max(0, t - w * 0.1), dur() - w); state.view = [s, s + w]; }
}
tl.addEventListener('pointerdown', (e) => {
  if (!dur()) return;
  video.currentTime = xToT(e.clientX);
  const move = (ev) => (video.currentTime = xToT(ev.clientX));
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
});
tl.addEventListener('pointermove', (e) => {
  if (!dur()) return;
  const h = $('#tl-hover'), r = tl.getBoundingClientRect();
  h.style.display = 'block'; h.style.left = `${e.clientX - r.left}px`; h.textContent = fmt(xToT(e.clientX));
});
tl.addEventListener('pointerleave', () => ($('#tl-hover').style.display = 'none'));
tl.addEventListener('wheel', (e) => {
  if (!dur()) return;
  e.preventDefault();
  const t = xToT(e.clientX), [a, b] = state.view;
  const w = Math.min(dur(), Math.max(4, (b - a) * (e.deltaY > 0 ? 1.4 : 1 / 1.4)));
  const f = (t - a) / (b - a);
  let s = Math.max(0, t - f * w);
  s = Math.min(s, dur() - w);
  state.view = [s, s + w];
  renderTimeline();
}, { passive: false });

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
  if (dur()) { followHead(); renderTimeline(); $('#time').textContent = `${fmt(video.currentTime)} / ${fmt(dur())}`; }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

function setIn() { if (!dur()) return; state.inPt = video.currentTime; if (state.outPt != null && state.outPt <= state.inPt) state.outPt = null; render(); }
function setOut() { if (!dur()) return; state.outPt = video.currentTime; if (state.inPt != null && state.inPt >= state.outPt) state.inPt = null; render(); }
function preview() {
  if (state.inPt == null || state.outPt == null) return;
  video.currentTime = state.inPt; state.previewEnd = state.outPt; video.play();
}
$('#set-in').addEventListener('click', setIn);
$('#set-out').addEventListener('click', setOut);
$('#preview').addEventListener('click', preview);

// ---------- segments ----------
function addOrUpdate() {
  if (!state.current || state.inPt == null || state.outPt == null) return;
  const seg = { path: state.current.path, name: state.current.name, start: state.inPt, end: state.outPt, cropX: state.cropX };
  if (state.editing >= 0) state.segments[state.editing] = seg; else state.segments.push(seg);
  state.editing = -1; state.inPt = state.outPt = null;
  render();
}
function cancelEdit() { state.editing = -1; state.inPt = state.outPt = null; render(); }
$('#add').addEventListener('click', addOrUpdate);
$('#cancel-edit').addEventListener('click', cancelEdit);
$('#segments').addEventListener('click', (e) => {
  const btn = e.target.closest('button'); if (!btn) return;
  const i = Number(btn.closest('li').dataset.i), segs = state.segments, s = segs[i];
  const act = btn.dataset.act;
  if (act === 'del') { segs.splice(i, 1); if (state.editing === i) cancelEdit(); }
  if (act === 'up' && i > 0) [segs[i - 1], segs[i]] = [segs[i], segs[i - 1]];
  if (act === 'down' && i < segs.length - 1) [segs[i + 1], segs[i]] = [segs[i], segs[i + 1]];
  if (act === 'edit' || act === 'play') {
    openVideo(state.videos.find((v) => v.path === s.path) || { path: s.path, name: s.name }, s.start);
    state.inPt = s.start; state.outPt = s.end; setCrop(s.cropX);
    if (act === 'edit') state.editing = i;
    if (act === 'play') { state.previewEnd = s.end; video.play(); }
  }
  render();
});
function renderSegments() {
  const segs = state.segments;
  $('#segments').innerHTML = segs.map((s, i) => `
    <li data-i="${i}" class="${state.editing === i ? 'editing' : ''}">
      <div class="mono">${fmt(s.start)} → ${fmt(s.end)} <b>(${(s.end - s.start).toFixed(1)} s)</b></div>
      <div class="seg-name">${esc(s.name)}</div>
      <div class="seg-actions">
        <button data-act="play" title="Revoir">▶</button>
        <button data-act="edit" title="Modifier">✎</button>
        <button data-act="up" title="Monter">↑</button>
        <button data-act="down" title="Descendre">↓</button>
        <button data-act="del" title="Supprimer">✕</button>
      </div>
    </li>`).join('') || '<p class="muted">Aucun extrait. Pose un début (I) et une fin (O), puis « Ajouter au Short ».</p>';
  const total = segs.reduce((t, s) => t + s.end - s.start, 0);
  const el = $('#total');
  el.className = 'mono ' + (total <= 60 ? 'ok' : total <= 180 ? 'warn' : 'bad');
  el.textContent = segs.length ? `Total : ${total.toFixed(1)} s ${total <= 60 ? '✓ idéal ≤ 60 s' : total <= 180 ? '⚠ > 60 s (OK jusqu’à 3 min)' : '✕ > 3 min : trop long pour Shorts/Reels'}` : '';
  $('#export').disabled = !segs.length;
}

function render() {
  const ready = state.inPt != null && state.outPt != null;
  $('#sel').textContent = state.inPt != null || state.outPt != null
    ? `${fmt(state.inPt)} → ${fmt(state.outPt)}${ready ? ` (${(state.outPt - state.inPt).toFixed(2)} s)` : ''}` : '—';
  $('#add').disabled = !ready;
  $('#preview').disabled = !ready;
  $('#add').textContent = state.editing >= 0 ? '✓ Mettre à jour l’extrait' : '+ Ajouter au Short';
  $('#cancel-edit').hidden = state.editing < 0;
  renderSegments();
  renderTimeline();
}

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input:not([type=range])') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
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
$('#export').addEventListener('click', async () => {
  const btn = $('#export'), box = $('#job');
  btn.disabled = true; box.hidden = false;
  $('#result').hidden = $('#reveal').hidden = true;
  $('#job-text').textContent = 'Export en cours…';
  $('#job-bar').style.width = '0';
  try {
    let job = await api('/api/export', { name: $('#name').value, segments: state.segments.map(({ path, start, end, cropX }) => ({ path, start, end, cropX })) });
    while (job.status === 'running') {
      await new Promise((r) => setTimeout(r, 500));
      job = await api(`/api/jobs/${job.id}`);
      $('#job-bar').style.width = `${Math.round(job.progress * 100)}%`;
      $('#job-text').textContent = `Export en cours… ${Math.round(job.progress * 100)} %`;
    }
    if (job.status === 'error') throw new Error(job.error);
    $('#job-text').textContent = `✓ Exporté (${job.encoder === 'h264_amf' ? 'GPU AMD' : 'CPU'}) : ${job.output}`;
    const res = $('#result');
    res.src = `/video?path=${encodeURIComponent(job.output)}&t=${Date.now()}`; res.hidden = false;
    $('#reveal').hidden = false;
    $('#reveal').onclick = () => api('/api/reveal', { path: job.output });
  } catch (err) {
    $('#job-text').textContent = `✕ Erreur : ${err.message}`;
  } finally {
    btn.disabled = !state.segments.length;
  }
});

loadLibrary();
render();
