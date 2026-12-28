/**
 * Natural Human Voice Coach Engine
 * Priority 1: Studio-recorded Neural Human MP3 clips (./audio/xiaoxiao/ or ./audio/yunxi/) — 100% offline, zero AI robot tone!
 * Priority 2: Gentle Web Audio chimes as rhythm cue backup.
 * Priority 3: Browser SpeechSynthesis fallback ONLY for arbitrary custom text without pre-recorded audio.
 */

const SILENT_WAV =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

class VoiceManager {
  constructor() {
    this.speaking = false;
    this.rate = 1.0;
    this.persona = 'xiaoxiao'; // 'xiaoxiao' (warm female) | 'yunxi' (warm male)
    this.preferredVoice = null;
    this._audio = null;
    this._unlocked = false;
    this._playToken = 0;
    this._gapTimer = null;
    this._initVoices();
  }

  _initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.preferredVoice =
        voices.find((v) => /zh[-_]?CN/i.test(v.lang) && /Natural|Neural|Online|Xiaoxiao|Yunxi|Tingting/i.test(v.name)) ||
        voices.find((v) => /zh[-_]?CN/i.test(v.lang)) ||
        voices.find((v) => /^zh/i.test(v.lang)) ||
        null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
  }

  _ensureAudioElement() {
    if (!this._audio && typeof Audio !== 'undefined') {
      const el = new Audio();
      el.preload = 'auto';
      el.playsInline = true;
      this._audio = el;
    }
    return this._audio;
  }

  /**
   * Call synchronously inside a user tap handler on iOS Safari / Android Chrome
   * so queued human MP3 playback and timer-driven voice coach cues are blessed by the browser.
   */
  unlockAudio() {
    const el = this._ensureAudioElement();
    if (el && !this._unlocked) {
      try {
        el.src = SILENT_WAV;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            el.pause();
            this._unlocked = true;
          }).catch(() => {});
        }
      } catch {}
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!this._audioCtx) this._audioCtx = new AudioCtx();
        if (this._audioCtx.state === 'suspended') this._audioCtx.resume();
      }
    } catch {}
  }

  setRate(rate) {
    const num = Number(rate);
    this.rate = Number.isFinite(num) && num >= 0.7 && num <= 1.35 ? num : 1.0;
    if (this._audio) {
      this._audio.playbackRate = this.rate;
    }
  }

  setPersona(persona) {
    this.persona = persona === 'yunxi' ? 'yunxi' : 'xiaoxiao';
  }

  isTtsSupported() {
    return typeof Audio !== 'undefined' || (typeof window !== 'undefined' && 'speechSynthesis' in window);
  }

  stop() {
    this._playToken++;
    if (this._gapTimer) {
      clearTimeout(this._gapTimer);
      this._gapTimer = null;
    }
    if (this._audio) {
      try {
        this._audio.pause();
        this._audio.onended = null;
        this._audio.onerror = null;
        this._audio.currentTime = 0;
      } catch {}
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.speaking = false;
  }

  playChime(kind = 'phase') {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this._audioCtx) this._audioCtx = new AudioCtx();
      if (this._audioCtx.state === 'suspended') this._audioCtx.resume();
      const ctx = this._audioCtx;
      const now = ctx.currentTime;
      const notes = kind === 'done' ? [523.25, 659.25, 783.99] : kind === 'tick' ? [440] : [587.33, 739.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.gain.setValueAtTime(0.001, now + i * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.09, now + i * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.24);
      });
    } catch {}
  }

  /**
   * Play a sequence of natural studio-recorded human MP3 clips with warm breath pauses.
   */
  async playClips(clipIds, { fallbackText = '', rate, persona, onStart, onEnd } = {}) {
    if (!Array.isArray(clipIds) || clipIds.length === 0) {
      if (fallbackText) return this.speakFallbackText(fallbackText, { rate, onStart, onEnd });
      onEnd?.();
      return;
    }

    this.stop();
    const token = this._playToken;
    const activePersona = persona || this.persona || 'xiaoxiao';
    const activeRate = rate || this.rate || 1.0;
    const audio = this._ensureAudioElement();

    if (!audio) {
      return this.speakFallbackText(fallbackText, { rate: activeRate, onStart, onEnd });
    }

    this.speaking = true;
    onStart?.();

    for (let i = 0; i < clipIds.length; i++) {
      if (token !== this._playToken) return;
      const clipId = clipIds[i];
      const url = `./audio/${activePersona}/${clipId}.mp3`;

      const status = await new Promise((resolve) => {
        audio.onended = () => resolve('ok');
        audio.onerror = () => resolve('error');
        audio.src = url;
        audio.playbackRate = activeRate;
        if ('preservesPitch' in audio) audio.preservesPitch = true;
        if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;

        const playPromise = audio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              this._unlocked = true;
            })
            .catch((err) => {
              if (err && err.name === 'NotAllowedError') resolve('blocked');
              else resolve('error');
            });
        }
      });

      if (token !== this._playToken) return;

      if (status === 'blocked') {
        // Mobile autoplay blocked before tap: NEVER fall back to robotic TTS; keep button clean for 1-tap human playback!
        this.speaking = false;
        onEnd?.();
        return;
      }

      if (status === 'error') {
        this.speaking = false;
        if (fallbackText) {
          return this.speakFallbackText(fallbackText, { rate: activeRate, onStart, onEnd });
        }
        onEnd?.();
        return;
      }

      // Natural human breath pause (180ms) between sentences
      if (i < clipIds.length - 1) {
        await new Promise((resolve) => {
          this._gapTimer = setTimeout(resolve, 180);
        });
      }
    }

    if (token === this._playToken) {
      this.speaking = false;
      onEnd?.();
    }
  }

  playClip(clipId, opts = {}) {
    return this.playClips([clipId], opts);
  }

  /**
   * Fallback to browser SpeechSynthesis ONLY for arbitrary custom text (e.g. custom China LLM output).
   */
  speakFallbackText(text, { rate, onStart, onEnd } = {}) {
    if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd?.();
      return;
    }
    this.stop();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = rate || this.rate;
    utter.pitch = 1.0;
    if (this.preferredVoice) {
      utter.voice = this.preferredVoice;
    }
    utter.onstart = () => {
      this.speaking = true;
      onStart?.();
    };
    utter.onend = () => {
      this.speaking = false;
      onEnd?.();
    };
    utter.onerror = () => {
      this.speaking = false;
      onEnd?.();
    };
    window.speechSynthesis.speak(utter);
  }

  speak(text, opts = {}) {
    if (opts.clips && opts.clips.length > 0) {
      return this.playClips(opts.clips, { ...opts, fallbackText: text });
    }
    return this.speakFallbackText(text, opts);
  }
}

export const voiceCoach = new VoiceManager();

/**
 * Combined Voice Memo recorder:
 * Captures real audio clip via MediaRecorder (saved as data URL for replay)
 * AND simultaneously transcribes Mandarin via Web SpeechRecognition when supported.
 */
export class VoiceMemoRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.stream = null;
    this.chunks = [];
    this.recognition = null;
    this.transcript = '';
    this.recording = false;
  }

  async start({ onTranscript, onStatus, onError }) {
    this.transcript = '';
    this.chunks = [];

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        this.recognition = new SpeechRec();
        this.recognition.lang = 'zh-CN';
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.onresult = (event) => {
          let text = '';
          for (let i = 0; i < event.results.length; i++) {
            text += event.results[i][0].transcript;
          }
          this.transcript = text.trim();
          onTranscript?.(this.transcript);
        };
        this.recognition.onerror = () => {};
        this.recognition.start();
      } catch {
        this.recognition = null;
      }
    }

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
        this.mediaRecorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
        this.mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) this.chunks.push(e.data);
        };
        this.mediaRecorder.start();
        this.recording = true;
        onStatus?.('recording');
        return true;
      } catch {
        if (this.recognition) {
          this.recording = true;
          onStatus?.('recording');
          return true;
        }
        onError?.('未能打开麦克风权限，请在浏览器中允许麦克风，或直接点击下方标签记录。');
        return false;
      }
    } else {
      onError?.('当前浏览器不支持录音，可以直接点选标签完成记录。');
      return false;
    }
  }

  async stop() {
    this.recording = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }

    let audioDataUrl = null;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      audioDataUrl = await new Promise((resolve) => {
        this.mediaRecorder.onstop = () => {
          const blob = new Blob(this.chunks, { type: this.mediaRecorder.mimeType || 'audio/webm' });
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        };
        this.mediaRecorder.stop();
      });
    }

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }

    return {
      transcript: this.transcript,
      audioDataUrl
    };
  }
}
