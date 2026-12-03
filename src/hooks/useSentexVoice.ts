import { useCallback, useEffect, useRef, useState } from 'react';
import type { CustomAssistant, GroundingLink } from '../types/sentex';
import {
  executeAsyncActionTags,
  type CommandExecutionResult,
  type LaptopPermissionFlags,
  type PendingExternalUrl,
  type PendingLaptopConfirmation,
} from '../lib/commandExecutor';

export interface VoiceTranscriptEntry {
  id: string;
  speaker: 'user' | 'sentex';
  text: string;
  time: string;
}

export interface UseSentexVoiceOptions {
  voiceGender: 'male' | 'female';
  voiceName: string;
  voiceSpeed: number;
  language: 'en' | 'ur' | 'roman-ur';
  wakeWordEnabled: boolean;
  selectedGeminiModel: string;
  customAssistant?: CustomAssistant | null;
  memories?: Array<{ title: string; content: string; category: string }>;
  notes?: Array<{ title: string; content: string }>;
  onUpdatePrefs: (patch: {
    voiceGender?: 'male' | 'female';
    voiceName?: string;
    voiceSpeed?: number;
    language?: 'en' | 'ur' | 'roman-ur';
    wakeWordEnabled?: boolean;
  }) => void;
  onLogEvent: (action: string, detail: string) => void;
  permissions?: LaptopPermissionFlags;
  onExecuteDirectCommand?: (text: string) => Promise<CommandExecutionResult | null>;
  onPendingExternalUrl?: (action: PendingExternalUrl) => void;
  onPendingConfirmation?: (confirmation: PendingLaptopConfirmation) => void;
  onLaptopScreenshot?: (base64: string) => void;
  onConversationTurn?: (
    userText: string,
    assistantText: string,
    modelUsed?: string,
    links?: GroundingLink[]
  ) => void;
}

// 44-byte silent WAV used synchronously on user click to unlock HTMLAudioElement autoplay across turns
const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function safeErrorText(err: unknown, fallback = 'Unable to connect voice session.'): string {
  if (!err) return fallback;
  if (typeof err === 'string') {
    return err.includes('[object Object]') ? fallback : err;
  }
  if (err instanceof Error) {
    const msg = err.message || fallback;
    return msg.includes('[object Object]') ? fallback : msg;
  }
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (typeof rec.message === 'string' && rec.message.trim() && !rec.message.includes('[object Object]')) {
      return rec.message;
    }
    if (typeof rec.error === 'string' && rec.error.trim() && !rec.error.includes('[object Object]')) {
      return rec.error;
    }
  }
  return fallback;
}

function cleanTextForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[\[OPEN_URL:[^\]]+\]\]/gi, '')
    .replace(/\[\[OPEN_APP:[^\]]+\]\]/gi, '')
    .replace(/\[\[MKDIR:[^\]]+\]\]/gi, '')
    .replace(/\[\[CREATE_FILE:[^\]]+\]\]/gi, '')
    .replace(/\[\[CREATE_SHORTCUT:[^\]]+\]\]/gi, '')
    .replace(/\[\[DELETE_PATH:[^\]]+\]\]/gi, '')
    .replace(/\[\[RUN_SHELL:[^\]]+\]\]/gi, '')
    .replace(/\[\[KEY_TYPE:[^\]]+\]\]/gi, '')
    .replace(/\[\[HOTKEY:[^\]]+\]\]/gi, '')
    .replace(/\[\[SCREENSHOT\]\]/gi, '')
    .replace(/\[\[SPEAK_URDU:[^\]]+\]\]/gi, '')
    .replace(/[*_~`#>]/g, ' ')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoSpeechChunks(text: string, maxLen = 175): string[] {
  const clean = cleanTextForSpeech(text);
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?؟।\n])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    if (!s) continue;
    if ((current + ' ' + s).trim().length <= maxLen) {
      current = (current + ' ' + s).trim();
    } else {
      if (current) chunks.push(current);
      if (s.length <= maxLen) {
        current = s;
      } else {
        const words = s.split(/\s+/);
        let sub = '';
        for (const w of words) {
          if ((sub + ' ' + w).trim().length <= maxLen) {
            sub = (sub + ' ' + w).trim();
          } else {
            if (sub) chunks.push(sub);
            sub = w;
          }
        }
        current = sub;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function pickVoiceForGender(
  voices: SpeechSynthesisVoice[],
  gender: 'male' | 'female'
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const maleHints = ['male', 'asad', 'salman', 'david', 'daniel', 'mark', 'george', 'alex', 'ryan', 'arthur', 'guy', 'hemant', 'madhur'];
  const femaleHints = ['female', 'uzma', 'aisha', 'samantha', 'zira', 'hazel', 'susan', 'aria', 'jenny', 'karen', 'victoria', 'swara', 'kalpana'];
  const preferred = gender === 'male' ? maleHints : femaleHints;
  const gendered = voices.find((v) =>
    preferred.some((h) => v.name.toLowerCase().includes(h))
  );
  return gendered || voices[0] || null;
}

function selectSpeechTarget(
  displayText: string,
  spokenUrduText: string | undefined,
  language: 'en' | 'ur' | 'roman-ur',
  gender: 'male' | 'female'
): { textToSpeak: string; locale: string; voice: SpeechSynthesisVoice | null } {
  const voices =
    typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis.getVoices()
      : [];

  const urVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ur'));
  const hiVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('hi'));
  const enInVoices = voices.filter((v) => v.lang.toLowerCase() === 'en-in' || v.lang.toLowerCase() === 'en-pk');
  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));

  if (language !== 'en') {
    if (urVoices.length > 0 && spokenUrduText) {
      return {
        textToSpeak: spokenUrduText,
        locale: 'ur-PK',
        voice: pickVoiceForGender(urVoices, gender),
      };
    }
    if (urVoices.length > 0 && /[\u0600-\u06FF]/.test(displayText)) {
      return {
        textToSpeak: displayText,
        locale: 'ur-PK',
        voice: pickVoiceForGender(urVoices, gender),
      };
    }
    if (hiVoices.length > 0 && !/[\u0600-\u06FF]/.test(displayText)) {
      return {
        textToSpeak: displayText,
        locale: 'hi-IN',
        voice: pickVoiceForGender(hiVoices, gender),
      };
    }
    if (enInVoices.length > 0 && !/[\u0600-\u06FF]/.test(displayText)) {
      return {
        textToSpeak: displayText,
        locale: 'en-IN',
        voice: pickVoiceForGender(enInVoices, gender),
      };
    }
  }

  const pool = enVoices.length > 0 ? enVoices : voices;
  return {
    textToSpeak: displayText,
    locale: pool[0]?.lang || 'en-US',
    voice: pickVoiceForGender(pool, gender),
  };
}

export function useSentexVoice(options: UseSentexVoiceOptions) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<VoiceTranscriptEntry[]>([]);

  const activeSessionRef = useRef(false);
  const userStoppedRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const isProcessingTurnRef = useRef(false);
  const speechSessionTokenRef = useRef(0);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const utteranceRecRef = useRef<MediaRecorder | null>(null);
  const utteranceChunksRef = useRef<Blob[]>([]);
  const speechStartAtRef = useRef(0);
  const lastVoiceAtRef = useRef(0);

  const speechRecRef = useRef<any>(null);
  const recRunningRef = useRef(false);
  const recRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const srDisabledRef = useRef(false);
  const lastSrHandledAtRef = useRef(0);

  const unlockedAudioElRef = useRef<HTMLAudioElement | null>(null);
  const ttsUnsupportedRef = useRef(false);
  const voiceHistoryRef = useRef<Array<{ role: 'user' | 'assistant'; content: string }>>([]);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Trigger browser speechSynthesis voice list loading early
  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      const onVoices = () => window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
      };
    }
  }, []);

  const unlockSpeech = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      if (!unlockedAudioElRef.current) {
        unlockedAudioElRef.current = new Audio();
      }
      const el = unlockedAudioElRef.current;
      el.src = SILENT_WAV_DATA_URL;
      el.volume = 0.01;
      void el.play().catch(() => {});
    } catch {
      // ignore
    }
  }, []);

  const stopRecognizerNow = useCallback(() => {
    if (recRestartTimerRef.current) {
      clearTimeout(recRestartTimerRef.current);
      recRestartTimerRef.current = null;
    }
    recRunningRef.current = false;
    const oldRec = speechRecRef.current;
    speechRecRef.current = null;
    if (oldRec) {
      try {
        oldRec.onresult = null;
        oldRec.onerror = null;
        oldRec.onend = null;
        oldRec.abort?.();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopUtteranceRecorderQuietly = useCallback(() => {
    const rec = utteranceRecRef.current;
    utteranceRecRef.current = null;
    utteranceChunksRef.current = [];
    if (rec && rec.state !== 'inactive') {
      try {
        rec.ondataavailable = null;
        rec.onstop = null;
        rec.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const stopPlaybackQueue = useCallback(() => {
    speechSessionTokenRef.current += 1;
    isSpeakingRef.current = false;
    if (unlockedAudioElRef.current) {
      try {
        unlockedAudioElRef.current.onended = null;
        unlockedAudioElRef.current.onerror = null;
        unlockedAudioElRef.current.pause();
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setAiSpeaking(false);
  }, []);

  const appendTranscript = useCallback((speaker: 'user' | 'sentex', text: string) => {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean || clean.includes('[object Object]')) return;
    setTranscripts((prev) => {
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return [...prev, { id: `${Date.now()}-${Math.random()}`, speaker, text: clean, time: now }];
    });
  }, []);

  const handleTurnConversationRef = useRef<(spokenText: string) => Promise<void>>(async () => {});

  const scheduleRecognizerStart = useCallback((delayMs = 220) => {
    if (recRestartTimerRef.current) {
      clearTimeout(recRestartTimerRef.current);
      recRestartTimerRef.current = null;
    }
    if (
      srDisabledRef.current ||
      userStoppedRef.current ||
      !activeSessionRef.current ||
      isSpeakingRef.current ||
      isProcessingTurnRef.current ||
      recRunningRef.current
    ) {
      return;
    }

    const SpeechRec =
      (window as unknown as Record<string, any>).SpeechRecognition ||
      (window as unknown as Record<string, any>).webkitSpeechRecognition;
    if (!SpeechRec) return;

    recRestartTimerRef.current = setTimeout(() => {
      recRestartTimerRef.current = null;
      if (
        srDisabledRef.current ||
        userStoppedRef.current ||
        !activeSessionRef.current ||
        isSpeakingRef.current ||
        isProcessingTurnRef.current ||
        recRunningRef.current
      ) {
        return;
      }

      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.lang = optionsRef.current.language === 'en' ? 'en-US' : 'ur-PK';

      rec.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
        if (isSpeakingRef.current || isProcessingTurnRef.current || userStoppedRef.current) return;
        const idx = event.results.length - 1;
        const text = event.results[idx]?.[0]?.transcript || '';
        if (text.trim()) {
          lastSrHandledAtRef.current = Date.now();
          stopUtteranceRecorderQuietly();
          void handleTurnConversationRef.current(text);
        }
      };

      rec.onerror = (ev: { error?: string }) => {
        recRunningRef.current = false;
        const code = ev?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          srDisabledRef.current = true;
        }
      };

      rec.onend = () => {
        recRunningRef.current = false;
        if (speechRecRef.current === rec) {
          speechRecRef.current = null;
        }
        if (
          !srDisabledRef.current &&
          !userStoppedRef.current &&
          activeSessionRef.current &&
          !isSpeakingRef.current &&
          !isProcessingTurnRef.current
        ) {
          scheduleRecognizerStart(240);
        }
      };

      try {
        speechRecRef.current = rec;
        recRunningRef.current = true;
        rec.start();
      } catch {
        recRunningRef.current = false;
        speechRecRef.current = null;
        scheduleRecognizerStart(450);
      }
    }, delayMs);
  }, [stopUtteranceRecorderQuietly]);

  const resumeListening = useCallback(() => {
    if (
      !userStoppedRef.current &&
      activeSessionRef.current &&
      !isSpeakingRef.current &&
      !isProcessingTurnRef.current
    ) {
      scheduleRecognizerStart(220);
    }
  }, [scheduleRecognizerStart]);

  const speakWithBrowserSynth = useCallback(
    (displayText: string, genderOverride?: 'male' | 'female', spokenUrduOverride?: string) => {
      return new Promise<void>((resolve) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          resolve();
          return;
        }

        const token = speechSessionTokenRef.current;
        const gender = genderOverride || optionsRef.current.voiceGender || 'male';
        const target = selectSpeechTarget(
          displayText,
          spokenUrduOverride,
          optionsRef.current.language,
          gender
        );

        const chunks = splitIntoSpeechChunks(target.textToSpeak);
        if (chunks.length === 0) {
          resolve();
          return;
        }

        const rate = Math.min(1.4, Math.max(0.85, optionsRef.current.voiceSpeed || 1));
        const pitch = gender === 'male' ? 0.9 : 1.14;

        let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
        let watchdogTimer: ReturnType<typeof setTimeout> | null = null;

        const finishAll = () => {
          if (keepAliveTimer) clearInterval(keepAliveTimer);
          if (watchdogTimer) clearTimeout(watchdogTimer);
          resolve();
        };

        keepAliveTimer = setInterval(() => {
          if (speechSessionTokenRef.current === token && window.speechSynthesis.paused) {
            try {
              window.speechSynthesis.resume();
            } catch {
              // ignore
            }
          }
        }, 1500);

        let idx = 0;
        const speakNext = () => {
          if (watchdogTimer) clearTimeout(watchdogTimer);
          if (speechSessionTokenRef.current !== token || userStoppedRef.current || idx >= chunks.length) {
            finishAll();
            return;
          }

          const chunkText = chunks[idx];
          const utter = new SpeechSynthesisUtterance(chunkText);
          utter.lang = target.voice?.lang || target.locale;
          if (target.voice) utter.voice = target.voice;
          utter.rate = rate;
          utter.pitch = pitch;

          let advanced = false;
          const advance = () => {
            if (advanced) return;
            advanced = true;
            idx += 1;
            speakNext();
          };

          utter.onend = advance;
          utter.onerror = advance;
          watchdogTimer = setTimeout(advance, Math.max(4500, chunkText.length * 120));

          try {
            window.speechSynthesis.speak(utter);
          } catch {
            finishAll();
          }
        };

        speakNext();
      });
    },
    []
  );

  const playAudioDataUrls = useCallback(
    async (dataUrls: string[], token: number, rate: number): Promise<boolean> => {
      if (!dataUrls.length) return false;
      if (!unlockedAudioElRef.current) {
        unlockedAudioElRef.current = new Audio();
      }
      const el = unlockedAudioElRef.current;

      for (const srcUrl of dataUrls) {
        if (speechSessionTokenRef.current !== token || userStoppedRef.current) {
          return true;
        }
        const played = await new Promise<boolean>((resolve) => {
          let settled = false;
          const done = (ok: boolean) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            el.onended = null;
            el.onerror = null;
            resolve(ok);
          };

          const timer = setTimeout(() => done(true), 14000);
          el.onended = () => done(true);
          el.onerror = () => done(false);
          el.src = srcUrl;
          el.volume = 1;
          el.playbackRate = rate;
          el.play().catch(() => done(false));
        });
        if (!played) return false;
      }
      return true;
    },
    []
  );

  const speakText = useCallback(
    async (
      displayText: string,
      targetVoiceName?: string,
      genderOverride?: 'male' | 'female',
      spokenUrduOverride?: string
    ) => {
      const clean = cleanTextForSpeech(displayText);
      const cleanUrdu = spokenUrduOverride ? cleanTextForSpeech(spokenUrduOverride) : undefined;
      if (!clean && !cleanUrdu) return;

      const token = ++speechSessionTokenRef.current;
      isSpeakingRef.current = true;
      setAiSpeaking(true);
      stopRecognizerNow();
      stopUtteranceRecorderQuietly();

      const voiceToUse = targetVoiceName || optionsRef.current.voiceName || 'Charon';
      const effectiveGender: 'male' | 'female' =
        genderOverride ||
        (voiceToUse === 'Kore' ? 'female' : voiceToUse === 'Charon' ? 'male' : optionsRef.current.voiceGender);

      const baseRate = Math.min(1.4, Math.max(0.85, optionsRef.current.voiceSpeed || 1));
      const genderRate =
        effectiveGender === 'male'
          ? Math.max(0.85, +(baseRate * 0.96).toFixed(2))
          : Math.min(1.35, +(baseRate * 1.04).toFixed(2));

      try {
        let playedServerAudio = false;

        if (!ttsUnsupportedRef.current) {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 4500);
            const res = await fetch('/api/ai/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: (cleanUrdu || clean).slice(0, 1200),
                language: optionsRef.current.language,
                voiceGender: effectiveGender,
                voiceName: voiceToUse,
              }),
              signal: controller.signal,
            });
            clearTimeout(timer);

            const data = (await res.json()) as {
              audioDataUrl?: string;
              audioChunks?: string[];
              unavailable?: boolean;
            };
            const list =
              data.audioChunks && data.audioChunks.length > 0
                ? data.audioChunks
                : data.audioDataUrl
                  ? [data.audioDataUrl]
                  : [];

            if (res.ok && list.length > 0) {
              playedServerAudio = await playAudioDataUrls(list, token, genderRate);
            } else if (data.unavailable) {
              ttsUnsupportedRef.current = true;
            }
          } catch {
            // Fall through to browser speechSynthesis
          }
        }

        if (!playedServerAudio && speechSessionTokenRef.current === token && !userStoppedRef.current) {
          await speakWithBrowserSynth(clean, effectiveGender, cleanUrdu);
        }
      } finally {
        if (speechSessionTokenRef.current === token) {
          isSpeakingRef.current = false;
          setAiSpeaking(false);
          resumeListening();
        }
      }
    },
    [
      playAudioDataUrls,
      resumeListening,
      speakWithBrowserSynth,
      stopRecognizerNow,
      stopUtteranceRecorderQuietly,
    ]
  );

  const applyVoiceControlCommand = useCallback(
    (rawText: string): boolean => {
      const lower = rawText.toLowerCase().trim();
      const isEnglish = optionsRef.current.language === 'en';
      if (
        lower.includes('set male agent') ||
        lower.includes('male agent') ||
        lower.includes('male voice') ||
        lower.includes('ladke ki awaz') ||
        lower.includes('mard ki awaz') ||
        rawText.includes('میل ایجنٹ') ||
        rawText.includes('مرد کی آواز')
      ) {
        optionsRef.current.onUpdatePrefs({ voiceGender: 'male', voiceName: 'Charon' });
        optionsRef.current.onLogEvent('Voice Agent Switched', 'Male Agent (Charon) activated');
        const reply = isEnglish
          ? 'Male voice agent activated. What should I do?'
          : 'Male voice agent activate ho gaya hai. Hukum dijiye.';
        const speakUr = 'میل وائس ایجنٹ آن ہو گیا ہے۔ حکم دیجیے۔';
        appendTranscript('sentex', reply);
        optionsRef.current.onConversationTurn?.(rawText, reply, 'voice-control');
        void speakText(reply, 'Charon', 'male', speakUr);
        return true;
      }
      if (
        lower.includes('set female agent') ||
        lower.includes('female agent') ||
        lower.includes('female voice') ||
        lower.includes('ladki ki awaz') ||
        lower.includes('aurat ki awaz') ||
        rawText.includes('فیمیل ایجنٹ') ||
        rawText.includes('لڑکی کی آواز')
      ) {
        optionsRef.current.onUpdatePrefs({ voiceGender: 'female', voiceName: 'Kore' });
        optionsRef.current.onLogEvent('Voice Agent Switched', 'Female Agent (Kore) activated');
        const reply = isEnglish
          ? 'Female voice agent activated. What should I do?'
          : 'Female voice agent activate ho gaya hai. Hukum dijiye.';
        const speakUr = 'فیمیل وائس ایجنٹ آن ہو گیا ہے۔ حکم دیجیے۔';
        appendTranscript('sentex', reply);
        optionsRef.current.onConversationTurn?.(rawText, reply, 'voice-control');
        void speakText(reply, 'Kore', 'female', speakUr);
        return true;
      }
      if (
        lower.includes('roman urdu') ||
        lower.includes('urdu bolo') ||
        lower.includes('speak urdu') ||
        rawText.includes('اردو بولو')
      ) {
        optionsRef.current.onUpdatePrefs({ language: 'roman-ur' });
        const reply = 'Urdu voice aur Roman Urdu text mode active ho gaya hai. Bataiye kya kaam hai?';
        const speakUr = 'اردو وائس موڈ آن ہو گیا ہے۔ بتائیے کیا کام کرنا ہے؟';
        appendTranscript('sentex', reply);
        optionsRef.current.onConversationTurn?.(rawText, reply, 'voice-control');
        void speakText(reply, undefined, undefined, speakUr);
        return true;
      }
      if (
        lower.includes('chup') ||
        lower.includes('stop talking') ||
        lower.includes('bas karo') ||
        lower.includes('khamosh') ||
        lower.includes('be quiet') ||
        lower.includes('shut up') ||
        rawText.includes('چپ') ||
        rawText.includes('خاموش')
      ) {
        stopPlaybackQueue();
        const reply = 'Theek hai, main chup hoon.';
        const speakUr = 'ٹھیک ہے، میں خاموش ہوں۔';
        appendTranscript('sentex', reply);
        optionsRef.current.onConversationTurn?.(rawText, reply, 'voice-control');
        void speakText(reply, undefined, undefined, speakUr);
        return true;
      }
      if (lower.includes('switch to english') || lower.includes('speak english')) {
        optionsRef.current.onUpdatePrefs({ language: 'en' });
        const reply = 'English voice mode activated.';
        appendTranscript('sentex', reply);
        optionsRef.current.onConversationTurn?.(rawText, reply, 'voice-control');
        void speakText(reply);
        return true;
      }
      return false;
    },
    [appendTranscript, speakText]
  );

  const handleTurnConversation = useCallback(
    async (spokenText: string) => {
      const clean = spokenText.trim();
      if (!clean || isProcessingTurnRef.current || userStoppedRef.current) return;

      isProcessingTurnRef.current = true;
      stopRecognizerNow();
      stopUtteranceRecorderQuietly();

      try {
        appendTranscript('user', clean);

        if (applyVoiceControlCommand(clean)) {
          return;
        }

        const directResult = await optionsRef.current.onExecuteDirectCommand?.(clean);
        if (directResult?.handled) {
          if (directResult.pendingExternalUrl) {
            optionsRef.current.onPendingExternalUrl?.(directResult.pendingExternalUrl);
          }
          if (directResult.pendingConfirmation) {
            optionsRef.current.onPendingConfirmation?.(directResult.pendingConfirmation);
          }
          if (directResult.screenshotBase64) {
            optionsRef.current.onLaptopScreenshot?.(directResult.screenshotBase64);
          }
          const reply = directResult.replyText || 'Kaam mukammal ho gaya hai.';
          appendTranscript('sentex', reply);
          voiceHistoryRef.current = [
            ...voiceHistoryRef.current.slice(-8),
            { role: 'user', content: clean },
            { role: 'assistant', content: reply },
          ];
          optionsRef.current.onConversationTurn?.(clean, reply, 'instant-action', directResult.links);
          await speakText(reply, undefined, undefined, directResult.speakUrduText);
          return;
        }

        setAiThinking(true);
        const recentHistory = voiceHistoryRef.current.slice(-10);
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [...recentHistory, { role: 'user', content: clean }],
            model: optionsRef.current.selectedGeminiModel || 'gemini-3.1-flash-lite',
            mode: 'fast',
            voiceMode: true,
            language: optionsRef.current.language,
            memories: optionsRef.current.memories || [],
            notes: optionsRef.current.notes || [],
            customAssistant: optionsRef.current.customAssistant || undefined,
          }),
        });
        const data = (await res.json()) as { text?: string; modelUsed?: string; error?: string };
        const rawReply = safeErrorText(data.text || data.error, 'Ji, hukum dijiye.');
        const {
          cleanText,
          speakUrduText,
          links,
          pendingExternalUrl,
          pendingConfirmation,
          screenshotBase64,
        } = await executeAsyncActionTags(
          rawReply,
          'voice',
          optionsRef.current.permissions
        );
        if (pendingExternalUrl) {
          optionsRef.current.onPendingExternalUrl?.(pendingExternalUrl);
        }
        if (pendingConfirmation) {
          optionsRef.current.onPendingConfirmation?.(pendingConfirmation);
        }
        if (screenshotBase64) {
          optionsRef.current.onLaptopScreenshot?.(screenshotBase64);
        }
        const reply = cleanText || 'Ji, bataiye.';

        appendTranscript('sentex', reply);
        voiceHistoryRef.current = [
          ...voiceHistoryRef.current.slice(-8),
          { role: 'user', content: clean },
          { role: 'assistant', content: reply },
        ];
        optionsRef.current.onConversationTurn?.(clean, reply, data.modelUsed, links);
        setAiThinking(false);
        await speakText(reply, undefined, undefined, speakUrduText);
      } catch (err) {
        setAiThinking(false);
        const msg = safeErrorText(err, 'Voice rabta mein masla aaya hai, dubara bolein.');
        setErrorMsg(msg);
        await speakText(msg, undefined, undefined, 'وائس رابطے میں مسئلہ آیا ہے، دوبارہ بولیں۔');
      } finally {
        isProcessingTurnRef.current = false;
        resumeListening();
      }
    },
    [
      appendTranscript,
      applyVoiceControlCommand,
      resumeListening,
      speakText,
      stopRecognizerNow,
      stopUtteranceRecorderQuietly,
    ]
  );
  handleTurnConversationRef.current = handleTurnConversation;

  const startUtteranceVadMonitor = useCallback((stream: MediaStream, ctx: AudioContext) => {
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const dataArray = new Uint8Array(analyser.fftSize);

    const startFreshUtteranceRecorder = () => {
      if (typeof MediaRecorder === 'undefined' || utteranceRecRef.current) return;
      try {
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : '';
        const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        utteranceChunksRef.current = [];
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            utteranceChunksRef.current.push(ev.data);
          }
        };
        rec.onstop = async () => {
          const chunks = utteranceChunksRef.current;
          utteranceChunksRef.current = [];
          if (utteranceRecRef.current === rec) {
            utteranceRecRef.current = null;
          }
          if (
            userStoppedRef.current ||
            !activeSessionRef.current ||
            isSpeakingRef.current ||
            isProcessingTurnRef.current ||
            chunks.length === 0
          ) {
            return;
          }

          // Wait briefly so fast Web Speech API result wins if both heard the same phrase
          await new Promise((r) => setTimeout(r, 320));
          if (
            Date.now() - lastSrHandledAtRef.current < 1600 ||
            isProcessingTurnRef.current ||
            isSpeakingRef.current ||
            userStoppedRef.current
          ) {
            return;
          }

          try {
            const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
            if (blob.size < 1800) return;
            const buffer = await blob.arrayBuffer();
            const bytes = new Uint8Array(buffer);
            let binary = '';
            for (let i = 0; i < bytes.byteLength; i++) {
              binary += String.fromCharCode(bytes[i]);
            }
            const audioBase64 = btoa(binary);
            const tRes = await fetch('/api/ai/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64,
                mimeType: blob.type || 'audio/webm',
              }),
            });
            const tData = (await tRes.json()) as { transcript?: string };
            const text = (tData.transcript || '').trim();
            if (text && !/^\[?(silence|noise|inaudible)\]?$/i.test(text)) {
              await handleTurnConversationRef.current(text);
            }
          } catch {
            // ignore transient transcription failure
          }
        };
        utteranceRecRef.current = rec;
        speechStartAtRef.current = Date.now();
        lastVoiceAtRef.current = Date.now();
        rec.start(200);
      } catch {
        utteranceRecRef.current = null;
      }
    };

    vadTimerRef.current = setInterval(() => {
      if (!activeSessionRef.current || userStoppedRef.current) return;

      analyser.getByteTimeDomainData(dataArray);
      let sumSq = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const centered = (dataArray[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / dataArray.length);
      setAudioLevel(Math.min(1, rms * 5.5));

      if (isSpeakingRef.current || isProcessingTurnRef.current) {
        return;
      }

      const now = Date.now();
      if (rms > 0.010) {
        if (!utteranceRecRef.current) {
          startFreshUtteranceRecorder();
        } else {
          lastVoiceAtRef.current = now;
        }
      } else if (utteranceRecRef.current) {
        const silentMs = now - lastVoiceAtRef.current;
        const durationMs = now - speechStartAtRef.current;
        if ((silentMs > 900 && durationMs > 400) || durationMs > 14000) {
          const activeRec = utteranceRecRef.current;
          try {
            if (activeRec.state !== 'inactive') {
              activeRec.stop();
            }
          } catch {
            utteranceRecRef.current = null;
          }
        }
      }
    }, 75);
  }, []);

  const stopSession = useCallback(() => {
    userStoppedRef.current = true;
    activeSessionRef.current = false;
    isProcessingTurnRef.current = false;
    stopPlaybackQueue();
    stopRecognizerNow();
    stopUtteranceRecorderQuietly();
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setConnected(false);
    setConnecting(false);
    setAiThinking(false);
    setAudioLevel(0);
  }, [stopPlaybackQueue, stopRecognizerNow, stopUtteranceRecorderQuietly]);

  useEffect(() => {
    return () => {
      stopSession();
    };
  }, [stopSession]);

  const startSession = useCallback(async () => {
    if (connected || connecting) return;
    unlockSpeech();
    userStoppedRef.current = false;
    srDisabledRef.current = false;
    isProcessingTurnRef.current = false;
    voiceHistoryRef.current = [];
    setErrorMsg(null);
    setConnecting(true);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is not supported in this browser.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const ctx = new AudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      audioCtxRef.current = ctx;

      activeSessionRef.current = true;
      setConnecting(false);
      setConnected(true);

      startUtteranceVadMonitor(stream, ctx);
      optionsRef.current.onLogEvent(
        'Voice Session Started',
        `${optionsRef.current.voiceGender} agent (${optionsRef.current.voiceName})`
      );

      const greetDisplay =
        optionsRef.current.language === 'en'
          ? 'SENTEX online. Listening continuously.'
          : 'Assalam-o-Alaikum, SENTEX tayyar hai. Hukum dijiye.';
      const greetUrdu = 'السلام علیکم، سینٹیکس تیار ہے۔ حکم دیجیے۔';
      appendTranscript('sentex', greetDisplay);
      optionsRef.current.onConversationTurn?.('Voice Started', greetDisplay, 'sentex-voice');
      void speakText(greetDisplay, undefined, undefined, greetUrdu);
    } catch (err) {
      setErrorMsg(
        safeErrorText(
          err,
          'Microphone permission is required to start live voice conversation.'
        )
      );
      stopSession();
    }
  }, [
    appendTranscript,
    connected,
    connecting,
    speakText,
    startUtteranceVadMonitor,
    stopSession,
    unlockSpeech,
  ]);

  const toggleSession = useCallback(() => {
    if (connected || connecting) {
      stopSession();
    } else {
      void startSession();
    }
  }, [connected, connecting, startSession, stopSession]);

  // Wake word listener ("Hey SENTEX")
  useEffect(() => {
    if (!options.wakeWordEnabled || connected) return;
    const SpeechRec =
      (window as unknown as Record<string, any>).SpeechRecognition ||
      (window as unknown as Record<string, any>).webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = options.language === 'en' ? 'en-US' : 'ur-PK';
    rec.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      for (let i = 0; i < event.results.length; i++) {
        const text = event.results[i][0]?.transcript?.toLowerCase() || '';
        if (text.includes('hey sentex') || text.includes('sentex')) {
          rec.stop();
          void startSession();
          break;
        }
      }
    };
    try {
      rec.start();
    } catch {
      // ignore
    }
    return () => {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    };
  }, [options.wakeWordEnabled, options.language, connected, startSession]);

  return {
    connected,
    connecting,
    aiSpeaking,
    aiThinking,
    audioLevel,
    errorMsg,
    transcripts,
    clearTranscripts: () => setTranscripts([]),
    startSession,
    stopSession,
    toggleSession,
    speakText,
    unlockSpeech,
  };
}
