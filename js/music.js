// Background music: a playlist (config.json "music": "tracks", and/or "numbered": {url with
// {n}, count, title} for files named 01, 02... hosted elsewhere), with a Music panel in the
// settings menu: play/pause, previous/next, volume, and loop this track.
//
// On by default: browsers won't play sound before the visitor taps or clicks something, so it
// starts with the first tap anywhere. Pausing it is remembered, and so are the volume, the
// loop setting and where in which track they were, so the next visit carries on from there.
// A track that won't load (not uploaded yet, offline, a format the browser can't play) is
// skipped; if none will, the music stops and says so.

const PREF_KEY = "excalibur-skin-creator:music";            // "on" / "off"
const POS_KEY = "excalibur-skin-creator:music-position";    // { file, time }
const SET_KEY = "excalibur-skin-creator:music-settings";    // { volume, loop }

const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

export function initMusic(cfg, { versioned = (p) => p, mapUrl = (u) => u } = {}) {
  const tracks = (cfg?.tracks || []).filter((t) => t && t.file);
  const num = cfg?.numbered;
  if (num?.url && num.count > 0) {
    const width = Math.max(2, String(num.count).length);
    for (let i = 1; i <= num.count; i++) {
      const n = String(i).padStart(width, "0");
      tracks.push({ file: num.url.replaceAll("{n}", n), title: (num.title || "Track {n}").replaceAll("{n}", n),
        artist: num.artist, link: num.link, license: num.license });
    }
  }
  const $ = (id) => document.getElementById(id);
  const btn = $("btn-music"), panel = $("music-panel"), credit = $("music-credit");
  const playBtn = $("music-play"), prevBtn = $("music-prev"), nextBtn = $("music-next");
  const volSlider = $("music-volume"), loopBox = $("music-loop"), nowOut = $("music-now");
  if (!tracks.length || !btn || !credit) return;   // nothing to play: keep the button hidden

  // the old "on"/"off" was stored as a bare string
  let pref = null;
  try { pref = localStorage.getItem(PREF_KEY); } catch { /* fine */ }
  const settings = load(SET_KEY, {});
  let volume = Math.min(1, Math.max(0, settings.volume ?? cfg.volume ?? 0.35));
  let loopOne = !!settings.loop;
  const wanted = pref !== "off" && pref !== '"off"';   // on unless they paused it
  let audio = null, index = 0, on = false, fadeTimer = null, failures = 0;

  const remember = (v) => { try { localStorage.setItem(PREF_KEY, v ? "on" : "off"); } catch { /* fine */ } };
  const saveSettings = () => save(SET_KEY, { volume, loop: loopOne });

  let lastSaved = 0;
  function savePosition(force = false) {
    if (!audio || !tracks[index]) return;
    const now = Date.now();
    if (!force && now - lastSaved < 5000) return;
    lastSaved = now;
    save(POS_KEY, { file: tracks[index].file, time: Math.floor(audio.currentTime) });
  }
  function savedPosition() {
    const p = load(POS_KEY, null);
    const i = p ? tracks.findIndex((t) => t.file === p.file) : -1;
    return i >= 0 ? { index: i, time: Math.max(0, Number(p.time) || 0) } : null;
  }

  const label = (t) => `${t.title || "Untitled"}${t.artist ? ` by ${t.artist}` : ""}`;
  function showCredit(t) {
    credit.replaceChildren("♪ ");
    if (t.link) {
      const a = document.createElement("a");
      a.href = t.link; a.target = "_blank"; a.rel = "noopener"; a.textContent = label(t);
      credit.append(a);
    } else credit.append(label(t));
    if (t.license) credit.append(` · ${t.license}`);
  }

  function fadeTo(target, ms, then) {
    clearInterval(fadeTimer);
    const start = audio.volume, steps = Math.max(1, Math.round(ms / 50));
    let i = 0;
    fadeTimer = setInterval(() => {
      i++;
      audio.volume = Math.min(1, Math.max(0, start + (target - start) * (i / steps)));
      if (i >= steps) { clearInterval(fadeTimer); fadeTimer = null; then?.(); }
    }, 50);
  }

  const remote = (f) => /^https?:/.test(f);
  function loadTrack(i) {
    index = (i + tracks.length) % tracks.length;
    const f = tracks[index].file;
    audio.src = remote(f) ? mapUrl(f) : versioned(f);   // inside Discord: through its proxy
    audio.loop = loopOne || tracks.length === 1;
    showCredit(tracks[index]);
    render();
  }

  function unavailable() {
    on = false; render();
    credit.replaceChildren("♪ Music isn't available right now");
    credit.hidden = false;
    clearTimeout(unavailable.t);
    unavailable.t = setTimeout(() => { if (!on) credit.hidden = true; }, 5000);
  }
  function failed() {
    console.warn("Music track can't play, trying the next", tracks[index]?.file);
    if (++failures >= tracks.length) { failures = 0; unavailable(); return; }
    loadTrack(index + 1);
    if (on) audio.play().catch(() => {});
  }

  function ensureAudio() {
    if (audio) return;
    audio = new Audio();
    audio.preload = "metadata";          // long tracks stream as they play
    audio.volume = 0;
    audio.addEventListener("ended", () => { loadTrack(index + 1); savePosition(true); if (on) audio.play().catch(() => {}); });
    audio.addEventListener("timeupdate", () => savePosition());
    audio.addEventListener("pause", () => savePosition(true));
    audio.addEventListener("error", () => { if (on) failed(); });
    // fade in whenever a track actually starts (after a skipped one too)
    audio.addEventListener("playing", () => { failures = 0; if (on && !fadeTimer && audio.volume < volume) fadeTo(volume, 1200); });
    const saved = savedPosition();
    if (saved) {
      loadTrack(saved.index);
      audio.addEventListener("loadedmetadata", () => {
        if (saved.time > 0 && saved.time < audio.duration - 5) audio.currentTime = saved.time;
      }, { once: true });
    } else loadTrack(Math.floor(Math.random() * tracks.length));
  }

  function render() {
    playBtn && (playBtn.innerHTML = on ? "&#10074;&#10074;" : "&#9654;");
    playBtn?.setAttribute("aria-label", on ? "Pause" : "Play");
    if (nowOut) nowOut.textContent = audio ? label(tracks[index]) : "—";
    credit.hidden = !on;
  }

  async function start() {
    ensureAudio();
    on = true; failures = 0; render();
    try { await audio.play(); }
    catch (err) { if (err?.name === "NotAllowedError") { on = false; render(); } }   // needs a tap first
  }
  function stop() {
    on = false; render();
    if (audio) fadeTo(0, 400, () => audio.pause());
  }
  function skip(step) {
    ensureAudio();
    failures = 0;
    loadTrack(index + step);
    savePosition(true);
    if (on) { audio.volume = 0; clearInterval(fadeTimer); fadeTimer = null; audio.play().catch(() => {}); }
  }

  btn.hidden = false;
  // the Music button opens the panel (like Environment)
  const open = (show) => {
    if (!panel) return;
    panel.hidden = !show;
    btn.setAttribute("aria-expanded", String(show));
    if (show) render();
  };
  btn.addEventListener("click", (e) => { e.stopPropagation(); open(panel ? panel.hidden : false); });
  document.addEventListener("click", (e) => { if (panel && !panel.hidden && !panel.contains(e.target) && e.target !== btn) open(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && panel && !panel.hidden) { open(false); btn.focus(); } });

  playBtn?.addEventListener("click", () => { if (on) { stop(); remember(false); } else { start(); remember(true); } });
  prevBtn?.addEventListener("click", () => {
    // like most players: back to the start of this track, unless it's only just begun
    if (audio && audio.currentTime > 3) { audio.currentTime = 0; return; }
    skip(-1);
  });
  nextBtn?.addEventListener("click", () => skip(1));
  if (volSlider) {
    volSlider.value = Math.round(volume * 100);
    volSlider.addEventListener("input", () => {
      volume = Number(volSlider.value) / 100;
      saveSettings();
      if (audio && on) { clearInterval(fadeTimer); fadeTimer = null; audio.volume = volume; }
    });
  }
  if (loopBox) {
    loopBox.checked = loopOne;
    loopBox.addEventListener("change", () => {
      loopOne = loopBox.checked; saveSettings();
      if (audio) audio.loop = loopOne || tracks.length === 1;
    });
  }

  // On by default (unless paused last time): starts with the first tap anywhere, since
  // browsers need one before they'll play sound.
  if (wanted) {
    const kick = (e) => {
      if (playBtn && playBtn.contains(e.target)) return;   // the play button handles itself
      window.removeEventListener("pointerdown", kick, true);
      window.removeEventListener("keydown", kick, true);
      if (!on) start();
    };
    window.addEventListener("pointerdown", kick, true);
    window.addEventListener("keydown", kick, true);
  }

  // Quiet while the tab is in the background; pick up again on return.
  document.addEventListener("visibilitychange", () => {
    if (!audio || !on) return;
    if (document.hidden) { savePosition(true); audio.pause(); } else audio.play().catch(() => {});
  });
  window.addEventListener("pagehide", () => { if (audio && on) savePosition(true); });

  render();
}
