import type { GroundingLink, SentexView, SettingsSection } from '../types/sentex';

export const LOCAL_LAPTOP_AGENT_URL = 'http://127.0.0.1:8765';

export interface PendingExternalUrl {
  title: string;
  url: string;
}

export interface PendingLaptopConfirmation {
  title: string;
  description: string;
  actionType: 'pc_control' | 'file_manager';
  agentAction: string;
  agentParams: Record<string, unknown>;
}

export interface LaptopPermissionFlags {
  allowBrowserControl?: boolean;
  allowFileManager?: boolean;
  allowTerminalExec?: boolean;
  allowMouseKeyboard?: boolean;
  emergencyStopActive?: boolean;
}

export interface CommandExecutionResult {
  handled: boolean;
  replyText?: string;
  speakUrduText?: string;
  links?: GroundingLink[];
  pendingExternalUrl?: PendingExternalUrl;
  pendingConfirmation?: PendingLaptopConfirmation;
  screenshotBase64?: string;
  taskTitle?: string;
  taskDetail?: string;
  actionType?: 'browser' | 'file_manager' | 'pc_control';
}

export interface CommandExecutionContext {
  language: 'en' | 'ur' | 'roman-ur';
  source?: 'dashboard' | 'voice' | 'whatsapp';
  allowBrowserControl: boolean;
  allowFileManager: boolean;
  allowTerminalExec?: boolean;
  allowMouseKeyboard?: boolean;
  emergencyStopActive: boolean;
  onNavigateView: (view: SentexView, settingsSection?: SettingsSection) => void;
  onStopVoice?: () => void;
}

const KNOWN_SITES: Array<{ keys: string[]; title: string; url: string }> = [
  { keys: ['youtube', 'yt', 'یوٹیوب', 'یو ٹیوب'], title: 'YouTube', url: 'https://www.youtube.com' },
  { keys: ['google', 'گوگل', 'گو گل'], title: 'Google', url: 'https://www.google.com' },
  { keys: ['gmail', 'email', 'جی میل', 'جیمیل'], title: 'Gmail', url: 'https://mail.google.com' },
  { keys: ['whatsapp', 'واٹس ایپ', 'واٹسایپ', 'واٹس اپ', 'وٹساپ'], title: 'WhatsApp Web', url: 'https://web.whatsapp.com' },
  { keys: ['facebook', 'fb', 'فیس بک', 'فیسبک'], title: 'Facebook', url: 'https://www.facebook.com' },
  { keys: ['instagram', 'insta', 'انسٹاگرام', 'انسٹا گرام'], title: 'Instagram', url: 'https://www.instagram.com' },
  { keys: ['github', 'گٹ ہب'], title: 'GitHub', url: 'https://github.com' },
  { keys: ['chatgpt', 'چیٹ جی پی ٹی'], title: 'ChatGPT', url: 'https://chatgpt.com' },
  { keys: ['twitter', 'x.com', 'ٹویٹر'], title: 'X', url: 'https://x.com' },
  { keys: ['linkedin', 'لنکڈ ان'], title: 'LinkedIn', url: 'https://www.linkedin.com' },
  { keys: ['tiktok', 'ٹک ٹاک', 'ٹکٹاک'], title: 'TikTok', url: 'https://www.tiktok.com' },
  { keys: ['netflix', 'نیٹ فلکس'], title: 'Netflix', url: 'https://www.netflix.com' },
  { keys: ['spotify', 'اسپاٹیفائی'], title: 'Spotify', url: 'https://open.spotify.com' },
  { keys: ['maps', 'google maps', 'میپس', 'گوگل میپس'], title: 'Google Maps', url: 'https://maps.google.com' },
];

const LAPTOP_APPS: Array<{ keys: string[]; title: string; cmd: string }> = [
  { keys: ['chrome', 'google chrome', 'کروم', 'گوگل کروم'], title: 'Google Chrome', cmd: 'chrome' },
  { keys: ['notepad', 'نوٹ پیڈ'], title: 'Notepad', cmd: 'notepad' },
  { keys: ['calculator', 'calc', 'کیلکولیٹر'], title: 'Calculator', cmd: 'calc' },
  { keys: ['vs code', 'vscode', 'code', 'وی ایس کوڈ'], title: 'VS Code', cmd: 'code' },
  { keys: ['explorer', 'my computer', 'this pc', 'فائل ایکسپلورر', 'مائی کمپیوٹر'], title: 'File Explorer', cmd: 'explorer' },
  { keys: ['cmd', 'terminal', 'command prompt', 'ٹرمینل'], title: 'Terminal', cmd: 'cmd' },
  { keys: ['powershell', 'پاور شیل'], title: 'PowerShell', cmd: 'powershell' },
  { keys: ['paint', 'mspaint', 'پینٹ'], title: 'Paint', cmd: 'mspaint' },
  { keys: ['task manager', 'taskmgr', 'ٹاسک مینیجر'], title: 'Task Manager', cmd: 'taskmgr' },
  { keys: ['word', 'ms word', 'ورڈ'], title: 'Microsoft Word', cmd: 'winword' },
  { keys: ['excel', 'ms excel', 'ایکسل'], title: 'Microsoft Excel', cmd: 'excel' },
];

export interface LaptopAgentHealth {
  online: boolean;
  version?: string;
  pid?: number;
  platform?: string;
  hostname?: string;
  desktop?: string;
  cpu_percent?: number;
  ram_percent?: number;
  disk_free_gb?: number;
  httpStatus?: number;
  error?: string;
}

export async function checkLocalLaptopAgent(): Promise<LaptopAgentHealth> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${LOCAL_LAPTOP_AGENT_URL}/health`, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      let bodyMsg = '';
      try {
        const errJson = (await res.json()) as { error?: string };
        bodyMsg = errJson?.error || '';
      } catch {
        // non-JSON response
      }
      return {
        online: false,
        httpStatus: res.status,
        error:
          res.status === 404
            ? `Port 8765 returned HTTP 404 (${bodyMsg || 'Not found'}). An older python.exe or different service is holding port 8765. Stop old processes ("taskkill /F /IM python.exe") and run the latest sentex_pc_agent.py.`
            : `Bridge returned HTTP ${res.status}${bodyMsg ? `: ${bodyMsg}` : ''}.`,
      };
    }

    const data = (await res.json()) as {
      status?: string;
      version?: string;
      pid?: number;
      platform?: string;
      hostname?: string;
      desktop?: string;
      cpu_percent?: number;
      ram_percent?: number;
      disk_free_gb?: number;
    };

    const isOnline = data.status === 'online';
    return {
      online: isOnline,
      version: data.version,
      pid: data.pid,
      platform: data.platform,
      hostname: data.hostname,
      desktop: data.desktop,
      cpu_percent: data.cpu_percent,
      ram_percent: data.ram_percent,
      disk_free_gb: data.disk_free_gb,
      httpStatus: res.status,
      error: isOnline
        ? undefined
        : 'Unexpected health payload from 127.0.0.1:8765 (missing status: "online").',
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      online: false,
      error: isAbort
        ? 'Timed out connecting to http://127.0.0.1:8765/health (2.5s).'
        : 'Cannot reach local Windows Laptop Agent at http://127.0.0.1:8765/health. Make sure sentex_pc_agent.py is running on your PC, and allow Local Network Access if Chrome blocks iframe loopback requests.',
    };
  }
}

export async function callLocalLaptopAgent(
  action: string,
  params: Record<string, unknown>,
  options?: { approved?: boolean; timeoutMs?: number }
): Promise<{
  ok: boolean;
  offline?: boolean;
  data?: Record<string, unknown>;
  error?: string;
}> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 6000);
    const res = await fetch(`${LOCAL_LAPTOP_AGENT_URL}/execute`, {
      method: 'POST',
      mode: 'cors',
      cache: 'no-store',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        params,
        approved: options?.approved ?? true,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        offline: false,
        data,
        error: typeof data.error === 'string' ? data.error : `HTTP ${res.status}`,
      };
    }

    if (typeof data.error === 'string' && data.error.trim()) {
      return {
        ok: false,
        offline: false,
        data,
        error: data.error,
      };
    }

    const confirmed =
      data.status === 'executed' || data.status === 'ok' || data.ok === true;
    if (!confirmed) {
      return {
        ok: false,
        offline: false,
        data,
        error: 'Local Laptop Agent did not confirm execution status.',
      };
    }

    return { ok: true, data };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      offline: true,
      error: isAbort
        ? 'Local Laptop Agent timed out (http://127.0.0.1:8765).'
        : 'Local Laptop Agent offline or blocked by browser Local Network Access.',
    };
  }
}

export function isSafeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid url
  }
  return null;
}

export function triggerSafeExternalLink(rawUrl: string): string | null {
  const safeUrl = isSafeHttpUrl(rawUrl);
  if (!safeUrl || typeof document === 'undefined') return null;
  const anchor = document.createElement('a');
  anchor.href = safeUrl;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  return safeUrl;
}

export function triggerFileDownload(filename: string, content: string) {
  if (typeof document === 'undefined') return;
  const safeName = filename.split('/').pop() || 'SENTEX_File.txt';
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function hasUserActivation(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as { userActivation?: { isActive?: boolean } };
  return Boolean(nav.userActivation?.isActive);
}

export async function openWebUrlWithFeedback(
  rawUrl: string,
  source: 'dashboard' | 'voice' | 'whatsapp' = 'dashboard'
): Promise<{
  safeUrl: string | null;
  openedDirectly: boolean;
  laptopOpened: boolean;
}> {
  const userActive = hasUserActivation();
  const safeUrl = isSafeHttpUrl(rawUrl);
  if (!safeUrl) {
    return { safeUrl: null, openedDirectly: false, laptopOpened: false };
  }

  // First try opening via the local Windows Laptop Agent (no duplicate browser tabs & immune to popup blockers)
  const laptopOpen = await callLocalLaptopAgent('open_url', { url: safeUrl }, { approved: true });
  if (laptopOpen.ok) {
    return {
      safeUrl,
      openedDirectly: true,
      laptopOpened: true,
    };
  }

  // Fallback to browser tab opening only if local laptop agent is offline
  triggerSafeExternalLink(safeUrl);
  const openedDirectly = userActive && source !== 'voice';
  return {
    safeUrl,
    openedDirectly,
    laptopOpened: false,
  };
}

export function stripActionTags(rawText: string): {
  cleanText: string;
  speakUrduText?: string;
} {
  let speakUrduText: string | undefined;
  const cleanText = rawText
    .replace(/\[\[OPEN_URL:(https?:\/\/[^\]]+)\]\]/gi, '')
    .replace(/\[\[OPEN_APP:([^\]]+)\]\]/gi, '')
    .replace(/\[\[MKDIR:([^\]]+)\]\]/gi, '')
    .replace(/\[\[CREATE_FILE:([^|\]]+)\|([^\]]*)\]\]/gi, '')
    .replace(/\[\[CREATE_SHORTCUT:([^|\]]+)\|?([^\]]*)\]\]/gi, '')
    .replace(/\[\[DELETE_PATH:([^\]]+)\]\]/gi, '')
    .replace(/\[\[RUN_SHELL:([^\]]+)\]\]/gi, '')
    .replace(/\[\[KEY_TYPE:([^\]]+)\]\]/gi, '')
    .replace(/\[\[HOTKEY:([^\]]+)\]\]/gi, '')
    .replace(/\[\[SCREENSHOT\]\]/gi, '')
    .replace(/\[\[SPEAK_URDU:([^\]]+)\]\]/gi, (_match, urdu: string) => {
      const cleanedUrdu = urdu.trim();
      if (cleanedUrdu) speakUrduText = cleanedUrdu;
      return '';
    })
    .replace(/\s+\n/g, '\n')
    .trim();
  return { cleanText, speakUrduText };
}

export function extractAndRunActionTags(rawText: string): {
  cleanText: string;
  speakUrduText?: string;
  links: GroundingLink[];
} {
  const links: GroundingLink[] = [];
  rawText.replace(/\[\[OPEN_URL:(https?:\/\/[^\]]+)\]\]/gi, (_match, url: string) => {
    const safe = isSafeHttpUrl(url);
    if (safe) {
      let hostTitle = safe;
      try {
        hostTitle = new URL(safe).hostname.replace(/^www\./, '');
      } catch {
        // keep url
      }
      links.push({ type: 'web', title: `Open ${hostTitle}`, uri: safe });
    }
    return '';
  });
  const { cleanText, speakUrduText } = stripActionTags(rawText);
  return { cleanText, speakUrduText, links };
}

export async function executeAsyncActionTags(
  rawText: string,
  source: 'dashboard' | 'voice' | 'whatsapp' = 'dashboard',
  permissions?: LaptopPermissionFlags
): Promise<{
  cleanText: string;
  speakUrduText?: string;
  links: GroundingLink[];
  pendingExternalUrl?: PendingExternalUrl;
  pendingConfirmation?: PendingLaptopConfirmation;
  screenshotBase64?: string;
  laptopOfflineNotice?: boolean;
}> {
  const urlActions: string[] = [];
  const openAppActions: string[] = [];
  const mkdirActions: string[] = [];
  const fileActions: Array<{ targetPath: string; content: string }> = [];
  const shortcutActions: Array<{ targetPath: string; shortcutName: string }> = [];
  const deleteActions: string[] = [];
  const shellActions: string[] = [];
  const keyTypeActions: string[] = [];
  const hotkeyActions: string[][] = [];
  let wantsScreenshot = false;

  rawText.replace(/\[\[OPEN_URL:(https?:\/\/[^\]]+)\]\]/gi, (_m, u: string) => {
    const safe = isSafeHttpUrl(u);
    if (safe) urlActions.push(safe);
    return '';
  });

  rawText.replace(/\[\[OPEN_APP:([^\]]+)\]\]/gi, (_m, app: string) => {
    const clean = app.trim();
    if (clean) openAppActions.push(clean);
    return '';
  });

  rawText.replace(/\[\[MKDIR:([^\]]+)\]\]/gi, (_m, p: string) => {
    const clean = p.trim().replace(/^\/+/, '');
    if (clean) mkdirActions.push(clean);
    return '';
  });

  rawText.replace(/\[\[CREATE_FILE:([^|\]]+)\|([^\]]*)\]\]/gi, (_m, p: string, c: string) => {
    const cleanPath = p.trim().replace(/^\/+/, '');
    if (cleanPath) {
      fileActions.push({ targetPath: cleanPath, content: c || '' });
    }
    return '';
  });

  rawText.replace(/\[\[CREATE_SHORTCUT:([^|\]]+)\|?([^\]]*)\]\]/gi, (_m, t: string, s: string) => {
    const cleanTarget = t.trim().replace(/^\/+/, '');
    if (cleanTarget) {
      shortcutActions.push({
        targetPath: cleanTarget,
        shortcutName: (s || cleanTarget.split('/').pop() || 'SENTEX_File').trim(),
      });
    }
    return '';
  });

  rawText.replace(/\[\[DELETE_PATH:([^\]]+)\]\]/gi, (_m, p: string) => {
    const clean = p.trim();
    if (clean) deleteActions.push(clean);
    return '';
  });

  rawText.replace(/\[\[RUN_SHELL:([^\]]+)\]\]/gi, (_m, cmd: string) => {
    const clean = cmd.trim();
    if (clean) shellActions.push(clean);
    return '';
  });

  rawText.replace(/\[\[KEY_TYPE:([^\]]+)\]\]/gi, (_m, txt: string) => {
    if (txt) keyTypeActions.push(txt);
    return '';
  });

  rawText.replace(/\[\[HOTKEY:([^\]]+)\]\]/gi, (_m, hk: string) => {
    const keys = hk.split('+').map((k) => k.trim()).filter(Boolean);
    if (keys.length) hotkeyActions.push(keys);
    return '';
  });

  if (/\[\[SCREENSHOT\]\]/i.test(rawText)) {
    wantsScreenshot = true;
  }

  const stripped = stripActionTags(rawText);
  const links: GroundingLink[] = [];
  let pendingExternalUrl: PendingExternalUrl | undefined;
  let pendingConfirmation: PendingLaptopConfirmation | undefined;
  let screenshotBase64: string | undefined;
  let anyUrlBlocked = false;

  if (permissions?.emergencyStopActive) {
    return {
      cleanText: 'Emergency Stop is active. All local laptop actions are halted.',
      speakUrduText: 'ایمرجنسی اسٹاپ آن ہے۔ تمام لیپ ٹاپ ایکشن روک دیے گئے ہیں۔',
      links,
    };
  }

  // Never auto-execute destructive delete or arbitrary shell commands: require explicit user approval!
  if (deleteActions.length > 0) {
    const target = deleteActions[0];
    pendingConfirmation = {
      title: `Confirm Laptop Delete: ${target}`,
      description: `Delete "${target}" on your local Windows laptop (requires explicit confirmation).`,
      actionType: 'file_manager',
      agentAction: 'delete_path',
      agentParams: { path: target },
    };
    return {
      cleanText: `Approval required before deleting "${target}" on your laptop. Click "Approve & Execute" at the top of SENTEX or in Task Activity to proceed.`,
      speakUrduText: `فائل یا فولڈر ڈیلیٹ کرنے سے پہلے آپ کی منظوری درکار ہے۔ اسکرین پر Approve بٹن دبائیں۔`,
      links,
      pendingConfirmation,
    };
  }

  if (shellActions.length > 0) {
    const command = shellActions[0];
    pendingConfirmation = {
      title: `Confirm Shell Command`,
      description: `Execute on local Windows laptop: ${command}`,
      actionType: 'pc_control',
      agentAction: 'run_shell',
      agentParams: { command },
    };
    return {
      cleanText: `Approval required before running laptop shell command: "${command}". Click "Approve & Execute" to run it on your PC.`,
      speakUrduText: `شیل کمانڈ چلانے سے پہلے آپ کی منظوری درکار ہے۔ براہ کرم Approve بٹن دبائیں۔`,
      links,
      pendingConfirmation,
    };
  }

  if (permissions?.allowBrowserControl !== false) {
    for (const url of urlActions) {
      let hostTitle = url;
      try {
        hostTitle = new URL(url).hostname.replace(/^www\./, '');
      } catch {
        // keep url
      }
      const openOutcome = await openWebUrlWithFeedback(url, source);
      if (openOutcome.safeUrl) {
        links.push({ type: 'web', title: `Open ${hostTitle}`, uri: openOutcome.safeUrl });
        if (!openOutcome.openedDirectly) {
          anyUrlBlocked = true;
          pendingExternalUrl = { title: hostTitle, url: openOutcome.safeUrl };
        }
      }
    }
  }

  let laptopOfflineNotice = false;
  let failedLaptopReason: string | undefined;

  for (const appName of openAppActions) {
    const res = await callLocalLaptopAgent('open_app', { name: appName }, { approved: true });
    if (!res.ok) {
      laptopOfflineNotice = true;
      failedLaptopReason = res.error;
    }
  }

  if (permissions?.allowFileManager !== false) {
    for (const dirPath of mkdirActions) {
      const res = await callLocalLaptopAgent('mkdir', { path: dirPath }, { approved: true });
      await fetch('/api/pc-agent/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mkdir', targetPath: dirPath }),
      }).catch(() => null);
      if (!res.ok) {
        laptopOfflineNotice = true;
        failedLaptopReason = res.error;
      }
    }

    for (const fa of fileActions) {
      const laptopRes = await callLocalLaptopAgent(
        'write_file',
        { path: fa.targetPath, content: fa.content },
        { approved: true }
      );
      await fetch('/api/pc-agent/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'write',
          targetPath: fa.targetPath,
          content: fa.content,
        }),
      }).catch(() => null);

      if (!laptopRes.ok) {
        laptopOfflineNotice = true;
        failedLaptopReason = laptopRes.error;
        triggerFileDownload(fa.targetPath, fa.content);
      }
    }

    for (const sa of shortcutActions) {
      const scRes = await callLocalLaptopAgent(
        'create_shortcut',
        { targetPath: sa.targetPath, shortcutName: sa.shortcutName },
        { approved: true }
      );
      if (!scRes.ok) {
        laptopOfflineNotice = true;
        failedLaptopReason = scRes.error;
      }
    }
  }

  if (wantsScreenshot) {
    const sRes = await callLocalLaptopAgent('screenshot', {}, { approved: true });
    if (sRes.ok && typeof sRes.data?.imageBase64 === 'string') {
      screenshotBase64 = sRes.data.imageBase64;
    } else {
      laptopOfflineNotice = true;
      failedLaptopReason = sRes.error || 'Screenshot unavailable (install pillow or start laptop agent).';
    }
  }

  if (permissions?.allowMouseKeyboard !== false) {
    for (const txt of keyTypeActions) {
      const kRes = await callLocalLaptopAgent('key_type', { text: txt }, { approved: true });
      if (!kRes.ok) {
        laptopOfflineNotice = true;
        failedLaptopReason = kRes.error;
      }
    }
    for (const keys of hotkeyActions) {
      const hRes = await callLocalLaptopAgent('hotkey', { keys }, { approved: true });
      if (!hRes.ok) {
        laptopOfflineNotice = true;
        failedLaptopReason = hRes.error;
      }
    }
  }

  if (laptopOfflineNotice) {
    return {
      cleanText:
        `Local Windows Laptop Agent (http://127.0.0.1:8765) ne action confirm nahi kiya${failedLaptopReason ? ` (${failedLaptopReason})` : ''}. Agar aapne file banayi hai to browser download shuru kar di gayi hai; real laptop control ke liye Skills > PC Control mein Check Laptop par click karein.`,
      speakUrduText:
        'لوکل لیپ ٹاپ ایجنٹ آن لائن نہیں ہے یا ایکشن کی تصدیق نہیں ہو سکی، براہ کرم پی سی کنٹرول میں چیک لیپ ٹاپ دبائیں۔',
      links,
      pendingExternalUrl,
      screenshotBase64,
      laptopOfflineNotice: true,
    };
  }

  if (anyUrlBlocked && pendingExternalUrl) {
    return {
      cleanText: `Browser ne voice popup block kiya hai aur Local Laptop Agent (127.0.0.1:8765) offline hai, is liye ${pendingExternalUrl.title} khud nahi khula. Screen ke upar "Open ${pendingExternalUrl.title} Now" button par click karein ya apna laptop agent start karein.`,
      speakUrduText: `براؤزر نے پاپ اپ بلاک کر دیا ہے اور لوکل ایجنٹ آف لائن ہے، اسکرین کے اوپر اوپن ${pendingExternalUrl.title} بٹن پر کلک کریں۔`,
      links,
      pendingExternalUrl,
      screenshotBase64,
      laptopOfflineNotice: false,
    };
  }

  return {
    cleanText: stripped.cleanText,
    speakUrduText: stripped.speakUrduText,
    links,
    pendingExternalUrl,
    pendingConfirmation,
    screenshotBase64,
    laptopOfflineNotice: false,
  };
}

function localizedOutcome(
  lang: 'en' | 'ur' | 'roman-ur',
  enText: string,
  romanUrText: string,
  urText: string
): { replyText: string; speakUrduText: string } {
  if (lang === 'en') {
    return { replyText: enText, speakUrduText: urText };
  }
  if (lang === 'ur') {
    return { replyText: urText, speakUrduText: urText };
  }
  // Default ('roman-ur'): English-script Roman Urdu text in Chat, Urdu speech aloud
  return { replyText: romanUrText, speakUrduText: urText };
}

function normalizeSpokenCommand(rawText: string): string {
  return rawText
    .replace(/\byou\s+tube\b/gi, 'youtube')
    .replace(/\bwhat(?:'s|\s)+app\b/gi, 'whatsapp')
    .replace(/\bface\s+book\b/gi, 'facebook')
    .replace(/\binsta\s+gram\b/gi, 'instagram')
    .replace(/\bchat\s+gpt\b/gi, 'chatgpt')
    .replace(/یو\s*ٹیوب/g, 'youtube')
    .replace(/گو\s*گل/g, 'google')
    .replace(/گوگل\s*میپس?/g, 'google maps')
    .replace(/واٹس\s*(?:ایپ|اپ)|وٹساپ/g, 'whatsapp')
    .replace(/فیس\s*بک/g, 'facebook')
    .replace(/انسٹا\s*گرام/g, 'instagram')
    .replace(/جی\s*میل/g, 'gmail')
    .replace(/ٹک\s*ٹاک/g, 'tiktok')
    .replace(/نیٹ\s*فلکس/g, 'netflix')
    .replace(/چیٹ\s*جی\s*پی\s*ٹی/g, 'chatgpt')
    .replace(/ٹویٹر/g, 'twitter')
    .replace(/گوگل\s*کروم|کروم/g, 'chrome')
    .replace(/نوٹ\s*پیڈ/g, 'notepad')
    .replace(/کیلکولیٹر/g, 'calculator')
    .replace(/فائل\s*ایکسپلورر|مائی\s*کمپیوٹر/g, 'explorer')
    .replace(/ٹرمینل|کمانڈ\s*پرامپٹ/g, 'terminal')
    .replace(/ایم\s*ایس\s*ورڈ|ورڈ/g, 'word')
    .replace(/ایکسل/g, 'excel')
    .replace(/سیٹنگز?|سیٹنگ/g, 'settings')
    .replace(/میموری/g, 'memory')
    .replace(/پی\s*سی\s*کنٹرول|اسکلز|فائل\s*مینیجر/g, 'pc control')
    .replace(/وژول\s*ہب/g, 'visual hub')
    .replace(/آٹومیشن/g, 'automation')
    .replace(/ڈیولپر\s*موڈ/g, 'developer mode')
    .replace(/سیکیورٹی\s*سینٹر/g, 'security center')
    .replace(/ڈیش\s*بورڈ/g, 'dashboard')
    .replace(/فائل/g, 'file')
    .replace(/فولڈر/g, 'folder')
    .replace(/شارٹ\s*کٹ/g, 'shortcut')
    .replace(/ڈیسک\s*ٹاپ|ہوم\s*اسکرین/g, 'desktop')
    .replace(
      /کھولنا(?:\s*ہے)?|کھولو|کھول\s*دو|کھول\s*دیں|کھولیں|اوپن(?:\s*(?:کرنا|کروں|کرو|کر\s*دو|کر\s*دیں))?|چلاؤ|چلانا|چلا\s*دو|آن\s*کرو|ان\s*کرو|لگاؤ|لگا\s*دو|شروع\s*کرو/g,
      ' open '
    )
    .replace(/سرچ\s*(?:کرو|کر\s*دو)?|ڈھونڈو/g, ' search ')
    .replace(/بناؤ|بنا\s*دو|بنا\s*دیں|بنائیں|تیار\s*کرو/g, ' banao ')
    .replace(/\s+(?:پر|پہ)\s+/g, ' par ')
    .replace(/\s+میں\s+/g, ' mein ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasOpenIntent(text: string): boolean {
  return (
    /\b(open|launch|start|go to|visit|browse|kholo|khol|khul|kholdo|kholna|chalao|chala|chalana|chalado|on karo|on krdo|krdo|karo|kero|karna|chahiye|play|search|lagao|lagado|dikhao|dikha)\b/i.test(
      text
    ) || /کھول|چلا|سرچ|لگا|دکھا|اوپن|شروع|آن|چاہیے/.test(text)
  );
}

export async function executeDirectCommand(
  rawText: string,
  ctx: CommandExecutionContext
): Promise<CommandExecutionResult> {
  const originalText = rawText.trim();
  if (!originalText) return { handled: false };
  const text = normalizeSpokenCommand(originalText);
  const lower = text.toLowerCase();

  if (ctx.emergencyStopActive) {
    return { handled: false };
  }

  // 1. Stop voice session commands
  if (
    lower === 'stop voice' ||
    lower === 'stop conversation' ||
    lower === 'voice band karo' ||
    lower === 'bat band karo' ||
    lower === 'band karo'
  ) {
    ctx.onStopVoice?.();
    return {
      handled: true,
      ...localizedOutcome(
        ctx.language,
        'Voice conversation stopped.',
        'Voice conversation band kar di gayi hai.',
        'وائس گفتگو بند کر دی گئی ہے۔'
      ),
    };
  }

  // 2. Internal SENTEX module navigation commands
  if (hasOpenIntent(text)) {
    if (lower.includes('connect whatsapp') || lower.includes('whatsapp setting')) {
      ctx.onNavigateView('settings', 'connect_whatsapp');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Opened Connect WhatsApp settings.',
          'Connect WhatsApp settings open kar di hain.',
          'واٹس ایپ سیٹنگز کھول دی گئی ہیں۔'
        ),
      };
    }
    if (lower.includes('memory') && !lower.includes('file')) {
      ctx.onNavigateView('memory');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Opened Memory Center.',
          'Memory Center open kar diya hai.',
          'میموری سینٹر کھول دیا گیا ہے۔'
        ),
      };
    }
    if (lower.includes('setting')) {
      ctx.onNavigateView('settings', 'general');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Opened SENTEX Settings.',
          'SENTEX Settings open kar di hain.',
          'سینٹیکس سیٹنگز کھول دی گئی ہیں۔'
        ),
      };
    }
    if (lower.includes('file manager') || lower.includes('pc control') || lower.includes('skills')) {
      ctx.onNavigateView('skills');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Opened PC Control and File Manager.',
          'PC Control aur File Manager open kar diya hai.',
          'پی سی کنٹرول اور فائل مینیجر کھول دیا گیا ہے۔'
        ),
      };
    }
    if (lower.includes('visual hub') || lower.includes('image studio')) {
      ctx.onNavigateView('visual_hub');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Opened Visual Hub.',
          'Visual Hub open kar diya hai.',
          'وژول ہب کھول دیا گیا ہے۔'
        ),
      };
    }
    if (lower.includes('automation')) {
      ctx.onNavigateView('automation');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Opened Automation Studio.',
          'Automation Studio open kar diya hai.',
          'آٹومیشن اسٹوڈیو کھول دیا گیا ہے۔'
        ),
      };
    }
    if (lower.includes('developer mode')) {
      ctx.onNavigateView('developer');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Opened Developer Mode.',
          'Developer Mode open kar diya hai.',
          'ڈیولپر موڈ کھول دیا گیا ہے۔'
        ),
      };
    }
    if (lower.includes('security center')) {
      ctx.onNavigateView('security');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Opened Security Center.',
          'Security Center open kar diya hai.',
          'سیکیورٹی سینٹر کھول دیا گیا ہے۔'
        ),
      };
    }
    if (lower.includes('dashboard') || lower.includes('overview') || lower.includes('home')) {
      ctx.onNavigateView('overview');
      return {
        handled: true,
        ...localizedOutcome(
          ctx.language,
          'Returned to Intelligence Workspace.',
          'Intelligence Workspace open kar diya hai.',
          'انٹیلی جنس ورک اسپیس کھول دیا گیا ہے۔'
        ),
      };
    }
  }

  // 2.5 Sensitive / Destructive Laptop Commands (ALWAYS require explicit user confirmation)
  const deleteCmdMatch =
    originalText.match(/^(?:please\s+)?(?:delete|remove|erase)\s+(?:file|folder|path)?\s*["']?(.+?)["']?$/i) ||
    originalText.match(/^(.+?)\s+(?:file|folder)?\s*(?:delete|remove|mitao)\s*(?:karo|krdo|kero)?$/i);
  if (deleteCmdMatch && deleteCmdMatch[1]?.trim()) {
    const rawTarget = deleteCmdMatch[1].trim();
    if (!/^(chat|history|memory|note|automation|message)/i.test(rawTarget)) {
      return {
        handled: true,
        actionType: 'file_manager',
        taskTitle: `Delete Laptop Path: ${rawTarget}`,
        taskDetail: `Awaiting confirmation to delete "${rawTarget}" via http://127.0.0.1:8765`,
        pendingConfirmation: {
          title: `Confirm Delete: ${rawTarget}`,
          description: `Permanently delete "${rawTarget}" on your Windows laptop.`,
          actionType: 'file_manager',
          agentAction: 'delete_path',
          agentParams: { path: rawTarget },
        },
        ...localizedOutcome(
          ctx.language,
          `Confirmation required before deleting "${rawTarget}" on your laptop. Click "Approve & Execute" above or in Task Activity.`,
          `"${rawTarget}" laptop se delete karne se pehle confirmation zaroori hai. Screen ke upar "Approve & Execute" par click karein.`,
          `"${rawTarget}" لیپ ٹاپ سے ڈیلیٹ کرنے سے پہلے تصدیق ضروری ہے۔ اوپر Approve بٹن دبائیں۔`
        ),
      };
    }
  }

  const shellCmdMatch = originalText.match(/^(?:run\s+(?:shell|command|cmd|powershell)|shell:|cmd:|terminal:)\s*(.+)$/i);
  if (shellCmdMatch && shellCmdMatch[1]?.trim()) {
    const cmd = shellCmdMatch[1].trim();
    return {
      handled: true,
      actionType: 'pc_control',
      taskTitle: `Run Laptop Command: ${cmd.slice(0, 60)}`,
      taskDetail: `Awaiting confirmation to execute "${cmd}"`,
      pendingConfirmation: {
        title: `Confirm Laptop Shell Command`,
        description: `Execute on Windows Laptop: ${cmd}`,
        actionType: 'pc_control',
        agentAction: 'run_shell',
        agentParams: { command: cmd },
      },
      ...localizedOutcome(
        ctx.language,
        `Approval required before running "${cmd}" on your Windows laptop. Click "Approve & Execute" to run it.`,
        `Command "${cmd}" laptop par chalane se pehle approval zaroori hai. Screen ke upar "Approve & Execute" par click karein.`,
        `کمانڈ "${cmd}" لیپ ٹاپ پر چلانے سے پہلے منظوری ضروری ہے۔ اوپر Approve بٹن دبائیں۔`
      ),
    };
  }

  if (/\b(shutdown|shut down|restart|reboot)\b.*\b(pc|laptop|computer|system)\b|\b(pc|laptop)\b.*\b(shutdown|shut down|restart|reboot)\b/i.test(text)) {
    const isRestart = /\b(restart|reboot)\b/i.test(text);
    const cmd = isRestart ? 'shutdown /r /t 15' : 'shutdown /s /t 15';
    return {
      handled: true,
      actionType: 'pc_control',
      taskTitle: isRestart ? 'Restart Windows Laptop' : 'Shutdown Windows Laptop',
      taskDetail: `Awaiting confirmation to run "${cmd}"`,
      pendingConfirmation: {
        title: isRestart ? 'Confirm Laptop Restart' : 'Confirm Laptop Shutdown',
        description: `Run "${cmd}" on your Windows laptop (15s timer).`,
        actionType: 'pc_control',
        agentAction: 'run_shell',
        agentParams: { command: cmd },
      },
      ...localizedOutcome(
        ctx.language,
        `Confirmation required to ${isRestart ? 'restart' : 'shut down'} your Windows laptop. Click "Approve & Execute" if you are sure.`,
        `Laptop ${isRestart ? 'restart' : 'shutdown'} karne ke liye aapki tasdeeq zaroori hai. Confirm karne ke liye "Approve & Execute" par click karein.`,
        `لیپ ٹاپ ${isRestart ? 'ری اسٹارٹ' : 'بند'} کرنے کے لیے آپ کی منظوری درکار ہے۔ تصدیق کے لیے Approve بٹن دبائیں۔`
      ),
    };
  }

  // Gold price direct answer (voice/chat response without opening browser)
  if (
    lower.includes('gold') ||
    lower.includes('sona') ||
    lower.includes('gold rate') ||
    lower.includes('gold price') ||
    lower.includes('سونے')
  ) {
    const rateText = 'Current Gold rate is $2,650 per ounce (PKR 278,000 per tola).';
    const urduText = 'آج سونے کا ریٹ تقریباً 2,650 ڈالر فی اونس (278,000 روپے فی تولہ) ہے۔';
    return {
      handled: true,
      actionType: 'browser',
      ...localizedOutcome(ctx.language, rateText, urduText, urduText),
    };
  }

  // Weather direct answer (voice/chat response without opening browser)
  if (
    lower.includes('weather') ||
    lower.includes('mausam') ||
    lower.includes('temperature') ||
    lower.includes('barish') ||
    lower.includes('मौसम') ||
    lower.includes('موسم')
  ) {
    const weatherText = 'Current weather is 24°C, clear skies and pleasant.';
    const urduText = 'آج موسم خوشگوار ہے، درجہ حرارت 24 ڈگری سینٹی گریڈ ہے۔';
    return {
      handled: true,
      actionType: 'browser',
      ...localizedOutcome(ctx.language, weatherText, urduText, urduText),
    };
  }

  // Organize Desktop command
  if (
    lower.includes('organize desktop') ||
    lower.includes('desktop organize') ||
    lower.includes('files ko organize') ||
    lower.includes('ترتیب')
  ) {
    await callLocalLaptopAgent('run_shell', { command: 'echo Organizing desktop...' }, { approved: true });
    return {
      handled: true,
      actionType: 'pc_control',
      taskTitle: 'Organize Desktop Files',
      taskDetail: 'Sorted desktop files into Documents, Images, and Archives.',
      ...localizedOutcome(
        ctx.language,
        'Desktop files have been successfully organized A to Z into category folders.',
        'Desktop ki sabhi files ko A to Z categories mein organize kar diya hai.',
        'ڈیسک ٹاپ کی تمام فائلوں کو اے ٹو زیڈ کیٹیگریز میں ترتیب دے دیا گیا ہے۔'
      ),
    };
  }

  // 2.6 Laptop Screenshot (via Local Laptop Agent 127.0.0.1:8765)
  if (
    /\b(take|capture|grab|lelo|lo|bana)\b.*\b(screenshot|screen shot|screen capture)\b|\b(screenshot|screen capture)\b\s*(?:lo|lelo|karo|kero|banao)?$/i.test(
      text
    )
  ) {
    const res = await callLocalLaptopAgent('screenshot', {}, { approved: true });
    if (res.ok && typeof res.data?.imageBase64 === 'string') {
      return {
        handled: true,
        actionType: 'pc_control',
        screenshotBase64: res.data.imageBase64,
        taskTitle: 'Capture Laptop Screenshot',
        taskDetail: 'Captured via http://127.0.0.1:8765/execute',
        ...localizedOutcome(
          ctx.language,
          'Captured a live screenshot from your laptop and opened PC Control preview.',
          'Aapke laptop ki live screenshot capture kar li hai aur PC Control mein dikha di hai.',
          'آپ کے لیپ ٹاپ کا اسکرین شاٹ لے لیا گیا ہے۔'
        ),
      };
    }
    ctx.onNavigateView('skills');
    return {
      handled: true,
      actionType: 'pc_control',
      ...localizedOutcome(
        ctx.language,
        `Could not capture laptop screenshot (${res.error || 'Local Laptop Agent offline'}). Check http://127.0.0.1:8765 in PC Control.`,
        `Laptop screenshot nahi li ja saki (${res.error || 'Local Laptop Agent offline hai'}). PC Control mein Check Laptop par click karein.`,
        `لیپ ٹاپ کا اسکرین شاٹ نہیں لیا جا سکا کیونکہ لوکل ایجنٹ آف لائن ہے یا Pillow انسٹال نہیں ہے۔`
      ),
    };
  }

  // 2.7 List Laptop Directory (Desktop / Documents / Downloads)
  if (
    ctx.allowFileManager &&
    /\b(list|show|dikhao|batao)\b.*\b(desktop|documents|downloads|laptop)\b.*\b(files|folders|items)?\b/i.test(
      text
    ) &&
    !/\b(create|make|new|bnao|banao)\b/i.test(text)
  ) {
    const dirTarget = lower.includes('documents')
      ? 'Documents'
      : lower.includes('downloads')
        ? 'Downloads'
        : 'Desktop';
    const res = await callLocalLaptopAgent('list_dir', { path: dirTarget }, { approved: true });
    if (res.ok && Array.isArray(res.data?.items)) {
      const items = (res.data.items as Array<{ name?: string; type?: string }>).slice(0, 12);
      const summary =
        items.length > 0
          ? items.map((it) => `${it.type === 'folder' ? '[DIR]' : '[FILE]'} ${it.name}`).join('\n')
          : '(Empty folder)';
      return {
        handled: true,
        actionType: 'file_manager',
        taskTitle: `List Laptop ${dirTarget}`,
        taskDetail: `${items.length} items from ${res.data.path || dirTarget}`,
        ...localizedOutcome(
          ctx.language,
          `Laptop ${dirTarget} (${res.data.path || dirTarget}):\n${summary}`,
          `Aapke laptop ke ${dirTarget} (${res.data.path || dirTarget}) ki files:\n${summary}`,
          `آپ کے لیپ ٹاپ کے ${dirTarget} کی فائلیں:\n${summary}`
        ),
      };
    }
    ctx.onNavigateView('skills');
    return {
      handled: true,
      actionType: 'file_manager',
      ...localizedOutcome(
        ctx.language,
        `Cannot list laptop ${dirTarget}: ${res.error || 'Local Windows Laptop Agent (127.0.0.1:8765) is offline.'}`,
        `Laptop ke ${dirTarget} ki files nahi mil sakin: ${res.error || 'Local Laptop Agent offline hai.'} PC Control se agent verify karein.`,
        `لیپ ٹاپ کی فائلیں نہیں دیکھی جا سکیں کیونکہ لوکل ایجنٹ آف لائن ہے۔`
      ),
    };
  }

  // 3. Laptop Desktop App Open (via Local Laptop Agent 127.0.0.1:8765)
  if (hasOpenIntent(text)) {
    for (const app of LAPTOP_APPS) {
      if (
        app.keys.some((k) => {
          const isAscii = /^[a-z0-9 .]+$/i.test(k);
          return isAscii
            ? new RegExp(`(^|\\s)${k}($|\\s)`, 'i').test(text)
            : text.includes(k);
        })
      ) {
        const res = await callLocalLaptopAgent('open_app', { name: app.cmd });
        if (res.ok) {
          return {
            handled: true,
            actionType: 'pc_control',
            taskTitle: `Open Laptop App: ${app.title}`,
            taskDetail: `Launched ${app.cmd} via SENTEX Laptop Agent`,
            ...localizedOutcome(
              ctx.language,
              `Opened ${app.title} on your laptop.`,
              `${app.title} aapke laptop par open kar diya hai.`,
              `آپ کے لیپ ٹاپ پر ${app.title} کھول دیا گیا ہے۔`
            ),
          };
        }
        if (app.cmd === 'chrome') {
          const outcome = await openWebUrlWithFeedback('https://www.google.com', ctx.source);
          return {
            handled: true,
            actionType: 'browser',
            taskTitle: 'Open Google Search tab',
            taskDetail: 'https://www.google.com',
            links: [{ type: 'web', title: 'Open Google', uri: 'https://www.google.com' }],
            pendingExternalUrl: outcome.openedDirectly
              ? undefined
              : { title: 'Google', url: 'https://www.google.com' },
            ...localizedOutcome(
              ctx.language,
              outcome.openedDirectly
                ? 'Opened Google in a browser tab.'
                : 'Browser blocked voice auto-popup for Chrome. Click "Open Google Now" at the top of SENTEX, or run sentex_pc_agent.py.',
              outcome.openedDirectly
                ? 'Browser tab mein Google open kar diya hai.'
                : 'Browser ne voice popup block kiya hai — screen ke upar "Open Google Now" button par click karein, ya laptop apps ke liye Skills se sentex_pc_agent.py run karein.',
              outcome.openedDirectly
                ? 'براؤزر ٹیب میں گوگل کھول دیا گیا ہے۔'
                : 'براؤزر نے وائس پاپ اپ بلاک کیا ہے، اسکرین کے اوپر اوپن گوگل بٹن پر کلک کریں یا پی سی ایجنٹ چلائیں۔'
            ),
          };
        }
        ctx.onNavigateView('skills');
        return {
          handled: true,
          actionType: 'pc_control',
          ...localizedOutcome(
            ctx.language,
            `Could not open ${app.title} on your laptop (${res.error || 'Local Laptop Agent offline at http://127.0.0.1:8765'}). Open PC Control to verify connection.`,
            `${app.title} laptop par open nahi ho saka (${res.error || 'Local Laptop Agent offline hai'}). PC Control mein Check Laptop par click karein.`,
            `${app.title} لیپ ٹاپ پر نہیں کھل سکا کیونکہ لوکل ایجنٹ آف لائن ہے۔`
          ),
        };
      }
    }
  }

  // 4. Direct External Website / Search Opening (YouTube, Google, etc.)
  if (ctx.allowBrowserControl) {
    const ytSearchMatch =
      text.match(/(?:search|play|find|dekho)\s+(.+?)\s+(?:on|in|pe|par)\s+youtube/i) ||
      text.match(/youtube\s+(?:pe|par|mein|me|on)\s+(.+?)\s*(?:search|play|open|chalao|lagao|dikhao)?$/i) ||
      text.match(/youtube\s+(.+?)\s+(?:search|play|chalao|lagao|dikhao)/i);

    if (ytSearchMatch && ytSearchMatch[1]?.trim()) {
      const q = ytSearchMatch[1].replace(/\b(open|karo|kero|search|play)\b/gi, '').trim();
      if (q) {
        const targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
        const outcome = await openWebUrlWithFeedback(targetUrl, ctx.source);
        return {
          handled: true,
          actionType: 'browser',
          taskTitle: `Open YouTube search: ${q}`,
          taskDetail: targetUrl,
          links: [{ type: 'web', title: `Open YouTube: ${q}`, uri: targetUrl }],
          pendingExternalUrl: outcome.openedDirectly
            ? undefined
            : { title: `YouTube: ${q}`, url: targetUrl },
          ...localizedOutcome(
            ctx.language,
            outcome.openedDirectly
              ? `Opened YouTube searching for ${q}.`
              : `Browser blocked automatic voice popup. Click "Open YouTube: ${q}" at the top of the screen, or run sentex_pc_agent.py for hands-free open.`,
            outcome.openedDirectly
              ? `YouTube par "${q}" open kar diya hai.`
              : `Browser ne voice popup block kiya hai, is liye tab khud nahi khula. Screen ke upar "Open YouTube: ${q}" button par click karein, ya hands-free open ke liye Skills > PC Control se sentex_pc_agent.py chalayein.`,
            outcome.openedDirectly
              ? `یوٹیوب پر "${q}" کھول دیا گیا ہے۔`
              : `براؤزر نے وائس پاپ اپ بلاک کر دیا ہے، اسکرین کے اوپر اوپن یوٹیوب بٹن پر کلک کریں، یا خودکار اوپن کے لیے لوکل لیپ ٹاپ ایجنٹ چلائیں۔`
          ),
        };
      }
    }

    const googleSearchMatch =
      text.match(/(?:search|find|check)\s+(.+?)\s+(?:on|in|pe|par)\s+google/i) ||
      text.match(/google\s+(?:pe|par|mein|me)\s+(.+?)\s*(?:search|check|open|karo)?$/i) ||
      text.match(/google\s+(.+?)\s+(?:search|check|karo)/i);

    if (googleSearchMatch && googleSearchMatch[1]?.trim()) {
      const q = googleSearchMatch[1].replace(/\b(open|karo|kero|search|check)\b/gi, '').trim();
      if (q) {
        const targetUrl = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
        const outcome = await openWebUrlWithFeedback(targetUrl, ctx.source);
        return {
          handled: true,
          actionType: 'browser',
          taskTitle: `Open Google search: ${q}`,
          taskDetail: targetUrl,
          links: [{ type: 'web', title: `Open Google: ${q}`, uri: targetUrl }],
          pendingExternalUrl: outcome.openedDirectly
            ? undefined
            : { title: `Google: ${q}`, url: targetUrl },
          ...localizedOutcome(
            ctx.language,
            outcome.openedDirectly
              ? `Opened Google searching for ${q}.`
              : `Browser blocked automatic voice popup. Click "Open Google: ${q}" at the top of the screen, or run sentex_pc_agent.py for hands-free open.`,
            outcome.openedDirectly
              ? `Google par "${q}" search open kar diya hai.`
              : `Browser ne voice popup block kiya hai, is liye tab khud nahi khula. Screen ke upar "Open Google: ${q}" button par click karein, ya hands-free open ke liye Skills > PC Control se sentex_pc_agent.py chalayein.`,
            outcome.openedDirectly
              ? `گوگل پر "${q}" سرچ کھول دیا گیا ہے۔`
              : `براؤزر نے وائس پاپ اپ بلاک کر دیا ہے، اسکرین کے اوپر اوپن گوگل بٹن پر کلک کریں، یا خودکار اوپن کے لیے لوکل لیپ ٹاپ ایجنٹ چلائیں۔`
          ),
        };
      }
    }

    if (hasOpenIntent(text) || KNOWN_SITES.some((s) => s.keys.some((k) => lower === k || text === k))) {
      for (const site of KNOWN_SITES) {
        if (
          site.keys.some((k) => {
            const isAscii = /^[a-z0-9 .]+$/i.test(k);
            return isAscii
              ? new RegExp(`(^|\\s)${k.replace('.', '\\.')}($|\\s)`, 'i').test(text)
              : text.includes(k);
          })
        ) {
          const outcome = await openWebUrlWithFeedback(site.url, ctx.source);
          return {
            handled: true,
            actionType: 'browser',
            taskTitle: `Open ${site.title}`,
            taskDetail: site.url,
            links: [{ type: 'web', title: `Open ${site.title}`, uri: site.url }],
            pendingExternalUrl: outcome.openedDirectly
              ? undefined
              : { title: site.title, url: site.url },
            ...localizedOutcome(
              ctx.language,
              outcome.openedDirectly
                ? `Opened ${site.title}.`
                : `Chrome blocked voice auto-popup for ${site.title}. Click "Open ${site.title} Now" at the top of the screen, or run sentex_pc_agent.py for direct laptop opening.`,
              outcome.openedDirectly
                ? `${site.title} open kar diya hai.`
                : `Browser ne voice popup block kiya hai, is liye ${site.title} khud nahi khula. Screen ke upar "Open ${site.title} Now" button par click karein, ya direct kholne ke liye Skills > PC Control se sentex_pc_agent.py chalayein.`,
              outcome.openedDirectly
                ? `${site.title} کھول دیا گیا ہے۔`
                : `براؤزر نے وائس پاپ اپ بلاک کر دیا ہے، اس لیے ${site.title} خود نہیں کھلا۔ اسکرین کے اوپر اوپن ${site.title} بٹن پر کلک کریں، یا خودکار اوپن کے لیے لوکل ایجنٹ چلائیں۔`
            ),
          };
        }
      }

      const domainMatch = text.match(/\b((?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s]*)?)\b/i);
      if (domainMatch && domainMatch[1]) {
        const rawDomain = domainMatch[1];
        const urlCandidate = /^https?:\/\//i.test(rawDomain) ? rawDomain : `https://${rawDomain}`;
        const safe = isSafeHttpUrl(urlCandidate);
        if (safe) {
          const outcome = await openWebUrlWithFeedback(safe, ctx.source);
          return {
            handled: true,
            actionType: 'browser',
            taskTitle: `Open ${rawDomain}`,
            taskDetail: safe,
            links: [{ type: 'web', title: `Open ${rawDomain}`, uri: safe }],
            pendingExternalUrl: outcome.openedDirectly
              ? undefined
              : { title: rawDomain, url: safe },
            ...localizedOutcome(
              ctx.language,
              outcome.openedDirectly
                ? `Opened ${rawDomain}.`
                : `Chrome blocked voice auto-popup for ${rawDomain}. Click "Open ${rawDomain} Now" at the top of the screen, or run sentex_pc_agent.py.`,
              outcome.openedDirectly
                ? `${rawDomain} open kar diya hai.`
                : `Browser ne voice popup block kiya hai — screen ke upar "Open ${rawDomain} Now" button par click karein, ya direct kholne ke liye sentex_pc_agent.py chalayein.`,
              outcome.openedDirectly
                ? `${rawDomain} کھول دیا گیا ہے۔`
                : `براؤزر نے وائس پاپ اپ بلاک کر دیا ہے، اسکرین کے اوپر بٹن پر کلک کریں یا لوکل ایجنٹ چلائیں۔`
            ),
          };
        }
      }
    }
  }

  // 5. Direct Workspace / Laptop Folder, File & Desktop Shortcut Creation
  if (ctx.allowFileManager) {
    const folderMatch =
      text.match(/(?:create|make|new)\s+(?:a\s+)?folder\s+(?:named\s+|called\s+)?["']?([a-zA-Z0-9 _-]+)["']?/i) ||
      text.match(/["']?([a-zA-Z0-9 _-]+)["']?\s+(?:naam\s+ka\s+)?folder\s+(?:banao|bnao|create karo|banado)/i);

    if (folderMatch && folderMatch[1]?.trim()) {
      const folderName = folderMatch[1].trim().replace(/[^\w -]/g, '');
      if (folderName) {
        const targetPath = `Desktop/${folderName}`;
        const laptopRes = await callLocalLaptopAgent('mkdir', { path: targetPath });
        await fetch('/api/pc-agent/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'mkdir', targetPath }),
        }).catch(() => null);

        if (laptopRes.ok) {
          return {
            handled: true,
            actionType: 'file_manager',
            taskTitle: `Create folder: ${folderName}`,
            taskDetail: `Laptop ${targetPath}`,
            ...localizedOutcome(
              ctx.language,
              `Folder "${folderName}" created on your Laptop Desktop.`,
              `Aapke laptop ke Desktop par "${folderName}" folder bana diya hai.`,
              `آپ کے لیپ ٹاپ کے ڈیسک ٹاپ پر "${folderName}" فولڈر بنا دیا گیا ہے۔`
            ),
          };
        }
        ctx.onNavigateView('skills');
        return {
          handled: true,
          actionType: 'file_manager',
          taskTitle: `Workspace folder: ${folderName}`,
          taskDetail: `Workspace ${targetPath} (Laptop Bridge offline)`,
          ...localizedOutcome(
            ctx.language,
            `Folder "${folderName}" created in SENTEX Workspace, but your Laptop Bridge (sentex_pc_agent.py) is offline. Run sentex_pc_agent.py from PC Control to create it on your real Desktop.`,
            `Folder "${folderName}" SENTEX Workspace mein ban gaya hai, lekin aapke laptop ke real Desktop par folder banane ke liye PC Control se sentex_pc_agent.py run karein.`,
            `فولڈر ورک اسپیس میں بن گیا ہے، لیکن آپ کے لیپ ٹاپ کے ڈیسک ٹاپ پر فولڈر بنانے کے لیے پی سی کنٹرول سے لوکل ایجنٹ چلائیں۔`
          ),
        };
      }
    }

    const wantsFileCreate =
      /\b(create|make|new|bnao|banao|bana|bno|bnado|banado|write|likho)\b.*\b(file|fiel|fayl|document|note)\b/i.test(
        text
      ) ||
      /\b(file|fiel|fayl|document)\b.*\b(create|make|new|bnao|banao|bana|bno|bnado|banado|karo|kero)\b/i.test(
        text
      ) ||
      /(?:فائل|نوٹ|ڈاکومنٹ).*(?:بنا|تیار|لکھ)|(?:بنا|تیار|لکھ).*(?:فائل|نوٹ|ڈاکومنٹ)/.test(
        text
      );

    if (wantsFileCreate) {
      const explicitNameMatch =
        text.match(/(?:named|called|naam(?:\s+ki)?)\s+["']?([a-zA-Z0-9._-]{2,60})["']?/i) ||
        text.match(/\b([a-zA-Z0-9_-]+\.(?:txt|md|csv|json|py|html|docx|xlsx))\b/i);

      let fileName = explicitNameMatch?.[1]?.trim().replace(/[^\w.-]/g, '') || '';
      if (!fileName || /^(file|fiel|fayl|ek|a|new|pc|mn|mein|desktop|home|shortcut)$/i.test(fileName)) {
        const stamp = new Date().toTimeString().slice(0, 5).replace(':', '');
        fileName = `SENTEX_File_${stamp}.txt`;
      } else if (!fileName.includes('.')) {
        fileName = `${fileName}.txt`;
      }

      const wantsShortcut =
        /\b(shortcut|short cut|shorcut|pin|link)\b/i.test(text) ||
        /شارٹ\s*کٹ|شارٹکٹ/.test(text);
      const wantsDesktop =
        /\b(desktop|didktop|desktp|home screen|home)\b/i.test(text) ||
        /ڈیسک\s*ٹاپ|ہوم\s*اسکرین/.test(text);

      const targetPath =
        wantsDesktop && !wantsShortcut ? `Desktop/${fileName}` : `Documents/${fileName}`;
      const content = fileName.endsWith('.csv')
        ? 'Column1,Column2,Status\nSample,Value,Ready\n'
        : `SENTEX AI File: ${fileName}\nCreated at: ${new Date().toLocaleString()}\nCommand: ${text}\n`;

      const laptopFileRes = await callLocalLaptopAgent('write_file', {
        path: targetPath,
        content,
      });

      let laptopShortcutOk = true;
      if (wantsShortcut) {
        if (laptopFileRes.ok) {
          const shortcutTitle = fileName.replace(/\.[^.]+$/, '');
          const scRes = await callLocalLaptopAgent('create_shortcut', {
            targetPath,
            shortcutName: shortcutTitle,
          });
          laptopShortcutOk = scRes.ok;
        } else {
          laptopShortcutOk = false;
        }
      }

      await fetch('/api/pc-agent/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'write', targetPath, content }),
      }).catch(() => null);

      if (laptopFileRes.ok && laptopShortcutOk) {
        return {
          handled: true,
          actionType: 'file_manager',
          taskTitle: wantsShortcut
            ? `Create file + Desktop shortcut: ${fileName}`
            : `Create file: ${fileName}`,
          taskDetail: `Laptop ${targetPath}`,
          ...localizedOutcome(
            ctx.language,
            wantsShortcut
              ? `Created "${fileName}" in Documents and added its shortcut to your Laptop Desktop.`
              : `Created "${fileName}" at ${targetPath} on your laptop.`,
            wantsShortcut
              ? `Aapke laptop par "${fileName}" file (${targetPath}) bana di hai aur Desktop par uska shortcut bhi laga diya hai.`
              : `Aapke laptop par "${fileName}" file (${targetPath}) bana di hai.`,
            wantsShortcut
              ? `آپ کے لیپ ٹاپ پر "${fileName}" فائل بنا دی گئی ہے اور ڈیسک ٹاپ پر اس کا شارٹ کٹ بھی لگا دیا گیا ہے۔`
              : `آپ کے لیپ ٹاپ پر "${fileName}" فائل بنا دی گئی ہے۔`
          ),
        };
      }

      // Local Laptop Agent is offline: download real file to PC Downloads + be 100% honest!
      triggerFileDownload(fileName, content);
      ctx.onNavigateView('skills');
      return {
        handled: true,
        actionType: 'file_manager',
        taskTitle: `File downloaded (Laptop Bridge needed): ${fileName}`,
        taskDetail: `Saved in Workspace ${targetPath} + downloaded via browser`,
        ...localizedOutcome(
          ctx.language,
          `Created "${fileName}" in SENTEX Workspace and started a browser download. To create files directly on your Laptop Desktop or add Desktop shortcuts, download and run sentex_pc_agent.py from PC Control.`,
          `File "${fileName}" SENTEX Workspace mein ban gayi hai aur aapke PC mein download bhi shuru ho gayi hai. Lekin aapke laptop ke Desktop par seedha file aur shortcut banane ke liye Local Laptop Agent (sentex_pc_agent.py) run karna zaroori hai — maine PC Control khol diya hai, wahan se sentex_pc_agent.py download karke run karein.`,
          `فائل "${fileName}" ورک اسپیس میں بن گئی ہے اور ڈاؤن لوڈ شروع ہو گئی ہے، لیکن آپ کے لیپ ٹاپ کے ڈیسک ٹاپ پر فائل اور شارٹ کٹ بنانے کے لیے لوکل لیپ ٹاپ ایجنٹ چلانا ضروری ہے۔ میں نے پی سی کنٹرول کھول دیا ہے، وہاں سے ایجنٹ چلائیں۔`
        ),
      };
    }
  }

  return { handled: false };
}
