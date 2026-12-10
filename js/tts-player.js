/**
 * Web Speech API Japanese Listening Player (聴読解 & 聴解).
 * Speaks multi-turn transcripts sequentially with speaker voice/pitch differentiation.
 */

export class JapaneseTTSPlayer {
  constructor() {
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    this.voices = [];
    this.script = [];
    this.currentIndex = 0;
    this.rate = 1.0;
    this.state = 'idle'; // 'idle' | 'playing' | 'paused'
    this.onStateChange = null;
    this._runToken = 0;

    if (this.supported) {
      this._loadVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', () => this._loadVoices());
    }
  }

  _loadVoices() {
    try {
      const all = window.speechSynthesis.getVoices() || [];
      this.voices = all.filter((v) => v.lang && v.lang.toLowerCase().startsWith('ja'));
    } catch {
      this.voices = [];
    }
  }

  hasJapaneseVoice() {
    if (!this.supported) return false;
    if (this.voices.length === 0) this._loadVoices();
    return this.voices.length > 0;
  }

  loadScript(script = []) {
    this.stop();
    this.script = Array.isArray(script) ? script : [];
    this.currentIndex = 0;
    this._emit();
  }

  setRate(rate) {
    this.rate = rate;
    if (this.state === 'playing') {
      const idx = this.currentIndex;
      this.stop(false);
      this.currentIndex = idx;
      this.play();
    } else {
      this._emit();
    }
  }

  play() {
    if (!this.supported || this.script.length === 0) return;
    if (this.state === 'paused') {
      try {
        window.speechSynthesis.resume();
        this.state = 'playing';
        this._emit();
        return;
      } catch {
        // Fall through to fresh speak
      }
    }
    this._runToken += 1;
    this.state = 'playing';
    this._emit();
    this._speakTurn(this.currentIndex, this._runToken);
  }

  pause() {
    if (!this.supported || this.state !== 'playing') return;
    try {
      window.speechSynthesis.pause();
      this.state = 'paused';
      this._emit();
    } catch {
      this.stop();
    }
  }

  restart() {
    this.stop(false);
    this.currentIndex = 0;
    this.play();
  }

  jumpTo(index) {
    if (index < 0 || index >= this.script.length) return;
    this.stop(false);
    this.currentIndex = index;
    this.play();
  }

  stop(resetIndex = true) {
    this._runToken += 1;
    if (this.supported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel errors
      }
    }
    this.state = 'idle';
    if (resetIndex) this.currentIndex = 0;
    this._emit();
  }

  _pickVoiceAndPitch(speaker = '') {
    const s = speaker || '';
    const isFemale = /女子|女性|女|母|アナウンサー/.test(s);
    const isMale = /男子|男性|男|父/.test(s);
    let voice = this.voices[0] || null;
    if (this.voices.length > 1) {
      if (isFemale) {
        voice = this.voices.find((v) => /Haruka|Nanami|Kyoko|Ayumi|Female|Google 日本語/i.test(v.name)) || this.voices[0];
      } else if (isMale) {
        voice = this.voices.find((v) => /Ichiro|Keita|Otoya|Male/i.test(v.name)) || this.voices[1] || this.voices[0];
      }
    }
    let pitch = 1.0;
    if (isFemale) pitch = 1.12;
    else if (isMale) pitch = 0.88;
    return { voice, pitch };
  }

  _speakTurn(index, token) {
    if (token !== this._runToken) return;
    if (index >= this.script.length) {
      this.state = 'idle';
      this.currentIndex = 0;
      this._emit();
      return;
    }

    this.currentIndex = index;
    this._emit();

    const turn = this.script[index];
    const text = (turn?.text || '').trim();
    if (!text) {
      this._speakTurn(index + 1, token);
      return;
    }

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ja-JP';
    utter.rate = this.rate;
    const { voice, pitch } = this._pickVoiceAndPitch(turn?.speaker);
    if (voice) utter.voice = voice;
    utter.pitch = pitch;

    utter.onend = () => {
      if (token !== this._runToken) return;
      setTimeout(() => {
        if (token === this._runToken && this.state === 'playing') {
          this._speakTurn(index + 1, token);
        }
      }, 280);
    };

    utter.onerror = () => {
      if (token !== this._runToken) return;
      this.state = 'idle';
      this._emit();
    };

    try {
      window.speechSynthesis.speak(utter);
    } catch {
      this.state = 'idle';
      this._emit();
    }
  }

  syncState() {
    this._emit();
  }

  _emit() {
    if (this.onStateChange) {
      this.onStateChange({
        supported: this.supported,
        hasJapaneseVoice: this.hasJapaneseVoice(),
        state: this.state,
        currentIndex: this.currentIndex,
        totalTurns: this.script.length,
        rate: this.rate,
        currentSpeaker: this.script[this.currentIndex]?.speaker || '',
      });
    }
  }
}

/**
 * One-click Japanese word/phrase pronunciation helper via Web Speech API.
 */
export function speakJapaneseText(text, rate = 0.95) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    return false;
  }
  const clean = String(text || '').trim();
  if (!clean) return false;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = 'ja-JP';
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices() || [];
    const jaVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ja'));
    if (jaVoice) utter.voice = jaVoice;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}
