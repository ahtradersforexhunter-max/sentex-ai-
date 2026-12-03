import { useState } from 'react';
import {
  Workflow,
  BookOpen,
  Code2,
  Network,
  ShieldCheck,
  Plus,
  Play,
  Trash2,
  Upload,
  OctagonAlert,
  Sparkles,
} from 'lucide-react';
import type {
  AutomationFlow,
  KnowledgeNote,
  SecurityLog,
  WorkspaceSettings,
} from '../types/sentex';

interface OperationsHubProps {
  initialSection: 'automation' | 'knowledge' | 'developer' | 'multi_agent' | 'security';
  automations: AutomationFlow[];
  notes: KnowledgeNote[];
  logs: SecurityLog[];
  settings: WorkspaceSettings;
  onAddAutomation: (flow: Omit<AutomationFlow, 'id' | 'userId'>) => Promise<void>;
  onToggleAutomation: (id: string, enabled: boolean) => Promise<void>;
  onDeleteAutomation: (id: string) => Promise<void>;
  onRunAutomation: (flow: AutomationFlow) => Promise<void>;
  onAddNote: (note: Omit<KnowledgeNote, 'id' | 'userId'>) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  onRunPrompt: (prompt: string, mode?: 'fast' | 'balanced' | 'deep') => Promise<string>;
}

export function OperationsHub({
  initialSection,
  automations,
  notes,
  logs,
  settings,
  onAddAutomation,
  onToggleAutomation,
  onDeleteAutomation,
  onRunAutomation,
  onAddNote,
  onDeleteNote,
  onUpdateSettings,
  onRunPrompt,
}: OperationsHubProps) {
  const [section, setSection] = useState(initialSection);

  // Automation Studio state
  const [flowName, setFlowName] = useState('');
  const [triggerType, setTriggerType] = useState<AutomationFlow['triggerType']>('schedule');
  const [scheduleExpr, setScheduleExpr] = useState('09:00 Daily');
  const [flowPrompt, setFlowPrompt] = useState('');

  // Knowledge Hub state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteType, setNoteType] = useState<KnowledgeNote['docType']>('note');

  // Developer Mode state
  const [devPrompt, setDevPrompt] = useState('Create a responsive Python script to summarize CSV sales reports.');
  const [devOutput, setDevOutput] = useState('');
  const [devRunning, setDevRunning] = useState(false);

  // Multi-Agent state
  const [agentGoal, setAgentGoal] = useState('');
  const [agentPlan, setAgentPlan] = useState<{
    architect?: string;
    researcher?: string;
    operator?: string;
  }>({});
  const [agentBusy, setAgentBusy] = useState(false);

  const handleUploadDoc = (file?: File) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const detectedType: KnowledgeNote['docType'] =
      ext === 'pdf'
        ? 'pdf'
        : ext === 'csv' || ext === 'xlsx'
          ? 'excel'
          : ext === 'doc' || ext === 'docx'
            ? 'word'
            : file.type.startsWith('image/')
              ? 'image'
              : 'note';

    const reader = new FileReader();
    reader.onload = async () => {
      const raw = String(reader.result || '');
      const textBody = raw.startsWith('data:')
        ? `Uploaded binary file (${file.name}, ${Math.round(file.size / 1024)} KB). Indexed in Knowledge Hub.`
        : raw.slice(0, 18000);
      await onAddNote({
        title: file.name,
        content: textBody || 'Empty document',
        docType: detectedType,
        fileName: file.name,
      });
    };
    if (file.type.startsWith('text/') || ['md', 'csv', 'json', 'txt', 'py', 'js', 'ts'].includes(ext)) {
      reader.readAsText(file);
    } else {
      reader.readAsDataURL(file);
    }
  };

  const handleGenerateCode = async () => {
    if (!devPrompt.trim()) return;
    setDevRunning(true);
    try {
      const res = await onRunPrompt(
        `Developer Mode Request: ${devPrompt}\nProvide clean, production-ready code with clear usage steps.`,
        'deep'
      );
      setDevOutput(res);
    } finally {
      setDevRunning(false);
    }
  };

  const handleRunMultiAgent = async () => {
    if (!agentGoal.trim()) return;
    setAgentBusy(true);
    try {
      const [arch, res, ops] = await Promise.all([
        onRunPrompt(`You are SENTEX Architect Agent. Design the technical plan for: ${agentGoal}`, 'balanced'),
        onRunPrompt(`You are SENTEX Research Agent. Gather key facts, risks, and tools for: ${agentGoal}`, 'balanced'),
        onRunPrompt(`You are SENTEX File & Automation Operator. List concrete step-by-step PC/file actions for: ${agentGoal}`, 'fast'),
      ]);
      setAgentPlan({ architect: arch, researcher: res, operator: ops });
    } finally {
      setAgentBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Navigation Tabs */}
      <div className="sentex-panel rounded-2xl p-2 flex flex-wrap items-center gap-1.5">
        {[
          { id: 'automation', label: 'Automation Studio', icon: Workflow },
          { id: 'knowledge', label: 'Knowledge Hub', icon: BookOpen },
          { id: 'developer', label: 'Developer Mode', icon: Code2 },
          { id: 'multi_agent', label: 'Multi-Agent', icon: Network },
          { id: 'security', label: 'Security Center', icon: ShieldCheck },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setSection(item.id as typeof section)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                section === item.id
                  ? 'bg-[#00A3FF] text-[#020817] font-semibold'
                  : 'text-slate-300 hover:bg-sky-900/30 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. Automation Studio */}
      {section === 'automation' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-4 sentex-panel rounded-2xl p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Create Workflow Routine
            </h3>
            <input
              type="text"
              placeholder="Workflow name (e.g. Morning Brief 9 AM)"
              value={flowName}
              onChange={(e) => setFlowName(e.target.value)}
              className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as AutomationFlow['triggerType'])}
                className="rounded-lg bg-[#030B1E] border border-sky-900/60 px-2.5 py-2 text-xs text-slate-100"
              >
                <option value="schedule">Scheduled</option>
                <option value="startup">On PC Startup</option>
                <option value="voice">Voice Trigger</option>
                <option value="whatsapp">WhatsApp Trigger</option>
                <option value="manual">Manual One-Click</option>
              </select>
              <input
                type="text"
                placeholder="09:00 Daily"
                value={scheduleExpr}
                onChange={(e) => setScheduleExpr(e.target.value)}
                className="rounded-lg bg-[#030B1E] border border-sky-900/60 px-2.5 py-2 text-xs text-slate-100"
              />
            </div>
            <textarea
              rows={4}
              placeholder="Steps SENTEX should execute..."
              value={flowPrompt}
              onChange={(e) => setFlowPrompt(e.target.value)}
              className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 p-3 text-xs text-slate-100 resize-none"
            />
            <button
              onClick={async () => {
                if (!flowName.trim() || !flowPrompt.trim()) return;
                await onAddAutomation({
                  name: flowName.trim(),
                  triggerType,
                  scheduleExpr,
                  prompt: flowPrompt.trim(),
                  enabled: true,
                });
                setFlowName('');
                setFlowPrompt('');
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#00A3FF] text-[#020817] text-xs font-semibold hover:bg-[#38BDF8]"
            >
              <Plus className="w-4 h-4" />
              Save Automation Flow
            </button>
          </div>

          <div className="xl:col-span-8 sentex-panel rounded-2xl p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Active Automation Workflows
            </h3>
            {automations.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                No workflows created yet. Build your first routine on the left.
              </p>
            ) : (
              <div className="space-y-2.5">
                {automations.map((flow) => (
                  <div
                    key={flow.id}
                    className="rounded-xl bg-[#030B1E] border border-sky-900/50 p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1 flex-1 min-w-[200px]">
                      <div className="text-xs font-semibold text-white">{flow.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {flow.triggerType} · {flow.scheduleExpr || 'On demand'}
                      </div>
                      <p className="text-xs text-slate-300">{flow.prompt}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onToggleAutomation(flow.id, !flow.enabled)}
                        className={`px-2.5 py-1 rounded text-xs font-medium ${
                          flow.enabled
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {flow.enabled ? 'Enabled' : 'Paused'}
                      </button>
                      <button
                        onClick={() => onRunAutomation(flow)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[#00A3FF] text-[#020817] text-xs font-semibold"
                      >
                        <Play className="w-3 h-3" /> Run Now
                      </button>
                      <button
                        onClick={() => onDeleteAutomation(flow.id)}
                        className="p-1.5 rounded text-slate-400 hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Knowledge Hub */}
      {section === 'knowledge' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-4 sentex-panel rounded-2xl p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Add Document or Note
            </h3>
            <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-sky-700/60 hover:border-[#00A3FF] p-4 cursor-pointer bg-[#030B1E]">
              <Upload className="w-4 h-4 text-[#38BDF8]" />
              <span className="text-xs text-sky-200">Upload TXT, MD, CSV, JSON, PDF, Word</span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => handleUploadDoc(e.target.files?.[0])}
              />
            </label>
            <input
              type="text"
              placeholder="Title..."
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-slate-100"
            />
            <select
              value={noteType}
              onChange={(e) => setNoteType(e.target.value as KnowledgeNote['docType'])}
              className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 px-3 py-2 text-xs text-slate-100"
            >
              <option value="note">Knowledge Note</option>
              <option value="pdf">PDF Summary</option>
              <option value="excel">Excel / CSV Data</option>
              <option value="word">Word Document</option>
              <option value="web">Web Research</option>
            </select>
            <textarea
              rows={4}
              placeholder="Document text or insights..."
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              className="w-full rounded-lg bg-[#030B1E] border border-sky-900/60 p-3 text-xs text-slate-100 resize-none"
            />
            <button
              onClick={async () => {
                if (!noteTitle.trim() || !noteContent.trim()) return;
                await onAddNote({
                  title: noteTitle.trim(),
                  content: noteContent.trim(),
                  docType: noteType,
                });
                setNoteTitle('');
                setNoteContent('');
              }}
              className="w-full px-4 py-2 rounded-lg bg-[#00A3FF] text-[#020817] text-xs font-semibold hover:bg-[#38BDF8]"
            >
              Index in Knowledge Hub
            </button>
          </div>

          <div className="xl:col-span-8 sentex-panel rounded-2xl p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-white">
              Indexed Knowledge Base ({notes.length})
            </h3>
            {notes.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                Upload files or add notes so SENTEX can reference them automatically during chats.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                {notes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl bg-[#030B1E] border border-sky-900/50 p-3 flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-white">
                        {n.title}{' '}
                        <span className="text-[11px] font-normal text-sky-400 uppercase ml-1">
                          · {n.docType}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 line-clamp-3 whitespace-pre-wrap">
                        {n.content}
                      </p>
                    </div>
                    <button
                      onClick={() => onDeleteNote(n.id)}
                      className="p-1.5 text-slate-400 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Developer Mode */}
      {section === 'developer' && (
        <div className="sentex-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                SENTEX Developer Mode
              </h3>
              <p className="text-xs text-slate-400">
                Generate websites, Python scripts, HTML/CSS/JS modules, and automation code.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={devPrompt}
              onChange={(e) => setDevPrompt(e.target.value)}
              className="flex-1 rounded-xl bg-[#030B1E] border border-sky-900/60 px-3.5 py-2.5 text-xs text-slate-100"
            />
            <button
              onClick={handleGenerateCode}
              disabled={devRunning}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#00A3FF] text-[#020817] text-xs font-semibold hover:bg-[#38BDF8] disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              {devRunning ? 'Generating Code...' : 'Build Solution'}
            </button>
          </div>
          {devOutput && (
            <pre className="rounded-xl bg-[#030B1E] border border-sky-900/60 p-4 text-xs text-sky-100 font-mono overflow-x-auto max-h-96 whitespace-pre-wrap">
              {devOutput}
            </pre>
          )}
        </div>
      )}

      {/* 4. Multi-Agent System */}
      {section === 'multi_agent' && (
        <div className="sentex-panel rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Multi-Agent Orchestration Grid
            </h3>
            <p className="text-xs text-slate-400">
              SENTEX splits complex goals across parallel Coder, Researcher, and File Operator agents.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="Enter mission goal (e.g. Launch a weekly client reporting pipeline)..."
              value={agentGoal}
              onChange={(e) => setAgentGoal(e.target.value)}
              className="flex-1 rounded-xl bg-[#030B1E] border border-sky-900/60 px-3.5 py-2.5 text-xs text-slate-100"
            />
            <button
              onClick={handleRunMultiAgent}
              disabled={agentBusy || !agentGoal.trim()}
              className="px-5 py-2.5 rounded-xl bg-[#00A3FF] text-[#020817] text-xs font-semibold hover:bg-[#38BDF8] disabled:opacity-50 whitespace-nowrap"
            >
              {agentBusy ? 'Coordinating Agents...' : 'Deploy Multi-Agent'}
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {[
              { title: 'Architect / Coder Agent', body: agentPlan.architect },
              { title: 'Web & Research Agent', body: agentPlan.researcher },
              { title: 'PC & File Operator Agent', body: agentPlan.operator },
            ].map((card) => (
              <div
                key={card.title}
                className="rounded-xl bg-[#030B1E] border border-sky-900/60 p-3.5 space-y-2"
              >
                <h4 className="text-xs font-semibold text-[#38BDF8]">{card.title}</h4>
                <div className="text-xs text-slate-300 whitespace-pre-wrap max-h-72 overflow-y-auto">
                  {card.body || 'Waiting for mission deployment...'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Security Center */}
      {section === 'security' && (
        <div className="space-y-4">
          <div className="sentex-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Security Center &amp; Emergency Stop
              </h3>
              <p className="text-xs text-slate-400">
                Halt all autonomous PC and automation tasks immediately if needed.
              </p>
            </div>
            <button
              onClick={() =>
                onUpdateSettings({ emergencyStopActive: !settings.emergencyStopActive })
              }
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                settings.emergencyStopActive
                  ? 'bg-emerald-500 text-[#020817] hover:bg-emerald-400'
                  : 'bg-red-500 text-white hover:bg-red-400'
              }`}
            >
              <OctagonAlert className="w-4 h-4" />
              {settings.emergencyStopActive ? 'Resume SENTEX Execution' : 'EMERGENCY STOP'}
            </button>
          </div>

          <div className="sentex-panel rounded-2xl p-4 space-y-2">
            <h4 className="font-display text-sm font-semibold text-white">
              Recent Permission &amp; Activity Logs
            </h4>
            {logs.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No security events logged yet.</p>
            ) : (
              <div className="divide-y divide-sky-950/60 max-h-80 overflow-y-auto">
                {logs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-semibold text-white">{log.action}</span>
                      {log.detail && (
                        <span className="text-slate-400 ml-2">{log.detail}</span>
                      )}
                    </div>
                    <span className="font-mono-tabular text-[11px] uppercase text-sky-300 shrink-0">
                      {log.category} · {log.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
