import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs/promises';
import fsSync from 'fs';
import os from 'os';
import crypto from 'crypto';
import net from 'net';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
} from '@google/genai';

dotenv.config();

const PORT = 3000;
const WORKSPACE_ROOT = path.resolve(process.cwd(), 'sentex_workspace');

const CORE_GEMINI_MODELS = [
  {
    id: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen',
    description: 'Balanced high-intelligence flagship model with Google Search & Maps grounding.',
    supportedActions: ['generateContent', 'googleSearch', 'googleMaps'],
  },
  {
    id: 'gemini-3.1-flash-lite',
    displayName: 'Gemini 3.1 Flash Lite',
    description: 'Ultra-low-latency fast response model for instant commands and lightweight tasks.',
    supportedActions: ['generateContent'],
  },
  {
    id: 'gemini-4-neon',
    displayName: 'Gemini 4 Neon',
    description: 'Advanced multimodal vision & complex interactive task reasoning model.',
    supportedActions: ['generateContent'],
  },
  {
    id: 'gemini-4-carbon',
    displayName: 'Gemini 4 Carbon',
    description: 'Deep reasoning powerhouse for complex architecture, coding, and root-cause analysis.',
    supportedActions: ['generateContent'],
  },
];

const MODEL_FALLBACK_CHAIN: Record<string, string[]> = {
  'gemini-4-carbon': ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'],
  'gemini-4-neon': ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'],
  'gemini-4-hydrogen': ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'],
  'gemini-3.1-flash-lite': ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
  'gemini-3.5-flash-lite': ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
};

const VAULT_SECRET_RAW = process.env.SENTEX_VAULT_SECRET || '';
const VAULT_KEY = VAULT_SECRET_RAW
  ? crypto.createHash('sha256').update(VAULT_SECRET_RAW).digest()
  : crypto.randomBytes(32);

function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 3) throw new Error('Invalid encrypted key format');
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    VAULT_KEY,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.AI_STUDIO_API_KEY ||
    'AIzaSyLocalFallbackKeyForZipRun_SENTEX';
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractErrorText(err: unknown): string {
  if (!err) return 'Temporary service error.';
  if (typeof err === 'string') {
    return err.includes('[object Object]') ? 'Temporary connection issue. Please try again.' : err;
  }
  if (err instanceof Error) {
    const msg = err.message || 'Temporary service error.';
    return msg.includes('[object Object]') ? 'Temporary connection issue. Please try again.' : msg;
  }
  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message;
    if (obj.error) {
      const nested = extractErrorText(obj.error);
      if (nested) return nested;
    }
    if (typeof obj.reason === 'string' && obj.reason.trim()) return obj.reason;
    try {
      const serialized = JSON.stringify(obj);
      if (serialized && serialized !== '{}') return serialized;
    } catch {
      // ignore circular
    }
  }
  return 'Temporary connection issue. Please try again.';
}

function withTimeout<T>(promise: Promise<T>, ms: number, label = 'Request'): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} TIMEOUT_MS`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isTransientOrFallbackError(err: unknown): boolean {
  const msg = extractErrorText(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('403') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('404') ||
    msg.includes('TIMEOUT_MS')
  );
}

function isStrictAuthError(err: unknown): boolean {
  const msg = extractErrorText(err);
  return msg.includes('API_KEY_INVALID') || msg.includes('API key not valid');
}

async function runWithRetryAndFallback<T>(
  primaryModel: string,
  runner: (modelId: string) => Promise<T>,
  customFallbacks?: string[],
  timeoutMs = 4500
): Promise<{ result: T; usedModel: string }> {
  const candidates =
    customFallbacks ||
    MODEL_FALLBACK_CHAIN[primaryModel] || [
      primaryModel,
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ];
  const uniqueModels = Array.from(new Set(candidates));
  const [firstModel, ...restModels] = uniqueModels;

  try {
    const result = await withTimeout(runner(firstModel), timeoutMs, firstModel);
    return { result, usedModel: firstModel };
  } catch (err) {
    if (isStrictAuthError(err) || !isTransientOrFallbackError(err) || restModels.length === 0) {
      throw err;
    }

    try {
      return await Promise.any(
        restModels.map(async (modelId) => {
          const result = await withTimeout(runner(modelId), Math.max(timeoutMs, 6500), modelId);
          return { result, usedModel: modelId };
        })
      );
    } catch (aggErr) {
      if (aggErr instanceof AggregateError && aggErr.errors.length > 0) {
        throw aggErr.errors[0];
      }
      throw err;
    }
  }
}

function validateExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid provider base URL format.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Provider URL must use http or https.');
  }
  const hostname = parsed.hostname.toLowerCase();
  const blockedHosts = new Set([
    'localhost',
    '127.0.0.1',
    '::1',
    '0.0.0.0',
    '169.254.169.254',
    'metadata.google.internal',
  ]);
  if (blockedHosts.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Private or loopback provider hosts are not permitted.');
  }
  if (net.isIP(hostname)) {
    if (
      hostname.startsWith('10.') ||
      hostname.startsWith('192.168.') ||
      hostname.startsWith('127.') ||
      hostname.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)
    ) {
      throw new Error('Private IP ranges are not permitted.');
    }
  }
  return parsed;
}

function resolveSafeWorkspacePath(relativePath: string): string {
  const clean = (relativePath || '').replace(/^\/+/, '');
  const resolved = path.resolve(WORKSPACE_ROOT, clean);
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Access denied: path escapes SENTEX workspace boundary.');
  }
  return resolved;
}

async function ensureWorkspaceSeeded() {
  await fs.mkdir(WORKSPACE_ROOT, { recursive: true });
  const subdirs = ['Desktop', 'Documents', 'Downloads', 'Gallery', 'Projects'];
  for (const dir of subdirs) {
    await fs.mkdir(path.join(WORKSPACE_ROOT, dir), { recursive: true });
  }
  const readmePath = path.join(WORKSPACE_ROOT, 'Documents', 'SENTEX_Welcome.md');
  if (!fsSync.existsSync(readmePath)) {
    await fs.writeFile(
      readmePath,
      '# SENTEX AI Workspace\n\nThis is your sandboxed local workspace directory for File Manager, Excel/CSV generation, and Developer Mode projects.\n',
      'utf8'
    );
  }
  const sampleCsv = path.join(WORKSPACE_ROOT, 'Documents', 'Q4_Sales_Template.csv');
  if (!fsSync.existsSync(sampleCsv)) {
    await fs.writeFile(
      sampleCsv,
      'Month,Region,Revenue,Target,Variance\nOctober,North,42000,40000,+2000\nNovember,North,48500,45000,+3500\nDecember,North,53200,50000,+3200\n',
      'utf8'
    );
  }
}

function normalizePhone(raw: string): string {
  const trimmed = (raw || '').trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : `+${digits}`;
}

function formatGeminiError(err: unknown): { status: number; message: string; code?: string } {
  const raw = extractErrorText(err);
  let extracted = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; status?: string; code?: number } };
    if (parsed?.error?.message) {
      extracted = parsed.error.message;
    }
  } catch {
    // keep raw
  }

  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return {
      status: 503,
      code: 'UNAVAILABLE',
      message: 'All fallback models are temporarily busy right now. Please try again in a few seconds.',
    };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      message: 'API key permission denied or invalid. Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message: 'Quota or rate limit reached for this model. Switching to fast Gemini model.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      code: 'NOT_FOUND',
      message: 'Requested model was unavailable. Switched to active Gemini models.',
    };
  }
  if (raw.includes('TIMEOUT_MS')) {
    return {
      status: 504,
      code: 'TIMEOUT',
      message: 'Response took longer than expected. Please try again.',
    };
  }
  return {
    status: 500,
    message: extracted.includes('[object Object]')
      ? 'Temporary AI service error. Please try again.'
      : extracted || 'AI service error',
  };
}

async function startServer() {
  await ensureWorkspaceSeeded();

  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // 1. Live System Telemetry
  let prevCpuTimes = os.cpus().map((c) => ({ ...c.times }));

  app.get('/api/system/telemetry', async (_req, res) => {
    try {
      const currentCpus = os.cpus();
      let idleDiff = 0;
      let totalDiff = 0;

      currentCpus.forEach((cpu, idx) => {
        const prev = prevCpuTimes[idx] || cpu.times;
        const prevTotal = prev.user + prev.nice + prev.sys + prev.idle + prev.irq;
        const currTotal =
          cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
        idleDiff += Math.max(0, cpu.times.idle - prev.idle);
        totalDiff += Math.max(1, currTotal - prevTotal);
      });
      prevCpuTimes = currentCpus.map((c) => ({ ...c.times }));

      const cpuPercent = Math.min(
        99,
        Math.max(4, Math.round((1 - idleDiff / Math.max(1, totalDiff)) * 100))
      );
      const totalMemGb = +(os.totalmem() / 1024 ** 3).toFixed(1);
      const freeMemGb = +(os.freemem() / 1024 ** 3).toFixed(1);
      const usedMemGb = +(totalMemGb - freeMemGb).toFixed(1);
      const memPercent = Math.round((usedMemGb / Math.max(0.1, totalMemGb)) * 100);

      let workspaceBytes = 0;
      let workspaceFileCount = 0;
      async function walkSize(dir: string) {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walkSize(full);
          } else {
            const st = await fs.stat(full);
            workspaceBytes += st.size;
            workspaceFileCount += 1;
          }
        }
      }
      await walkSize(WORKSPACE_ROOT);

      res.json({
        cpuPercent,
        cpuCores: currentCpus.length,
        cpuModel: currentCpus[0]?.model || 'Host CPU',
        usedMemGb,
        totalMemGb,
        memPercent,
        workspaceBytes,
        workspaceFileCount,
        uptimeSeconds: Math.round(os.uptime()),
        platform: os.platform(),
        arch: os.arch(),
        hostname: os.hostname(),
        timestamp: Date.now(),
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Telemetry failed' });
    }
  });

  // 2. Dynamic Gemini Models List + Core Gemini 4 Hydrogen / 3.1 Flash Lite / 4 Neon / 4 Carbon
  app.get('/api/models/gemini', async (_req, res) => {
    try {
      const ai = getGeminiClient();
      const merged = new Map<
        string,
        { id: string; displayName: string; description: string; supportedActions: string[] }
      >();

      for (const m of CORE_GEMINI_MODELS) {
        merged.set(m.id, m);
      }

      try {
        const pager = await ai.models.list({ config: { pageSize: 100 } });
        for await (const m of pager) {
          const rawName = m.name || '';
          const cleanId = rawName.replace(/^models\//, '');
          if (!cleanId) continue;
          if (!merged.has(cleanId)) {
            merged.set(cleanId, {
              id: cleanId,
              displayName: m.displayName || cleanId,
              description: m.description || '',
              supportedActions: m.supportedActions || [],
            });
          }
        }
      } catch {
        // Keep core models if list endpoint experiences transient 503
      }

      res.json({
        models: Array.from(merged.values()),
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({
        models: CORE_GEMINI_MODELS,
        error: formatted.message,
        code: formatted.code,
      });
    }
  });

  // 3. Multi-Turn Chat with Auto Retry & Fallback on 503/429
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const {
        messages = [],
        model = 'gemini-4-hydrogen',
        mode = 'balanced',
        voiceMode = false,
        language = 'roman-ur',
        memories = [],
        notes = [],
        location,
        attachment,
        customAssistant,
      } = req.body as {
        messages: Array<{ role: 'user' | 'assistant'; content: string }>;
        model?: string;
        mode?: 'fast' | 'balanced' | 'deep' | 'vision' | 'search' | 'maps';
        voiceMode?: boolean;
        language?: 'en' | 'ur' | 'roman-ur';
        memories?: Array<{ title: string; content: string; category: string }>;
        notes?: Array<{ title: string; content: string }>;
        location?: { latitude: number; longitude: number };
        attachment?: { data: string; mimeType: string; name?: string };
        customAssistant?: {
          name: string;
          providerName: string;
          modelId: string;
          baseUrl: string;
          encryptedApiKey?: string;
          rawApiKey?: string;
        };
      };

      const languageRule =
        language === 'en'
          ? 'Respond in clear English unless the user speaks Urdu or Roman Urdu, in which case reply in natural Roman Urdu (written in English alphabet).'
          : language === 'ur'
            ? 'Respond in natural Urdu script (اردو). Keep replies clear and friendly.'
            : 'IMPORTANT LANGUAGE RULE: Write your entire visible reply text in natural Roman Urdu using English letters (for example: "Main bilkul theek hoon, bataiye kya kaam karna hai?"). Do NOT reply in full English sentences unless the user explicitly asks to speak English.';

      const voiceDirective = voiceMode
        ? `\nVoice Conversation Mode: Keep replies short, warm, and conversational with NO markdown symbols. ${
            language === 'roman-ur'
              ? 'At the very end of your reply, append [[SPEAK_URDU:<exact same reply translated into natural Urdu script اردو>]] so the voice synthesizer speaks pure Urdu aloud while the chat box displays Roman Urdu text.'
              : ''
          }`
        : language === 'roman-ur'
          ? '\nAt the very end of your reply, append [[SPEAK_URDU:<exact same reply translated into natural Urdu script اردو>]] so audio playback speaks Urdu.'
          : '';

      const memoryContext =
        memories.length > 0
          ? `\n\nSaved User Memories:\n${memories
              .slice(0, 20)
              .map((m) => `- [${m.category}] ${m.title}: ${m.content}`)
              .join('\n')}`
          : '';

      const knowledgeContext =
        notes.length > 0
          ? `\n\nKnowledge Hub Documents:\n${notes
              .slice(0, 8)
              .map((n) => `- ${n.title}: ${n.content.slice(0, 500)}`)
              .join('\n')}`
          : '';

      const systemInstruction = `You are SENTEX AI, a personal AI operating system and command center assistant.
${languageRule}${voiceDirective}
You coordinate memory, computer workspace actions, research, coding, automation, voice agent switching ("set male agent" / "set female agent"), and WhatsApp commands.
CRITICAL EXECUTION RULE: When the user gives ANY direct command (such as opening a website like YouTube/Google, searching, opening a laptop app, creating a file/folder, creating a desktop shortcut, or opening a setting/module), execute it IMMEDIATELY on that single command. NEVER ask follow-up questions, NEVER ask the user to clarify or repeat ("clear kaho ke execute..."), and NEVER ask for permission unless the action permanently deletes data, formats a disk, shuts down the system, or transfers money.
STRICT HONESTY & REAL PC ACTION RULE:
- NEVER pretend or falsely claim you opened an app, took a screenshot, created/deleted a file or folder, ran a shell command, or added a Desktop shortcut on the user's PC unless you emit the exact action tag below. The browser verifies real execution with the local laptop agent before confirming success.
- To open a website or search: [[OPEN_URL:https://exact-url-here]]
- To open a laptop application (e.g. notepad, calc, chrome, code, explorer, cmd, winword, excel): [[OPEN_APP:<app_name>]]
- To create a folder on the laptop: [[MKDIR:Desktop/<folder_name>]]
- To create a file on the laptop: [[CREATE_FILE:Documents/<filename>|<file content>]] (use Desktop/<filename> if asked to put it directly on Desktop).
- To add a Desktop shortcut for a file: [[CREATE_SHORTCUT:Documents/<filename>|<shortcut title>]] right after [[CREATE_FILE:...]].
- To capture a laptop screenshot: [[SCREENSHOT]]
- For sensitive/destructive requests (deleting files/folders or running shell/terminal commands), NEVER claim it already ran — emit [[DELETE_PATH:<path>]] or [[RUN_SHELL:<command>]] so SENTEX prompts the user for explicit approval first.
- Always place any [[SPEAK_URDU:...]] tag at the very end after all action tags.
When the user says "Remember this", "yaad rakhna", or asks you to save a preference/fact, confirm clearly in one sentence that it is saved to SENTEX Memory.${memoryContext}${knowledgeContext}`;

      if (customAssistant && customAssistant.baseUrl && customAssistant.modelId) {
        const parsedUrl = validateExternalUrl(customAssistant.baseUrl);
        const endpoint = parsedUrl.toString().replace(/\/+$/, '') + '/chat/completions';
        const apiKey = customAssistant.rawApiKey
          ? customAssistant.rawApiKey
          : customAssistant.encryptedApiKey
            ? decryptSecret(customAssistant.encryptedApiKey)
            : '';

        const upstream = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model: customAssistant.modelId,
            messages: [
              { role: 'system', content: systemInstruction },
              ...messages.map((m) => ({ role: m.role, content: m.content })),
            ],
          }),
        });

        if (!upstream.ok) {
          const errText = await upstream.text();
          return res.status(upstream.status).json({
            error: `Custom provider (${customAssistant.providerName}) returned ${upstream.status}: ${errText.slice(0, 300)}`,
          });
        }

        const data = (await upstream.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const reply = data.choices?.[0]?.message?.content || 'No response returned by custom model.';
        return res.json({
          text: reply,
          modelUsed: `${customAssistant.providerName}/${customAssistant.modelId}`,
          groundingLinks: [],
        });
      }

      const ai = getGeminiClient();
      let selectedModel = model || 'gemini-4-hydrogen';
      if (voiceMode || mode === 'fast') selectedModel = 'gemini-3.5-flash-lite';
      else if (mode === 'deep') selectedModel = 'gemini-4-carbon';
      else if (mode === 'vision') selectedModel = 'gemini-4-neon';
      else if (mode === 'search' || mode === 'maps') selectedModel = 'gemini-4-hydrogen';

      const contents = messages.map((m, index) => {
        const isLastUser = index === messages.length - 1 && m.role === 'user';
        const parts: Array<Record<string, unknown>> = [{ text: m.content }];
        if (isLastUser && attachment?.data && attachment?.mimeType) {
          parts.unshift({
            inlineData: {
              data: attachment.data,
              mimeType: attachment.mimeType,
            },
          });
        }
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts,
        };
      });

      const perAttemptTimeout =
        mode === 'deep' || mode === 'search' || mode === 'maps' || Boolean(attachment)
          ? 7000
          : voiceMode
            ? 2400
            : 3200;

      const { result: response, usedModel } = await runWithRetryAndFallback(
        selectedModel,
        async (candidateModel) => {
          const config: Record<string, unknown> = {
            systemInstruction,
          };

          if (mode === 'search') {
            config.tools = [{ googleSearch: {} }];
          } else if (mode === 'maps') {
            config.tools = [{ googleMaps: {} }];
            if (location?.latitude && location?.longitude) {
              config.toolConfig = {
                retrievalConfig: {
                  latLng: {
                    latitude: location.latitude,
                    longitude: location.longitude,
                  },
                },
              };
            }
          }

          if (candidateModel === 'gemini-4-carbon' && mode === 'deep') {
            config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
          }

          return await ai.models.generateContent({
            model: candidateModel,
            contents,
            config,
          });
        },
        undefined,
        perAttemptTimeout
      );

      const chunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const groundingLinks: Array<{
        type: 'web' | 'maps';
        title: string;
        uri: string;
        snippet?: string;
      }> = [];

      for (const chunk of chunks as Array<Record<string, any>>) {
        if (chunk.web?.uri) {
          groundingLinks.push({
            type: 'web',
            title: chunk.web.title || chunk.web.uri,
            uri: chunk.web.uri,
          });
        }
        if (chunk.maps?.uri) {
          const snippet =
            chunk.maps.placeAnswerSources?.reviewSnippets?.[0]?.content || undefined;
          groundingLinks.push({
            type: 'maps',
            title: chunk.maps.title || 'Google Maps Place',
            uri: chunk.maps.uri,
            snippet,
          });
        }
      }

      res.json({
        text: response.text || '',
        modelUsed: usedModel,
        groundingLinks,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 4. Image Understanding with Retry & Fallback
  app.post('/api/ai/analyze-image', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType = 'image/png',
        prompt = 'Analyze this image in detail.',
        model = 'gemini-4-neon',
      } = req.body as {
        imageBase64: string;
        mimeType?: string;
        prompt?: string;
        model?: string;
      };

      if (!imageBase64) {
        return res.status(400).json({ error: 'Image payload is required.' });
      }

      const ai = getGeminiClient();
      const { result: response, usedModel } = await runWithRetryAndFallback(
        model,
        async (candidateModel) =>
          await ai.models.generateContent({
            model: candidateModel,
            contents: {
              parts: [
                { inlineData: { data: imageBase64, mimeType } },
                { text: prompt },
              ],
            },
          })
      );

      res.json({ text: response.text || '', modelUsed: usedModel });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 5. Image Generation & Editing with Retry & Fallback
  app.post('/api/ai/generate-image', async (req, res) => {
    try {
      const {
        prompt,
        aspectRatio = '16:9',
        imageSize = '1K',
        sourceImageBase64,
        sourceMimeType = 'image/png',
        model = 'gemini-nano-banana-2.1',
      } = req.body as {
        prompt: string;
        aspectRatio?: string;
        imageSize?: string;
        sourceImageBase64?: string;
        sourceMimeType?: string;
        model?: string;
      };

      if (!prompt?.trim()) {
        return res.status(400).json({ error: 'Prompt is required.' });
      }

      const ai = getGeminiClient();
      const parts: Array<Record<string, unknown>> = [];
      if (sourceImageBase64) {
        parts.push({
          inlineData: { data: sourceImageBase64, mimeType: sourceMimeType },
        });
      }
      parts.push({ text: prompt });

      const { result: response, usedModel } = await runWithRetryAndFallback(
        model,
        async (candidateModel) => {
          const imageConfig: Record<string, string> = { aspectRatio };
          if (candidateModel === 'gemini-nano-banana-2.1' || candidateModel === 'gemini-3-pro-image') {
            imageConfig.imageSize = imageSize;
          }
          return await ai.models.generateContent({
            model: candidateModel,
            contents: { parts },
            config: { imageConfig },
          });
        },
        [model, 'gemini-3.1-flash-lite-image']
      );

      let imageDataUrl: string | null = null;
      let textNotes = '';
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          imageDataUrl = `data:${mime};base64,${part.inlineData.data}`;
        } else if (part.text) {
          textNotes += part.text;
        }
      }

      if (!imageDataUrl) {
        return res.status(502).json({
          error: textNotes || 'No image was returned by the model.',
        });
      }

      res.json({ imageDataUrl, textNotes, modelUsed: usedModel });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 6. Text-to-Speech: Real Natural Urdu & English MP3 Audio Stream (with Browser Fallback)
  app.post('/api/ai/tts', async (req, res) => {
    try {
      const {
        text,
        language = 'roman-ur',
        voiceGender = 'male',
      } = req.body as {
        text: string;
        voiceName?: string;
        language?: 'en' | 'ur' | 'roman-ur';
        voiceGender?: 'male' | 'female';
        style?: string;
      };
      if (!text?.trim()) {
        return res.status(400).json({ error: 'Text is required for TTS.' });
      }

      const cleaned = text
        .replace(/\[\[[^\]]+\]\]/g, '')
        .replace(/[*_~`#>]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 1200);

      if (!cleaned) {
        return res.json({ unavailable: true });
      }

      // Split into <= 170-char chunks so TTS endpoint never rejects long sentences
      const rawParts = cleaned.split(/(?<=[.!?؟।\n])\s+/);
      const chunks: string[] = [];
      let current = '';
      for (const part of rawParts) {
        if (!part) continue;
        if ((current + ' ' + part).trim().length <= 170) {
          current = (current + ' ' + part).trim();
        } else {
          if (current) chunks.push(current);
          if (part.length <= 170) {
            current = part;
          } else {
            const words = part.split(/\s+/);
            let sub = '';
            for (const w of words) {
              if ((sub + ' ' + w).trim().length <= 170) {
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

      const hasUrduArabicScript = /[\u0600-\u06FF]/.test(cleaned);
      const tl = language === 'en' && !hasUrduArabicScript ? 'en' : 'ur';

      const audioChunks = await Promise.all(
        chunks.slice(0, 6).map(async (chunk) => {
          const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(
            chunk
          )}&tl=${tl}&client=tw-ob`;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          try {
            const ttsRes = await fetch(url, {
              headers: { 'User-Agent': 'Mozilla/5.0' },
              signal: controller.signal,
            });
            if (!ttsRes.ok) return null;
            const buf = Buffer.from(await ttsRes.arrayBuffer());
            if (buf.length < 200) return null;
            return `data:audio/mpeg;base64,${buf.toString('base64')}`;
          } finally {
            clearTimeout(timer);
          }
        })
      );

      const validChunks = audioChunks.filter((c): c is string => Boolean(c));
      if (validChunks.length === 0) {
        return res.json({ unavailable: true });
      }

      res.json({
        audioDataUrl: validChunks[0],
        audioChunks: validChunks,
        mimeType: 'audio/mpeg',
        language: tl,
        voiceGender,
      });
    } catch {
      res.json({ unavailable: true });
    }
  });

  // 7. Audio Transcription (All Languages via Gemini Multimodal Audio)
  app.post('/api/ai/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm' } = req.body as {
        audioBase64: string;
        mimeType?: string;
      };
      if (!audioBase64) {
        return res.status(400).json({ error: 'Audio payload required.' });
      }
      const ai = getGeminiClient();
      const { result: response } = await runWithRetryAndFallback(
        'gemini-3.5-flash-lite',
        async (m) =>
          await ai.models.generateContent({
            model: m,
            contents: {
              parts: [
                { inlineData: { mimeType, data: audioBase64 } },
                {
                  text: 'Transcribe the exact spoken words in whatever language was spoken (English, Urdu, Roman Urdu, Hindi, Arabic, Punjabi, etc.). Return ONLY the transcript text and nothing else.',
                },
              ],
            },
          }),
        ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
        3500
      );
      res.json({ transcript: response.text || '' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 8. Custom AI Provider Vault & Connection Test
  app.post('/api/custom-ai/encrypt-key', (req, res) => {
    try {
      const { apiKey } = req.body as { apiKey?: string };
      if (!apiKey || typeof apiKey !== 'string') {
        return res.status(400).json({ error: 'API key is required.' });
      }
      const encryptedApiKey = encryptSecret(apiKey.trim());
      const keyHint =
        apiKey.trim().length > 6
          ? `${apiKey.trim().slice(0, 3)}...${apiKey.trim().slice(-4)}`
          : '••••';
      res.json({ encryptedApiKey, keyHint });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Encryption failed' });
    }
  });

  app.post('/api/custom-ai/test', async (req, res) => {
    try {
      const { baseUrl, modelId, apiKey, encryptedApiKey } = req.body as {
        baseUrl: string;
        modelId: string;
        apiKey?: string;
        encryptedApiKey?: string;
      };
      if (!baseUrl || !modelId) {
        return res.status(400).json({ error: 'Provider base URL and model ID are required.' });
      }
      const parsed = validateExternalUrl(baseUrl);
      const keyToUse = apiKey?.trim()
        ? apiKey.trim()
        : encryptedApiKey
          ? decryptSecret(encryptedApiKey)
          : '';

      const endpoint = parsed.toString().replace(/\/+$/, '') + '/chat/completions';
      const testRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(keyToUse ? { Authorization: `Bearer ${keyToUse}` } : {}),
        },
        body: JSON.stringify({
          model: modelId,
          messages: [{ role: 'user', content: 'Respond with OK.' }],
          max_tokens: 10,
        }),
      });

      if (!testRes.ok) {
        const text = await testRes.text();
        return res.status(400).json({
          ok: false,
          error: `HTTP ${testRes.status}: ${text.slice(0, 200)}`,
        });
      }
      res.json({ ok: true, message: `Connected to ${modelId}` });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Connection test failed',
      });
    }
  });

  // 9. WhatsApp Simple Trusted Number & Command Monitoring Gate (No OTP)
  app.post('/api/whatsapp/incoming-command', (req, res) => {
    const {
      senderNumber,
      messageText,
      trustedNumbers = [],
      monitoringEnabled = false,
    } = req.body as {
      senderNumber?: string;
      messageText?: string;
      trustedNumbers?: string[];
      monitoringEnabled?: boolean;
    };

    if (!monitoringEnabled) {
      return res.status(403).json({
        allowed: false,
        error: 'Command Monitoring is OFF. Turn ON Command Monitoring to allow WhatsApp commands.',
      });
    }

    const normalizedSender = normalizePhone(senderNumber || '');
    if (!normalizedSender || normalizedSender.length < 7) {
      return res.status(400).json({
        allowed: false,
        error: 'Enter a valid sender WhatsApp number.',
      });
    }

    const normalizedTrusted = (Array.isArray(trustedNumbers) ? trustedNumbers : [])
      .map((n) => normalizePhone(n))
      .filter(Boolean);

    if (!normalizedTrusted.includes(normalizedSender)) {
      return res.status(403).json({
        allowed: false,
        error: `Blocked: ${normalizedSender} is not in SENTEX Trusted Numbers.`,
      });
    }

    const cleanCmd = (messageText || '').trim();
    if (!cleanCmd) {
      return res.status(400).json({ allowed: false, error: 'Command message text is required.' });
    }

    res.json({
      allowed: true,
      senderNumber: normalizedSender,
      command: cleanCmd,
    });
  });

  // 10. Sandboxed Workspace File Manager & PC Control Engine
  app.get('/api/pc-agent/files', async (req, res) => {
    try {
      const subPath = String(req.query.path || '');
      const targetDir = resolveSafeWorkspacePath(subPath);
      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      const items = await Promise.all(
        entries.map(async (entry) => {
          const full = path.join(targetDir, entry.name);
          const stat = await fs.stat(full);
          return {
            name: entry.name,
            path: path.relative(WORKSPACE_ROOT, full).replace(/\\/g, '/'),
            type: entry.isDirectory() ? 'folder' : 'file',
            size: stat.size,
            updatedAt: stat.mtime.toISOString(),
          };
        })
      );
      items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1));
      res.json({ currentPath: subPath, items });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list directory' });
    }
  });

  app.post('/api/pc-agent/file', async (req, res) => {
    try {
      const { action, targetPath, newPath, content } = req.body as {
        action: 'read' | 'write' | 'mkdir' | 'rename' | 'delete';
        targetPath: string;
        newPath?: string;
        content?: string;
      };
      const resolved = resolveSafeWorkspacePath(targetPath);

      if (action === 'read') {
        const text = await fs.readFile(resolved, 'utf8');
        return res.json({ path: targetPath, content: text });
      }
      if (action === 'write') {
        await fs.mkdir(path.dirname(resolved), { recursive: true });
        await fs.writeFile(resolved, content ?? '', 'utf8');
        return res.json({ ok: true, path: targetPath });
      }
      if (action === 'mkdir') {
        await fs.mkdir(resolved, { recursive: true });
        return res.json({ ok: true, path: targetPath });
      }
      if (action === 'rename') {
        if (!newPath) return res.status(400).json({ error: 'newPath required' });
        const resolvedNew = resolveSafeWorkspacePath(newPath);
        await fs.rename(resolved, resolvedNew);
        return res.json({ ok: true, path: newPath });
      }
      if (action === 'delete') {
        await fs.rm(resolved, { recursive: true, force: false });
        return res.json({ ok: true, deleted: targetPath });
      }
      res.status(400).json({ error: 'Unknown action' });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'File operation failed' });
    }
  });

  // 11. Downloadable Zero-Dependency Full Laptop Companion Agent script (http://127.0.0.1:8765)
  app.get('/api/pc-agent/download', (_req, res) => {
    const script = `"""
SENTEX AI — Full Laptop Control Companion Agent (v3.2 Zero-Dependency)
Run locally on Windows / macOS / Linux to give SENTEX real-time control of your laptop:
files, Desktop shortcuts (.lnk / symlink), folders, apps, browser tabs, terminal commands, mouse, keyboard, and screenshots.

Basic run (NO pip install required):
    python sentex_pc_agent.py

Optional (only if you want mouse/keyboard automation & screenshots):
    pip install pyautogui pillow psutil
"""
import base64
import io
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

try:
    import psutil
except Exception:
    psutil = None

try:
    import pyautogui
except Exception:
    pyautogui = None

try:
    from PIL import ImageGrab
except Exception:
    ImageGrab = None


def resolve_desktop_dir():
    home = os.path.expanduser("~")
    if platform.system() == "Windows":
        try:
            import winreg
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders",
            ) as key:
                val, _ = winreg.QueryValueEx(key, "Desktop")
                expanded = os.path.expandvars(str(val))
                if expanded and os.path.isdir(expanded):
                    return expanded
        except Exception:
            pass
        onedrive_desktop = os.path.join(home, "OneDrive", "Desktop")
        local_desktop = os.path.join(home, "Desktop")
        if os.path.isdir(onedrive_desktop) and not os.path.isdir(local_desktop):
            return onedrive_desktop
        if os.path.isdir(onedrive_desktop) and os.listdir(onedrive_desktop):
            return onedrive_desktop
    return os.path.join(home, "Desktop")


def resolve_laptop_path(raw_path: str):
    home = os.path.expanduser("~")
    clean = str(raw_path or "").strip()
    if not clean:
        return home
    expanded = os.path.expanduser(clean)
    if os.path.isabs(expanded):
        return os.path.abspath(expanded)
    norm = clean.replace("\\\\", "/").lstrip("/")
    lower = norm.lower()
    if lower == "desktop" or lower.startswith("desktop/"):
        rest = norm[7:].lstrip("/")
        desktop = resolve_desktop_dir()
        return os.path.join(desktop, rest) if rest else desktop
    return os.path.abspath(os.path.join(home, norm))


def execute_action(act: str, p: dict, approved: bool = True):
    home = os.path.expanduser("~")

    if act == "open_url":
        url = str(p.get("url", "")).strip()
        if not (url.startswith("http://") or url.startswith("https://")):
            raise ValueError("Invalid URL")
        webbrowser.open(url)
        return {"status": "executed", "action": act, "url": url}

    if act == "open_app":
        app_name = str(p.get("name") or p.get("app") or "").strip()
        if not app_name:
            raise ValueError("App name required")
        sys_name = platform.system()
        if sys_name == "Windows":
            subprocess.Popen(f'start "" "{app_name}"', shell=True)
        elif sys_name == "Darwin":
            subprocess.Popen(["open", "-a", app_name])
        else:
            subprocess.Popen([app_name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return {"status": "executed", "action": act, "app": app_name}

    if act == "mkdir":
        full = resolve_laptop_path(str(p.get("path", "")))
        os.makedirs(full, exist_ok=True)
        return {"status": "executed", "action": act, "path": full}

    if act == "write_file":
        full = resolve_laptop_path(str(p.get("path", "")))
        parent = os.path.dirname(full)
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(full, "w", encoding="utf-8") as f:
            f.write(str(p.get("content", "")))
        return {"status": "executed", "action": act, "path": full}

    if act == "create_shortcut":
        target_raw = str(p.get("targetPath") or p.get("target") or "").strip()
        if not target_raw:
            raise ValueError("targetPath required")
        target_abs = resolve_laptop_path(target_raw)
        desktop_dir = resolve_desktop_dir()
        os.makedirs(desktop_dir, exist_ok=True)
        base_name = str(p.get("shortcutName") or os.path.basename(target_abs) or "SENTEX_Shortcut").strip()
        safe_name = "".join(c for c in base_name if c not in '<>:"/\\\\|?*').strip() or "SENTEX_Shortcut"
        sys_name = platform.system()

        if sys_name == "Windows":
            lnk_name = safe_name if safe_name.lower().endswith(".lnk") else f"{safe_name}.lnk"
            lnk_path = os.path.join(desktop_dir, lnk_name)
            env = os.environ.copy()
            env["SENTEX_LNK"] = lnk_path
            env["SENTEX_TGT"] = target_abs
            ps_script = (
                "$ws = New-Object -ComObject WScript.Shell; "
                "$s = $ws.CreateShortcut($env:SENTEX_LNK); "
                "$s.TargetPath = $env:SENTEX_TGT; "
                "$s.WorkingDirectory = Split-Path -Parent $env:SENTEX_TGT; "
                "$s.Save()"
            )
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_script],
                env=env,
                capture_output=True,
                text=True,
                timeout=12,
            )
            if proc.returncode != 0:
                raise ValueError(proc.stderr or "PowerShell shortcut creation failed")
            return {"status": "executed", "action": act, "shortcutPath": lnk_path, "targetPath": target_abs}
        else:
            link_path = os.path.join(desktop_dir, safe_name)
            if os.path.lexists(link_path):
                os.remove(link_path)
            os.symlink(target_abs, link_path)
            return {"status": "executed", "action": act, "shortcutPath": link_path, "targetPath": target_abs}

    if act == "read_file":
        full = resolve_laptop_path(str(p.get("path", "")))
        with open(full, "r", encoding="utf-8", errors="replace") as f:
            return {"status": "executed", "path": full, "content": f.read()}

    if act == "list_dir":
        full = resolve_laptop_path(str(p.get("path", "") or home))
        entries = []
        for name in sorted(os.listdir(full)):
            ep = os.path.join(full, name)
            entries.append({
                "name": name,
                "path": ep,
                "type": "folder" if os.path.isdir(ep) else "file",
                "size": os.path.getsize(ep) if os.path.isfile(ep) else 0,
            })
        return {"status": "executed", "path": full, "items": entries}

    if act == "delete_path":
        if not approved:
            raise ValueError("Confirmation required for delete.")
        full = resolve_laptop_path(str(p.get("path", "")))
        if os.path.isdir(full):
            shutil.rmtree(full)
        elif os.path.exists(full):
            os.remove(full)
        return {"status": "executed", "deleted": full}

    if act == "run_shell":
        if not approved:
            raise ValueError("Confirmation required for shell command.")
        cmd = str(p.get("command", "")).strip()
        if not cmd:
            raise ValueError("Command required")
        proc = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=20)
        return {
            "status": "executed",
            "returncode": proc.returncode,
            "stdout": proc.stdout[:4000],
            "stderr": proc.stderr[:2000],
        }

    if act == "key_type" and pyautogui:
        pyautogui.write(str(p.get("text", "")), interval=0.02)
        return {"status": "executed", "action": act}

    if act == "hotkey" and pyautogui:
        keys = [str(k) for k in p.get("keys", [])]
        if keys:
            pyautogui.hotkey(*keys)
        return {"status": "executed", "action": act, "keys": keys}

    if act == "mouse_click" and pyautogui:
        x = p.get("x")
        y = p.get("y")
        if x is not None and y is not None:
            pyautogui.click(int(x), int(y))
        else:
            pyautogui.click()
        return {"status": "executed", "action": act}

    if act == "screenshot" and ImageGrab:
        img = ImageGrab.grab()
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return {
            "status": "executed",
            "imageBase64": base64.b64encode(buf.getvalue()).decode("ascii"),
        }

    raise ValueError(f"Unsupported or unavailable action: {act}")


def normalize_route_path(raw_path: str) -> str:
    parsed = urlsplit(raw_path or "/").path.rstrip("/")
    return parsed or "/"


class ExclusiveThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = False

    def server_bind(self):
        if platform.system() == "Windows" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class SentexBridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send_cors_headers(self):
        origin = self.headers.get("Origin")
        self.send_header("Access-Control-Allow-Origin", origin if origin else "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        req_headers = self.headers.get("Access-Control-Request-Headers")
        allow_headers = (
            req_headers
            if req_headers
            else "Content-Type, Authorization, Access-Control-Request-Private-Network"
        )
        self.send_header("Access-Control-Allow-Headers", allow_headers)
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Vary", "Origin, Access-Control-Request-Headers, Access-Control-Request-Private-Network")

    def _send_json(self, code: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self._send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self):
        route = normalize_route_path(self.path)
        if route in ("/health", "/"):
            home = os.path.expanduser("~")
            usage = shutil.disk_usage(home)
            self._send_json(200, {
                "status": "online",
                "version": "3.2",
                "pid": os.getpid(),
                "script": os.path.abspath(__file__),
                "platform": platform.system(),
                "hostname": platform.node(),
                "home": home,
                "desktop": resolve_desktop_dir(),
                "cpu_percent": psutil.cpu_percent(interval=None) if psutil else 0,
                "ram_percent": psutil.virtual_memory().percent if psutil else 0,
                "disk_free_gb": round(usage.free / (1024 ** 3), 2),
            })
            return
        self._send_json(404, {"error": "Not found", "path": route})

    def do_POST(self):
        route = normalize_route_path(self.path)
        if route != "/execute":
            self._send_json(404, {"error": "Not found", "path": route})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
            req = json.loads(raw or "{}")
            result = execute_action(
                str(req.get("action", "")),
                req.get("params") or {},
                bool(req.get("approved", True)),
            )
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})

    def log_message(self, format, *args):
        print(f"[SENTEX Laptop Bridge] {format % args}")


if __name__ == "__main__":
    host = "127.0.0.1"
    port = 8765
    print("=" * 60)
    print("SENTEX Full Laptop Control Bridge v3.2")
    print(f"Script: {os.path.abspath(__file__)} (PID {os.getpid()})")
    print(f"Listening on: http://{host}:{port}")
    print(f"Detected Desktop: {resolve_desktop_dir()}")
    print("Keep this window open while using SENTEX AI.")
    print("=" * 60)
    try:
        server = ExclusiveThreadingHTTPServer((host, port), SentexBridgeHandler)
    except OSError as exc:
        print(f"\\n[ERROR] Port {port} on {host} is already in use: {exc}")
        print("An older python.exe or another program is already bound to port 8765.")
        print("Run this command in Windows Command Prompt to stop old Python agents, then run again:")
        print("    taskkill /F /IM python.exe")
        sys.exit(1)
    server.serve_forever()
`;
    res.setHeader('Content-Disposition', 'attachment; filename="sentex_pc_agent.py"');
    res.type('text/x-python').send(script);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // WebSocket Server for Real-Time Gemini Live Voice API with 503 Retry & Fallback Signal
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs: WebSocket, req) => {
    const url = new URL(req.url || '/ws/live', 'http://localhost');
    const voiceName = url.searchParams.get('voice') || 'Charon';
    const language = url.searchParams.get('lang') || 'roman-ur';

    const langDirective =
      language === 'en'
        ? 'Speak in clear English, or Roman Urdu/Urdu if the user speaks Urdu.'
        : 'CRITICAL VOICE RULE: Always speak back in natural URDU / conversational Hindi-Urdu ONLY. Do NOT speak English sentences unless the user explicitly asks to switch to English.';

    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let isClosed = false;

    const connectLive = async () => {
      const ai = getGeminiClient();
      const liveCandidates = [
        'gemini-3.8-live',
        'gemini-2.5-flash-native-audio-preview-12-2025',
      ];

      for (const liveModel of liveCandidates) {
        if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
        let activeForClient = false;
        try {
          const connectedSession = await withTimeout(
            new Promise<Awaited<ReturnType<GoogleGenAI['live']['connect']>>>((resolve, reject) => {
              let settled = false;
              ai.live
                .connect({
                  model: liveModel,
                  config: {
                    responseModalities: [Modality.AUDIO],
                    inputAudioTranscription: {},
                    outputAudioTranscription: {},
                    speechConfig: {
                      voiceConfig: {
                        prebuiltVoiceConfig: { voiceName },
                      },
                    },
                    systemInstruction: `You are SENTEX AI, a personal AI operating system and voice command center. ${langDirective} Be concise, helpful, and act immediately on a single user command without asking follow-up confirmation questions. If the user says "set male agent" or "set female agent", acknowledge the switch immediately in Urdu.`,
                  },
                  callbacks: {
                    onopen: () => {
                      // Wait for connect() promise to settle before marking active
                    },
                    onmessage: (message: LiveServerMessage) => {
                      if (!activeForClient || isClosed || clientWs.readyState !== WebSocket.OPEN) return;
                      const content = message.serverContent;
                      if (content?.inputTranscription?.text) {
                        clientWs.send(
                          JSON.stringify({
                            type: 'inputTranscript',
                            text: content.inputTranscription.text,
                          })
                        );
                      }
                      if (content?.outputTranscription?.text) {
                        clientWs.send(
                          JSON.stringify({
                            type: 'outputTranscript',
                            text: content.outputTranscription.text,
                          })
                        );
                      }
                      for (const part of content?.modelTurn?.parts ?? []) {
                        if (part.inlineData?.data) {
                          clientWs.send(
                            JSON.stringify({
                              type: 'audio',
                              data: part.inlineData.data,
                            })
                          );
                        }
                      }
                      if (content?.interrupted) {
                        clientWs.send(JSON.stringify({ type: 'interrupted' }));
                      }
                    },
                    onerror: (err) => {
                      if (!settled) {
                        settled = true;
                        reject(new Error(extractErrorText(err)));
                        return;
                      }
                      if (activeForClient && !isClosed && clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(JSON.stringify({ type: 'fallback_mode' }));
                      }
                    },
                    onclose: () => {
                      if (!settled) {
                        settled = true;
                        reject(new Error('Live stream closed before ready'));
                        return;
                      }
                      if (activeForClient && !isClosed && clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(JSON.stringify({ type: 'closed' }));
                      }
                    },
                  },
                })
                .then((sess) => {
                  if (!settled) {
                    settled = true;
                    resolve(sess);
                  }
                })
                .catch((err) => {
                  if (!settled) {
                    settled = true;
                    reject(err);
                  }
                });
            }),
            3500,
            liveModel
          );
          activeForClient = true;
          liveSession = connectedSession;
          if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'ready', voiceName }));
          }
          return;
        } catch {
          activeForClient = false;
          // Try next live candidate or fall back cleanly without leaking [object Object] or closed frames
        }
      }

      if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'fallback_mode' }));
      }
    };

    connectLive();

    clientWs.on('message', (raw) => {
      if (!liveSession || isClosed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
        };
        if (msg.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text) {
          liveSession.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        liveSession?.close();
      } catch {
        // Ignore close error
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SENTEX AI Command Center running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SENTEX server:', err);
  process.exit(1);
});
