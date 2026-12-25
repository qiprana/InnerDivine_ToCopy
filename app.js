/* ==========================================================================
   Inner Divine v3 — Unified Multi-Page & Standalone Runtime
   --------------------------------------------------------------------------
   - Fixed Classic Plum & Ivory theme (authentic original InnerDivine look)
   - Subtle floating luminous particles over calm static serif statements
   - Fixed Tanburi background ambience + lazy-loaded Core voice clips
   - Hard browser-close Web Audio teardown (pagehide/beforeunload/unload/
     freeze/visibilitychange)
   ========================================================================== */

(function () {
  'use strict';

  const DATA_EL = document.getElementById('inner-divine-data');
  if (!DATA_EL) return;
  const DATA = JSON.parse(DATA_EL.textContent);
  const PAGE = document.body.dataset.page || 'practice';
  const HAS_PLAYER = PAGE === 'practice' || PAGE === 'standalone';
  if (!HAS_PLAYER) return;

  const STORE_KEY = 'innerdivine.v3.settings';
  const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const PB = DATA.playback || {
    silence: 4, repetitions: 7, firstGap: 1.0, multiplier: 1.4,
    longestGap: 30, volume: 7, topGain: 0.35, ambienceChange: 2.0,
    volumeChange: 0.4, ambienceAlone: 1.5
  };
  const PARTICLES_CFG = DATA.particles || { idlePace: 0.55, playingPace: 0.85, count: 58 };

  const CORE_PLAYABLE = DATA.affirmations.core.filter(a => a.kind === 'affirmation');
  const CUSTOM_PLAYABLE = DATA.affirmations.custom.filter(a => a.kind === 'affirmation');
  const SELF_PLAYABLE = (DATA.affirmations.self || []).filter(a => a.kind === 'affirmation');
  const PERSONALIZED_PLAYABLE = (DATA.affirmations.personalized || []).filter(a => a.kind === 'affirmation');
  const SANKALPA = DATA.sankalpa || [];
  const TANBURI = (DATA.ambiences && DATA.ambiences[0]) || null;

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function clampStep(val, min, max, step) {
    const n = Number(val);
    if (!Number.isFinite(n)) return min;
    const c = Math.max(min, Math.min(max, n));
    return Math.round(c / step) * step;
  }

  /* ------------------------------------------------------------------------
     1. Playback Settings Persistence (Theme & Tanburi Ambience are Fixed)
     ------------------------------------------------------------------------ */
  const settings = {
    collection: 'core',
    mode: 'loopAll',
    coreIdx: 0,
    customIdx: 0,
    selfIdx: 0,
    personalizedIdx: 0,
    silence: PB.silence,
    repetitions: PB.repetitions,
    firstGap: PB.firstGap,
    multiplier: PB.multiplier,
    volume: PB.volume,
    mutedFrom: PB.volume
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s.collection === 'core' || s.collection === 'custom' || s.collection === 'self' || s.collection === 'personalized') settings.collection = s.collection;
      if (s.mode === 'loopAll' || s.mode === 'repeatOne') settings.mode = s.mode;
      if (CORE_PLAYABLE.length && Number.isInteger(s.coreIdx) && s.coreIdx >= 0 && s.coreIdx < CORE_PLAYABLE.length) settings.coreIdx = s.coreIdx;
      if (CUSTOM_PLAYABLE.length && Number.isInteger(s.customIdx) && s.customIdx >= 0 && s.customIdx < CUSTOM_PLAYABLE.length) settings.customIdx = s.customIdx;
      if (SELF_PLAYABLE.length && Number.isInteger(s.selfIdx) && s.selfIdx >= 0 && s.selfIdx < SELF_PLAYABLE.length) settings.selfIdx = s.selfIdx;
      if (PERSONALIZED_PLAYABLE.length && Number.isInteger(s.personalizedIdx) && s.personalizedIdx >= 0 && s.personalizedIdx < PERSONALIZED_PLAYABLE.length) settings.personalizedIdx = s.personalizedIdx;
      if (s.silence != null) settings.silence = clampStep(s.silence, 1, 60, 1);
      if (s.repetitions != null) settings.repetitions = Math.round(clampStep(s.repetitions, 1, 21, 1));
      if (s.firstGap != null) settings.firstGap = Number(clampStep(s.firstGap, 0.5, 20, 0.5).toFixed(1));
      if (s.multiplier != null) settings.multiplier = Number(clampStep(s.multiplier, 1.0, 2.0, 0.1).toFixed(1));
      if (s.volume != null) settings.volume = Math.round(clampStep(s.volume, 0, 10, 1));
      if (s.mutedFrom != null) {
        const mf = Math.round(clampStep(s.mutedFrom, 0, 10, 1));
        settings.mutedFrom = mf > 0 ? mf : PB.volume;
      }
    } catch (_) {}
  }

  function saveSettings() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(settings)); } catch (_) {}
  }

  /* ------------------------------------------------------------------------
     2. Web Audio Engine (Core Voice + Fixed Tanburi Loop + Hard Teardown)
     ------------------------------------------------------------------------ */
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.begun = false;
      this.epoch = 0;
      this.voiceBuffers = new Map();
      this.ambienceBuffers = new Map();
      this.voiceSource = null;
      this.voiceGain = null;
      this.ambienceNode = null;
      this.ambienceGain = null;
      this.fadingNodes = new Set();
    }

    open() {
      if (!this.ctx || this.ctx.state === 'closed') {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.begun = true;
    }

    suspend() {
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    _killPair(src, gain) {
      if (gain && this.ctx) {
        try {
          gain.gain.cancelScheduledValues(this.ctx.currentTime);
          gain.gain.setValueAtTime(0, this.ctx.currentTime);
          gain.disconnect();
        } catch (_) {}
      }
      if (src) {
        try { src.stop(0); } catch (_) {}
        try { src.disconnect(); } catch (_) {}
      }
    }

    teardown() {
      this.epoch += 1;
      for (const item of this.fadingNodes) {
        clearTimeout(item.timer);
        this._killPair(item.src, item.gain);
      }
      this.fadingNodes.clear();
      this._killPair(this.voiceSource, this.voiceGain);
      this._killPair(this.ambienceNode, this.ambienceGain);
      this.voiceSource = this.voiceGain = this.ambienceNode = this.ambienceGain = null;

      if (this.ctx && this.ctx.state !== 'closed') {
        const ctxToClose = this.ctx;
        this.ctx = null;
        try { ctxToClose.close().catch(() => {}); } catch (_) {}
      } else {
        this.ctx = null;
      }
      this.voiceBuffers.clear();
      this.ambienceBuffers.clear();
      this.begun = false;
    }

    gainFor(vol) {
      const v = Math.max(0, Math.min(10, vol));
      return PB.topGain * Math.pow(v / 10, 2);
    }

    async fetchDecode(url, cache) {
      if (!this.ctx || this.ctx.state === 'closed') return null;
      if (cache.has(url)) return cache.get(url);
      try {
        let ab;
        const embedded = document.querySelector(`script[data-asset="${url}"]`);
        if (embedded) {
          const bin = atob(embedded.textContent.trim());
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          ab = bytes.buffer;
        } else {
          const res = await fetch(url);
          if (!res.ok) return null;
          ab = await res.arrayBuffer();
        }
        const buf = await this.ctx.decodeAudioData(ab);
        cache.set(url, buf);
        return buf;
      } catch (_) {
        return null;
      }
    }

    async ensureTanburi(vol) {
      if (!TANBURI || !this.ctx || this.ctx.state === 'closed') return;
      if (this.ambienceNode) {
        this.setVolume(vol);
        return;
      }
      const myEpoch = this.epoch;
      const buf = await this.fetchDecode(TANBURI.audioPath, this.ambienceBuffers);
      if (!buf || !this.ctx || this.ctx.state === 'closed' || myEpoch !== this.epoch || document.hidden) return;

      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const ls = TANBURI.loopPad / 2;
      src.loopStart = ls;
      src.loopEnd = Math.min(buf.duration, ls + TANBURI.loopPeriod);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(this.gainFor(vol), t + 0.6);

      src.connect(g);
      g.connect(this.ctx.destination);
      src.start(t, ls);

      this.ambienceNode = src;
      this.ambienceGain = g;
    }

    setVolume(vol) {
      if (!this.ctx || this.ctx.state === 'closed' || !this.ambienceGain) return;
      const t = this.ctx.currentTime;
      this.ambienceGain.gain.cancelScheduledValues(t);
      this.ambienceGain.gain.setValueAtTime(this.ambienceGain.gain.value, t);
      this.ambienceGain.gain.linearRampToValueAtTime(this.gainFor(vol), t + PB.volumeChange);
    }

    stopVoice() {
      if (this.voiceSource && this.voiceGain && this.ctx && this.ctx.state !== 'closed') {
        const t = this.ctx.currentTime;
        const os = this.voiceSource, og = this.voiceGain;
        og.gain.cancelScheduledValues(t);
        og.gain.setValueAtTime(og.gain.value, t);
        og.gain.linearRampToValueAtTime(0, t + 0.35);
        const entry = { src: os, gain: og, timer: null };
        entry.timer = setTimeout(() => {
          this.fadingNodes.delete(entry);
          this._killPair(os, og);
        }, 450);
        this.fadingNodes.add(entry);
      }
      this.voiceSource = this.voiceGain = null;
    }

    stopAmbience(fadeSec = 0.4) {
      if (this.ambienceNode && this.ambienceGain && this.ctx && this.ctx.state !== 'closed') {
        const t = this.ctx.currentTime;
        const os = this.ambienceNode, og = this.ambienceGain;
        og.gain.cancelScheduledValues(t);
        og.gain.setValueAtTime(og.gain.value, t);
        og.gain.linearRampToValueAtTime(0, t + fadeSec);
        const entry = { src: os, gain: og, timer: null };
        entry.timer = setTimeout(() => {
          this.fadingNodes.delete(entry);
          this._killPair(os, og);
        }, Math.round((fadeSec + 0.08) * 1000));
        this.fadingNodes.add(entry);
      } else if (this.ambienceNode || this.ambienceGain) {
        this._killPair(this.ambienceNode, this.ambienceGain);
      }
      this.ambienceNode = this.ambienceGain = null;
    }

    stopAll() {
      this.epoch += 1;
      this.stopVoice();
      this.stopAmbience(0.4);
    }

    isAmbienceActive() {
      return Boolean(this.ambienceNode);
    }

    async playVoice(url) {
      this.stopVoice();
      if (!url || !this.ctx || this.ctx.state === 'closed') return;
      const myEpoch = this.epoch;
      const buf = await this.fetchDecode(url, this.voiceBuffers);
      if (!buf || !this.ctx || this.ctx.state === 'closed' || myEpoch !== this.epoch || document.hidden) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(1, this.ctx.currentTime);
      src.connect(g);
      g.connect(this.ctx.destination);
      src.start(this.ctx.currentTime + 0.04);
      this.voiceSource = src;
      this.voiceGain = g;
    }
  }

  /* ------------------------------------------------------------------------
     3. Subtle Floating Luminous Particles Canvas Engine (Classic Plum & Gold)
     ------------------------------------------------------------------------ */
  const canvas = document.getElementById('particlesCanvas');
  const ctx = canvas.getContext('2d');

  // Deterministic seeded distribution so first paint is balanced and serene
  function makeMotes(count) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const s1 = Math.sin(i * 12.9898 + 1.23) * 43758.5453;
      const s2 = Math.sin(i * 78.233 + 4.56) * 24634.6345;
      const s3 = Math.sin(i * 39.425 + 7.89) * 19384.2134;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const r3 = s3 - Math.floor(s3);
      out.push({
        x: r1,
        y: r2,
        r: 1.8 + r3 * 4.4,
        speedY: 0.0048 + r3 * 0.0085,
        driftPhase: r1 * Math.PI * 2,
        driftAmp: 0.010 + r2 * 0.018,
        twinklePhase: r2 * Math.PI * 2,
        twinkleRate: 0.48 + r3 * 0.42,
        tone: i % 5 === 0 ? 'tertiary' : (i % 3 === 0 ? 'secondary' : 'primary'),
        alpha: 0.20 + r3 * 0.34
      });
    }
    return out;
  }

  const MOTES = makeMotes(PARTICLES_CFG.count || 58);

  function readCanvasPalette() {
    const cs = getComputedStyle(document.documentElement);
    const v = k => cs.getPropertyValue(k).trim();
    return {
      top: v('--canvas-top') || '#fffaf5',
      mid: v('--canvas-mid') || '#f9ebe4',
      bot: v('--canvas-bot') || '#f2e2ea',
      primary: v('--particle-primary') || '#cba14d',
      secondary: v('--particle-secondary') || '#8b5785',
      tertiary: v('--particle-tertiary') || '#c48aa4',
      glowTop: v('--particle-glow-top') || 'rgba(251,223,194,0.36)',
      glowBot: v('--particle-glow-bot') || 'rgba(202,167,180,0.24)'
    };
  }

  let playing = false;
  let lastTs = 0;

  function renderParticles(ts) {
    const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
    lastTs = ts;
    const t = ts / 1000;

    const rect = canvas.getBoundingClientRect();
    if (rect.width > 10 && rect.height > 10) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(240, Math.round(rect.width));
      const h = Math.max(240, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const pal = readCanvasPalette();
      const basePace = playing ? PARTICLES_CFG.playingPace : PARTICLES_CFG.idlePace;
      const pace = REDUCED_MOTION ? 0.15 : basePace;

      // Warm blush-ivory backdrop matching Classic Plum & Ivory aesthetic
      const bg = ctx.createLinearGradient(0, 0, w * 0.25, h);
      bg.addColorStop(0, pal.top);
      bg.addColorStop(0.55, pal.mid);
      bg.addColorStop(1, pal.bot);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Whisper-soft breathing ambient light blooms (top-left gold, bottom-right rose)
      const breath = 0.92 + 0.08 * Math.sin(t * 0.35 * pace);
      const glowA = ctx.createRadialGradient(w * 0.22, h * 0.18, 0, w * 0.22, h * 0.18, Math.max(w, h) * 0.56 * breath);
      glowA.addColorStop(0, pal.glowTop);
      glowA.addColorStop(1, 'rgba(255,250,245,0)');
      ctx.fillStyle = glowA;
      ctx.fillRect(0, 0, w, h);

      const glowB = ctx.createRadialGradient(w * 0.80, h * 0.84, 0, w * 0.80, h * 0.84, Math.max(w, h) * 0.52 * breath);
      glowB.addColorStop(0, pal.glowBot);
      glowB.addColorStop(1, 'rgba(255,250,245,0)');
      ctx.fillStyle = glowB;
      ctx.fillRect(0, 0, w, h);

      // Subtle floating luminous particles
      for (const m of MOTES) {
        m.y -= m.speedY * dt * pace;
        if (m.y < -0.06) {
          m.y = 1.06;
        }
        const px = (m.x + Math.sin(t * 0.24 * pace + m.driftPhase) * m.driftAmp) * w;
        const py = m.y * h;
        const pulse = 0.68 + 0.32 * Math.sin(t * m.twinkleRate * pace + m.twinklePhase);
        const rad = m.r * (playing ? 1.08 : 1.0);
        const col = pal[m.tone];

        // Soft bokeh aura
        const auraR = rad * 4.4;
        const aura = ctx.createRadialGradient(px, py, 0, px, py, auraR);
        aura.addColorStop(0, col);
        aura.addColorStop(1, 'rgba(255,250,245,0)');
        ctx.save();
        ctx.globalAlpha = m.alpha * 0.26 * pulse;
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(px, py, auraR, 0, Math.PI * 2);
        ctx.fill();

        // Delicate luminous center mote
        ctx.globalAlpha = m.alpha * 0.72 * pulse;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    requestAnimationFrame(renderParticles);
  }

  /* ------------------------------------------------------------------------
     4. Practice UI Controller + Standalone Multi-View Switcher
     ------------------------------------------------------------------------ */
  const sound = new SoundEngine();
  let repCount = 0;
  let nextTimer = null;
  let listTab = 'core';

  const playerFrame = document.getElementById('playerFrame');
  const practiceHeading = document.getElementById('practiceHeading');
  const practiceSubtitle = document.getElementById('practiceSubtitle');
  const stageChip = document.getElementById('stageChip');
  const statementHalo = document.getElementById('statementHalo');
  const statementTitle = document.getElementById('statementTitle');
  const statementLabelSelf = document.getElementById('statementLabelSelf');
  const statementBody = document.getElementById('statementBody');
  const statementLabelLoved = document.getElementById('statementLabelLoved');
  const statementBodyLoved = document.getElementById('statementBodyLoved');
  const statementHint = document.getElementById('statementHint');
  const playToggle = document.getElementById('playToggle');
  const headerMute = document.getElementById('headerMute');
  const barMute = document.getElementById('barMute');
  const statementsEyebrow = document.getElementById('statementsEyebrow');
  const statementsHeading = document.getElementById('statementsHeading');
  const statementsList = document.getElementById('statementsList');
  const sankalpaSlot = document.getElementById('sankalpaSlot');
  const playAllListBtn = document.getElementById('playAllListBtn');
  const settingsDrawer = document.getElementById('settingsDrawer');
  const drawerBackdrop = document.getElementById('drawerBackdrop');
  const settingsBody = document.getElementById('settingsBody');
  const openSettingsBtn = document.getElementById('openSettings');
  const closeSettingsBtn = document.getElementById('closeSettings');

  function speakerSvg(muted) {
    return muted
      ? '<svg class="speaker-svg" viewBox="0 0 24 24" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="22" y1="9" x2="16" y2="15"></line><line x1="16" y1="9" x2="22" y2="15"></line></svg>'
      : '<svg class="speaker-svg" viewBox="0 0 24 24" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M18.8 5.8a9 9 0 0 1 0 12.4"></path></svg>';
  }

  const COLLECTION_META = {
    core: {
      label: 'Core',
      heading: 'Core Affirmations',
      subtitle: 'Connecting with the Divine around us',
      kicker: 'Core 1–7',
      listHeading: 'Core Affirmations 1–7',
      totalDisplay: 7,
      playAllLabel: 'Play All 7'
    },
    custom: {
      label: 'Custom',
      heading: 'Custom Affirmations',
      subtitle: 'Nurturing everyday life',
      kicker: 'Custom 8–17',
      listHeading: 'Custom Affirmations 8–17',
      totalDisplay: 17,
      playAllLabel: 'Play All 10'
    },
    self: {
      label: 'Self',
      heading: 'Self-Affirmations',
      subtitle: 'I am the true reflection of the divine and I honor the divine within me',
      kicker: 'Self 1–10',
      listHeading: 'Self-Reflections 1–10',
      totalDisplay: 10,
      playAllLabel: 'Play All 10'
    },
    personalized: {
      label: 'Personalized',
      heading: 'Personalized Affirmations',
      subtitle: 'For yourself and your loved ones',
      kicker: 'Personalized 1–7',
      listHeading: 'Personalized Affirmations 1–7',
      totalDisplay: 7,
      playAllLabel: 'Play All 7'
    }
  };

  function listFor(col) {
    if (col === 'custom') return CUSTOM_PLAYABLE;
    if (col === 'self') return SELF_PLAYABLE;
    if (col === 'personalized') return PERSONALIZED_PLAYABLE;
    return CORE_PLAYABLE;
  }

  function currentList() {
    return listFor(settings.collection);
  }

  function currentIdx() {
    if (settings.collection === 'custom') return settings.customIdx;
    if (settings.collection === 'self') return settings.selfIdx;
    if (settings.collection === 'personalized') return settings.personalizedIdx;
    return settings.coreIdx;
  }

  function setCurrentIdx(idx) {
    const list = currentList();
    const norm = ((idx % list.length) + list.length) % list.length;
    if (settings.collection === 'custom') settings.customIdx = norm;
    else if (settings.collection === 'self') settings.selfIdx = norm;
    else if (settings.collection === 'personalized') settings.personalizedIdx = norm;
    else settings.coreIdx = norm;
    saveSettings();
  }

  function currentItem() {
    const list = currentList();
    return list[currentIdx() % list.length];
  }

  function renderSankalpa() {
    if (!sankalpaSlot) return;
    if (listTab !== 'self' || !SANKALPA.length) {
      sankalpaSlot.hidden = true;
      sankalpaSlot.innerHTML = '';
      return;
    }
    const map = new Map(SANKALPA.map(s => [s.key, s.content]));
    const parts = [];
    parts.push(`<h3 id="self-sankalpa-heading">${escapeHtml(map.get('heading') || 'My daily Sankalpa')}</h3>`);
    for (const k of ['stanza1', 'stanza2', 'stanza3', 'stanza4']) {
      if (map.has(k)) parts.push(`<p>${escapeHtml(map.get(k))}</p>`);
    }
    if (map.has('mantra_sa') || map.has('mantra_en')) {
      parts.push(`<p class="sankalpa-mantra"><span lang="sa-Deva">${escapeHtml(map.get('mantra_sa') || '')}</span>${escapeHtml(map.get('mantra_en') || '')}</p>`);
    }
    for (const k of ['stanza5', 'stanza6', 'closing']) {
      if (map.has(k)) parts.push(`<p>${escapeHtml(map.get(k))}</p>`);
    }
    sankalpaSlot.innerHTML = `<section class="sankalpa-card" aria-labelledby="self-sankalpa-heading">${parts.join('')}</section>`;
    sankalpaSlot.hidden = false;
  }

  function renderStatementsList() {
    const meta = COLLECTION_META[listTab] || COLLECTION_META.core;
    const items = listFor(listTab);
    const activeId = currentItem().id;

    statementsEyebrow.textContent = meta.kicker;
    statementsHeading.textContent = meta.listHeading;
    playAllListBtn.textContent = meta.playAllLabel;

    document.querySelectorAll('[data-list-tab]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.listTab === listTab));
    });

    statementsList.innerHTML = items.map((a, idx) => `
      <article class="statement-row ${a.id === activeId ? 'is-active' : ''}">
        <div class="statement-row-top">
          <h3>${a.num}. ${escapeHtml(a.title)}</h3>
          <button class="play-inline-btn" type="button" data-play-idx="${idx}">Practice in Player</button>
        </div>
        ${a.lovedOnesText ? `
          <div class="statement-variants">
            <div class="statement-variant">
              <span class="variant-label">For Self</span>
              <p>${escapeHtml(a.text)}</p>
            </div>
            <div class="statement-variant">
              <span class="variant-label">For Loved Ones</span>
              <p>${escapeHtml(a.lovedOnesText)}</p>
            </div>
          </div>
        ` : `<p>${escapeHtml(a.text)}</p>`}
      </article>
    `).join('');

    statementsList.querySelectorAll('[data-play-idx]').forEach(b => {
      b.addEventListener('click', () => {
        settings.collection = listTab;
        settings.mode = 'repeatOne';
        setCurrentIdx(Number(b.dataset.playIdx));
        document.getElementById('practice').scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
        beginPractice();
      });
    });

    renderSankalpa();
  }

  function updateUI(withFade) {
    const item = currentItem();
    const meta = COLLECTION_META[settings.collection] || COLLECTION_META.core;
    const muted = settings.volume <= 0;

    if (practiceHeading) practiceHeading.textContent = meta.heading;
    if (practiceSubtitle) practiceSubtitle.textContent = meta.subtitle;

    const applyStatement = () => {
      const hasLoved = Boolean(item.lovedOnesText);
      statementHalo.classList.toggle('is-grouped', hasLoved);
      statementTitle.textContent = `${meta.label} ${item.num} · ${item.title}`;
      statementBody.textContent = item.text;
      if (statementLabelSelf) statementLabelSelf.hidden = !hasLoved;
      if (statementLabelLoved) statementLabelLoved.hidden = !hasLoved;
      if (statementBodyLoved) {
        statementBodyLoved.textContent = item.lovedOnesText || '';
        statementBodyLoved.hidden = !hasLoved;
      }
      statementHint.classList.toggle('hidden', playing);
    };

    if (withFade && !REDUCED_MOTION) {
      statementHalo.classList.add('is-fading');
      setTimeout(() => { applyStatement(); statementHalo.classList.remove('is-fading'); }, 240);
    } else {
      applyStatement();
    }

    stageChip.textContent = `${meta.label} ${item.num} of ${meta.totalDisplay} · ${item.title}`;
    playToggle.textContent = playing ? 'Stop Practice' : 'Begin Practice';
    if (playerFrame) playerFrame.setAttribute('data-ambience-active', String(sound.isAmbienceActive()));

    [headerMute, barMute].forEach(btn => {
      if (!btn) return;
      btn.innerHTML = speakerSvg(muted);
      btn.setAttribute('aria-pressed', String(muted));
      btn.title = muted ? 'Tanburi muted' : `Tanburi volume ${settings.volume}/10`;
    });

    document.querySelectorAll('[data-switch-collection]').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.switchCollection === settings.collection));
    });

    renderStatementsList();
  }

  function clearTimers() {
    if (nextTimer) { clearTimeout(nextTimer); nextTimer = null; }
  }

  function scheduleCurrent() {
    clearTimers();
    if (!playing) return;
    const item = currentItem();
    updateUI(false);
    sound.playVoice(item.audioPath);

    const waitSec = settings.mode === 'repeatOne'
      ? Math.min(settings.firstGap * Math.pow(settings.multiplier, repCount), PB.longestGap)
      : settings.silence;

    nextTimer = setTimeout(() => {
      if (!playing) return;
      if (settings.mode === 'repeatOne') {
        repCount += 1;
        if (repCount >= settings.repetitions) {
          stopPractice();
          return;
        }
        scheduleCurrent();
      } else {
        setCurrentIdx(currentIdx() + 1);
        updateUI(true);
        setTimeout(() => { if (playing) scheduleCurrent(); }, REDUCED_MOTION ? 50 : 280);
      }
    }, Math.round((item.duration + waitSec) * 1000));
  }

  async function beginPractice() {
    sound.open();
    playing = true;
    repCount = 0;
    await sound.ensureTanburi(settings.volume);
    scheduleCurrent();
  }

  function stopPractice() {
    clearTimers();
    playing = false;
    sound.stopAll();
    updateUI(false);
  }

  function switchCollection(col, updateHash) {
    if (col !== 'core' && col !== 'custom' && col !== 'self' && col !== 'personalized') return;
    const changed = settings.collection !== col;
    settings.collection = col;
    listTab = col;
    saveSettings();
    if (updateHash && PAGE === 'practice') {
      try { history.replaceState(null, '', `#${col}`); } catch (_) {}
    }
    if (playing) {
      if (!changed) return;
      clearTimers();
      sound.stopVoice();
      repCount = 0;
      updateUI(false);
      scheduleCurrent();
    } else {
      updateUI(false);
    }
  }

  function toggleMute() {
    if (settings.volume <= 0) settings.volume = settings.mutedFrom || PB.volume;
    else { settings.mutedFrom = settings.volume; settings.volume = 0; }
    saveSettings();
    if (sound.begun) sound.setVolume(settings.volume);
    updateUI(false);
    if (settingsDrawer.classList.contains('open')) renderSettings();
  }

  function openSettings() {
    renderSettings();
    settingsDrawer.classList.add('open');
    settingsDrawer.setAttribute('aria-hidden', 'false');
    drawerBackdrop.classList.add('open');
    drawerBackdrop.setAttribute('aria-hidden', 'false');
    openSettingsBtn.setAttribute('aria-expanded', 'true');
    closeSettingsBtn.focus();
  }

  function closeSettings() {
    if (!settingsDrawer.classList.contains('open')) return;
    settingsDrawer.classList.remove('open');
    settingsDrawer.setAttribute('aria-hidden', 'true');
    drawerBackdrop.classList.remove('open');
    drawerBackdrop.setAttribute('aria-hidden', 'true');
    openSettingsBtn.setAttribute('aria-expanded', 'false');
    openSettingsBtn.focus();
  }

  function renderSettings() {
    const fmtSec = v => `${Number.isInteger(v) ? v : v.toFixed(1)} s`;
    settingsBody.innerHTML = `
      <section class="settings-block">
        <h3 class="settings-heading">Playback Mode</h3>
        <div class="seg-grid">
          <button class="choice-pill" type="button" data-mode="loopAll" aria-pressed="${settings.mode === 'loopAll'}">All in a Loop</button>
          <button class="choice-pill" type="button" data-mode="repeatOne" aria-pressed="${settings.mode === 'repeatOne'}">Repeat One</button>
        </div>
        ${settings.mode === 'loopAll' ? `
          <div class="dial-row"><span>Silence between</span><div class="dial-controls">
            <button class="dial-btn" type="button" data-dial="silence:-1" aria-label="Decrease silence">−</button>
            <span class="dial-val">${fmtSec(settings.silence)}</span>
            <button class="dial-btn" type="button" data-dial="silence:1" aria-label="Increase silence">+</button>
          </div></div>
        ` : `
          <div class="dial-row"><span>Times repeated</span><div class="dial-controls">
            <button class="dial-btn" type="button" data-dial="repetitions:-1" aria-label="Fewer repetitions">−</button>
            <span class="dial-val">${settings.repetitions}</span>
            <button class="dial-btn" type="button" data-dial="repetitions:1" aria-label="More repetitions">+</button>
          </div></div>
          <div class="dial-row"><span>First silence</span><div class="dial-controls">
            <button class="dial-btn" type="button" data-dial="firstGap:-0.5" aria-label="Shorter first silence">−</button>
            <span class="dial-val">${fmtSec(settings.firstGap)}</span>
            <button class="dial-btn" type="button" data-dial="firstGap:0.5" aria-label="Longer first silence">+</button>
          </div></div>
          <div class="dial-row"><span>Widening multiplier</span><div class="dial-controls">
            <button class="dial-btn" type="button" data-dial="multiplier:-0.1" aria-label="Decrease multiplier">−</button>
            <span class="dial-val">× ${settings.multiplier.toFixed(1)}</span>
            <button class="dial-btn" type="button" data-dial="multiplier:0.1" aria-label="Increase multiplier">+</button>
          </div></div>
        `}
      </section>

      <section class="settings-block">
        <h3 class="settings-heading">Background Sound (Tanburi)</h3>
        <div class="dial-row"><span>Ambience volume</span><div class="dial-controls">
          <button class="dial-btn" type="button" data-dial="volume:-1" aria-label="Decrease volume">−</button>
          <span class="dial-val">${settings.volume <= 0 ? 'Off' : settings.volume}</span>
          <button class="dial-btn" type="button" data-dial="volume:1" aria-label="Increase volume">+</button>
        </div></div>
      </section>
    `;

    settingsBody.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
      settings.mode = b.dataset.mode; saveSettings(); renderSettings();
    }));
    settingsBody.querySelectorAll('[data-dial]').forEach(b => b.addEventListener('click', () => {
      const [k, d] = b.dataset.dial.split(':');
      const delta = Number(d);
      if (k === 'silence') settings.silence = clampStep(settings.silence + delta, 1, 60, 1);
      else if (k === 'repetitions') settings.repetitions = Math.round(clampStep(settings.repetitions + delta, 1, 21, 1));
      else if (k === 'firstGap') settings.firstGap = Number(clampStep(settings.firstGap + delta, 0.5, 20, 0.5).toFixed(1));
      else if (k === 'multiplier') settings.multiplier = Number(clampStep(settings.multiplier + delta, 1.0, 2.0, 0.1).toFixed(1));
      else if (k === 'volume') {
        settings.volume = Math.round(clampStep(settings.volume + delta, 0, 10, 1));
        if (settings.volume > 0) settings.mutedFrom = settings.volume;
        sound.setVolume(settings.volume);
      }
      saveSettings(); updateUI(false); renderSettings();
    }));
  }

  /* ------------------------------------------------------------------------
     5. Event Bindings, Standalone View Routing & Audio Lifecycle Cleanup
     ------------------------------------------------------------------------ */
  openSettingsBtn.addEventListener('click', openSettings);
  closeSettingsBtn.addEventListener('click', closeSettings);
  drawerBackdrop.addEventListener('click', closeSettings);

  document.getElementById('playerStage').addEventListener('click', () => {
    playing ? stopPractice() : beginPractice();
  });
  document.getElementById('playerStage').addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      playing ? stopPractice() : beginPractice();
    }
  });
  playToggle.addEventListener('click', () => { playing ? stopPractice() : beginPractice(); });

  document.getElementById('stepPrev').addEventListener('click', () => {
    setCurrentIdx(currentIdx() - 1);
    if (playing) scheduleCurrent(); else updateUI(false);
  });
  document.getElementById('stepNext').addEventListener('click', () => {
    setCurrentIdx(currentIdx() + 1);
    if (playing) scheduleCurrent(); else updateUI(false);
  });

  document.querySelectorAll('[data-switch-collection]').forEach(b => {
    b.addEventListener('click', () => switchCollection(b.dataset.switchCollection, true));
  });
  document.querySelectorAll('[data-list-tab]').forEach(b => {
    b.addEventListener('click', () => {
      listTab = b.dataset.listTab;
      renderStatementsList();
    });
  });

  playAllListBtn.addEventListener('click', () => {
    settings.collection = listTab;
    settings.mode = 'loopAll';
    setCurrentIdx(0);
    document.getElementById('practice').scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
    beginPractice();
  });

  if (headerMute) headerMute.addEventListener('click', toggleMute);
  if (barMute) barMute.addEventListener('click', toggleMute);

  document.getElementById('fullscreenBtn').addEventListener('click', e => {
    e.stopPropagation();
    if (!document.fullscreenElement) {
      playerFrame.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && settingsDrawer.classList.contains('open')) {
      closeSettings();
      return;
    }
    if (settingsDrawer.classList.contains('open')) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowRight') {
      setCurrentIdx(currentIdx() + 1);
      if (playing) scheduleCurrent(); else updateUI(false);
    } else if (e.key === 'ArrowLeft') {
      setCurrentIdx(currentIdx() - 1);
      if (playing) scheduleCurrent(); else updateUI(false);
    }
  });

  // Standalone single-file view switching (Home / Daily Practice / About)
  function showStandaloneView(viewName) {
    if (PAGE !== 'standalone') return;
    document.querySelectorAll('[data-view-panel]').forEach(panel => {
      panel.hidden = panel.dataset.viewPanel !== viewName;
    });
    document.querySelectorAll('nav.site-nav a:not(.brand)[data-standalone-view]').forEach(link => {
      const match = link.dataset.standaloneView === viewName;
      link.classList.toggle('active', match);
      if (match) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  if (PAGE === 'standalone') {
    document.querySelectorAll('[data-standalone-view]').forEach(el => {
      el.addEventListener('click', e => {
        e.preventDefault();
        showStandaloneView(el.dataset.standaloneView);
      });
    });
    document.querySelectorAll('[data-standalone-launch]').forEach(el => {
      el.addEventListener('click', e => {
        e.preventDefault();
        const col = el.dataset.standaloneLaunch;
        switchCollection(col, false);
        showStandaloneView('practice');
      });
    });
  }

  // Deep-link hash routing (#core / #custom / #self / #personalized) on affirmations.html
  function applyHashCollection() {
    const h = (location.hash || '').replace('#', '').toLowerCase();
    if (h === 'core' || h === 'custom' || h === 'self' || h === 'personalized') {
      settings.collection = h;
      listTab = h;
    }
  }
  window.addEventListener('hashchange', () => {
    const h = (location.hash || '').replace('#', '').toLowerCase();
    if (h === 'core' || h === 'custom' || h === 'self' || h === 'personalized') switchCollection(h, false);
  });

  // Mandatory browser-close / tab-hide audio teardown (V3-REQ-07.3 & V3-REQ-07.4)
  function hardTeardown() {
    clearTimers();
    playing = false;
    sound.teardown();
    updateUI(false);
  }
  window.addEventListener('pagehide', hardTeardown);
  window.addEventListener('beforeunload', hardTeardown);
  window.addEventListener('unload', hardTeardown);
  document.addEventListener('freeze', hardTeardown);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sound.suspend();
    else if (playing) sound.resume();
  });

  /* ------------------------------------------------------------------------
     6. Boot
     ------------------------------------------------------------------------ */
  loadSettings();
  applyHashCollection();
  listTab = settings.collection;
  updateUI(false);
  if (PAGE === 'standalone') showStandaloneView('home');
  requestAnimationFrame(renderParticles);
})();
