/**
 * Mandarin Voice Coach (TTS + Speech Recognition + Audio Memo Recorder)
 * Uses native browser APIs with graceful fallbacks — 100% offline-friendly in Mainland China.
 */

class VoiceManager {
  constructor() {
    this.speaking = false;
    this.rate = 0.95;
    this.preferredVoice = null;
    this._initVoices();
  }

  _initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      // Prefer crisp Mainland Chinese voices
      this.preferredVoice =
        voices.find((v) => /zh[-_]?CN/i.test(v.lang) && /Xiaoxiao|Tingting|Sinji|Google|Microsoft|Chinese/i.test(v.name)) ||
        voices.find((v) => /zh[-_]?CN/i.test(v.lang)) ||
        voices.find((v) => /^zh/i.test(v.lang)) ||
        null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
  }

  setRate(rate) {
    this.rate = Number(rate) || 0.95;
  }

  isTtsSupported() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  stop() {
    if (this.isTtsSupported()) {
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
        gain.gain.exponentialRampToValueAtTime(0.11, now + i * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.24);
      });
    } catch {}
  }

  speak(text, { rate, onStart, onEnd } = {}) {
    if (!text) return;
    if (!this.isTtsSupported()) {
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

    // 1. Start SpeechRecognition if browser supports it (Chrome / Edge / Android WebView)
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
        this.recognition.onerror = () => {
          // Non-fatal: MediaRecorder audio still works offline!
        };
        this.recognition.start();
      } catch {
        this.recognition = null;
      }
    }

    // 2. Start MediaRecorder so voice audio is genuinely saved even offline without STT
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
      } catch (err) {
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
