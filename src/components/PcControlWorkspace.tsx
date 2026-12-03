import { useCallback, useEffect, useState } from 'react';
import {
  Folder,
  FileText,
  Plus,
  FolderPlus,
  Trash2,
  Download,
  RefreshCw,
  ArrowUp,
  Monitor,
  FileSpreadsheet,
  Globe,
  ShieldAlert,
  Terminal,
  Save,
  Copy,
  Check,
  Laptop,
  Camera,
  ExternalLink,
  HardDrive,
} from 'lucide-react';
import type { TaskRecord, WorkspaceSettings } from '../types/sentex';
import {
  callLocalLaptopAgent,
  checkLocalLaptopAgent,
  type LaptopAgentHealth,
  type PendingLaptopConfirmation,
} from '../lib/commandExecutor';

interface WorkspaceEntry {
  name: string;
  path: string;
  type: 'folder' | 'file';
  size: number;
  updatedAt?: string;
}

interface PcControlWorkspaceProps {
  settings: WorkspaceSettings;
  laptopHealth?: LaptopAgentHealth;
  onRefreshLaptopHealth?: () => Promise<LaptopAgentHealth | void>;
  externalScreenshot?: string | null;
  onRequestSensitiveAction?: (conf: PendingLaptopConfirmation) => Promise<void>;
  onDispatchCommand: (
    title: string,
    command: string,
    actionType: TaskRecord['actionType'],
    requiresApproval: boolean
  ) => Promise<string | void>;
  onLogEvent: (
    action: string,
    detail: string,
    status?: 'allowed' | 'blocked' | 'approved' | 'executed'
  ) => void;
}

const LAPTOP_BRIDGE_CMD = 'python sentex_pc_agent.py';

function joinTargetPath(baseDir: string, name: string, isLaptop: boolean): string {
  const cleanName = name.trim();
  if (!baseDir) return cleanName;
  if (isLaptop && baseDir.includes('\\')) {
    return `${baseDir.replace(/\\+$/, '')}\\${cleanName}`;
  }
  return `${baseDir.replace(/\/+$/, '')}/${cleanName}`;
}

function getParentDirectory(dirPath: string): string {
  if (!dirPath) return '';
  const trimmed = dirPath.replace(/[\\/]+$/, '');
  const lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (lastSlash <= 0) return '';
  const parent = trimmed.slice(0, lastSlash);
  if (/^[A-Za-z]:$/.test(parent)) {
    return `${parent}\\`;
  }
  return parent;
}

export function PcControlWorkspace({
  settings,
  laptopHealth,
  onRefreshLaptopHealth,
  externalScreenshot,
  onRequestSensitiveAction,
  onDispatchCommand,
  onLogEvent,
}: PcControlWorkspaceProps) {
  const [storageTarget, setStorageTarget] = useState<'sandbox' | 'laptop'>('sandbox');
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState<WorkspaceEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [selectedFileSource, setSelectedFileSource] = useState<'sandbox' | 'laptop'>('sandbox');
  const [fileContent, setFileContent] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [newFileName, setNewFileName] = useState('');
  const [shellCommandInput, setShellCommandInput] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{
    path: string;
    target: 'sandbox' | 'laptop';
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [localAgentStatus, setLocalAgentStatus] = useState<LaptopAgentHealth>({ online: false });
  const [checkingAgent, setCheckingAgent] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [laptopScreenshot, setLaptopScreenshot] = useState<string | null>(null);

  const agentStatus = laptopHealth ?? localAgentStatus;

  const refreshAgentStatus = useCallback(async () => {
    setCheckingAgent(true);
    if (onRefreshLaptopHealth) {
      const res = await onRefreshLaptopHealth();
      if (res) setLocalAgentStatus(res);
    } else {
      const info = await checkLocalLaptopAgent();
      setLocalAgentStatus(info);
    }
    setCheckingAgent(false);
  }, [onRefreshLaptopHealth]);

  const loadDirectory = useCallback(
    async (dirPath: string, targetOverride?: 'sandbox' | 'laptop') => {
      const activeTarget = targetOverride ?? storageTarget;
      setLoading(true);
      setErrorMsg(null);
      try {
        if (activeTarget === 'laptop') {
          const requestedPath = dirPath || 'Desktop';
          const res = await callLocalLaptopAgent(
            'list_dir',
            { path: requestedPath },
            { approved: true }
          );
          if (!res.ok) {
            throw new Error(
              res.error || 'Local Windows Laptop Agent (http://127.0.0.1:8765) is offline.'
            );
          }
          const rawItems = Array.isArray(res.data?.items)
            ? (res.data.items as WorkspaceEntry[])
            : [];
          rawItems.sort((a, b) =>
            a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1
          );
          setItems(rawItems);
          setCurrentPath(typeof res.data?.path === 'string' ? res.data.path : requestedPath);
        } else {
          const res = await fetch(`/api/pc-agent/files?path=${encodeURIComponent(dirPath)}`);
          const data = (await res.json()) as { items?: WorkspaceEntry[]; error?: string };
          if (!res.ok) throw new Error(data.error || 'Failed to read workspace');
          setItems(data.items || []);
          setCurrentPath(dirPath);
        }
      } catch (err) {
        setItems([]);
        setErrorMsg(err instanceof Error ? err.message : 'Unable to read directory');
      } finally {
        setLoading(false);
      }
    },
    [storageTarget]
  );

  useEffect(() => {
    void loadDirectory('', 'sandbox');
    if (!laptopHealth) {
      void refreshAgentStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwitchTarget = (nextTarget: 'sandbox' | 'laptop') => {
    setStorageTarget(nextTarget);
    setSelectedFile(null);
    setFileContent('');
    setStatusNote(null);
    setErrorMsg(null);
    void loadDirectory(nextTarget === 'laptop' ? 'Desktop' : '', nextTarget);
  };

  const openFile = async (entry: WorkspaceEntry) => {
    if (entry.type === 'folder') {
      void loadDirectory(entry.path);
      return;
    }
    setErrorMsg(null);
    try {
      if (storageTarget === 'laptop') {
        const res = await callLocalLaptopAgent(
          'read_file',
          { path: entry.path },
          { approved: true }
        );
        if (!res.ok) {
          throw new Error(res.error || 'Cannot read laptop file');
        }
        setSelectedFile(typeof res.data?.path === 'string' ? res.data.path : entry.path);
        setSelectedFileSource('laptop');
        setFileContent(typeof res.data?.content === 'string' ? res.data.content : '');
      } else {
        const res = await fetch('/api/pc-agent/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'read', targetPath: entry.path }),
        });
        const data = (await res.json()) as { content?: string; error?: string };
        if (!res.ok) throw new Error(data.error || 'Cannot read file');
        setSelectedFile(entry.path);
        setSelectedFileSource('sandbox');
        setFileContent(data.content || '');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open file');
    }
  };

  const handleSaveFile = async () => {
    if (!selectedFile) return;
    if (!settings.allowFileManager || settings.emergencyStopActive) {
      setErrorMsg('File Manager permission is disabled or Emergency Stop is active.');
      return;
    }
    setErrorMsg(null);
    setStatusNote(null);

    if (selectedFileSource === 'laptop') {
      const res = await callLocalLaptopAgent(
        'write_file',
        { path: selectedFile, content: fileContent },
        { approved: true }
      );
      if (!res.ok) {
        setErrorMsg(`Failed to save laptop file: ${res.error || 'Laptop agent offline'}`);
        return;
      }
      setStatusNote(`Saved on Laptop: ${selectedFile}`);
      onLogEvent('Laptop File Updated', selectedFile, 'executed');
      void loadDirectory(currentPath, 'laptop');
      return;
    }

    const res = await fetch('/api/pc-agent/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'write',
        targetPath: selectedFile,
        content: fileContent,
      }),
    });
    if (res.ok) {
      setStatusNote(`Saved ${selectedFile}`);
      onLogEvent('File Updated', selectedFile, 'executed');
      void loadDirectory(currentPath, 'sandbox');
    } else {
      setErrorMsg('Failed to save workspace file.');
    }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    if (!settings.allowFileManager || settings.emergencyStopActive) {
      setErrorMsg('File Manager permission is disabled or Emergency Stop is active.');
      return;
    }
    setErrorMsg(null);
    setStatusNote(null);
    const target = joinTargetPath(currentPath, newFolderName, storageTarget === 'laptop');

    if (storageTarget === 'laptop') {
      const res = await callLocalLaptopAgent('mkdir', { path: target }, { approved: true });
      if (!res.ok) {
        setErrorMsg(`Could not create folder on laptop: ${res.error || 'Laptop agent offline'}`);
        return;
      }
      setNewFolderName('');
      setStatusNote(`Created laptop folder: ${typeof res.data?.path === 'string' ? res.data.path : target}`);
      onLogEvent('Laptop Folder Created', target, 'executed');
      void loadDirectory(currentPath, 'laptop');
      return;
    }

    const res = await fetch('/api/pc-agent/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mkdir', targetPath: target }),
    });
    if (res.ok) {
      setNewFolderName('');
      setStatusNote(`Created folder ${target}`);
      onLogEvent('Folder Created', target, 'executed');
      void loadDirectory(currentPath, 'sandbox');
    } else {
      setErrorMsg('Failed to create workspace folder.');
    }
  };

  const handleCreateFile = async () => {
    if (!newFileName.trim()) return;
    if (!settings.allowFileManager || settings.emergencyStopActive) {
      setErrorMsg('File Manager permission is disabled or Emergency Stop is active.');
      return;
    }
    setErrorMsg(null);
    setStatusNote(null);
    const target = joinTargetPath(currentPath, newFileName, storageTarget === 'laptop');
    const defaultContent = newFileName.endsWith('.csv')
      ? 'Item,Category,Value,Status\nSample Row,Operations,1000,Active\n'
      : `# ${newFileName.trim()}\nCreated by SENTEX AI File Manager\n`;

    if (storageTarget === 'laptop') {
      const res = await callLocalLaptopAgent(
        'write_file',
        { path: target, content: defaultContent },
        { approved: true }
      );
      if (!res.ok) {
        setErrorMsg(`Could not create file on laptop: ${res.error || 'Laptop agent offline'}`);
        return;
      }
      const createdPath = typeof res.data?.path === 'string' ? res.data.path : target;
      setNewFileName('');
      setStatusNote(`Created laptop file: ${createdPath}`);
      onLogEvent('Laptop File Created', createdPath, 'executed');
      void loadDirectory(currentPath, 'laptop');
      setSelectedFile(createdPath);
      setSelectedFileSource('laptop');
      setFileContent(defaultContent);
      return;
    }

    const res = await fetch('/api/pc-agent/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'write', targetPath: target, content: defaultContent }),
    });
    if (res.ok) {
      setNewFileName('');
      setStatusNote(`Created ${target}`);
      onLogEvent('File Created', target, 'executed');
      void loadDirectory(currentPath, 'sandbox');
      setSelectedFile(target);
      setSelectedFileSource('sandbox');
      setFileContent(defaultContent);
    } else {
      setErrorMsg('Failed to create workspace file.');
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setErrorMsg(null);
    setStatusNote(null);

    if (pendingDelete.target === 'laptop') {
      const res = await callLocalLaptopAgent(
        'delete_path',
        { path: pendingDelete.path },
        { approved: true }
      );
      if (!res.ok) {
        setErrorMsg(`Laptop delete failed: ${res.error || 'Laptop agent offline'}`);
        setPendingDelete(null);
        return;
      }
      onLogEvent('Laptop Item Deleted (Approved)', pendingDelete.path, 'approved');
      setStatusNote(`Deleted on laptop: ${pendingDelete.path}`);
      if (selectedFile === pendingDelete.path) {
        setSelectedFile(null);
        setFileContent('');
      }
      setPendingDelete(null);
      void loadDirectory(currentPath, 'laptop');
      return;
    }

    const res = await fetch('/api/pc-agent/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', targetPath: pendingDelete.path }),
    });
    if (res.ok) {
      onLogEvent('File Deleted (Approved)', pendingDelete.path, 'approved');
      setStatusNote(`Deleted ${pendingDelete.path}`);
      if (selectedFile === pendingDelete.path) {
        setSelectedFile(null);
        setFileContent('');
      }
      setPendingDelete(null);
      void loadDirectory(currentPath, 'sandbox');
    } else {
      setErrorMsg('Failed to delete workspace item.');
      setPendingDelete(null);
    }
  };

  const handleCreateExcelReport = async () => {
    if (!settings.allowFileManager || settings.emergencyStopActive) {
      setErrorMsg('File Manager permission is disabled or Emergency Stop is active.');
      return;
    }
    const reportPath = `Documents/SENTEX_Sales_Report_${Date.now()}.csv`;
    const csv = [
      'Month,Department,Revenue_USD,Expenses_USD,Net_Profit_USD,Growth_Pct',
      'January,Enterprise AI,128400,44200,84200,14.2%',
      'February,Enterprise AI,141900,46800,95100,10.5%',
      'March,Enterprise AI,163500,49100,114400,15.2%',
      'Total,All Regions,433800,140100,293700,13.3%',
    ].join('\n');

    const laptopRes = await callLocalLaptopAgent(
      'write_file',
      { path: reportPath, content: csv },
      { approved: true }
    );
    await fetch('/api/pc-agent/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'write', targetPath: reportPath, content: csv }),
    }).catch(() => null);

    await onDispatchCommand(
      'Generate Excel Sales Report (.csv)',
      laptopRes.ok
        ? `Created ${reportPath} on local Windows laptop & workspace.`
        : `Created ${reportPath} in SENTEX Workspace (laptop bridge offline).`,
      'file_manager',
      false
    );
    if (storageTarget === 'laptop' && laptopRes.ok) {
      void loadDirectory('Documents', 'laptop');
      setSelectedFileSource('laptop');
    } else {
      void loadDirectory('Documents', 'sandbox');
      setSelectedFileSource('sandbox');
    }
    setSelectedFile(reportPath);
    setFileContent(csv);
    setStatusNote(
      laptopRes.ok
        ? `Excel CSV saved directly to your laptop: ${reportPath}`
        : `Excel CSV saved to SENTEX Workspace (${reportPath}). Start sentex_pc_agent.py to save directly to your laptop.`
    );
  };

  const handleQuickLaptopAction = async (
    label: string,
    action: string,
    params: Record<string, unknown>
  ) => {
    setErrorMsg(null);
    setStatusNote(null);
    const res = await callLocalLaptopAgent(action, params, { approved: true });
    if (!res.ok) {
      setErrorMsg(
        res.error
          ? `Laptop Agent error (${res.error}). Make sure sentex_pc_agent.py is running on http://127.0.0.1:8765.`
          : 'Local Laptop Agent (127.0.0.1:8765) offline hai. Pehle sentex_pc_agent.py run karein.'
      );
      return;
    }
    if (action === 'screenshot') {
      const b64 = res.data?.imageBase64 || res.data?.image_base64;
      if (typeof b64 === 'string') {
        setLaptopScreenshot(`data:image/png;base64,${b64}`);
      }
    }
    setStatusNote(`${label} confirmed & executed on laptop.`);
    onLogEvent('Laptop Bridge Action', `${label} (${action})`, 'executed');
  };

  const handleQueueShellCommand = async () => {
    const cmd = shellCommandInput.trim();
    if (!cmd) return;
    if (settings.emergencyStopActive) {
      setErrorMsg('Emergency Stop is active. Shell commands are halted.');
      return;
    }
    const conf: PendingLaptopConfirmation = {
      title: `Confirm Shell: ${cmd.slice(0, 50)}`,
      description: `Run shell command on local Windows laptop: ${cmd}`,
      actionType: 'pc_control',
      agentAction: 'run_shell',
      agentParams: { command: cmd },
    };
    setShellCommandInput('');
    if (onRequestSensitiveAction) {
      await onRequestSensitiveAction(conf);
      setStatusNote(
        `Shell command "${cmd}" queued for explicit confirmation. Click "Approve & Execute" above or in Task Activity.`
      );
    } else {
      await onDispatchCommand(conf.title, conf.description, 'pc_control', true);
      setStatusNote(`Shell command queued for approval: ${cmd}`);
    }
  };

  const copyBridgeCommand = () => {
    void navigator.clipboard.writeText(LAPTOP_BRIDGE_CMD);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const parentPath = getParentDirectory(currentPath);
  const displayedScreenshot =
    laptopScreenshot ||
    (externalScreenshot
      ? externalScreenshot.startsWith('data:')
        ? externalScreenshot
        : `data:image/png;base64,${externalScreenshot}`
      : null);

  return (
    <div className="space-y-4">
      {/* Full Laptop Control Bridge (127.0.0.1:8765) */}
      <div className="sentex-panel-active rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Laptop className="w-5 h-5 text-[#38BDF8]" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-semibold text-white">
                  Full Laptop Control Bridge
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium ${
                    agentStatus.online
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      agentStatus.online ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                    }`}
                  />
                  {agentStatus.online ? 'Connected to Laptop' : 'Local Bridge Offline'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {agentStatus.online
                  ? `Host: ${agentStatus.hostname || 'Laptop'} · OS: ${agentStatus.platform || 'Desktop'} · Free Disk: ${agentStatus.disk_free_gb ?? '—'} GB${agentStatus.version ? ` · v${agentStatus.version}` : ''}${agentStatus.pid ? ` (PID ${agentStatus.pid})` : ''}`
                  : 'Browser connects directly to your local Windows Laptop Agent (http://127.0.0.1:8765). Keep sentex_pc_agent.py running.'}
              </p>
              {!agentStatus.online && agentStatus.error && (
                <p className="text-[11px] text-amber-300/90 mt-1 leading-relaxed">
                  {agentStatus.error}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void refreshAgentStatus()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#030B1E] border border-sky-800/60 hover:border-[#00A3FF] text-xs text-sky-200 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingAgent ? 'animate-spin' : ''}`} />
              Check Laptop
            </button>
            <a
              href="/api/pc-agent/download"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#00A3FF] hover:bg-[#38BDF8] text-[#020817] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download sentex_pc_agent.py
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#030B1E] border border-sky-900/60 px-3 py-2">
          <code className="text-[11px] font-mono text-sky-200 break-all">{LAPTOP_BRIDGE_CMD}</code>
          <button
            onClick={copyBridgeCommand}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-sky-500/15 border border-sky-500/40 text-[11px] text-sky-200 hover:bg-sky-500/25 shrink-0"
          >
            {copiedCmd ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            {copiedCmd ? 'Copied' : 'Copy Command'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          <button
            onClick={() =>
              void handleQuickLaptopAction('Google Chrome', 'open_app', { name: 'chrome' })
            }
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] text-xs text-slate-100 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            <span>Open Chrome</span>
          </button>
          <button
            onClick={() =>
              void handleQuickLaptopAction('File Explorer', 'open_app', { name: 'explorer' })
            }
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] text-xs text-slate-100 transition-colors"
          >
            <Folder className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>File Explorer</span>
          </button>
          <button
            onClick={() =>
              void handleQuickLaptopAction('Capture Screenshot', 'screenshot', {})
            }
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] text-xs text-slate-100 transition-colors"
          >
            <Camera className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            <span>Screenshot</span>
          </button>
          <button
            onClick={() => handleSwitchTarget('laptop')}
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] text-xs text-slate-100 transition-colors"
          >
            <HardDrive className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Browse Laptop</span>
          </button>
          <button
            onClick={async () => {
              setErrorMsg(null);
              setStatusNote(null);
              const targetPath = 'Documents/SENTEX_Test_File.txt';
              const wRes = await callLocalLaptopAgent(
                'write_file',
                {
                  path: targetPath,
                  content: 'Created directly on your laptop by SENTEX AI.\n',
                },
                { approved: true }
              );
              if (!wRes.ok) {
                setErrorMsg(
                  wRes.error ||
                    'Local Laptop Agent (127.0.0.1:8765) offline hai. Pehle sentex_pc_agent.py run karein.'
                );
                return;
              }
              const sRes = await callLocalLaptopAgent(
                'create_shortcut',
                {
                  targetPath,
                  shortcutName: 'SENTEX Test File',
                },
                { approved: true }
              );
              if (sRes.ok) {
                setStatusNote('Confirmed: File created in Documents & Desktop shortcut added!');
                onLogEvent('Laptop File + Shortcut', targetPath, 'executed');
              } else {
                setErrorMsg(`File created, but shortcut failed: ${sRes.error || 'unknown error'}`);
              }
            }}
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] text-xs text-slate-100 transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Test File + Shortcut</span>
          </button>
        </div>

        {/* Approval-gated Laptop Shell Command */}
        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <div className="flex-1 flex items-center gap-2 rounded-xl bg-[#030B1E] border border-sky-900/60 px-3 py-1.5">
            <Terminal className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <input
              type="text"
              placeholder="Run laptop shell command (requires confirmation, e.g. dir %USERPROFILE%\Desktop)..."
              value={shellCommandInput}
              onChange={(e) => setShellCommandInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleQueueShellCommand();
                }
              }}
              className="flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>
          <button
            onClick={() => void handleQueueShellCommand()}
            disabled={!shellCommandInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-500/40 hover:bg-amber-500/30 text-xs font-medium text-amber-200 disabled:opacity-40 whitespace-nowrap"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Request Shell Run
          </button>
        </div>

        {displayedScreenshot && (
          <div className="rounded-xl overflow-hidden border border-sky-800/60 bg-[#030B1E] p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-sky-300 px-1">
              <span>Live Laptop Screen Capture</span>
              <button
                onClick={() => setLaptopScreenshot(null)}
                className="text-slate-400 hover:text-white"
              >
                Clear
              </button>
            </div>
            <img
              src={displayedScreenshot}
              alt="Laptop Screen Capture"
              className="w-full max-h-64 object-contain rounded-lg"
            />
          </div>
        )}
      </div>

      {/* PC Control Engine Quick Actions */}
      <div className="sentex-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Monitor className="w-5 h-5 text-[#00A3FF]" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Computer Control Engine &amp; File Manager
              </h2>
              <p className="text-xs text-slate-400">
                Full workspace &amp; laptop execution · Policy:{' '}
                <span className="text-sky-300 capitalize">
                  {settings.pcControlLevel.replace(/_/g, ' ')}
                </span>
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <button
            onClick={() => void handleCreateExcelReport()}
            className="flex items-center gap-2.5 p-3 rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] text-left transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-white">Create Excel Report</div>
              <div className="text-[11px] text-slate-400">Generate CSV workbook</div>
            </div>
          </button>

          <button
            onClick={() =>
              void handleQuickLaptopAction('Google Search', 'open_url', {
                url: 'https://www.google.com',
              })
            }
            className="flex items-center gap-2.5 p-3 rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] text-left transition-colors"
          >
            <Globe className="w-4 h-4 text-[#38BDF8] shrink-0" />
            <div>
              <div className="text-xs font-semibold text-white">Open URL on Laptop</div>
              <div className="text-[11px] text-slate-400">Test open_url bridge</div>
            </div>
          </button>

          <button
            onClick={() => {
              if (onRequestSensitiveAction) {
                void onRequestSensitiveAction({
                  title: 'Laptop System Info (Shell)',
                  description: 'Run "systeminfo | findstr /B /C:\"OS Name\" /C:\"OS Version\"" on Windows laptop.',
                  actionType: 'pc_control',
                  agentAction: 'run_shell',
                  agentParams: { command: 'whoami && hostname' },
                });
              } else {
                void onDispatchCommand(
                  'Terminal Diagnostics Run',
                  'whoami && hostname',
                  'pc_control',
                  true
                );
              }
            }}
            className="flex items-center gap-2.5 p-3 rounded-xl bg-[#030B1E] border border-sky-900/60 hover:border-[#00A3FF] text-left transition-colors"
          >
            <Terminal className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-white">Terminal Diagnostics</div>
              <div className="text-[11px] text-slate-400">Approval gated shell</div>
            </div>
          </button>

          <button
            onClick={() => {
              if (onRequestSensitiveAction) {
                void onRequestSensitiveAction({
                  title: 'Laptop Shutdown Test (15s)',
                  description: 'Confirm running "shutdown /s /t 15" on your local Windows laptop.',
                  actionType: 'pc_control',
                  agentAction: 'run_shell',
                  agentParams: { command: 'shutdown /s /t 15' },
                });
              } else {
                void onDispatchCommand(
                  'PC Shutdown Request (Sensitive)',
                  'Scheduled system shutdown awaiting explicit user authorization',
                  'pc_control',
                  true
                );
              }
            }}
            className="flex items-center gap-2.5 p-3 rounded-xl bg-[#030B1E] border border-red-900/50 hover:border-red-400 text-left transition-colors"
          >
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-white">Sensitive Action Test</div>
              <div className="text-[11px] text-slate-400">Requires confirmation</div>
            </div>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
          {errorMsg}
        </div>
      )}
      {statusNote && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-300">
          {statusNote}
        </div>
      )}

      {/* Workspace / Laptop File Explorer + Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-6 sentex-panel rounded-2xl p-4 space-y-3">
          {/* Storage Target Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-sky-900/50">
            <div className="inline-flex rounded-lg bg-[#030B1E] p-0.5 border border-sky-900/60">
              <button
                onClick={() => handleSwitchTarget('sandbox')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  storageTarget === 'sandbox'
                    ? 'bg-[#00A3FF] text-[#020817] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                SENTEX Workspace
              </button>
              <button
                onClick={() => handleSwitchTarget('laptop')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  storageTarget === 'laptop'
                    ? 'bg-[#00A3FF] text-[#020817] font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Local Windows Laptop
              </button>
            </div>

            {storageTarget === 'laptop' && (
              <div className="flex items-center gap-1">
                {['Desktop', 'Documents', 'Downloads'].map((preset) => (
                  <button
                    key={preset}
                    onClick={() => void loadDirectory(preset, 'laptop')}
                    className="px-2 py-1 rounded bg-[#030B1E] border border-sky-900/50 hover:border-[#00A3FF] text-[10px] text-sky-200"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs min-w-0">
              <button
                onClick={() => void loadDirectory(parentPath)}
                disabled={!currentPath}
                className="p-1.5 rounded bg-[#030B1E] border border-sky-900/50 text-slate-300 disabled:opacity-40 shrink-0"
                title="Parent folder"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono-tabular text-sky-300 truncate max-w-[260px]">
                {storageTarget === 'laptop'
                  ? currentPath || 'User Home'
                  : `/${currentPath || 'sentex_workspace'}`}
              </span>
            </div>
            <button
              onClick={() => void loadDirectory(currentPath)}
              className="p-1.5 rounded bg-[#030B1E] border border-sky-900/50 text-slate-300 hover:text-white shrink-0"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Create Folder / File controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="New folder..."
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                className="flex-1 min-w-0 rounded-lg bg-[#030B1E] border border-sky-900/60 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                onClick={() => void handleCreateFolder()}
                className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-200 hover:bg-sky-500/30"
                title="Create folder"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="New file (e.g. notes.md)"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                className="flex-1 min-w-0 rounded-lg bg-[#030B1E] border border-sky-900/60 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                onClick={() => void handleCreateFile()}
                className="px-2.5 py-1.5 rounded-lg bg-[#00A3FF] text-[#020817] font-semibold hover:bg-[#38BDF8]"
                title="Create file"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Directory entries */}
          <div className="divide-y divide-sky-950/60 max-h-80 overflow-y-auto">
            {items.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                {loading
                  ? 'Reading directory...'
                  : storageTarget === 'laptop' && !agentStatus.online
                    ? 'Local Windows Laptop Agent is offline. Start sentex_pc_agent.py and click Refresh.'
                    : 'Directory is empty.'}
              </div>
            ) : (
              items.map((entry) => (
                <div
                  key={entry.path}
                  className="flex items-center justify-between py-2 px-2 hover:bg-sky-900/20 rounded-lg transition-colors"
                >
                  <button
                    onClick={() => void openFile(entry)}
                    className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                  >
                    {entry.type === 'folder' ? (
                      <Folder className="w-4 h-4 text-[#38BDF8] shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span className="text-xs text-slate-100 truncate">{entry.name}</span>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono-tabular text-[11px] text-slate-500">
                      {entry.type === 'folder' ? 'DIR' : `${entry.size} B`}
                    </span>
                    <button
                      onClick={() =>
                        setPendingDelete({ path: entry.path, target: storageTarget })
                      }
                      className="p-1 rounded text-slate-500 hover:text-red-400"
                      title="Delete item (confirmation required)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* File Inspector / Editor */}
        <div className="xl:col-span-6 sentex-panel rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-white truncate">
              {selectedFile ? selectedFile : 'File Inspector & Editor'}
            </h3>
            {selectedFile && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const blob = new Blob([fileContent], { type: 'text/plain' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = selectedFile.split(/[\\/]/).pop() || 'file.txt';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#030B1E] border border-sky-800/60 text-xs text-sky-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
                <button
                  onClick={() => void handleSaveFile()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#00A3FF] text-[#020817] text-xs font-semibold hover:bg-[#38BDF8]"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save
                </button>
              </div>
            )}
          </div>

          {selectedFile ? (
            <textarea
              value={fileContent}
              onChange={(e) => setFileContent(e.target.value)}
              rows={13}
              className="w-full flex-1 rounded-xl bg-[#030B1E] border border-sky-900/60 p-3 font-mono text-xs text-slate-100 focus:outline-none focus:border-[#00A3FF] resize-none"
            />
          ) : (
            <div className="flex-1 min-h-[260px] flex items-center justify-center text-xs text-slate-400 text-center px-6">
              Select a file from SENTEX Workspace or switch to Local Windows Laptop to browse, inspect, and edit files directly on your PC.
            </div>
          )}
        </div>
      </div>

      {/* Sensitive Delete Confirmation Modal */}
      {pendingDelete && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="sentex-panel-active rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-amber-400">
              <ShieldAlert className="w-5 h-5" />
              <h3 className="font-display text-base font-semibold text-white">
                Confirm Sensitive File Deletion
              </h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              SENTEX Security Policy requires explicit confirmation before deleting{' '}
              <span className="font-mono text-sky-300 break-all">{pendingDelete.path}</span>{' '}
              {pendingDelete.target === 'laptop' ? 'on your Local Windows Laptop' : 'from SENTEX Workspace'}.
              Proceed?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmDelete()}
                className="px-4 py-2 rounded-lg bg-red-500 text-xs font-semibold text-white hover:bg-red-400"
              >
                Approve &amp; Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
