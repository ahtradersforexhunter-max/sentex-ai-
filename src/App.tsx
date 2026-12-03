import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  Camera,
  FolderOpen,
  Copy,
  Zap,
  Star,
  Cpu,
  HardDrive,
  Brain,
  Sparkles,
  Boxes,
  Settings as SettingsIcon,
  Play,
  ArrowRight,
  Image as ImageIcon,
  GitBranch,
  CheckCircle2,
  Plus,
  Send,
  Maximize2,
  Minimize2,
  Volume2,
  MapPin,
  Globe,
  LogIn,
  LogOut,
  ShieldAlert,
  Command,
  ArrowLeft,
  Paperclip,
  X,
  MessageSquare,
  Wrench,
  SlidersHorizontal,
  BookOpen,
  Code2,
  Network,
  ShieldCheck,
  Mic,
  MicOff,
  Check,
  Trash2,
  ExternalLink,
  Laptop,
} from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testFirestoreConnection,
} from './lib/firebase';
import type {
  AutomationFlow,
  ChatMessage,
  ChatMode,
  CustomAssistant,
  DynamicGeminiModel,
  KnowledgeNote,
  MediaAttachment,
  MemoryItem,
  RightTab,
  SecurityLog,
  SentexView,
  SettingsSection,
  SystemTelemetry,
  TaskRecord,
  UserProfile,
  WorkspaceSettings,
} from './types/sentex';
import { BrainCoreSphere } from './components/BrainCoreSphere';
import { VoiceStudio } from './components/VoiceStudio';
import { MemoryCenter } from './components/MemoryCenter';
import { PcControlWorkspace } from './components/PcControlWorkspace';
import { VisualHubStudio } from './components/VisualHubStudio';
import { OperationsHub } from './components/OperationsHub';
import { SettingsCenter } from './components/SettingsCenter';
import { useSentexVoice } from './hooks/useSentexVoice';
import {
  callLocalLaptopAgent,
  checkLocalLaptopAgent,
  executeAsyncActionTags,
  executeDirectCommand,
  extractAndRunActionTags,
  stripActionTags,
  type LaptopAgentHealth,
  type PendingExternalUrl,
  type PendingLaptopConfirmation,
} from './lib/commandExecutor';

function makeId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function safeUiText(val: unknown, fallback = 'Unable to reach SENTEX AI backend.'): string {
  if (!val) return fallback;
  if (typeof val === 'string') {
    return val.includes('[object Object]') ? fallback : val;
  }
  if (val instanceof Error) {
    const msg = val.message || fallback;
    return msg.includes('[object Object]') ? fallback : msg;
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim() && !obj.message.includes('[object Object]')) {
      return obj.message;
    }
    if (typeof obj.error === 'string' && obj.error.trim() && !obj.error.includes('[object Object]')) {
      return obj.error;
    }
  }
  return fallback;
}

const DEFAULT_PROFILE: UserProfile = {
  uid: 'local',
  displayName: 'Operator',
  email: 'local@sentex.ai',
  workspaceName: 'LOCAL WORKSPACE',
  voiceGender: 'male',
  voiceName: 'Charon',
  voiceSpeed: 1,
  voicePitch: 1,
  language: 'roman-ur',
  wakeWordEnabled: false,
  backgroundVoiceMode: false,
};

const DEFAULT_SETTINGS: WorkspaceSettings = {
  userId: 'local',
  pcControlLevel: 'full_with_confirmation',
  allowMouseKeyboard: true,
  allowFileManager: true,
  allowBrowserControl: true,
  allowGalleryAccess: true,
  allowTerminalExec: true,
  requireDeleteApproval: true,
  whatsappConnected: false,
  whatsappPhone: '',
  whatsappMode: 'companion_bridge',
  whatsappTrustedNumbers: [],
  whatsappMonitoringEnabled: false,
  emergencyStopActive: false,
};

function SentexHexLogo({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <img
      src="/assets/aistudio/logo_original_same_shape_blue_e5137619.png"
      alt="SENTEX"
      className={`${className} object-contain`}
    />
  );
}

export default function App() {
  // Auth & Firebase State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Navigation & UI Layout State
  const [activeView, setActiveView] = useState<SentexView>('overview');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('create_assistant');
  const [rightTab, setRightTab] = useState<RightTab>('chats');
  const [chatMaximized, setChatMaximized] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [dockPopup, setDockPopup] = useState<'tools' | 'control' | null>(null);

  // Domain Data State
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [settings, setSettings] = useState<WorkspaceSettings>(DEFAULT_SETTINGS);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [assistants, setAssistants] = useState<CustomAssistant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome_msg',
      userId: 'local',
      threadId: 'default_thread',
      role: 'assistant',
      content:
        'SENTEX AI v2.0 online hai. Voice ya chat mein hukum dijiye — websites kholna, laptop apps chalana, files banana ya koi bhi sawal poochna, main Urdu mein bolunga aur yahan Roman Urdu mein likhunga.',
      modelUsed: 'gemini-4-hydrogen',
      source: 'dashboard',
      createdAtLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [tasks, setTasks] = useState<TaskRecord[]>([
    {
      id: 'seed_task_1',
      userId: 'local',
      title: 'Initialize SENTEX workspace sandbox',
      command: 'Verify local workspace directories and telemetry stream',
      actionType: 'pc_control',
      status: 'completed',
      requiresApproval: false,
      progress: 100,
      outputSummary: 'Workspace initialized with Desktop, Documents, Downloads, Gallery, and Projects.',
    },
  ]);
  const [automations, setAutomations] = useState<AutomationFlow[]>([]);
  const [notes, setNotes] = useState<KnowledgeNote[]>([]);
  const [logs, setLogs] = useState<SecurityLog[]>([]);

  // Telemetry State (Live from /api/system/telemetry)
  const [telemetry, setTelemetry] = useState<SystemTelemetry>({
    cpuPercent: 35,
    cpuCores: 4,
    cpuModel: 'Host CPU',
    usedMemGb: 8.2,
    totalMemGb: 16,
    memPercent: 51,
    workspaceBytes: 1240,
    workspaceFileCount: 2,
    uptimeSeconds: 1200,
    platform: 'linux',
    arch: 'x64',
    hostname: 'sentex-node',
    timestamp: Date.now(),
  });
  const [cpuHistory, setCpuHistory] = useState<number[]>([28, 32, 35, 31, 40, 34, 38, 35]);

  // Dynamic Gemini Models State
  const [dynamicGeminiModels, setDynamicGeminiModels] = useState<DynamicGeminiModel[]>([]);
  const [loadingGeminiModels, setLoadingGeminiModels] = useState(false);
  const [geminiModelsError, setGeminiModelsError] = useState<string | null>(null);

  // Chat Composer State
  const [chatInput, setChatInput] = useState('');
  const [chatMode, setChatMode] = useState<ChatMode>('balanced');
  const [selectedGeminiModel, setSelectedGeminiModel] = useState<string>('gemini-4-hydrogen');
  const [sendingChat, setSendingChat] = useState(false);
  const [threadId, setThreadId] = useState('default_thread');
  const [mediaAttachment, setMediaAttachment] = useState<MediaAttachment | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [mediaStandby, setMediaStandby] = useState(true);
  const [pendingLaunch, setPendingLaunch] = useState<PendingExternalUrl | null>(null);
  const [laptopHealth, setLaptopHealth] = useState<LaptopAgentHealth>({ online: false });
  const [laptopScreenshotPreview, setLaptopScreenshotPreview] = useState<string | null>(null);
  const [pendingApprovalBanner, setPendingApprovalBanner] = useState<{
    taskId: string;
    confirmation: PendingLaptopConfirmation;
  } | null>(null);
  const [executingApproval, setExecutingApproval] = useState(false);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const localLinksByMsgRef = useRef<Map<string, ChatMessage['groundingLinks']>>(new Map());
  const pendingLaptopActionsRef = useRef<Map<string, PendingLaptopConfirmation>>(new Map());

  const activeCustomAssistant = useMemo(
    () => assistants.find((a) => a.isActive) || null,
    [assistants]
  );

  // Startup Firestore check & Auth listener
  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        const userRef = doc(db, 'users', u.uid);
        const settingsRef = doc(db, 'users', u.uid, 'settings', 'workspace');
        try {
          await setDoc(
            userRef,
            {
              uid: u.uid,
              displayName: u.displayName || u.email?.split('@')[0] || 'Operator',
              email: u.email || 'user@sentex.ai',
              workspaceName: 'LOCAL WORKSPACE',
              voiceGender: 'male',
              voiceName: 'Charon',
              voiceSpeed: 1,
              voicePitch: 1,
              language: 'roman-ur',
              wakeWordEnabled: false,
              backgroundVoiceMode: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch {
          // If doc already exists with immutable createdAt, ensure profile loads via onSnapshot
        }
        try {
          await setDoc(
            settingsRef,
            {
              userId: u.uid,
              pcControlLevel: 'full_with_confirmation',
              allowMouseKeyboard: true,
              allowFileManager: true,
              allowBrowserControl: true,
              allowGalleryAccess: true,
              allowTerminalExec: true,
              requireDeleteApproval: true,
              whatsappConnected: false,
              whatsappTrustedNumbers: [],
              whatsappMonitoringEnabled: false,
              emergencyStopActive: false,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch {
          // Existing settings handled by listener
        }
      }
    });
    return () => unsub();
  }, []);

  // Firestore real-time listeners (strictly gated on authReady && user)
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as UserProfile;
            setProfile({
              uid: d.uid,
              displayName: d.displayName || 'Operator',
              email: d.email || user.email || '',
              workspaceName: d.workspaceName || 'LOCAL WORKSPACE',
              activeAssistantId: d.activeAssistantId,
              voiceGender: d.voiceGender || 'male',
              voiceName: d.voiceName || 'Charon',
              voiceSpeed: d.voiceSpeed ?? 1,
              voicePitch: d.voicePitch ?? 1,
              language: d.language || 'en',
              wakeWordEnabled: Boolean(d.wakeWordEnabled),
              backgroundVoiceMode: Boolean(d.backgroundVoiceMode),
            });
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid, 'settings', 'workspace'),
        (snap) => {
          if (snap.exists()) {
            setSettings(snap.data() as WorkspaceSettings);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/settings/workspace`)
      )
    );

    const bindCollection = <T,>(
      colName: string,
      setter: (items: T[]) => void,
      orderField = 'createdAt'
    ) => {
      const path = `users/${uid}/${colName}`;
      const q = query(
        collection(db, 'users', uid, colName),
        where('userId', '==', uid),
        orderBy(orderField, 'desc')
      );
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const rows = snap.docs.map((d) => ({
              id: d.id,
              ...d.data(),
            })) as T[];
            setter(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, path)
        )
      );
    };

    bindCollection<MemoryItem>('memories', setMemories);
    bindCollection<CustomAssistant>('assistants', setAssistants);
    bindCollection<TaskRecord>('tasks', setTasks);
    bindCollection<AutomationFlow>('automations', setAutomations);
    bindCollection<KnowledgeNote>('notes', setNotes);
    bindCollection<SecurityLog>('logs', setLogs);

    const msgQ = query(
      collection(db, 'users', uid, 'messages'),
      where('userId', '==', uid),
      orderBy('createdAt', 'asc')
    );
    unsubs.push(
      onSnapshot(
        msgQ,
        (snap) => {
          if (!snap.empty) {
            const rows = snap.docs.map((d) => {
              const data = d.data() as Record<string, unknown>;
              const existingLinks = data.groundingLinks as ChatMessage['groundingLinks'] | undefined;
              const cachedLinks = localLinksByMsgRef.current.get(d.id);
              return {
                id: d.id,
                ...data,
                ...(existingLinks || cachedLinks ? { groundingLinks: existingLinks || cachedLinks } : {}),
              } as ChatMessage;
            });
            setMessages(rows);
          }
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/messages`)
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user]);

  // Live System Telemetry polling
  useEffect(() => {
    let active = true;
    const fetchTelemetry = async () => {
      try {
        const res = await fetch('/api/system/telemetry');
        if (!res.ok) return;
        const data = (await res.json()) as SystemTelemetry;
        if (!active) return;
        setTelemetry(data);
        setCpuHistory((prev) => [...prev.slice(-11), data.cpuPercent]);
      } catch {
        // Ignore transient poll errors
      }
    };
    fetchTelemetry();
    const timer = setInterval(fetchTelemetry, 3500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Live Local Windows Laptop Agent polling (http://127.0.0.1:8765/health)
  const refreshLaptopHealth = useCallback(async () => {
    const info = await checkLocalLaptopAgent();
    setLaptopHealth(info);
    return info;
  }, []);

  useEffect(() => {
    void refreshLaptopHealth();
    const timer = setInterval(() => {
      void refreshLaptopHealth();
    }, 6000);
    return () => clearInterval(timer);
  }, [refreshLaptopHealth]);

  // Dynamic Gemini Model Loading on startup
  const refreshGeminiModels = useCallback(async () => {
    setLoadingGeminiModels(true);
    setGeminiModelsError(null);
    try {
      const res = await fetch('/api/models/gemini');
      const data = (await res.json()) as { models?: DynamicGeminiModel[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not load Gemini models');
      setDynamicGeminiModels(data.models || []);
    } catch (err) {
      setGeminiModelsError(err instanceof Error ? err.message : 'Model lookup failed');
    } finally {
      setLoadingGeminiModels(false);
    }
  }, []);

  useEffect(() => {
    refreshGeminiModels();
  }, [refreshGeminiModels]);

  const voiceToggleRef = useRef<() => void>(() => {});

  // Keyboard shortcuts (Ctrl+K Command Palette, Alt+V Voice)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((p) => !p);
      } else if (e.altKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        voiceToggleRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Auto-scroll chat
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, rightTab]);

  // Logging helper
  const logEvent = async (
    action: string,
    detail = '',
    category: SecurityLog['category'] = 'security',
    status: SecurityLog['status'] = 'executed'
  ) => {
    const id = makeId('log');
    const localEntry: SecurityLog = {
      id,
      userId: user?.uid || 'local',
      category,
      action,
      status,
      detail,
      createdAtLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    if (!user) {
      setLogs((prev) => [localEntry, ...prev]);
      return;
    }
    try {
      await setDoc(doc(db, 'users', user.uid, 'logs', id), {
        userId: user.uid,
        category,
        action,
        status,
        detail: detail.slice(0, 1000),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/logs/${id}`);
    }
  };

  // Profile & Settings updaters
  const handleUpdateProfile = async (patch: Partial<UserProfile>) => {
    setProfile((prev) => ({ ...prev, ...patch }));
    if (!user) return;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const handleUpdateSettings = async (patch: Partial<WorkspaceSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (!user) return;
    try {
      await updateDoc(doc(db, 'users', user.uid, 'settings', 'workspace'), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/settings/workspace`);
    }
  };

  // Memory CRUD
  const handleAddMemory = async (item: Omit<MemoryItem, 'id' | 'userId'>) => {
    const id = makeId('mem');
    if (!user) {
      setMemories((prev) => [{ id, userId: 'local', ...item }, ...prev]);
      return;
    }
    try {
      await setDoc(doc(db, 'users', user.uid, 'memories', id), {
        userId: user.uid,
        title: item.title.slice(0, 160),
        content: item.content.slice(0, 4000),
        category: item.category,
        tier: item.tier,
        pinned: item.pinned,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/memories/${id}`);
    }
  };

  const handleUpdateMemory = async (id: string, patch: Partial<MemoryItem>) => {
    if (!user) {
      setMemories((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
      return;
    }
    try {
      await updateDoc(doc(db, 'users', user.uid, 'memories', id), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/memories/${id}`);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    if (!user) {
      setMemories((prev) => prev.filter((m) => m.id !== id));
      return;
    }
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'memories', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/memories/${id}`);
    }
  };

  // Custom Assistant CRUD + Switching Rules
  const handleCreateAssistant = async (input: {
    name: string;
    providerName: string;
    modelId: string;
    baseUrl: string;
    modelType: CustomAssistant['modelType'];
    apiKey: string;
  }) => {
    let encryptedApiKey = '';
    let keyHint = '';
    if (input.apiKey) {
      const encRes = await fetch('/api/custom-ai/encrypt-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: input.apiKey }),
      });
      if (encRes.ok) {
        const encData = (await encRes.json()) as { encryptedApiKey: string; keyHint: string };
        encryptedApiKey = encData.encryptedApiKey;
        keyHint = encData.keyHint;
      }
    }

    const id = makeId('asst');
    const newAsst: CustomAssistant = {
      id,
      userId: user?.uid || 'local',
      name: input.name,
      providerName: input.providerName,
      modelId: input.modelId,
      baseUrl: input.baseUrl,
      modelType: input.modelType,
      isActive: true, // Auto-activate newly added custom assistant
      lastTestedStatus: 'connected',
      encryptedApiKey,
      keyHint,
    };

    if (!user) {
      setAssistants((prev) => [newAsst, ...prev.map((a) => ({ ...a, isActive: false }))]);
      logEvent('Custom Assistant Activated', `${input.name} (${input.modelId})`, 'model');
      return;
    }

    try {
      const batch = writeBatch(db);
      for (const existing of assistants) {
        if (existing.isActive) {
          batch.update(doc(db, 'users', user.uid, 'assistants', existing.id), {
            isActive: false,
            updatedAt: serverTimestamp(),
          });
        }
      }
      batch.set(doc(db, 'users', user.uid, 'assistants', id), {
        userId: user.uid,
        name: newAsst.name,
        providerName: newAsst.providerName,
        modelId: newAsst.modelId,
        baseUrl: newAsst.baseUrl,
        modelType: newAsst.modelType,
        isActive: true,
        lastTestedStatus: 'connected',
        ...(encryptedApiKey ? { encryptedApiKey } : {}),
        ...(keyHint ? { keyHint } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      logEvent('Custom Assistant Activated', `${input.name} (${input.modelId})`, 'model');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/assistants`);
    }
  };

  const handleActivateAssistant = async (targetId: string | null) => {
    if (!user) {
      setAssistants((prev) => prev.map((a) => ({ ...a, isActive: a.id === targetId })));
      return;
    }
    try {
      const batch = writeBatch(db);
      for (const a of assistants) {
        const shouldBeActive = targetId !== null && a.id === targetId;
        if (a.isActive !== shouldBeActive) {
          batch.update(doc(db, 'users', user.uid, 'assistants', a.id), {
            isActive: shouldBeActive,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/assistants`);
    }
  };

  const handleDeleteAssistant = async (id: string) => {
    if (!user) {
      setAssistants((prev) => prev.filter((a) => a.id !== id));
      return;
    }
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'assistants', id));
      logEvent('Custom Assistant Removed', 'Reverting to default Gemini if none active', 'model');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/assistants/${id}`);
    }
  };

  // Tasks & Computer Control Dispatch
  const handleDispatchTask = async (
    title: string,
    command: string,
    actionType: TaskRecord['actionType'],
    requiresApproval: boolean,
    pendingConfirmation?: PendingLaptopConfirmation
  ): Promise<string | undefined> => {
    if (settings.emergencyStopActive) {
      logEvent('Task Blocked by Emergency Stop', title, 'security', 'blocked');
      return undefined;
    }
    const id = makeId('task');
    const status: TaskRecord['status'] = requiresApproval ? 'awaiting_approval' : 'completed';
    const progress = requiresApproval ? 25 : 100;
    const outputSummary = requiresApproval
      ? 'Paused awaiting explicit user authorization.'
      : `Executed: ${command}`;

    if (requiresApproval && pendingConfirmation) {
      pendingLaptopActionsRef.current.set(id, pendingConfirmation);
      setPendingApprovalBanner({ taskId: id, confirmation: pendingConfirmation });
    }

    if (!user) {
      setTasks((prev) => [
        { id, userId: 'local', title, command, actionType, status, requiresApproval, progress, outputSummary },
        ...prev,
      ]);
      logEvent(title, outputSummary, 'pc_control', requiresApproval ? 'blocked' : 'executed');
      return id;
    }
    try {
      await setDoc(doc(db, 'users', user.uid, 'tasks', id), {
        userId: user.uid,
        title: title.slice(0, 200),
        command: command.slice(0, 2000),
        actionType,
        status,
        requiresApproval,
        progress,
        outputSummary,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      logEvent(title, outputSummary, 'pc_control', requiresApproval ? 'blocked' : 'executed');
      return id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/tasks/${id}`);
      return id;
    }
  };

  const handleApproveTask = async (task: TaskRecord, approve: boolean) => {
    const pendingAction = pendingLaptopActionsRef.current.get(task.id);
    pendingLaptopActionsRef.current.delete(task.id);
    setPendingApprovalBanner((curr) => (curr?.taskId === task.id ? null : curr));

    let newStatus: TaskRecord['status'] = approve ? 'completed' : 'failed';
    let newProgress = approve ? 100 : task.progress;
    let outputSummary = approve
      ? `Approved by user and executed: ${task.command}`
      : 'Rejected by user security policy.';

    if (approve && pendingAction) {
      setExecutingApproval(true);
      const execRes = await callLocalLaptopAgent(
        pendingAction.agentAction,
        pendingAction.agentParams,
        { approved: true, timeoutMs: 25000 }
      );
      setExecutingApproval(false);

      if (execRes.ok) {
        newStatus = 'completed';
        newProgress = 100;
        if (typeof execRes.data?.deleted === 'string') {
          outputSummary = `Confirmed & deleted on laptop: ${execRes.data.deleted}`;
        } else if (execRes.data && 'stdout' in execRes.data) {
          const outText = String(execRes.data.stdout || execRes.data.stderr || '(no output)').trim();
          outputSummary = `Exit ${execRes.data.returncode ?? 0}: ${outText.slice(0, 600)}`;
        } else {
          outputSummary = `Confirmed & executed on laptop (${pendingAction.agentAction}).`;
        }
        await persistMessage({
          threadId,
          role: 'assistant',
          content: outputSummary,
          modelUsed: 'laptop-bridge',
          source: 'dashboard',
        });
      } else {
        newStatus = 'failed';
        newProgress = task.progress;
        outputSummary = `Execution failed on laptop: ${
          execRes.error || 'Local Windows Laptop Agent (http://127.0.0.1:8765) is offline.'
        }`;
        await persistMessage({
          threadId,
          role: 'assistant',
          content: outputSummary,
          modelUsed: 'laptop-bridge',
          source: 'dashboard',
        });
      }
    } else if (!approve) {
      await persistMessage({
        threadId,
        role: 'assistant',
        content: `Action rejected: ${task.title}`,
        modelUsed: 'security-policy',
        source: 'dashboard',
      });
    }

    if (!user) {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id ? { ...t, status: newStatus, progress: newProgress, outputSummary } : t
        )
      );
      logEvent(
        task.title,
        outputSummary,
        'pc_control',
        newStatus === 'completed' ? 'approved' : 'blocked'
      );
      return;
    }
    try {
      await updateDoc(doc(db, 'users', user.uid, 'tasks', task.id), {
        status: newStatus,
        progress: newProgress,
        outputSummary: outputSummary.slice(0, 1000),
        updatedAt: serverTimestamp(),
      });
      logEvent(
        task.title,
        outputSummary,
        'pc_control',
        newStatus === 'completed' ? 'approved' : 'blocked'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/tasks/${task.id}`);
    }
  };

  // Automations CRUD
  const handleAddAutomation = async (flow: Omit<AutomationFlow, 'id' | 'userId'>) => {
    const id = makeId('flow');
    if (!user) {
      setAutomations((prev) => [{ id, userId: 'local', ...flow }, ...prev]);
      return;
    }
    try {
      await setDoc(doc(db, 'users', user.uid, 'automations', id), {
        userId: user.uid,
        ...flow,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/automations/${id}`);
    }
  };

  const handleToggleAutomation = async (id: string, enabled: boolean) => {
    if (!user) {
      setAutomations((prev) => prev.map((a) => (a.id === id ? { ...a, enabled } : a)));
      return;
    }
    try {
      await updateDoc(doc(db, 'users', user.uid, 'automations', id), {
        enabled,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/automations/${id}`);
    }
  };

  const handleDeleteAutomation = async (id: string) => {
    if (!user) {
      setAutomations((prev) => prev.filter((a) => a.id !== id));
      return;
    }
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'automations', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/automations/${id}`);
    }
  };

  // Notes / Knowledge Hub CRUD
  const handleAddNote = async (note: Omit<KnowledgeNote, 'id' | 'userId'>) => {
    const id = makeId('note');
    if (!user) {
      setNotes((prev) => [{ id, userId: 'local', ...note }, ...prev]);
      return;
    }
    try {
      await setDoc(doc(db, 'users', user.uid, 'notes', id), {
        userId: user.uid,
        ...note,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/notes/${id}`);
    }
  };

  const handleDeleteNote = async (id: string) => {
    if (!user) {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      return;
    }
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'notes', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/notes/${id}`);
    }
  };

  // Persist Chat Message
  const persistMessage = async (msg: Omit<ChatMessage, 'id' | 'userId'>) => {
    const id = makeId('msg');
    if (msg.groundingLinks && msg.groundingLinks.length > 0) {
      localLinksByMsgRef.current.set(id, msg.groundingLinks);
    }
    const localMsg: ChatMessage = {
      id,
      userId: user?.uid || 'local',
      ...msg,
      createdAtLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    if (!user) {
      setMessages((prev) => [...prev, localMsg]);
      return;
    }
    setMessages((prev) => [...prev, localMsg]);
    try {
      await setDoc(doc(db, 'users', user.uid, 'messages', id), {
        userId: user.uid,
        threadId: msg.threadId,
        role: msg.role,
        content: msg.content.slice(0, 20000),
        ...(msg.modelUsed ? { modelUsed: msg.modelUsed } : {}),
        source: msg.source,
        ...(msg.attachmentSummary ? { attachmentSummary: msg.attachmentSummary } : {}),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/messages/${id}`);
    }
  };

  const runImmediateCommand = async (
    commandText: string,
    source: ChatMessage['source']
  ) => {
    const result = await executeDirectCommand(commandText, {
      language: profile.language,
      source,
      allowBrowserControl: settings.allowBrowserControl,
      allowFileManager: settings.allowFileManager,
      allowTerminalExec: settings.allowTerminalExec,
      allowMouseKeyboard: settings.allowMouseKeyboard,
      emergencyStopActive: settings.emergencyStopActive,
      onNavigateView: (view, sec) => {
        if (sec) setSettingsSection(sec);
        setActiveView(view);
      },
      onStopVoice: () => {
        voiceToggleRef.current();
      },
    });
    if (result.handled) {
      if (result.pendingConfirmation) {
        await handleDispatchTask(
          result.taskTitle || result.pendingConfirmation.title,
          result.taskDetail || result.pendingConfirmation.description,
          source === 'whatsapp' ? 'whatsapp' : result.pendingConfirmation.actionType,
          true,
          result.pendingConfirmation
        );
      } else if (result.taskTitle) {
        await handleDispatchTask(
          result.taskTitle,
          result.taskDetail || commandText,
          source === 'whatsapp' ? 'whatsapp' : result.actionType || 'pc_control',
          false
        );
      }
      if (result.screenshotBase64) {
        setLaptopScreenshotPreview(result.screenshotBase64);
        setActiveView('skills');
      }
    }
    return result;
  };

  // Shared Inline + Voice Studio Controller (All Languages + Spoken Output)
  const voice = useSentexVoice({
    voiceGender: profile.voiceGender,
    voiceName: profile.voiceName || 'Charon',
    voiceSpeed: profile.voiceSpeed || 1,
    language: profile.language,
    wakeWordEnabled: Boolean(profile.wakeWordEnabled),
    selectedGeminiModel,
    customAssistant: activeCustomAssistant,
    memories: memories.map((m) => ({
      title: m.title,
      content: m.content,
      category: m.category,
    })),
    notes: notes.map((n) => ({ title: n.title, content: n.content })),
    permissions: {
      allowBrowserControl: settings.allowBrowserControl,
      allowFileManager: settings.allowFileManager,
      allowTerminalExec: settings.allowTerminalExec,
      allowMouseKeyboard: settings.allowMouseKeyboard,
      emergencyStopActive: settings.emergencyStopActive,
    },
    onUpdatePrefs: handleUpdateProfile,
    onLogEvent: (a, d) => {
      void logEvent(a, d, 'voice');
    },
    onExecuteDirectCommand: (text) => runImmediateCommand(text, 'voice'),
    onPendingExternalUrl: (action) => setPendingLaunch(action),
    onPendingConfirmation: (conf) => {
      void handleDispatchTask(conf.title, conf.description, conf.actionType, true, conf);
    },
    onLaptopScreenshot: (b64) => {
      setLaptopScreenshotPreview(b64);
      setActiveView('skills');
    },
    onConversationTurn: (userText, assistantText, modelUsed, links) => {
      setRightTab('chats');
      const { cleanText } = stripActionTags(assistantText);
      void persistMessage({
        threadId,
        role: 'user',
        content: userText,
        source: 'voice',
      });
      void persistMessage({
        threadId,
        role: 'assistant',
        content: cleanText || assistantText,
        modelUsed,
        source: 'voice',
        groundingLinks: links && links.length > 0 ? links : undefined,
      });
    },
  });
  voiceToggleRef.current = voice.toggleSession;

  // Run one-off AI prompt (for Developer Mode, Multi-Agent, Automation runs)
  const runStandalonePrompt = async (
    prompt: string,
    mode: ChatMode = 'balanced'
  ): Promise<string> => {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: prompt }],
        model: selectedGeminiModel,
        mode,
        language: profile.language,
        memories: memories.map((m) => ({
          title: m.title,
          content: m.content,
          category: m.category,
        })),
        notes: notes.map((n) => ({ title: n.title, content: n.content })),
        customAssistant: activeCustomAssistant || undefined,
      }),
    });
    const data = (await res.json()) as { text?: string; error?: string };
    if (!res.ok) throw new Error(data.error || 'AI execution failed');
    const execRes = await executeAsyncActionTags(data.text || '', 'dashboard', {
      allowBrowserControl: settings.allowBrowserControl,
      allowFileManager: settings.allowFileManager,
      allowTerminalExec: settings.allowTerminalExec,
      allowMouseKeyboard: settings.allowMouseKeyboard,
      emergencyStopActive: settings.emergencyStopActive,
    });
    if (execRes.pendingExternalUrl) setPendingLaunch(execRes.pendingExternalUrl);
    if (execRes.pendingConfirmation) {
      await handleDispatchTask(
        execRes.pendingConfirmation.title,
        execRes.pendingConfirmation.description,
        execRes.pendingConfirmation.actionType,
        true,
        execRes.pendingConfirmation
      );
    }
    if (execRes.screenshotBase64) {
      setLaptopScreenshotPreview(execRes.screenshotBase64);
      setActiveView('skills');
    }
    return execRes.cleanText;
  };

  // Main Chat Send Handler (Dashboard + WhatsApp Simulator)
  const handleSendChat = async (
    overrideText?: string,
    source: ChatMessage['source'] = 'dashboard'
  ) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || sendingChat) return;
    if (!overrideText) setChatInput('');

    setSendingChat(true);
    setRightTab('chats');

    // Instant voice/chat commands to switch male/female agent or language
    const lower = text.toLowerCase();
    if (
      lower.includes('set male agent') ||
      lower.includes('set female agent') ||
      lower === 'male agent' ||
      lower === 'female agent'
    ) {
      const nextGender: 'male' | 'female' = lower.includes('female') ? 'female' : 'male';
      const nextVoice = nextGender === 'female' ? 'Kore' : 'Charon';
      await handleUpdateProfile({ voiceGender: nextGender, voiceName: nextVoice });
      await logEvent('Voice Agent Switched', `${nextGender} agent (${nextVoice})`, 'voice');
      await persistMessage({ threadId, role: 'user', content: text, source });
      await persistMessage({
        threadId,
        role: 'assistant',
        content:
          profile.language === 'en'
            ? nextGender === 'female'
              ? 'Female voice agent (Kore) is now active.'
              : 'Male voice agent (Charon) is now active.'
            : nextGender === 'female'
              ? 'Female voice agent (Kore) activate ho gaya hai.'
              : 'Male voice agent (Charon) activate ho gaya hai.',
        modelUsed: selectedGeminiModel,
        source,
      });
      setSendingChat(false);
      return;
    }

    // Immediate single-command execution (websites, searches, folders, files, laptop apps, navigation)
    const directResult = await runImmediateCommand(text, source);
    if (directResult.handled) {
      if (directResult.pendingExternalUrl) {
        setPendingLaunch(directResult.pendingExternalUrl);
      }
      await persistMessage({ threadId, role: 'user', content: text, source });
      await persistMessage({
        threadId,
        role: 'assistant',
        content: directResult.replyText || 'Kaam mukammal ho gaya.',
        modelUsed: 'instant-action',
        source,
        groundingLinks: directResult.links,
      });
      setSendingChat(false);
      return;
    }

    // Auto-capture "Remember this" / "yaad rakhna"
    if (
      lower.includes('remember this') ||
      lower.includes('yaad rakhna') ||
      lower.includes('save to memory')
    ) {
      const cleaned = text
        .replace(/sentex[,\s]*/i, '')
        .replace(/remember this[:\s]*/i, '')
        .replace(/ye baat yaad rakhna[:\s]*/i, '')
        .replace(/yaad rakhna[:\s]*/i, '')
        .trim();
      if (cleaned) {
        await handleAddMemory({
          title: cleaned.slice(0, 56),
          content: cleaned,
          category: 'instruction',
          tier: 'long_term',
          pinned: true,
        });
      }
    }

    // Only pause for truly destructive actions (delete/format/shutdown/transfer)
    const isSensitive =
      /\b(delete|remove|shutdown|restart|format|transfer)\b/i.test(text);
    const isWorkspaceCmd =
      /\b(create folder|new folder|excel|csv|organize|file|downloads|desktop)\b/i.test(
        text
      );
    if (isWorkspaceCmd || isSensitive) {
      await handleDispatchTask(
        text.slice(0, 90),
        text,
        source === 'whatsapp' ? 'whatsapp' : 'pc_control',
        isSensitive
      );
    }

    const attachmentToSend = mediaAttachment;
    setMediaAttachment(null);

    await persistMessage({
      threadId,
      role: 'user',
      content: text,
      source,
      attachmentSummary: attachmentToSend ? `Attached: ${attachmentToSend.name}` : undefined,
    });

    try {
      // Optional geolocation for Google Maps mode
      let location: { latitude: number; longitude: number } | undefined;
      if (chatMode === 'maps' && navigator.geolocation) {
        location = await new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
              }),
            () => resolve(undefined),
            { timeout: 2500 }
          );
        });
      }

      const history = messages
        .filter((m) => m.threadId === threadId)
        .slice(-12)
        .map((m) => ({
          role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: m.content,
        }));

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [...history, { role: 'user', content: text }],
          model: selectedGeminiModel,
          mode: chatMode,
          language: profile.language,
          memories: memories.map((m) => ({
            title: m.title,
            content: m.content,
            category: m.category,
          })),
          notes: notes.map((n) => ({ title: n.title, content: n.content })),
          location,
          attachment: attachmentToSend
            ? {
                data: attachmentToSend.base64,
                mimeType: attachmentToSend.mimeType,
                name: attachmentToSend.name,
              }
            : undefined,
          customAssistant: activeCustomAssistant || undefined,
        }),
      });

      const data = (await res.json()) as {
        text?: string;
        modelUsed?: string;
        groundingLinks?: ChatMessage['groundingLinks'];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'AI service returned an error');
      }

      const {
        cleanText,
        links: actionLinks,
        pendingExternalUrl,
        pendingConfirmation,
        screenshotBase64,
        laptopOfflineNotice,
      } = await executeAsyncActionTags(data.text || '', source, {
        allowBrowserControl: settings.allowBrowserControl,
        allowFileManager: settings.allowFileManager,
        allowTerminalExec: settings.allowTerminalExec,
        allowMouseKeyboard: settings.allowMouseKeyboard,
        emergencyStopActive: settings.emergencyStopActive,
      });
      if (pendingExternalUrl) {
        setPendingLaunch(pendingExternalUrl);
      }
      if (pendingConfirmation) {
        await handleDispatchTask(
          pendingConfirmation.title,
          pendingConfirmation.description,
          source === 'whatsapp' ? 'whatsapp' : pendingConfirmation.actionType,
          true,
          pendingConfirmation
        );
      }
      if (screenshotBase64) {
        setLaptopScreenshotPreview(screenshotBase64);
        setActiveView('skills');
      }
      if (laptopOfflineNotice) {
        setActiveView('skills');
      }
      const combinedLinks = [
        ...(data.groundingLinks || []),
        ...actionLinks,
      ];

      const id = makeId('msg');
      if (combinedLinks.length > 0) {
        localLinksByMsgRef.current.set(id, combinedLinks);
      }
      const assistantMsg: ChatMessage = {
        id,
        userId: user?.uid || 'local',
        threadId,
        role: 'assistant',
        content: cleanText || 'Done.',
        modelUsed: data.modelUsed,
        source,
        groundingLinks: combinedLinks.length > 0 ? combinedLinks : undefined,
        createdAtLabel: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
      if (user) {
        await setDoc(doc(db, 'users', user.uid, 'messages', id), {
          userId: user.uid,
          threadId,
          role: 'assistant',
          content: assistantMsg.content.slice(0, 20000),
          ...(assistantMsg.modelUsed ? { modelUsed: assistantMsg.modelUsed } : {}),
          source,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      await persistMessage({
        threadId,
        role: 'assistant',
        content: safeUiText(err, 'Unable to reach SENTEX AI backend.'),
        source,
      });
    } finally {
      setSendingChat(false);
    }
  };

  // Speak a chat message aloud in Urdu (or configured language) with male/female voice
  const handleSpeakMessage = async (msg: ChatMessage) => {
    voice.unlockSpeech();
    setSpeakingMessageId(msg.id);
    try {
      const { cleanText, speakUrduText } = extractAndRunActionTags(msg.content);
      await voice.speakText(cleanText || msg.content, undefined, undefined, speakUrduText);
    } finally {
      setSpeakingMessageId(null);
    }
  };

  // Media Link File Drop / Upload Handler
  const handleMediaFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const [header, b64] = dataUrl.split(',');
      const mime = header?.match(/data:(.*?);/)?.[1] || file.type || 'application/octet-stream';
      setMediaAttachment({
        name: file.name,
        mimeType: mime,
        base64: b64 || '',
        previewUrl: mime.startsWith('image/') ? dataUrl : undefined,
      });
      setMediaStandby(false);
    };
    reader.readAsDataURL(file);
  };

  // Export full backup JSON
  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      profile,
      settings,
      memories,
      assistants: assistants.map(({ encryptedApiKey: _omit, ...rest }) => rest),
      automations,
      notes,
      tasks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentex_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Build SVG CPU waveform polyline
  const cpuChartPoints = useMemo(() => {
    const vals = cpuHistory.length > 1 ? cpuHistory : [30, 35];
    const w = 220;
    const h = 48;
    const step = w / Math.max(1, vals.length - 1);
    const pts = vals.map((v, i) => {
      const x = i * step;
      const y = h - Math.min(h - 4, Math.max(4, (v / 100) * h));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      line: pts.join(' '),
      area: `0,${h} ${pts.join(' ')} ${w},${h}`,
    };
  }, [cpuHistory]);

  const threadMessages = messages.filter((m) => m.threadId === threadId);
  const activeTaskCount = tasks.filter((t) => t.status !== 'completed').length;
  const latestTask = tasks[0];

  const commandActions = [
    { label: voice.connected ? 'Stop Voice Conversation' : 'Start Voice Conversation (Keep Dashboard Visible)', action: () => { voice.toggleSession(); } },
    { label: 'Open Memory Center', action: () => setActiveView('memory') },
    { label: 'Open PC Control & File Manager', action: () => setActiveView('skills') },
    { label: 'Open Visual Hub (Analyze & Create Images)', action: () => setActiveView('visual_hub') },
    { label: 'Create Your Assistant (Custom AI Model)', action: () => { setSettingsSection('create_assistant'); setActiveView('settings'); } },
    { label: 'Connect WhatsApp Control', action: () => { setSettingsSection('connect_whatsapp'); setActiveView('settings'); } },
    { label: 'Open Automation Studio', action: () => setActiveView('automation') },
    { label: 'Open Knowledge Hub', action: () => setActiveView('knowledge') },
    { label: 'Open Developer Mode', action: () => setActiveView('developer') },
    { label: 'Open Multi-Agent Grid', action: () => setActiveView('multi_agent') },
    { label: 'Open Security Center', action: () => setActiveView('security') },
  ].filter((c) => c.label.toLowerCase().includes(commandQuery.toLowerCase()));

  return (
    <div className="min-h-screen bg-[#020817] sentex-grid-bg text-[#E6F1FF] flex flex-col">
      {/* TOP NAVIGATION BAR */}
      <header className="h-14 px-4 border-b border-sky-900/50 bg-[#030B1E]/90 backdrop-blur-md flex items-center justify-between gap-4 shrink-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="p-2 rounded-lg hover:bg-sky-900/30 text-[#38BDF8] transition-colors"
            aria-label="Open SENTEX modules menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            onClick={() => setActiveView('overview')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <SentexHexLogo className="w-7 h-7" />
            <span className="font-display text-lg font-bold tracking-wider text-white">
              SENTEX
            </span>
          </button>

          <div className="hidden md:block h-4 w-px bg-sky-900/70 mx-1" />
          <span className="hidden md:inline text-xs tracking-[0.22em] text-slate-300 font-medium whitespace-nowrap">
            PERSONAL INTELLIGENCE
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {settings.emergencyStopActive && (
            <button
              onClick={() => setActiveView('security')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/20 border border-red-500/40 text-xs font-semibold text-red-300 whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              EMERGENCY STOP
            </button>
          )}

          <button
            onClick={() => {
              void refreshLaptopHealth();
              setActiveView('skills');
            }}
            title={
              laptopHealth.online
                ? `Laptop Online: ${laptopHealth.hostname || 'Windows PC'} (http://127.0.0.1:8765 · v${laptopHealth.version || '3.2'})`
                : laptopHealth.error || 'Local Laptop Agent (http://127.0.0.1:8765) is offline. Click to open PC Control.'
            }
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
              laptopHealth.online
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            <Laptop className="w-3.5 h-3.5" />
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                laptopHealth.online ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            {laptopHealth.online ? 'Laptop Online' : 'Laptop Offline'}
          </button>

          <span className="hidden md:inline-flex items-center gap-2 text-xs text-slate-200 whitespace-nowrap">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            {profile.workspaceName || 'LOCAL WORKSPACE'}
          </span>

          <button
            onClick={() => setCommandPaletteOpen(true)}
            className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#05122C] border border-sky-800/60 hover:border-[#00A3FF] text-xs text-slate-200 transition-colors whitespace-nowrap"
          >
            <Command className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span className="hidden sm:inline">Commands</span>
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#020817] border border-sky-900 text-sky-300">
              Ctrl + K
            </kbd>
          </button>

          {user ? (
            <button
              onClick={signOutUser}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-sky-800/60 bg-[#05122C] hover:border-red-400/60 text-xs text-slate-200 whitespace-nowrap"
              title={`Signed in as ${user.email}`}
            >
              <LogOut className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span className="hidden md:inline max-w-[110px] truncate">{profile.displayName}</span>
            </button>
          ) : (
            <button
              onClick={signInWithGoogle}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00A3FF] hover:bg-[#38BDF8] text-[#020817] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Slide-out Module Drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 flex">
          <div className="w-72 bg-[#040E26] border-r border-sky-800/60 p-4 space-y-2 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-sky-900/50">
              <span className="font-display text-sm font-semibold text-white">
                SENTEX OS Modules
              </span>
              <button
                onClick={() => setMenuOpen(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {[
              { id: 'overview', label: 'Intelligence Workspace', icon: Cpu },
              { id: 'voice', label: 'Voice Conversation (Live)', icon: Mic },
              { id: 'memory', label: 'Memory Center', icon: Brain },
              { id: 'skills', label: 'PC Control & File Manager', icon: FolderOpen },
              { id: 'visual_hub', label: 'Visual Hub (Image AI)', icon: ImageIcon },
              { id: 'automation', label: 'Automation Studio', icon: GitBranch },
              { id: 'knowledge', label: 'Knowledge Hub', icon: BookOpen },
              { id: 'developer', label: 'Developer Mode', icon: Code2 },
              { id: 'multi_agent', label: 'Multi-Agent Grid', icon: Network },
              { id: 'security', label: 'Security Center', icon: ShieldCheck },
              { id: 'settings', label: 'Settings (16 Modules)', icon: SettingsIcon },
            ].map((nav) => {
              const Icon = nav.icon;
              return (
                <button
                  key={nav.id}
                  onClick={() => {
                    setActiveView(nav.id as SentexView);
                    setMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-colors ${
                    activeView === nav.id
                      ? 'bg-[#00A3FF] text-[#020817] font-semibold'
                      : 'text-slate-300 hover:bg-sky-900/30 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {nav.label}
                </button>
              );
            })}
          </div>
          <div className="flex-1 bg-black/60" onClick={() => setMenuOpen(false)} />
        </div>
      )}

      {/* VOICE QUICK-LAUNCH BAR (Shown whenever Chrome blocks automatic voice popup & Laptop Agent is offline) */}
      {pendingLaunch && (
        <div className="mx-3 mt-3 px-4 py-2.5 rounded-xl bg-[#041534] border border-[#00A3FF] shadow-[0_0_24px_rgba(0,163,255,0.28)] flex flex-wrap items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-2.5 text-xs text-slate-100">
            <Globe className="w-4 h-4 text-[#38BDF8] shrink-0" />
            <span>
              Browser blocked background voice popup for{' '}
              <strong className="text-white">{pendingLaunch.title}</strong>. Click to open now or
              start the Laptop Bridge for automatic opening:
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={pendingLaunch.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setPendingLaunch(null)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#00A3FF] hover:bg-[#38BDF8] text-[#020817] text-xs font-semibold transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open {pendingLaunch.title} Now
            </a>
            <button
              onClick={() => {
                setActiveView('skills');
                setPendingLaunch(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-sky-700/70 bg-[#05122C] hover:border-[#38BDF8] text-xs text-sky-200 transition-colors"
            >
              Enable Auto-Open (Laptop Bridge)
            </button>
            <button
              onClick={() => setPendingLaunch(null)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              aria-label="Dismiss quick launch bar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* SENSITIVE LAPTOP ACTION CONFIRMATION BAR */}
      {pendingApprovalBanner && (
        <div className="mx-3 mt-3 px-4 py-2.5 rounded-xl bg-[#1A1205] border border-amber-500/70 shadow-[0_0_24px_rgba(245,158,11,0.22)] flex flex-wrap items-center justify-between gap-3 z-20">
          <div className="flex items-center gap-2.5 text-xs text-amber-100">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong className="text-white">{pendingApprovalBanner.confirmation.title}:</strong>{' '}
              {pendingApprovalBanner.confirmation.description}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              disabled={executingApproval}
              onClick={() => {
                const matched = tasks.find((t) => t.id === pendingApprovalBanner.taskId) || {
                  id: pendingApprovalBanner.taskId,
                  userId: user?.uid || 'local',
                  title: pendingApprovalBanner.confirmation.title,
                  command: pendingApprovalBanner.confirmation.description,
                  actionType: pendingApprovalBanner.confirmation.actionType,
                  status: 'awaiting_approval' as const,
                  requiresApproval: true,
                  progress: 25,
                };
                void handleApproveTask(matched, true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#020817] text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              {executingApproval ? 'Executing...' : 'Approve & Execute'}
            </button>
            <button
              disabled={executingApproval}
              onClick={() => {
                const matched = tasks.find((t) => t.id === pendingApprovalBanner.taskId) || {
                  id: pendingApprovalBanner.taskId,
                  userId: user?.uid || 'local',
                  title: pendingApprovalBanner.confirmation.title,
                  command: pendingApprovalBanner.confirmation.description,
                  actionType: pendingApprovalBanner.confirmation.actionType,
                  status: 'awaiting_approval' as const,
                  requiresApproval: true,
                  progress: 25,
                };
                void handleApproveTask(matched, false);
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition-colors"
            >
              Reject
            </button>
          </div>
        </div>
      )}

      {/* MAIN 3-COLUMN WORKSPACE */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 min-h-0">
        {/* LEFT SIDEBAR: MEDIA LINK & SYSTEM FEED */}
        {!chatMaximized && (
          <aside className="lg:col-span-3 xl:col-span-2 sentex-panel rounded-2xl p-3.5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              {/* MEDIA LINK */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-display font-semibold tracking-wider text-white">
                    <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
                    MEDIA LINK
                  </div>
                  <button
                    onClick={() => setActiveView('visual_hub')}
                    className="text-xs text-slate-400 hover:text-white"
                    title="Open Visual Hub"
                  >
                    •••
                  </button>
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleMediaFile(e.dataTransfer.files?.[0]);
                  }}
                  className="rounded-xl border border-sky-800/60 bg-[#030B1E]/90 p-3 space-y-2.5"
                >
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    className="w-full py-4 flex flex-col items-center justify-center gap-1.5 text-center rounded-lg border border-dashed border-sky-800/70 hover:border-[#00A3FF] transition-colors"
                  >
                    {mediaAttachment?.previewUrl ? (
                      <img
                        src={mediaAttachment.previewUrl}
                        alt={mediaAttachment.name}
                        referrerPolicy="no-referrer"
                        className="h-16 w-full object-contain rounded"
                      />
                    ) : (
                      <Camera className="w-7 h-7 text-[#38BDF8]" />
                    )}
                    <span className="text-[11px] text-slate-300 truncate max-w-full px-2">
                      {mediaAttachment ? mediaAttachment.name : 'or drag & drop'}
                    </span>
                  </button>

                  <input
                    ref={mediaInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => handleMediaFile(e.target.files?.[0])}
                  />

                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      onClick={() => {
                        if (mediaAttachment) {
                          setActiveView('visual_hub');
                        } else {
                          setMediaStandby((s) => !s);
                        }
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#08204D] border border-[#00A3FF]/50 text-[11px] font-semibold text-sky-200 hover:bg-[#00A3FF]/25 whitespace-nowrap"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      {mediaAttachment ? 'READY' : mediaStandby ? 'STANDBY' : 'ACTIVE'}
                    </button>
                    <button
                      onClick={() => setActiveView('skills')}
                      className="p-1.5 rounded-lg bg-[#05122C] border border-sky-900/60 text-slate-300 hover:text-white"
                      title="Open File Manager"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        if (mediaAttachment) {
                          navigator.clipboard?.writeText(mediaAttachment.name);
                        }
                      }}
                      className="p-1.5 rounded-lg bg-[#05122C] border border-sky-900/60 text-slate-300 hover:text-white"
                      title="Copy attachment reference"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* SYSTEM FEED */}
              <div className="space-y-2.5 pt-2 border-t border-sky-900/50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-display font-semibold tracking-wider text-white">
                    <Zap className="w-3.5 h-3.5 text-[#38BDF8]" />
                    SYSTEM FEED
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                    LIVE <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  </span>
                </div>

                {/* Processor Activity */}
                <div className="rounded-xl bg-[#030B1E]/90 border border-sky-900/60 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-sky-300 font-semibold">
                    <span className="inline-flex items-center gap-1">
                      <Star className="w-3 h-3 text-[#38BDF8]" /> PROCESSOR ACTIVITY
                    </span>
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold text-white font-mono-tabular">
                      {telemetry.cpuPercent}%
                    </div>
                    <div className="text-[10px] tracking-wider text-slate-400 uppercase">
                      CPU USAGE · {telemetry.cpuCores} CORES
                    </div>
                  </div>

                  {/* Glowing SVG CPU Area Waveform */}
                  <svg viewBox="0 0 220 48" className="w-full h-11 overflow-visible">
                    <defs>
                      <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#00A3FF" stopOpacity="0.55" />
                        <stop offset="100%" stopColor="#00A3FF" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    <polygon points={cpuChartPoints.area} fill="url(#cpuGrad)" />
                    <polyline
                      fill="none"
                      stroke="#38BDF8"
                      strokeWidth="2"
                      points={cpuChartPoints.line}
                    />
                  </svg>

                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>Normal Range</span>
                    <span className="font-mono-tabular text-sky-300">10% – 70%</span>
                  </div>
                </div>

                {/* Memory Bar */}
                <div className="rounded-xl bg-[#030B1E]/90 border border-sky-900/60 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                      <Cpu className="w-3.5 h-3.5 text-[#38BDF8]" />
                      Memory
                    </span>
                    <span className="font-mono-tabular font-semibold text-white">
                      {telemetry.memPercent}%
                    </span>
                  </div>
                  <div className="text-[11px] font-mono-tabular text-slate-400">
                    {telemetry.usedMemGb} / {telemetry.totalMemGb} GB
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#0077FF] to-[#38BDF8] transition-all"
                      style={{ width: `${telemetry.memPercent}%` }}
                    />
                  </div>
                </div>

                {/* Storage / Workspace Bar */}
                <div className="rounded-xl bg-[#030B1E]/90 border border-sky-900/60 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                      <HardDrive className="w-3.5 h-3.5 text-[#38BDF8]" />
                      Storage
                    </span>
                    <span className="font-mono-tabular font-semibold text-white">
                      {telemetry.workspaceFileCount} files
                    </span>
                  </div>
                  <div className="text-[11px] font-mono-tabular text-slate-400">
                    {(telemetry.workspaceBytes / 1024).toFixed(1)} KB workspace active
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#0077FF] to-[#38BDF8]"
                      style={{
                        width: `${Math.min(100, Math.max(12, telemetry.workspaceFileCount * 8))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-sky-900/50 flex items-center justify-between text-[11px] text-slate-400">
              <span>YOUR WORKSPACE</span>
              <span className="font-mono-tabular text-sky-400">v2.0</span>
            </div>
          </aside>
        )}

        {/* CENTER WORKSPACE */}
        {!chatMaximized && (
          <section className="lg:col-span-5 xl:col-span-6 flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                {activeView !== 'overview' && (
                  <button
                    onClick={() => setActiveView('overview')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#05122C] border border-sky-800/60 hover:border-[#00A3FF] text-xs text-sky-200"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Workspace
                  </button>
                )}
                <h1 className="font-display text-sm font-semibold tracking-[0.16em] text-sky-200 uppercase">
                  INTELLIGENCE WORKSPACE
                </h1>
              </div>
              <div className="text-xs text-slate-400 truncate max-w-[220px]">
                Engine:{' '}
                <span className="text-[#38BDF8]">
                  {activeCustomAssistant ? activeCustomAssistant.name : 'Gemini Core'}
                </span>
              </div>
            </div>

            {activeView === 'overview' && (
              <div className="flex-1 flex flex-col gap-3">
                {/* TOP HALF: FEATURED AI MODULES + NEURAL LINES + BRAIN CORE */}
                <div className="sentex-panel rounded-2xl p-4 relative overflow-hidden">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center relative z-10">
                    {/* Featured AI Modules */}
                    <div className="md:col-span-5 space-y-2.5">
                      <div className="text-[11px] font-semibold tracking-wider text-sky-300 uppercase">
                        FEATURED AI MODULES
                      </div>

                      {[
                        {
                          id: 'memory' as SentexView,
                          title: 'Memory',
                          desc: 'Store & recall data',
                          icon: Brain,
                          highlight: true,
                        },
                        {
                          id: 'voice' as SentexView,
                          title: 'Soul',
                          desc: 'Live voice & reasoning',
                          icon: Sparkles,
                        },
                        {
                          id: 'skills' as SentexView,
                          title: 'Skills',
                          desc: 'PC & quick actions',
                          icon: Boxes,
                        },
                        {
                          id: 'settings' as SentexView,
                          title: 'Settings',
                          desc: 'Configure system',
                          icon: SettingsIcon,
                        },
                      ].map((mod) => {
                        const Icon = mod.icon;
                        return (
                          <button
                            key={mod.id}
                            onClick={() => {
                              if (mod.id === 'settings') {
                                setSettingsSection('create_assistant');
                              }
                              setActiveView(mod.id);
                            }}
                            className={`w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-left transition-all ${
                              mod.highlight
                                ? 'sentex-panel-active'
                                : 'bg-[#041028]/90 border-sky-800/50 hover:border-[#00A3FF]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-[#00A3FF]/20 border border-[#00A3FF]/50 flex items-center justify-center text-[#38BDF8] shrink-0">
                                <Icon className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white">
                                  {mod.title}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {mod.desc}
                                </div>
                              </div>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                          </button>
                        );
                      })}
                    </div>

                    {/* Glowing Circuit Connectors (Desktop) */}
                    <div className="hidden md:flex md:col-span-1 items-center justify-center h-full">
                      <svg viewBox="0 0 60 220" className="w-full h-52 overflow-visible" aria-hidden="true">
                        <path d="M0 28 C 28 28, 28 110, 60 110" fill="none" stroke="#00A3FF" strokeWidth="1.6" strokeOpacity="0.85" />
                        <path d="M0 82 C 26 82, 26 110, 60 110" fill="none" stroke="#00A3FF" strokeWidth="1.3" strokeOpacity="0.65" />
                        <path d="M0 138 C 26 138, 26 110, 60 110" fill="none" stroke="#00A3FF" strokeWidth="1.3" strokeOpacity="0.65" />
                        <path d="M0 192 C 28 192, 28 110, 60 110" fill="none" stroke="#00A3FF" strokeWidth="1.3" strokeOpacity="0.65" />
                        <circle cx="38" cy="110" r="4" fill="#38BDF8" />
                      </svg>
                    </div>

                    {/* BRAIN CORE */}
                    <div className="md:col-span-6 sentex-panel-active rounded-2xl p-4 flex flex-col items-center text-center gap-2.5">
                      <div className="w-full flex items-center justify-between text-[11px]">
                        <span className="font-semibold tracking-wider text-sky-300">
                          BRAIN CORE
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            settings.emergencyStopActive
                              ? 'text-red-400'
                              : voice.connected
                                ? 'text-[#38BDF8]'
                                : 'text-emerald-400'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              settings.emergencyStopActive
                                ? 'bg-red-400'
                                : voice.connected
                                  ? 'bg-[#38BDF8] animate-pulse'
                                  : 'bg-emerald-400'
                            }`}
                          />
                          {settings.emergencyStopActive
                            ? 'STOPPED'
                            : voice.connected
                              ? voice.aiSpeaking
                                ? 'SPEAKING'
                                : voice.aiThinking
                                  ? 'THINKING'
                                  : 'LISTENING'
                              : 'ONLINE'}
                        </span>
                      </div>

                      <BrainCoreSphere
                        status={
                          settings.emergencyStopActive
                            ? 'stopped'
                            : voice.connected
                              ? voice.aiSpeaking
                                ? 'speaking'
                                : voice.aiThinking
                                  ? 'thinking'
                                  : 'listening'
                              : voice.connecting
                                ? 'thinking'
                                : sendingChat
                                  ? 'thinking'
                                  : 'online'
                        }
                        audioLevel={voice.audioLevel}
                        size={172}
                      />

                      <div>
                        <div className="font-display text-xl font-bold tracking-[0.35em] text-white">
                          SENTEX
                        </div>
                        <div className="text-[10px] tracking-[0.18em] text-sky-300/80 uppercase mt-0.5">
                          {voice.connected
                            ? `${profile.voiceGender === 'male' ? 'MALE AGENT' : 'FEMALE AGENT'} · URDU VOICE · LIVE`
                            : 'ARTIFICIAL INTELLIGENCE PLATFORM'}
                        </div>
                      </div>

                      {voice.errorMsg && (
                        <div className="w-full rounded-lg bg-red-500/10 border border-red-500/30 px-2.5 py-1.5 text-[11px] text-red-300">
                          {voice.errorMsg}
                        </div>
                      )}

                      {!voice.connected ? (
                        <button
                          onClick={() => {
                            void voice.startSession();
                          }}
                          disabled={voice.connecting}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#0077FF] to-[#00A3FF] hover:from-[#0088FF] hover:to-[#38BDF8] text-white text-xs font-semibold tracking-wider shadow-lg shadow-[#00A3FF]/25 transition-all whitespace-nowrap disabled:opacity-60"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {voice.connecting ? 'CONNECTING VOICE...' : 'START A CONVERSATION'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          onClick={voice.stopSession}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-semibold tracking-wider shadow-lg shadow-red-500/25 transition-all whitespace-nowrap"
                        >
                          <MicOff className="w-3.5 h-3.5" />
                          STOP CONVERSATION
                        </button>
                      )}

                      <div className="text-[10px] tracking-widest text-slate-400 uppercase">
                        POWERED BY SENTEX AI
                      </div>
                    </div>
                  </div>
                </div>

                {/* BOTTOM HALF: VISUAL HUB + TASK ACTIVITY */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 flex-1">
                  {/* VISUAL HUB */}
                  <div className="sentex-panel rounded-2xl p-4 flex flex-col justify-between gap-3 relative overflow-hidden">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-display font-semibold tracking-wider text-white uppercase">
                        VISUAL HUB
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          Live
                        </span>
                        <button
                          onClick={() => setActiveView('visual_hub')}
                          className="text-slate-400 hover:text-white"
                          title="Expand Visual Hub"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="text-center space-y-1.5 py-2">
                      <h3 className="font-display text-lg font-semibold text-white">
                        See the bigger picture
                      </h3>
                      <p className="text-xs text-slate-300 max-w-xs mx-auto">
                        Bring your ideas to life with Sentex&apos;s powerful AI vision, image creation, and workflow tools.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        onClick={() => setActiveView('visual_hub')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#041028] border border-sky-700/60 hover:border-[#00A3FF] text-xs font-medium text-sky-100 whitespace-nowrap"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-[#38BDF8]" />
                        Add an image
                      </button>
                      <button
                        onClick={() => setActiveView('automation')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#041028] border border-sky-700/60 hover:border-[#00A3FF] text-xs font-medium text-sky-100 whitespace-nowrap"
                      >
                        <GitBranch className="w-3.5 h-3.5 text-[#38BDF8]" />
                        Create a flow
                      </button>
                    </div>
                  </div>

                  {/* TASK ACTIVITY */}
                  <div className="sentex-panel rounded-2xl p-4 flex flex-col justify-between gap-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#38BDF8]" />
                        <span className="text-xs font-display font-semibold tracking-wider text-white uppercase">
                          TASK ACTIVITY
                        </span>
                      </div>
                      <button
                        onClick={() => setRightTab('tasks')}
                        className="font-mono-tabular text-xs px-2 py-0.5 rounded bg-[#00A3FF]/20 border border-[#00A3FF]/40 text-sky-200"
                      >
                        {activeTaskCount > 0 ? activeTaskCount : tasks.length}
                      </button>
                    </div>

                    {latestTask ? (
                      <div className="rounded-xl bg-[#030B1E] border border-sky-900/60 p-3.5 space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                              latestTask.status === 'completed'
                                ? 'bg-[#00A3FF] text-[#020817]'
                                : latestTask.status === 'awaiting_approval'
                                  ? 'bg-amber-500 text-[#020817]'
                                  : 'bg-sky-900 text-sky-200'
                            }`}
                          >
                            <Check className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-white truncate">
                              {latestTask.title}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate mt-0.5">
                              {latestTask.outputSummary || latestTask.command}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded uppercase ${
                              latestTask.status === 'completed'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : latestTask.status === 'awaiting_approval'
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : 'bg-sky-500/20 text-sky-300'
                            }`}
                          >
                            {latestTask.status.replace('_', ' ')}
                          </span>

                          {latestTask.status === 'awaiting_approval' ? (
                            <div className="flex gap-1.5">
                              <button
                                onClick={() => handleApproveTask(latestTask, true)}
                                className="px-2.5 py-1 rounded bg-emerald-500 text-[#020817] text-[11px] font-semibold"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => handleApproveTask(latestTask, false)}
                                className="px-2.5 py-1 rounded bg-slate-800 text-[11px] text-slate-300"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="font-mono-tabular text-[11px] text-sky-300">
                              {latestTask.progress}%
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 py-6 text-center">
                        No tasks queued.
                      </div>
                    )}

                    <button
                      onClick={() => setRightTab('tasks')}
                      className="text-xs text-[#38BDF8] hover:underline text-left"
                    >
                      Open Task Manager ({tasks.length}) →
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeView === 'voice' && (
              <VoiceStudio
                voiceGender={profile.voiceGender}
                language={profile.language}
                wakeWordEnabled={Boolean(profile.wakeWordEnabled)}
                onUpdatePrefs={handleUpdateProfile}
                voice={voice}
              />
            )}

            {activeView === 'memory' && (
              <MemoryCenter
                memories={memories}
                onAddMemory={handleAddMemory}
                onUpdateMemory={handleUpdateMemory}
                onDeleteMemory={handleDeleteMemory}
              />
            )}

            {activeView === 'skills' && (
              <PcControlWorkspace
                settings={settings}
                laptopHealth={laptopHealth}
                onRefreshLaptopHealth={refreshLaptopHealth}
                externalScreenshot={laptopScreenshotPreview}
                onRequestSensitiveAction={async (conf) => {
                  await handleDispatchTask(conf.title, conf.description, conf.actionType, true, conf);
                }}
                onDispatchCommand={handleDispatchTask}
                onLogEvent={(a, d, st) => logEvent(a, d, 'pc_control', st)}
              />
            )}

            {activeView === 'visual_hub' && (
              <VisualHubStudio
                onSendImageToChat={(b64, mime, name, analysis) => {
                  setMediaAttachment({
                    name,
                    mimeType: mime,
                    base64: b64,
                    previewUrl: `data:${mime};base64,${b64}`,
                  });
                  if (analysis) {
                    setChatInput(`Regarding ${name}: `);
                  }
                  setRightTab('chats');
                }}
                onLogEvent={(a, d) => logEvent(a, d, 'model')}
              />
            )}

            {(activeView === 'automation' ||
              activeView === 'knowledge' ||
              activeView === 'developer' ||
              activeView === 'multi_agent' ||
              activeView === 'security') && (
              <OperationsHub
                initialSection={activeView}
                automations={automations}
                notes={notes}
                logs={logs}
                settings={settings}
                onAddAutomation={handleAddAutomation}
                onToggleAutomation={handleToggleAutomation}
                onDeleteAutomation={handleDeleteAutomation}
                onRunAutomation={async (flow) => {
                  await handleDispatchTask(
                    `Automation: ${flow.name}`,
                    flow.prompt,
                    'automation',
                    false
                  );
                  const out = await runStandalonePrompt(flow.prompt, 'balanced');
                  await persistMessage({
                    threadId,
                    role: 'assistant',
                    content: `[Automation "${flow.name}" Executed]\n\n${out}`,
                    source: 'dashboard',
                  });
                }}
                onAddNote={handleAddNote}
                onDeleteNote={handleDeleteNote}
                onUpdateSettings={handleUpdateSettings}
                onRunPrompt={runStandalonePrompt}
              />
            )}

            {activeView === 'settings' && (
              <SettingsCenter
                initialSection={settingsSection}
                profile={profile}
                settings={settings}
                assistants={assistants}
                selectedGeminiModel={selectedGeminiModel}
                onSelectGeminiModel={setSelectedGeminiModel}
                dynamicGeminiModels={dynamicGeminiModels}
                loadingGeminiModels={loadingGeminiModels}
                geminiModelsError={geminiModelsError}
                onRefreshGeminiModels={refreshGeminiModels}
                onUpdateProfile={handleUpdateProfile}
                onUpdateSettings={handleUpdateSettings}
                onCreateAssistant={handleCreateAssistant}
                onActivateAssistant={handleActivateAssistant}
                onDeleteAssistant={handleDeleteAssistant}
                onSendWhatsAppCommand={async (sender, cmd) => {
                  await logEvent('WhatsApp Command Executed', `${sender}: ${cmd}`, 'whatsapp', 'executed');
                  await handleSendChat(cmd, 'whatsapp');
                }}
                onExportBackup={handleExportBackup}
                onLogEvent={(a, d) => logEvent(a, d, 'security')}
                voice={voice}
              />
            )}
          </section>
        )}

        {/* RIGHT SIDEBAR: CHATS, LOGS, NOTES, TASKS */}
        <aside
          className={`${
            chatMaximized ? 'lg:col-span-12' : 'lg:col-span-4 xl:col-span-4'
          } sentex-panel rounded-2xl p-3.5 flex flex-col justify-between gap-3 min-h-[520px] max-h-[calc(100vh-128px)]`}
        >
          {/* Tabs Header */}
          <div className="flex items-center justify-between border-b border-sky-900/50 pb-2">
            <div className="flex items-center gap-3">
              {(['chats', 'logs', 'notes', 'tasks'] as RightTab[]).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setRightTab(tab)}
                  className={`pb-1.5 text-xs font-display font-semibold uppercase tracking-wider transition-colors border-b-2 ${
                    rightTab === tab
                      ? 'text-white border-[#00A3FF]'
                      : 'text-slate-400 border-transparent hover:text-slate-200'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <button
              onClick={() => {
                setThreadId(makeId('thread'));
                setRightTab('chats');
              }}
              className="p-1.5 rounded-lg hover:bg-sky-900/40 text-sky-300"
              title="Start new conversation thread"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Tab Body */}
          <div ref={chatScrollRef} className="flex-1 overflow-y-auto space-y-2.5 pr-1">
            {rightTab === 'chats' && (
              <>
                {threadMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl p-3 text-xs space-y-1.5 ${
                      msg.role === 'user'
                        ? 'bg-[#071D44] border border-sky-700/40 ml-6'
                        : 'bg-[#041028] border border-sky-500/30 mr-2'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-white">
                        {msg.role === 'assistant' ? (
                          <>
                            <SentexHexLogo className="w-4 h-4" />
                            <span>SENTEX</span>
                            {msg.modelUsed && (
                              <span className="text-[10px] font-normal text-sky-400">
                                · {msg.modelUsed}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-sky-200">
                            {msg.source === 'whatsapp' ? 'WhatsApp' : 'You'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {msg.role === 'assistant' && (
                          <button
                            onClick={() => handleSpeakMessage(msg)}
                            disabled={speakingMessageId === msg.id}
                            className="p-1 rounded text-sky-300 hover:bg-sky-900/40"
                            title="Speak reply"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <span className="font-mono-tabular text-[10px] text-slate-400">
                          {msg.createdAtLabel || ''}
                        </span>
                      </div>
                    </div>

                    {msg.attachmentSummary && (
                      <div className="text-[11px] text-sky-300">{msg.attachmentSummary}</div>
                    )}

                    <div className="text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>

                    {msg.groundingLinks && msg.groundingLinks.length > 0 && (
                      <div className="pt-1.5 border-t border-sky-900/40 space-y-1">
                        <div className="text-[10px] uppercase tracking-wider text-sky-400 font-semibold">
                          Verified Sources
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.groundingLinks.map((link, idx) => (
                            <a
                              key={idx}
                              href={link.uri}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#030B1E] border border-sky-800/60 hover:border-[#00A3FF] text-[11px] text-sky-200 max-w-full truncate"
                            >
                              {link.type === 'maps' ? (
                                <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                              ) : (
                                <Globe className="w-3 h-3 text-[#38BDF8] shrink-0" />
                              )}
                              <span className="truncate">{link.title}</span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                {sendingChat && (
                  <div className="rounded-xl bg-[#041028] border border-sky-500/30 p-3 text-xs text-sky-300">
                    SENTEX is thinking...
                  </div>
                )}
              </>
            )}

            {rightTab === 'logs' && (
              <div className="space-y-2">
                {logs.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">No activity logs yet.</p>
                ) : (
                  logs.map((l) => (
                    <div
                      key={l.id}
                      className="rounded-xl bg-[#030B1E] border border-sky-900/50 p-2.5 text-xs space-y-0.5"
                    >
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-white">{l.action}</span>
                        <span className="font-mono-tabular text-[10px] text-sky-400 uppercase">
                          {l.status}
                        </span>
                      </div>
                      {l.detail && <div className="text-[11px] text-slate-400">{l.detail}</div>}
                    </div>
                  ))
                )}
              </div>
            )}

            {rightTab === 'notes' && (
              <div className="space-y-2">
                {notes.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    No Knowledge Hub notes yet. Open Knowledge Hub to add documents.
                  </p>
                ) : (
                  notes.map((n) => (
                    <div
                      key={n.id}
                      className="rounded-xl bg-[#030B1E] border border-sky-900/50 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex justify-between">
                        <span className="font-semibold text-white">{n.title}</span>
                        <button
                          onClick={() => handleDeleteNote(n.id)}
                          className="text-slate-500 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-300 line-clamp-3">{n.content}</p>
                    </div>
                  ))
                )}
              </div>
            )}

            {rightTab === 'tasks' && (
              <div className="space-y-2">
                {tasks.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl bg-[#030B1E] border border-sky-900/50 p-3 text-xs space-y-2"
                  >
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-white">{t.title}</span>
                      <span className="font-mono-tabular text-[10px] uppercase text-sky-300">
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-[#00A3FF]"
                        style={{ width: `${t.progress}%` }}
                      />
                    </div>
                    {t.status === 'awaiting_approval' && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleApproveTask(t, true)}
                          className="px-2.5 py-1 rounded bg-emerald-500 text-[#020817] text-[11px] font-semibold"
                        >
                          Approve
                        </button>
                        <button
                          onClick={() => handleApproveTask(t, false)}
                          className="px-2.5 py-1 rounded bg-slate-800 text-[11px] text-slate-300"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chat Composer */}
          <div className="space-y-2 pt-2 border-t border-sky-900/50">
            {mediaAttachment && (
              <div className="flex items-center justify-between rounded-lg bg-[#041028] border border-sky-700/50 px-2.5 py-1 text-xs">
                <span className="truncate text-sky-200">Attached: {mediaAttachment.name}</span>
                <button
                  onClick={() => setMediaAttachment(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="rounded-xl bg-[#030B1E] border border-[#00A3FF]/50 p-2.5 space-y-2">
              <textarea
                rows={2}
                placeholder="Message SENTEX..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey || !e.shiftKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSendChat();
                  }
                }}
                className="w-full bg-transparent text-xs text-white placeholder:text-slate-400 focus:outline-none resize-none"
              />

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => mediaInputRef.current?.click()}
                    className="p-1.5 rounded-lg hover:bg-sky-900/40 text-sky-300"
                    title="Attach image or file"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <select
                    value={`${selectedGeminiModel}|${chatMode}`}
                    onChange={(e) => {
                      const [m, modeVal] = e.target.value.split('|');
                      setSelectedGeminiModel(m);
                      setChatMode((modeVal as ChatMode) || 'balanced');
                    }}
                    className="rounded-lg bg-[#05122C] border border-sky-800/60 px-2 py-1 text-[11px] text-sky-200 focus:outline-none"
                    title="Select Gemini model & mode"
                  >
                    <option value="gemini-4-hydrogen|balanced">Gemini 4 Hydrogen</option>
                    <option value="gemini-3.1-flash-lite|fast">Gemini 3.1 Flash Lite</option>
                    <option value="gemini-4-neon|vision">Gemini 4 Neon · Vision</option>
                    <option value="gemini-4-carbon|deep">Gemini 4 Carbon · Deep</option>
                    <option value="gemini-4-hydrogen|search">Hydrogen · Web Search</option>
                    <option value="gemini-4-hydrogen|maps">Hydrogen · Google Maps</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline text-[10px] text-slate-400">
                    Shift + Enter new line
                  </span>
                  <button
                    onClick={() => handleSendChat()}
                    disabled={sendingChat || !chatInput.trim()}
                    className="p-2 rounded-lg bg-[#00A3FF] hover:bg-[#38BDF8] text-[#020817] disabled:opacity-40 transition-colors"
                    aria-label="Send message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-300 px-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={chatMaximized}
                  onChange={(e) => setChatMaximized(e.target.checked)}
                  className="accent-[#00A3FF]"
                />
                {chatMaximized ? (
                  <Minimize2 className="w-3 h-3 text-[#38BDF8]" />
                ) : (
                  <Maximize2 className="w-3 h-3 text-[#38BDF8]" />
                )}
                Maximized
              </label>

              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Connected
              </span>
            </div>
          </div>
        </aside>
      </main>

      {/* BOTTOM CONTROL DOCK */}
      <footer className="relative h-12 px-4 border-t border-sky-900/50 bg-[#030B1E]/95 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setDockPopup((p) => (p === 'tools' ? null : 'tools'))}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-sky-900/30 text-xs font-semibold tracking-wider text-slate-200 uppercase whitespace-nowrap"
          >
            <Wrench className="w-3.5 h-3.5 text-[#38BDF8]" />
            TOOLS
          </button>

          <div className="h-4 w-px bg-sky-900/60" />

          <button
            onClick={() => setDockPopup((p) => (p === 'control' ? null : 'control'))}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-sky-900/30 text-xs font-semibold tracking-wider text-slate-200 uppercase whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#38BDF8]" />
            CONTROL
          </button>

          <div className="hidden md:block h-4 w-px bg-sky-900/60" />

          <button
            onClick={() => {
              setSettingsSection('connect_whatsapp');
              setActiveView('settings');
            }}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-sky-900/30 text-xs text-slate-300 whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
            {settings.whatsappMonitoringEnabled && (settings.whatsappTrustedNumbers?.length || 0) > 0
              ? 'WhatsApp Monitoring ON'
              : 'Connect WhatsApp'}
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap">
          <span className="font-display font-semibold text-white">SENTEX</span>
          <span>· Built for what&apos;s next</span>
          <SentexHexLogo className="w-4 h-4" />
        </div>

        {/* Dock Popup Menu */}
        {dockPopup && (
          <div className="absolute bottom-14 left-4 z-40 sentex-panel-active rounded-2xl p-2 w-64 space-y-1 shadow-2xl">
            {dockPopup === 'tools'
              ? [
                  { label: 'Visual Hub (Image AI)', view: 'visual_hub' as SentexView },
                  { label: 'Knowledge Hub (Docs/PDF)', view: 'knowledge' as SentexView },
                  { label: 'Developer Mode (Code)', view: 'developer' as SentexView },
                  { label: 'Multi-Agent Orchestrator', view: 'multi_agent' as SentexView },
                  { label: 'Dynamic Gemini Models', view: 'settings' as SentexView, sec: 'gemini_models' as SettingsSection },
                ].map((item) => (
                  <button
                    key={item.label}
                    onClick={() => {
                      if (item.sec) setSettingsSection(item.sec);
                      setActiveView(item.view);
                      setDockPopup(null);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-slate-200 hover:bg-[#00A3FF]/20 hover:text-white"
                  >
                    {item.label}
                  </button>
                ))
              : [
                  { label: 'PC Control & File Manager', view: 'skills' as SentexView },
                  { label: 'Automation Studio', view: 'automation' as SentexView },
                  { label: 'Create Your Assistant', view: 'settings' as SentexView, sec: 'create_assistant' as SettingsSection },
                  { label: 'Connect WhatsApp', view: 'settings' as SentexView, sec: 'connect_whatsapp' as SettingsSection },
                  { label: 'Security & Emergency Stop', view: 'security' as SentexView },
                ].map((item) => (
                  <button
                    key={item.label}
                    onClick={() => {
                      if (item.sec) setSettingsSection(item.sec);
                      setActiveView(item.view);
                      setDockPopup(null);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs text-slate-200 hover:bg-[#00A3FF]/20 hover:text-white"
                  >
                    {item.label}
                  </button>
                ))}
          </div>
        )}
      </footer>

      {/* CTRL + K COMMAND PALETTE */}
      {commandPaletteOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-20 p-4"
          onClick={() => setCommandPaletteOpen(false)}
        >
          <div
            className="sentex-panel-active rounded-2xl max-w-lg w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-sky-900/60 pb-2.5">
              <Command className="w-4 h-4 text-[#38BDF8]" />
              <input
                autoFocus
                placeholder="Jump to SENTEX module or command..."
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                className="flex-1 bg-transparent text-sm text-white focus:outline-none"
              />
              <button
                onClick={() => setCommandPaletteOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1">
              {commandActions.map((cmd) => (
                <button
                  key={cmd.label}
                  onClick={() => {
                    cmd.action();
                    setCommandPaletteOpen(false);
                    setCommandQuery('');
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs text-slate-200 hover:bg-[#00A3FF]/20 hover:text-white transition-colors"
                >
                  {cmd.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
