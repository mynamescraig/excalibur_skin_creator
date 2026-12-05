// Background music: an optional, toggleable playlist (config.json "music": "tracks", and/or
// "numbered": {url with {n}, count, title} for files named 01, 02... hosted elsewhere). Off until the player turns it on; browsers won't play sound
// before a tap anyway. The choice is remembered, and a remembered "on" resumes on the
// first tap of the next visit. Each track's credit is shown while it plays.
// The listening position is remembered too, so the next visit carries on where the
// last one left off instead of starting a long mix from the beginning.

const PREF_KEY = "excalibur-skin-creator:music";
const POS_KEY = "excalibur-skin-creator:music-position";

export function initMusic(cfg, { versioned = (p) => p } = {}) {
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
  const toggle = document.getElementById("btn-music");
  const credit = document.getElementById("music-credit");
  if (!tracks.length || !toggle || !credit) return;   // nothing to play: keep the button hidden

  const volume = Math.min(1, Math.max(0, cfg.volume ?? 0.35));
  let audio = null, index = 0, on = false, fadeTimer = null;
  let wanted = false;
  try { wanted = localStorage.getItem(PREF_KEY) === "on"; } catch { /* storage blocked */ }

  const remember = (v) => { try { localStorage.setItem(PREF_KEY, v ? "on" : "off"); } catch { /* fine */ } };

  // Where we are: { file, time }. Saved every few seconds while playing and when the
  // page is hidden or closed.
  let lastSaved = 0;
  function savePosition(force = false) {
    if (!audio || !tracks[index]) return;
    const now = Date.now();
    if (!force && now - lastSaved < 5000) return;
    lastSaved = now;
    try { localStorage.setItem(POS_KEY, JSON.stringify({ file: tracks[index].file, time: Math.floor(audio.currentTime) })); } catch { /* fine */ }
  }
  function savedPosition() {
    try {
      const p = JSON.parse(localStorage.getItem(POS_KEY) || "null");
      const i = p ? tracks.findIndex((t) => t.file === p.file) : -1;
      return i >= 0 ? { index: i, time: Math.max(0, Number(p.time) || 0) } : null;
    } catch { return null; }
  }

  function showCredit(t) {
    credit.replaceChildren();
    const by = t.artist ? ` by ${t.artist}` : "";
    const label = `${t.title || "Untitled"}${by}`;
    credit.append("♪ ");
    if (t.link) {
      const a = document.createElement("a");
      a.href = t.link; a.target = "_blank"; a.rel = "noopener"; a.textContent = label;
      credit.append(a);
    } else credit.append(label);
    if (t.license) credit.append(` · ${t.license}`);
    credit.hidden = false;
  }

  function fadeTo(target, ms, then) {
    clearInterval(fadeTimer);
    const start = audio.volume, steps = Math.max(1, Math.round(ms / 50));
    let i = 0;
    fadeTimer = setInterval(() => {
      i++;
      audio.volume = Math.min(1, Math.max(0, start + (target - start) * (i / steps)));
      if (i >= steps) { clearInterval(fadeTimer); then?.(); }
    }, 50);
  }

  const remote = (f) => /^https?:/.test(f);
  function load(i) {
    index = (i + tracks.length) % tracks.length;
    const f = tracks[index].file;
    audio.src = remote(f) ? f : versioned(f);
    showCredit(tracks[index]);
  }

  // A track that won't load (not uploaded yet, offline, a format the browser can't play) is
  // skipped; if none in a row will, the music turns itself off and says so.
  let failures = 0;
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
    load(index + 1);
    if (on) audio.play().catch(() => {});
  }

  function ensureAudio() {
    if (audio) return;
    audio = new Audio();
    audio.preload = "metadata";          // long mixes stream as they play, not all at once
    audio.loop = tracks.length === 1;
    audio.addEventListener("ended", () => { load(index + 1); savePosition(true); if (on) audio.play().catch(() => {}); });
    audio.addEventListener("timeupdate", () => savePosition());
    audio.addEventListener("error", () => { if (on) failed(); });
    // fade in whenever a track actually starts (after a skipped one too)
    audio.addEventListener("playing", () => { failures = 0; if (on && audio.volume < volume) fadeTo(volume, 1200); });
    audio.addEventListener("pause", () => savePosition(true));
    const saved = savedPosition();
    if (saved) {
      load(saved.index);
      // Jump back to where they were, unless that was the very end (then start over).
      audio.addEventListener("loadedmetadata", () => {
        if (saved.time > 0 && saved.time < audio.duration - 5) audio.currentTime = saved.time;
      }, { once: true });
    } else load(Math.floor(Math.random() * tracks.length));
  }

  function render() {
    toggle.textContent = on ? "♪ Music: on" : "♪ Music: off";
    toggle.setAttribute("aria-pressed", String(on));
    credit.hidden = !on;
  }

  async function start() {
    ensureAudio();
    on = true; render();
    audio.volume = 0;
    failures = 0;
    // a track that can't load fires the audio element's "error" event, which moves on
    try { await audio.play(); }
    catch (err) { if (err?.name === "NotAllowedError") { on = false; render(); } }   // browser wants a tap first
  }
  function stop() {
    on = false; render();
    if (audio) fadeTo(0, 400, () => audio.pause());
  }

  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    if (on) { stop(); remember(false); } else { start(); remember(true); }
  });

  // Remembered "on": start with the first tap anywhere (browsers need one).
  if (wanted) {
    const kick = (e) => {
      if (e.target === toggle) return;            // the toggle handles itself
      window.removeEventListener("pointerdown", kick, true);
      if (!on) start();
    };
    window.addEventListener("pointerdown", kick, true);
  }

  // Quiet while the tab is in the background; pick up again on return.
  document.addEventListener("visibilitychange", () => {
    if (!audio || !on) return;
    if (document.hidden) { savePosition(true); audio.pause(); } else audio.play().catch(() => {});
  });
  window.addEventListener("pagehide", () => { if (audio && on) savePosition(true); });

  render();
}
