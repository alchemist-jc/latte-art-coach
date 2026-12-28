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
    this.paused = false;
    this.rate = 1.0;
    this.persona = 'xiaoxiao'; // 'xiaoxiao' (warm female) | 'yunxi' (warm male)
    this.preferredVoice = null;
    this._audio = null;
    this._unlocked = false;
    this._inFallback = false;
    this._cancelActive = null;
    this._playToken = 0;
    this._gapTimer = null;
    this._progressTimer = null;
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
    if (el && !this._unlocked && !this.speaking) {
      try {
        el.src = SILENT_WAV;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (!this.speaking && el.src === SILENT_WAV) {
              el.pause();
            }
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

  _clearProgressTimer() {
    if (this._progressTimer) {
      clearInterval(this._progressTimer);
      this._progressTimer = null;
    }
  }

  pause() {
    if (!this.speaking || this.paused) return false;
    this.paused = true;
    if (!this._inFallback && this._audio && !this._audio.paused) {
      try {
        this._audio.pause();
      } catch {}
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
      try {
        window.speechSynthesis.pause();
      } catch {}
    }
    return true;
  }

  resume() {
    if (!this.paused) return false;
    this.paused = false;
    if (!this._inFallback && this._audio && this._audio.paused && this._audio.src && !this._audio.ended) {
      try {
        const p = this._audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused) {
      try {
        window.speechSynthesis.resume();
      } catch {}
    }
    return true;
  }

  stop() {
    this._playToken++;
    this.paused = false;
    this._inFallback = false;
    this._clearProgressTimer();
    if (this._cancelActive) {
      const cancel = this._cancelActive;
      this._cancelActive = null;
      try {
        cancel();
      } catch {}
    }
    if (this._gapTimer) {
      clearTimeout(this._gapTimer);
      this._gapTimer = null;
    }
    if (this._audio) {
      try {
        this._audio.pause();
        this._audio.onended = null;
        this._audio.onerror = null;
        this._audio.onloadedmetadata = null;
        this._audio.ontimeupdate = null;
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
   * Event-driven single guided clip playback for Voice Coach:
   * - Never truncates speech: resolves ONLY when audio `onended` fires (or cancelled/errored).
   * - Emits smooth live progress (elapsedSec, totalSec, frac) synced to actual audio playback & pause state.
   */
  async playGuidedClip(
    clipId,
    { rate, persona, fallbackText = '', estimatedSec = 5.5, onStart, onDuration, onProgress, onEnd } = {}
  ) {
    this.stop();
    const token = this._playToken;
    const activePersona = persona || this.persona || 'xiaoxiao';
    const activeRate = Math.min(1.35, Math.max(0.7, Number(rate || this.rate || 1.0)));
    const audio = this._ensureAudioElement();

    if (!audio) {
      if (fallbackText) {
        await new Promise((resolve) => {
          this.speakFallbackText(fallbackText, {
            rate: activeRate,
            onStart,
            onEnd: () => {
              onEnd?.('ok');
              resolve();
            }
          });
        });
        return { status: 'ok', durationSec: estimatedSec / activeRate };
      }
      onEnd?.('error');
      return { status: 'error', durationSec: estimatedSec / activeRate };
    }

    this.speaking = true;
    this.paused = false;
    onStart?.();

    const url = `./audio/${activePersona}/${clipId}.mp3`;
    let effDuration = Math.max(1.5, estimatedSec / activeRate);

    const status = await new Promise((resolve) => {
      let settled = false;
      const finish = (st) => {
        if (settled) return;
        settled = true;
        this._clearProgressTimer();
        if (this._cancelActive === cancelSelf) {
          this._cancelActive = null;
        }
        audio.onended = null;
        audio.onerror = null;
        audio.onloadedmetadata = null;
        audio.ontimeupdate = null;
        resolve(st);
      };
      const cancelSelf = () => finish('cancelled');
      this._cancelActive = cancelSelf;

      const emitProgress = () => {
        if (token !== this._playToken || settled) return;
        if (Number.isFinite(audio.duration) && audio.duration > 0.2) {
          effDuration = audio.duration / activeRate;
        }
        const effCur = Math.min(effDuration, (audio.currentTime || 0) / activeRate);
        const frac = effDuration > 0 ? Math.min(1, Math.max(0, effCur / effDuration)) : 0;
        onProgress?.(effCur, effDuration, frac);
      };

      audio.onloadedmetadata = () => {
        if (token !== this._playToken || settled) return;
        if (Number.isFinite(audio.duration) && audio.duration > 0.2) {
          effDuration = audio.duration / activeRate;
          onDuration?.(effDuration);
        }
      };
      audio.ontimeupdate = emitProgress;
      audio.onended = () => {
        onProgress?.(effDuration, effDuration, 1);
        finish('ok');
      };
      audio.onerror = () => finish('error');

      audio.src = url;
      audio.playbackRate = activeRate;
      if ('preservesPitch' in audio) audio.preservesPitch = true;
      if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;

      this._clearProgressTimer();
      this._progressTimer = setInterval(() => {
        if (token !== this._playToken || settled) {
          this._clearProgressTimer();
          return;
        }
        if (!this.paused && !audio.paused) {
          emitProgress();
        }
      }, 65);

      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          this._unlocked = true;
        }).catch((err) => {
          if (err && err.name === 'NotAllowedError') finish('blocked');
          else finish('error');
        });
      }
    });

    if (token !== this._playToken || status === 'cancelled') {
      return { status: 'cancelled', durationSec: effDuration };
    }

    if (status === 'error') {
      // Token-safe, pause-aware fallback (never invalidates _playToken and never hangs on Chrome speechSynthesis.resume!)
      this._inFallback = true;
      let ttsEnded = false;
      if (fallbackText && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(fallbackText);
          utter.lang = 'zh-CN';
          utter.rate = activeRate;
          utter.pitch = 1.0;
          if (this.preferredVoice) utter.voice = this.preferredVoice;
          utter.onend = () => {
            ttsEnded = true;
          };
          utter.onerror = () => {
            ttsEnded = true;
          };
          window.speechSynthesis.speak(utter);
        } catch {
          ttsEnded = true;
        }
      }

      let elapsedSec = 0;
      let lastTs = performance.now();
      while (elapsedSec < effDuration) {
        if (token !== this._playToken) {
          this._inFallback = false;
          return { status: 'cancelled', durationSec: effDuration };
        }
        await new Promise((r) => setTimeout(r, 65));
        if (token !== this._playToken) {
          this._inFallback = false;
          return { status: 'cancelled', durationSec: effDuration };
        }
        const now = performance.now();
        if (!this.paused) {
          elapsedSec = Math.min(effDuration, elapsedSec + (now - lastTs) / 1000);
          onProgress?.(elapsedSec, effDuration, Math.min(1, elapsedSec / Math.max(0.2, effDuration)));
          if (ttsEnded && elapsedSec >= Math.min(effDuration * 0.72, 2.2)) {
            break;
          }
        }
        lastTs = now;
      }

      this._inFallback = false;
      if (token !== this._playToken) {
        return { status: 'cancelled', durationSec: effDuration };
      }
      onProgress?.(effDuration, effDuration, 1);
      this.speaking = false;
      this.paused = false;
      onEnd?.('ok');
      return { status: 'ok', durationSec: effDuration };
    }

    this.speaking = false;
    this.paused = false;
    onEnd?.(status);
    return { status, durationSec: effDuration };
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

  /**
   * Convert a stored data:audio/...;base64,... string cleanly into an in-memory Blob URL
   * and play it through our blessed audio element (fixes Android/iOS history playback bugs).
   */
  async playStoredAudio(audioDataUrl, { onStart, onEnd, onError } = {}) {
    if (!audioDataUrl) {
      onError?.('这条记录还没有录音');
      onEnd?.();
      return;
    }

    this.stop();
    const token = this._playToken;
    const audio = this._ensureAudioElement();
    if (!audio) {
      onError?.('当前浏览器不支持音频播放');
      onEnd?.();
      return;
    }

    let blobUrl = null;
    try {
      const blob = dataUrlToBlob(audioDataUrl);
      blobUrl = URL.createObjectURL(blob);
    } catch {
      blobUrl = audioDataUrl;
    }

    this.speaking = true;
    onStart?.();

    await new Promise((resolve) => {
      const done = (failed = false) => {
        audio.onended = null;
        audio.onerror = null;
        if (blobUrl && blobUrl.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(blobUrl);
          } catch {}
        }
        if (failed) onError?.('音频播放失败，请再点一次试试');
        resolve();
      };
      audio.onended = () => done(false);
      audio.onerror = () => done(true);
      audio.src = blobUrl;
      audio.playbackRate = 1.0;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.catch(() => done(true));
      }
    });

    if (token === this._playToken) {
      this.speaking = false;
      onEnd?.();
    }
  }

  speak(text, opts = {}) {
    if (opts.clips && opts.clips.length > 0) {
      return this.playClips(opts.clips, { ...opts, fallbackText: text });
    }
    return this.speakFallbackText(text, opts);
  }
}

export function dataUrlToBlob(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) throw new Error('Invalid data URL');
  const header = dataUrl.slice(0, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mime = mimeMatch ? mimeMatch[1] : 'audio/webm';
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export const voiceCoach = new VoiceManager();

/**
 * Pure Offline Local Voice Memo Recorder (Zero Google STT / Zero VPN / Zero Android mic lock!).
 * Uses MediaRecorder with 250ms timeslice + universal MP4/WebM MIME priority so every recording
 * reliably persists to IndexedDB and replays cleanly from history on Android & iOS.
 */
export class VoiceMemoRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.stream = null;
    this.chunks = [];
    this.recording = false;
    this.startedAt = 0;
    this.mimeType = '';
  }

  async start({ onStatus, onError }) {
    this.chunks = [];
    this.startedAt = 0;
    this.mimeType = '';

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      onError?.('当前浏览器未开放麦克风录音功能，请在手机 HTTPS 浏览器中打开。');
      return false;
    }

    if (typeof MediaRecorder === 'undefined') {
      onError?.('当前浏览器暂不支持录音。');
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true }
      });

      const candidates = [
        'audio/mp4',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus'
      ];
      this.mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      this.mediaRecorder = new MediaRecorder(
        this.stream,
        this.mimeType ? { mimeType: this.mimeType } : undefined
      );

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };

      // Use 250ms timeslice so mobile browsers flush audio packets continuously
      this.mediaRecorder.start(250);
      this.startedAt = Date.now();
      this.recording = true;
      onStatus?.('recording');
      return true;
    } catch (err) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      onError?.(
        denied
          ? '未允许麦克风权限，请在浏览器地址栏左侧开启麦克风后重试。'
          : '麦克风被占用或不可用，请关闭其他录音应用后重试。'
      );
      return false;
    }
  }

  async stop() {
    this.recording = false;
    const durationSec = Math.max(1, Math.round((Date.now() - (this.startedAt || Date.now())) / 1000));

    let audioDataUrl = null;
    let audioMime = this.mimeType || 'audio/webm';

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      audioDataUrl = await new Promise((resolve) => {
        this.mediaRecorder.onstop = () => {
          audioMime = this.mediaRecorder.mimeType || this.mimeType || 'audio/webm';
          const blob = new Blob(this.chunks, { type: audioMime });
          if (blob.size < 120) {
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        };
        try {
          if (typeof this.mediaRecorder.requestData === 'function') {
            this.mediaRecorder.requestData();
          }
        } catch {}
        this.mediaRecorder.stop();
      });
    }

    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }

    return {
      audioDataUrl,
      audioMime,
      durationSec
    };
  }
}
