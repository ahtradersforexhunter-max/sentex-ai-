import { useEffect, useState } from 'react';
import {
  Bot,
  Cpu,
  MessageSquare,
  Shield,
  Sliders,
  Volume2,
  FolderLock,
  Globe,
  Image as ImageIcon,
  Brain,
  Workflow,
  Keyboard,
  DatabaseBackup,
  Palette,
  CheckCircle2,
  RefreshCw,
  Trash2,
  PlugZap,
  Send,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import type {
  CustomAssistant,
  DynamicGeminiModel,
  SettingsSection,
  UserProfile,
  WorkspaceSettings,
} from '../types/sentex';
import { VoiceStudio, type SharedVoiceController } from './VoiceStudio';

interface SettingsCenterProps {
  initialSection?: SettingsSection;
  profile: UserProfile;
  settings: WorkspaceSettings;
  assistants: CustomAssistant[];
  selectedGeminiModel: string;
  onSelectGeminiModel: (modelId: string) => void;
  dynamicGeminiModels: DynamicGeminiModel[];
  loadingGeminiModels: boolean;
  geminiModelsError: string | null;
  onRefreshGeminiModels: () => void;
  onUpdateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  onCreateAssistant: (assistant: {
    name: string;
    providerName: string;
    modelId: string;
    baseUrl: string;
    modelType: CustomAssistant['modelType'];
    apiKey: string;
  }) => Promise<void>;
  onActivateAssistant: (id: string | null) => Promise<void>;
  onDeleteAssistant: (id: string) => Promise<void>;
  onSendWhatsAppCommand: (senderNumber: string, text: string) => Promise<void>;
  onExportBackup: () => void;
  onLogEvent: (action: string, detail: string) => void;
  voice: SharedVoiceController;
}

const SECTION_NAV: Array<{
  id: SettingsSection;
  label: string;
  icon: typeof Sliders;
}> = [
  { id: 'general', label: '1. General Settings', icon: Sliders },
  { id: 'create_assistant', label: '2. Create Your Assistant', icon: Bot },
  { id: 'model_manager', label: '3. AI Model Manager', icon: Cpu },
  { id: 'gemini_models', label: '4. Gemini Models (Live API)', icon: PlugZap },
  { id: 'api_providers', label: '5. API Providers', icon: Globe },
  { id: 'voice_settings', label: '6. Voice Settings', icon: Volume2 },
  { id: 'connect_whatsapp', label: '7. Connect WhatsApp', icon: MessageSquare },
  { id: 'computer_permissions', label: '8. Computer Permissions', icon: Shield },
  { id: 'browser_permissions', label: '9. Browser Permissions', icon: Globe },
  { id: 'gallery_permissions', label: '10. Gallery & Media', icon: ImageIcon },
  { id: 'memory_management', label: '11. Memory Management', icon: Brain },
  { id: 'automation_settings', label: '12. Automation Settings', icon: Workflow },
  { id: 'security_privacy', label: '13. Security & Privacy', icon: FolderLock },
  { id: 'keyboard_shortcuts', label: '14. Keyboard Shortcuts', icon: Keyboard },
  { id: 'backup_restore', label: '15. Backup & Restore', icon: DatabaseBackup },
  { id: 'appearance_themes', label: '16. Appearance & Themes', icon: Palette },
];

export function SettingsCenter({
  initialSection = 'create_assistant',
  profile,
  settings,
  assistants,
  selectedGeminiModel,
  onSelectGeminiModel,
  dynamicGeminiModels,
  loadingGeminiModels,
  geminiModelsError,
  onRefreshGeminiModels,
  onUpdateProfile,
  onUpdateSettings,
  onCreateAssistant,
  onActivateAssistant,
  onDeleteAssistant,
  onSendWhatsAppCommand,
  onExportBackup,
  onLogEvent,
  voice,
}: SettingsCenterProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>(initialSection);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  // Create Your Assistant form state
  const [asstName, setAsstName] = useState('');
  const [providerName, setProviderName] = useState('OpenAI Compatible');
  const [modelId, setModelId] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [modelType, setModelType] = useState<CustomAssistant['modelType']>('chat');
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [savingAsst, setSavingAsst] = useState(false);

  // WhatsApp Simple Setup (No OTP) state
  const trustedNumbers = settings.whatsappTrustedNumbers || [];
  const monitoringEnabled = Boolean(settings.whatsappMonitoringEnabled);
  const [waNumberInput, setWaNumberInput] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [waInfo, setWaInfo] = useState<string | null>(null);
  const [waError, setWaError] = useState<string | null>(null);
  const [waBusy, setWaBusy] = useState(false);
  const [waTestSender, setWaTestSender] = useState(trustedNumbers[0] || '');
  const [waCommandInput, setWaCommandInput] = useState('');

  useEffect(() => {
    if (!waTestSender && trustedNumbers.length > 0) {
      setWaTestSender(trustedNumbers[0]);
    }
  }, [trustedNumbers, waTestSender]);

  const activeCustom = assistants.find((a) => a.isActive);

  const handleTestConnection = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/custom-ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, modelId, apiKey }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      setTestResult({
        ok: Boolean(data.ok),
        msg: data.ok ? data.message || 'Connection verified!' : data.error || 'Connection failed',
      });
    } catch (err) {
      setTestResult({
        ok: false,
        msg: err instanceof Error ? err.message : 'Test request failed',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!asstName.trim() || !modelId.trim() || !baseUrl.trim()) return;
    setSavingAsst(true);
    try {
      await onCreateAssistant({
        name: asstName.trim(),
        providerName: providerName.trim(),
        modelId: modelId.trim(),
        baseUrl: baseUrl.trim(),
        modelType,
        apiKey: apiKey.trim(),
      });
      setAsstName('');
      setModelId('');
      setApiKey('');
      setTestResult({ ok: true, msg: 'Custom assistant created and activated.' });
    } finally {
      setSavingAsst(false);
    }
  };

  const normalizeWaNumber = (raw: string): string => {
    const trimmed = raw.trim();
    const digits = trimmed.replace(/\D/g, '');
    if (!digits) return '';
    return `+${digits}`;
  };

  const handleSaveTrustedNumber = async () => {
    setWaError(null);
    setWaInfo(null);
    const normalized = normalizeWaNumber(waNumberInput);
    if (!normalized || normalized.length < 7 || normalized.length > 18) {
      setWaError('Please enter a valid WhatsApp number (e.g. +923001234567).');
      return;
    }
    if (trustedNumbers.includes(normalized)) {
      setWaError('This WhatsApp number is already saved in Trusted Numbers.');
      return;
    }
    const nextList = [...trustedNumbers, normalized];
    setWaBusy(true);
    try {
      await onUpdateSettings({
        whatsappTrustedNumbers: nextList,
        whatsappConnected: nextList.length > 0 && monitoringEnabled,
        whatsappPhone: nextList[0] || '',
      });
      setWaNumberInput('');
      setWaTestSender(normalized);
      setWaInfo(`${normalized} saved to Trusted Numbers.`);
      onLogEvent('WhatsApp Trusted Number Added', normalized);
    } finally {
      setWaBusy(false);
    }
  };

  const handleSaveEditedNumber = async (index: number) => {
    setWaError(null);
    setWaInfo(null);
    const normalized = normalizeWaNumber(editingValue);
    if (!normalized || normalized.length < 7 || normalized.length > 18) {
      setWaError('Please enter a valid WhatsApp number.');
      return;
    }
    const nextList = trustedNumbers.map((n, i) => (i === index ? normalized : n));
    setWaBusy(true);
    try {
      await onUpdateSettings({
        whatsappTrustedNumbers: Array.from(new Set(nextList)),
        whatsappPhone: nextList[0] || '',
      });
      setEditingIndex(null);
      setEditingValue('');
      setWaInfo(`Updated trusted number to ${normalized}.`);
      onLogEvent('WhatsApp Trusted Number Updated', normalized);
    } finally {
      setWaBusy(false);
    }
  };

  const handleRemoveTrustedNumber = async (index: number) => {
    setWaError(null);
    setWaInfo(null);
    const removed = trustedNumbers[index];
    const nextList = trustedNumbers.filter((_, i) => i !== index);
    setWaBusy(true);
    try {
      await onUpdateSettings({
        whatsappTrustedNumbers: nextList,
        whatsappConnected: nextList.length > 0 && monitoringEnabled,
        whatsappPhone: nextList[0] || '',
      });
      setWaInfo(`${removed} removed from Trusted Numbers.`);
      onLogEvent('WhatsApp Trusted Number Removed', removed);
    } finally {
      setWaBusy(false);
    }
  };

  const handleToggleCommandMonitoring = async () => {
    const nextState = !monitoringEnabled;
    setWaError(null);
    setWaInfo(null);
    setWaBusy(true);
    try {
      await onUpdateSettings({
        whatsappMonitoringEnabled: nextState,
        whatsappConnected: trustedNumbers.length > 0 && nextState,
      });
      setWaInfo(
        nextState
          ? 'Command Monitoring is now ON. Only saved Trusted Numbers can trigger SENTEX commands.'
          : 'Command Monitoring turned OFF.'
      );
      onLogEvent('WhatsApp Command Monitoring', nextState ? 'ON' : 'OFF');
    } finally {
      setWaBusy(false);
    }
  };

  const handleTestIncomingCommand = async () => {
    setWaError(null);
    setWaInfo(null);
    if (!waCommandInput.trim()) return;
    setWaBusy(true);
    try {
      const res = await fetch('/api/whatsapp/incoming-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderNumber: waTestSender,
          messageText: waCommandInput,
          trustedNumbers,
          monitoringEnabled,
        }),
      });
      const data = (await res.json()) as {
        allowed?: boolean;
        senderNumber?: string;
        command?: string;
        error?: string;
      };
      if (!res.ok || !data.allowed) {
        setWaError(data.error || 'Command blocked by SENTEX Trusted Numbers policy.');
        onLogEvent('WhatsApp Command Blocked', `${waTestSender || 'unknown'}: ${data.error || 'Denied'}`);
        return;
      }
      await onSendWhatsAppCommand(data.senderNumber || waTestSender, data.command || waCommandInput);
      setWaInfo(`Executed command from trusted sender ${data.senderNumber}.`);
      setWaCommandInput('');
    } catch (err) {
      setWaError(err instanceof Error ? err.message : 'Failed to test command.');
    } finally {
      setWaBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Left 16-Section Settings Index */}
      <div className="xl:col-span-4 sentex-panel rounded-2xl p-3 space-y-1 max-h-[720px] overflow-y-auto">
        <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-400">
          SENTEX System Configuration
        </div>
        {SECTION_NAV.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveSection(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-left transition-colors ${
                active
                  ? 'bg-[#00A3FF]/20 border border-[#00A3FF]/70 text-white font-semibold'
                  : 'text-slate-300 hover:bg-sky-900/25 border border-transparent'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#38BDF8]' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Right Active Settings Panel */}
      <div className="xl:col-span-8 sentex-panel rounded-2xl p-5 space-y-5">
        {/* 1. General Settings */}
        {activeSection === 'general' && (
          <div className="space-y-4">
            <h3 className="font-display text-base font-semibold text-white">General Settings</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-300">Operator Display Name</label>
                <input
                  value={profile.displayName}
                  onChange={(e) => onUpdateProfile({ displayName: e.target.value })}
                  className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-300">Workspace Name</label>
                <input
                  value={profile.workspaceName || 'LOCAL WORKSPACE'}
                  onChange={(e) => onUpdateProfile({ workspaceName: e.target.value })}
                  className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <p className="text-xs text-slate-400">
              Active Assistant Engine:{' '}
              <span className="text-[#38BDF8] font-medium">
                {activeCustom
                  ? `${activeCustom.name} (${activeCustom.providerName} · ${activeCustom.modelId})`
                  : 'Built-in SENTEX Gemini Engine (Default)'}
              </span>
            </p>
          </div>
        )}

        {/* 2. Create Your Assistant */}
        {activeSection === 'create_assistant' && (
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Create Your Assistant — Custom AI Models
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Built-in Gemini is active by default. Adding a custom assistant activates it automatically; removing all custom assistants restores default Gemini.
              </p>
            </div>

            <form onSubmit={handleSaveAssistant} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Assistant Name</label>
                  <input
                    required
                    placeholder="e.g. SENTEX Coder Pro"
                    value={asstName}
                    onChange={(e) => setAsstName(e.target.value)}
                    className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Provider Name</label>
                  <input
                    required
                    placeholder="e.g. OpenAI, Groq, OpenRouter, Ollama"
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                    className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Model ID</label>
                  <input
                    required
                    placeholder="e.g. gpt-4o, llama-3.3-70b-versatile"
                    value={modelId}
                    onChange={(e) => setModelId(e.target.value)}
                    className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Model Type</label>
                  <select
                    value={modelType}
                    onChange={(e) => setModelType(e.target.value as CustomAssistant['modelType'])}
                    className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
                  >
                    <option value="chat">Chat &amp; Assistant</option>
                    <option value="reasoning">Deep Reasoning</option>
                    <option value="coding">Developer &amp; Coding</option>
                    <option value="vision">Vision &amp; Multimodal</option>
                    <option value="voice">Voice / Audio</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Provider Base URL</label>
                  <input
                    required
                    placeholder="https://api.openai.com/v1"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-300">Provider API Key (Encrypted on Server)</label>
                  <input
                    type="password"
                    placeholder="sk-..."
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              {testResult && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs ${
                    testResult.ok
                      ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-200'
                      : 'bg-red-500/15 border border-red-500/30 text-red-200'
                  }`}
                >
                  {testResult.msg}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testingConn || !baseUrl || !modelId}
                  className="px-4 py-2 rounded-lg border border-sky-600/60 bg-[#030B1E] hover:border-[#00A3FF] text-xs font-medium text-sky-200 disabled:opacity-50"
                >
                  {testingConn ? 'Testing...' : 'Test Connection'}
                </button>
                <button
                  type="submit"
                  disabled={savingAsst || !asstName || !modelId}
                  className="px-4 py-2 rounded-lg bg-[#00A3FF] hover:bg-[#38BDF8] text-[#020817] text-xs font-semibold disabled:opacity-50"
                >
                  {savingAsst ? 'Saving...' : 'Create & Set as Active Assistant'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* 3. AI Model Manager */}
        {activeSection === 'model_manager' && (
          <div className="space-y-4">
            <h3 className="font-display text-base font-semibold text-white">
              AI Model Manager &amp; Switching
            </h3>

            {/* Default Gemini Card */}
            <div
              className={`rounded-xl p-4 border space-y-3 ${
                !activeCustom
                  ? 'bg-[#061D46] border-[#00A3FF]'
                  : 'bg-[#030B1E] border-sky-900/50'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-white">
                    SENTEX Built-in Gemini (Default)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Active Model: <span className="text-[#38BDF8] font-mono">{selectedGeminiModel}</span> · Auto 503 fallback enabled
                  </div>
                </div>
                {!activeCustom ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4" /> Active
                  </span>
                ) : (
                  <button
                    onClick={() => onActivateAssistant(null)}
                    className="px-3 py-1.5 rounded-lg bg-[#00A3FF] text-[#020817] text-xs font-semibold"
                  >
                    Switch to Gemini
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
                  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite' },
                  { id: 'gemini-4-neon', label: 'Gemini 4 Neon' },
                  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
                ].map((gm) => {
                  const isPicked = selectedGeminiModel === gm.id;
                  return (
                    <button
                      key={gm.id}
                      onClick={() => {
                        onSelectGeminiModel(gm.id);
                        if (activeCustom) {
                          onActivateAssistant(null);
                        }
                      }}
                      className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                        isPicked && !activeCustom
                          ? 'bg-[#00A3FF]/20 border-[#00A3FF] text-white'
                          : 'bg-[#030B1E] border-sky-900/60 text-slate-300 hover:border-sky-600'
                      }`}
                    >
                      <div className="text-[11px] font-semibold truncate">{gm.label}</div>
                      <div className="text-[10px] font-mono text-sky-400 truncate">{gm.id}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {assistants.length === 0 ? (
              <p className="text-xs text-slate-400">
                No custom assistants added yet. Use &ldquo;Create Your Assistant&rdquo; to connect external AI providers.
              </p>
            ) : (
              <div className="space-y-2.5">
                {assistants.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-xl p-3.5 border flex flex-wrap items-center justify-between gap-3 ${
                      a.isActive
                        ? 'bg-[#061D46] border-[#00A3FF]'
                        : 'bg-[#030B1E] border-sky-900/50'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {a.name}{' '}
                        <span className="text-[11px] font-normal text-sky-300">
                          · {a.providerName}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {a.modelId} · {a.modelType} {a.keyHint ? `· Key ${a.keyHint}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {a.isActive ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                          <CheckCircle2 className="w-4 h-4" /> Active
                        </span>
                      ) : (
                        <button
                          onClick={() => onActivateAssistant(a.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#00A3FF] text-[#020817] text-xs font-semibold"
                        >
                          Set Active
                        </button>
                      )}
                      <button
                        onClick={() => onDeleteAssistant(a.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-red-400"
                        title="Remove custom model"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 4. Gemini Models (Dynamically Loaded from Google API) */}
        {activeSection === 'gemini_models' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Gemini Models (Live Google API Catalog)
                </h3>
                <p className="text-xs text-slate-400">
                  Loaded dynamically from Google Gemini API via server endpoint — new releases appear automatically.
                </p>
              </div>
              <button
                onClick={onRefreshGeminiModels}
                disabled={loadingGeminiModels}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-600/50 bg-[#030B1E] text-xs text-sky-200 hover:border-[#00A3FF]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingGeminiModels ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {geminiModelsError && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200">
                {geminiModelsError}
              </div>
            )}

            <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
              {dynamicGeminiModels.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl bg-[#030B1E] border border-sky-900/50 p-3 flex items-start justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-white">{m.displayName}</div>
                    <div className="font-mono text-[11px] text-[#38BDF8]">{m.id}</div>
                    {m.description && (
                      <p className="text-[11px] text-slate-400 line-clamp-2">{m.description}</p>
                    )}
                  </div>
                </div>
              ))}
              {!loadingGeminiModels && dynamicGeminiModels.length === 0 && !geminiModelsError && (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Click Refresh to query live Gemini models from Google API.
                </p>
              )}
            </div>
          </div>
        )}

        {/* 5. API Providers */}
        {activeSection === 'api_providers' && (
          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-white">
              Supported AI Provider Templates
            </h3>
            <p className="text-xs text-slate-400">
              Click any provider preset to pre-fill Create Your Assistant with its base URL.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { name: 'OpenAI', url: 'https://api.openai.com/v1', model: 'gpt-4o' },
                { name: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
                { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-3.7-sonnet' },
                { name: 'Together AI', url: 'https://api.together.xyz/v1', model: 'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo' },
              ].map((p) => (
                <button
                  key={p.name}
                  onClick={() => {
                    setProviderName(p.name);
                    setBaseUrl(p.url);
                    setModelId(p.model);
                    setActiveSection('create_assistant');
                  }}
                  className="rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] p-3.5 text-left transition-colors"
                >
                  <div className="text-xs font-semibold text-white">{p.name}</div>
                  <div className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                    {p.url}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 6. Voice Settings */}
        {activeSection === 'voice_settings' && (
          <VoiceStudio
            voiceGender={profile.voiceGender}
            language={profile.language}
            wakeWordEnabled={Boolean(profile.wakeWordEnabled)}
            onUpdatePrefs={(patch) => onUpdateProfile(patch)}
            voice={voice}
          />
        )}

        {/* 7. Connect WhatsApp — Simple Setup (No OTP / Trusted Numbers + Command Monitoring) */}
        {activeSection === 'connect_whatsapp' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Connect WhatsApp
                </h3>
                <p className="text-xs text-[#38BDF8] mt-0.5">Simple Setup</p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                  monitoringEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800/70 border-slate-700 text-slate-300'
                }`}
              >
                Command Monitoring: {monitoringEnabled ? 'ON' : 'OFF'}
              </span>
            </div>

            {waError && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-200">
                {waError}
              </div>
            )}
            {waInfo && (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-200">
                {waInfo}
              </div>
            )}

            {/* Step 1: Enter Number & Save Number */}
            <div className="rounded-xl bg-[#030B1E] border border-sky-900/60 p-4 space-y-2.5">
              <label className="block text-xs font-semibold text-white">
                Enter Your WhatsApp Number
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="tel"
                  placeholder="+923001234567"
                  value={waNumberInput}
                  onChange={(e) => setWaNumberInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveTrustedNumber();
                    }
                  }}
                  className="flex-1 rounded-lg bg-[#05122C] border border-sky-800/60 px-3 py-2 text-xs text-white"
                />
                <button
                  onClick={handleSaveTrustedNumber}
                  disabled={waBusy || !waNumberInput.trim()}
                  className="px-4 py-2 rounded-lg bg-[#00A3FF] text-[#020817] text-xs font-semibold hover:bg-[#38BDF8] disabled:opacity-50 whitespace-nowrap"
                >
                  Save Number
                </button>
              </div>
            </div>

            {/* Step 2: Trusted Numbers List (Editable & Removable) */}
            <div className="rounded-xl bg-[#030B1E] border border-sky-900/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-white">
                  Trusted Numbers ({trustedNumbers.length})
                </div>
                <span className="text-[11px] text-slate-400">
                  Only saved trusted numbers can send commands
                </span>
              </div>

              {trustedNumbers.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  No trusted WhatsApp numbers saved yet. Enter a number above and press Save Number.
                </p>
              ) : (
                <div className="space-y-2">
                  {trustedNumbers.map((num, idx) => (
                    <div
                      key={`${num}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#05122C] border border-sky-800/50 px-3 py-2"
                    >
                      {editingIndex === idx ? (
                        <div className="flex flex-1 items-center gap-2">
                          <input
                            type="tel"
                            value={editingValue}
                            onChange={(e) => setEditingValue(e.target.value)}
                            className="flex-1 rounded bg-[#030B1E] border border-[#00A3FF] px-2.5 py-1 text-xs text-white font-mono"
                          />
                          <button
                            onClick={() => handleSaveEditedNumber(idx)}
                            disabled={waBusy}
                            className="p-1.5 rounded bg-emerald-500 text-[#020817] hover:bg-emerald-400"
                            title="Save edit"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setEditingIndex(null);
                              setEditingValue('');
                            }}
                            className="p-1.5 rounded bg-slate-800 text-slate-300 hover:text-white"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="font-mono text-xs text-sky-100">{num}</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => {
                                setEditingIndex(idx);
                                setEditingValue(num);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#030B1E] border border-sky-800/60 text-[11px] text-sky-200 hover:border-[#00A3FF]"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                            <button
                              onClick={() => handleRemoveTrustedNumber(idx)}
                              disabled={waBusy}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#030B1E] border border-red-900/50 text-[11px] text-red-300 hover:border-red-500"
                            >
                              <Trash2 className="w-3 h-3" /> Remove
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Step 3: Command Monitoring ON / OFF */}
            <div className="rounded-xl bg-[#030B1E] border border-sky-900/60 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-white">Command Monitoring</div>
                <div className="text-[11px] text-slate-400">
                  When ON, incoming messages from saved Trusted Numbers execute SENTEX commands.
                </div>
              </div>
              <button
                onClick={handleToggleCommandMonitoring}
                disabled={waBusy}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  monitoringEnabled
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-[#020817]'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-sky-900/60'
                }`}
              >
                {monitoringEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="rounded-xl bg-sky-950/30 border border-sky-800/40 px-3.5 py-2.5 text-[11px] text-slate-300">
              Saving a number adds it to SENTEX&apos;s Trusted Numbers without OTP. Live delivery of external WhatsApp messages separately requires an active WhatsApp session or Cloud API integration.
            </div>

            {/* Trusted Sender Command Tester */}
            <div className="rounded-xl bg-[#030B1E] border border-sky-900/60 p-4 space-y-2.5">
              <div className="text-xs font-semibold text-white">
                Send WhatsApp Command (Trusted Sender Gate)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="tel"
                  placeholder="Sender number (+92300...)"
                  value={waTestSender}
                  onChange={(e) => setWaTestSender(e.target.value)}
                  className="rounded-lg bg-[#05122C] border border-sky-800/60 px-3 py-2 text-xs text-white font-mono"
                />
                <input
                  placeholder="Enter command for SENTEX..."
                  value={waCommandInput}
                  onChange={(e) => setWaCommandInput(e.target.value)}
                  className="sm:col-span-2 rounded-lg bg-[#05122C] border border-sky-800/60 px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                onClick={handleTestIncomingCommand}
                disabled={waBusy || !waCommandInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00A3FF] hover:bg-[#38BDF8] text-[#020817] text-xs font-semibold disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> Execute WhatsApp Command
              </button>
            </div>
          </div>
        )}

        {/* 8, 9, 10, 13: Permissions & Security */}
        {(activeSection === 'computer_permissions' ||
          activeSection === 'browser_permissions' ||
          activeSection === 'gallery_permissions' ||
          activeSection === 'security_privacy') && (
          <div className="space-y-4">
            <h3 className="font-display text-base font-semibold text-white">
              PC, Browser, Gallery &amp; Security Permissions
            </h3>

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-300">PC Access Level</label>
              <select
                value={settings.pcControlLevel}
                onChange={(e) =>
                  onUpdateSettings({
                    pcControlLevel: e.target.value as WorkspaceSettings['pcControlLevel'],
                  })
                }
                className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-white"
              >
                <option value="routine_auto_sensitive_approval">
                  Automatic routine tasks, sensitive actions require approval (Recommended)
                </option>
                <option value="per_feature">Individual permission per feature</option>
                <option value="full_with_confirmation">
                  Full access with sensitive-action confirmation
                </option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                { key: 'allowMouseKeyboard', label: 'Mouse & Keyboard Control' },
                { key: 'allowFileManager', label: 'File Manager (Create/Edit/Organize)' },
                { key: 'allowBrowserControl', label: 'Browser Control & Web Automation' },
                { key: 'allowGalleryAccess', label: 'Gallery & Photos/Videos Access' },
                { key: 'allowTerminalExec', label: 'Terminal & Command Execution' },
                { key: 'requireDeleteApproval', label: 'Require Confirmation Before Delete' },
              ].map((perm) => {
                const k = perm.key as keyof WorkspaceSettings;
                const val = Boolean(settings[k]);
                return (
                  <label
                    key={perm.key}
                    className="flex items-center justify-between p-3 rounded-xl bg-[#030B1E] border border-sky-900/50 cursor-pointer"
                  >
                    <span className="text-xs text-slate-200">{perm.label}</span>
                    <input
                      type="checkbox"
                      checked={val}
                      onChange={(e) => onUpdateSettings({ [k]: e.target.checked })}
                      className="accent-[#00A3FF]"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* 11, 12, 14, 15, 16: Remaining structured panels */}
        {activeSection === 'memory_management' && (
          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-white">Memory Management</h3>
            <p className="text-xs text-slate-300">
              SENTEX automatically injects pinned and recent memories into Gemini prompts and detects phrases like &ldquo;Remember this&rdquo; or &ldquo;yaad rakhna&rdquo;.
            </p>
            <button
              onClick={onExportBackup}
              className="px-4 py-2 rounded-lg bg-[#00A3FF] text-[#020817] text-xs font-semibold"
            >
              Export All Memories &amp; Workspace Data
            </button>
          </div>
        )}

        {activeSection === 'automation_settings' && (
          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-white">Automation Settings</h3>
            <p className="text-xs text-slate-300">
              Scheduled routines and startup tasks respect Emergency Stop and sensitive action confirmation rules.
            </p>
          </div>
        )}

        {activeSection === 'keyboard_shortcuts' && (
          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-white">Keyboard Shortcuts</h3>
            <div className="divide-y divide-sky-950/60 text-xs">
              {[
                ['Ctrl + K', 'Open SENTEX Command Palette'],
                ['Ctrl + Enter', 'Send Prompt in Chat'],
                ['Shift + Enter', 'Insert New Line in Chat'],
                ['Alt + V', 'Open Voice Conversation Studio'],
              ].map(([key, desc]) => (
                <div key={key} className="py-2.5 flex justify-between">
                  <span className="text-slate-300">{desc}</span>
                  <kbd className="font-mono px-2 py-0.5 rounded bg-[#030B1E] border border-sky-800 text-sky-300">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeSection === 'backup_restore' && (
          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-white">Backup &amp; Restore</h3>
            <p className="text-xs text-slate-300">
              Download a full JSON snapshot of your SENTEX memories, custom assistants, tasks, automations, and notes.
            </p>
            <button
              onClick={onExportBackup}
              className="px-4 py-2 rounded-lg bg-[#00A3FF] text-[#020817] text-xs font-semibold"
            >
              Download Complete Backup (.json)
            </button>
          </div>
        )}

        {activeSection === 'appearance_themes' && (
          <div className="space-y-3">
            <h3 className="font-display text-base font-semibold text-white">Appearance &amp; Themes</h3>
            <p className="text-xs text-slate-300">
              Official SENTEX v2.0 Electric Blue &amp; Deep Cosmic Navy neural theme active.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
