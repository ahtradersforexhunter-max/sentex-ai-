import { Mic, MicOff, Trash2, Radio } from 'lucide-react';
import { BrainCoreSphere } from './BrainCoreSphere';
import type { VoiceTranscriptEntry } from '../hooks/useSentexVoice';

export type { VoiceTranscriptEntry };

export interface SharedVoiceController {
  connected: boolean;
  connecting: boolean;
  aiSpeaking: boolean;
  aiThinking: boolean;
  audioLevel: number;
  errorMsg: string | null;
  transcripts: VoiceTranscriptEntry[];
  clearTranscripts: () => void;
  startSession: () => Promise<void> | void;
  stopSession: () => void;
  toggleSession: () => void;
}

interface VoiceStudioProps {
  voiceGender: 'male' | 'female';
  language: 'en' | 'ur' | 'roman-ur';
  wakeWordEnabled: boolean;
  onUpdatePrefs: (patch: {
    voiceGender?: 'male' | 'female';
    voiceName?: string;
    voiceSpeed?: number;
    language?: 'en' | 'ur' | 'roman-ur';
    wakeWordEnabled?: boolean;
  }) => void;
  voice: SharedVoiceController;
}

export function VoiceStudio({
  voiceGender,
  wakeWordEnabled,
  onUpdatePrefs,
  voice,
}: VoiceStudioProps) {
  const {
    connected,
    connecting,
    aiSpeaking,
    aiThinking,
    audioLevel,
    errorMsg,
    transcripts,
    clearTranscripts,
    startSession,
    stopSession,
  } = voice;

  return (
    <div className="space-y-4">
      <div className="sentex-panel rounded-2xl p-5 flex flex-col items-center justify-between gap-4">
        <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-display font-semibold tracking-wider text-sky-300 uppercase">
              SENTEX Voice Core
            </span>
            <span className="text-slate-400">
              · {voiceGender === 'male' ? 'Male Agent' : 'Female Agent'} · All Languages
            </span>
          </div>

          <button
            onClick={() => onUpdatePrefs({ wakeWordEnabled: !wakeWordEnabled })}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
              wakeWordEnabled
                ? 'bg-[#00A3FF]/20 border-[#00A3FF] text-sky-200'
                : 'bg-[#030B1E] border-sky-900/60 text-slate-400'
            }`}
          >
            <Radio className="w-3 h-3" />
            {wakeWordEnabled ? 'Hey SENTEX Active' : 'Enable Hey SENTEX'}
          </button>
        </div>

        <BrainCoreSphere
          status={
            connected
              ? aiSpeaking
                ? 'speaking'
                : aiThinking
                  ? 'thinking'
                  : 'listening'
              : connecting
                ? 'thinking'
                : 'online'
          }
          audioLevel={audioLevel}
          size={196}
        />

        <div className="text-center space-y-1 max-w-md">
          <div className="font-display text-lg font-semibold tracking-widest text-white">
            S E N T E X · VOICE
          </div>
          {connected && (
            <div className="text-xs text-[#38BDF8]">
              {aiSpeaking
                ? 'Speaking reply aloud...'
                : aiThinking
                  ? 'Thinking...'
                  : 'Listening in any language...'}
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="w-full max-w-lg rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-300 text-center">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2.5 w-full max-w-lg">
          {!connected ? (
            <button
              onClick={() => startSession()}
              disabled={connecting}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#00A3FF] hover:bg-[#38BDF8] text-[#020817] font-semibold text-sm transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <Mic className="w-4 h-4" />
              {connecting ? 'Connecting Voice...' : 'Start Voice Conversation'}
            </button>
          ) : (
            <button
              onClick={stopSession}
              className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-red-500 hover:bg-red-400 text-white font-semibold text-sm transition-colors whitespace-nowrap"
            >
              <MicOff className="w-4 h-4" />
              Stop Voice Conversation
            </button>
          )}
        </div>
      </div>

      {/* Live Voice Conversation History */}
      <div className="sentex-panel rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-white">
            Voice Conversation History
          </h3>
          {transcripts.length > 0 && (
            <button
              onClick={clearTranscripts}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-red-300 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Transcript
            </button>
          )}
        </div>

        {transcripts.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">
            Start a voice session to talk with SENTEX in any language. Spoken replies play aloud automatically.
          </p>
        ) : (
          <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
            {transcripts.map((t) => (
              <div
                key={t.id}
                className={`rounded-xl px-3 py-2 text-xs flex items-start justify-between gap-3 ${
                  t.speaker === 'user'
                    ? 'bg-[#071A3D] border border-sky-800/40 text-slate-100'
                    : 'bg-[#041028] border border-sky-500/30 text-sky-100'
                }`}
              >
                <div>
                  <span className="font-semibold text-[#38BDF8] mr-2">
                    {t.speaker === 'user' ? 'You:' : 'SENTEX:'}
                  </span>
                  <span>{t.text}</span>
                </div>
                <span className="font-mono-tabular text-[11px] text-slate-500 shrink-0">
                  {t.time}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
