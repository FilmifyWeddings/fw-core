/**
 * FW Core — Baileys Persistent Worker
 * =====================================
 * This process runs 24/7 on Railway/Render/VPS.
 * It keeps the Baileys WebSocket alive and bridges between
 * Supabase (action queue) and WhatsApp servers.
 *
 * Architecture:
 *   Vercel (Next.js) → baileys_action_queue (Supabase) → THIS WORKER → WhatsApp
 *
 * Start: npm run dev  (development)
 *        npm start    (production)
 */

import { config } from 'dotenv';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  proto,
  WAMessageContent,
  WAMessageKey,
  BaileysEventMap,
  prepareWAMessageMedia,
  generateWAMessageFromContent,
  Browsers,
  USyncQuery,
  USyncUser,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import pino from 'pino';
import ws from 'ws';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as child_process from 'child_process';
import * as http from 'http';
import { fileURLToPath } from 'url';
import { useSupabaseAuthState } from './supabase-auth-state.js';
import type { SignalKeyStore } from './supabase-auth-state.js';
import { purgeSessionDir, getSessionDir, hasDiskSession, getSessionsBasePath } from './src/auth-adapter.js';

// Polyfill WebSocket globally for Supabase Realtime in Node.js < 22
globalThis.WebSocket = ws as any;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── Logger ──────────────────────────────────────────────────────────────────
const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  transport: { target: 'pino-pretty' },
});

// ─── DB Timeout Helper ───────────────────────────────────────────────────────
// Prevents hanging Supabase calls from blocking the Baileys event loop.
// All DB writes inside socket event handlers MUST use this wrapper.
const DB_TIMEOUT = 15_000; // 15s — Supabase can be slow under load

async function dbWrite<T>(thenable: { then: Function }, label: string): Promise<T | undefined> {
  try {
    return await Promise.race([
      thenable as unknown as Promise<T>,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`DB timeout: ${label}`)), DB_TIMEOUT)
      ),
    ]);
  } catch (err) {
    logger.error({ err, label }, `⚠️ DB operation failed or timed out: ${label}`);
    return undefined;
  }
}

// Critical DB write with retry — used for session state transitions (open/close).
// Retries up to `maxRetries` times with linear backoff (1s, 2s, 3s).
async function dbWriteCritical<T>(thenable: { then: Function }, label: string, maxRetries = 3): Promise<T | undefined> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await Promise.race([
        thenable as unknown as Promise<T>,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`DB timeout: ${label}`)), DB_TIMEOUT)
        ),
      ]);
    } catch (err) {
      logger.error({ err, label, attempt }, `⚠️ DB critical write failed (${attempt}/${maxRetries}): ${label}`);
      if (attempt < maxRetries) {
        const delay = attempt * 1000; // 1s, 2s, 3s
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }
  return undefined;
}

// ─── Config (Absolute Dotenv Paths) ─────────────────────────────────────────
const envPaths = [
  path.resolve(__dirname, '.env'),
  path.resolve(__dirname, '../.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../.env.local'),
  path.resolve(__dirname, '../../.env.local'),
];

for (const p of envPaths) {
  if (fs.existsSync(p)) {
    try {
      config({ path: p });
      logger.info(`✅ Loaded environment variables from: ${p}`);
    } catch (err) {
      logger.warn({ err, path: p }, 'Failed to load environment path');
    }
  }
}


const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const WORKSPACE_ID = process.env.WORKER_WORKSPACE_ID || '';
const PORT = parseInt(process.env.WORKER_PORT ?? '3002', 10); // use WORKER_PORT to avoid collision with Next.js on 3000

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  logger.fatal('Missing required env vars: SUPABASE_URL/NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

// ─── Supabase Admin Client ────────────────────────────────────────────────────
const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: {
    transport: ws as any,
  },
});

// (In-Memory Store chat cache removed to comply with ESM build of @whiskeysockets/baileys)

// ─── Backblaze B2 S3 Client for Direct Media Streaming & Signed URLs ───────────
const b2S3Client = new S3Client({
  endpoint: process.env.B2_ENDPOINT || 'https://s3.eu-central-003.backblazeb2.com',
  region: process.env.B2_REGION || 'eu-central-003',
  credentials: {
    accessKeyId: process.env.B2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.B2_SECRET_ACCESS_KEY || '',
  },
});
const B2_WHATSAPP_BUCKET = process.env.B2_WHATSAPP_BUCKET_NAME || 'studiocore-whatsapp-media';

/**
 * Resolves any media URL, proxy URL (/api/media/...), or B2 file key to a direct Backblaze S3 pre-signed URL.
 * Valid for 2 hours (7200 seconds).
 * Ensures Baileys worker downloads directly from Backblaze B2 cloud storage without 404 or localhost dependency.
 */
async function resolveB2DirectFetchUrl(urlOrKey: string): Promise<string> {
  if (!urlOrKey || typeof urlOrKey !== 'string') return urlOrKey;

  let key = urlOrKey.trim();

  // If already a presigned B2 URL, return as is
  if (key.includes('backblazeb2.com') && key.includes('X-Amz-Signature')) {
    return key;
  }

  // If proxy URL (/api/media/... or http://.../api/media/...)
  if (key.includes('/api/media/')) {
    key = key.split('/api/media/')[1];
  }

  key = decodeURIComponent(key).replace(/^\/+/, '');

  // If it's an external URL (e.g. cloudinary, etc.) and not our proxy, return as is
  if (key.startsWith('http://') || key.startsWith('https://')) {
    return urlOrKey;
  }

  // It's a B2 file key! Sign it directly with B2 client
  try {
    const cmd = new GetObjectCommand({
      Bucket: B2_WHATSAPP_BUCKET,
      Key: key,
    });
    const directSignedUrl = await getSignedUrl(b2S3Client, cmd, { expiresIn: 7200 });
    logger.info({ original: urlOrKey.slice(0, 80), key, directSignedUrl: directSignedUrl.slice(0, 80) }, '🔑 Resolved media to direct Backblaze S3 signed URL');
    return directSignedUrl;
  } catch (err: any) {
    logger.warn({ err: err?.message, key }, 'Failed to presign B2 URL, returning original');
    return urlOrKey;
  }
}

// ─── Multi-Tenant Active Session Store ──────────────────────────────────────
type WorkspaceSession = {
  wsId: string;
  sock: ReturnType<typeof makeWASocket>;
  authState: Awaited<ReturnType<typeof useSupabaseAuthState>>;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  connectingTimeoutTimer?: ReturnType<typeof setTimeout>;
  lastQrTime: number;
  currentQr?: string | null;
  qrExpiresAt?: number;
};

const activeSessions = new Map<string, WorkspaceSession>();

function isSocketOpenAndAuthed(sock?: ReturnType<typeof makeWASocket> | null): boolean {
  if (!sock || !sock.user?.id) return false;
  const wsClient = (sock as any)?.ws;
  if (wsClient && typeof wsClient.isOpen === 'boolean') {
    return wsClient.isOpen;
  }
  return true;
}

function normalizeRecipientJid(rawTo?: string | null): string {
  if (!rawTo || typeof rawTo !== 'string') return '';
  const trimmed = rawTo.trim();
  if (
    trimmed.endsWith('@g.us') ||
    trimmed.endsWith('@lid') ||
    trimmed.endsWith('@newsletter') ||
    trimmed.endsWith('@broadcast')
  ) {
    return trimmed;
  }
  const basePart = trimmed.split('@')[0].split(':')[0].split('#')[0];
  let digits = basePart.replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    digits = `91${digits}`;
  }
  return `${digits}@s.whatsapp.net`;
}

/**
 * Verifies a 1:1 WhatsApp recipient using message-routing USync (context="message" + device protocol)
 * instead of phonebook contact-sync (which WhatsApp rate-limits and causes false negatives).
 * Only rejects when WhatsApp explicitly confirms 0 registered devices for the target JID.
 */
async function verifyWhatsAppRecipient(
  targetSock: ReturnType<typeof makeWASocket>,
  rawTo: string
): Promise<string> {
  const normalizedJid = normalizeRecipientJid(rawTo);
  if (!normalizedJid) {
    throw new Error('Invalid phone number format');
  }
  if (!normalizedJid.endsWith('@s.whatsapp.net')) {
    return normalizedJid;
  }

  const targetDigits = normalizedJid.split('@')[0];
  if (targetDigits.length < 10 || targetDigits.length > 15) {
    throw new Error('Invalid phone number (must be 10-15 digits)');
  }
  const last10 = targetDigits.slice(-10);
  if (
    /^(.)\1{9}$/.test(last10) ||
    ['1234567890', '0123456789', '9876543210', '1111122222', '1234512345'].includes(last10) ||
    new Set(last10.split('')).size < 4
  ) {
    throw new Error('Invalid or test phone number (blocked by Anti-Ban Guard)');
  }

  try {
    const usync = new USyncQuery().withContext('message').withDeviceProtocol().withLIDProtocol();
    usync.withUser(new USyncUser().withId(normalizedJid));
    const usyncRes = await (targetSock as any).executeUSyncQuery(usync);

    if (usyncRes && Array.isArray(usyncRes.list) && usyncRes.list.length > 0) {
      const matchedNode = usyncRes.list.find((entry: any) => {
        const entryDigits = String(entry?.id || '').split('@')[0].split(':')[0];
        return entryDigits === targetDigits;
      });
      if (
        matchedNode &&
        matchedNode.devices &&
        Array.isArray(matchedNode.devices.deviceList) &&
        matchedNode.devices.deviceList.length === 0
      ) {
        throw new Error('Phone number is not registered on WhatsApp');
      }
    }
  } catch (err: any) {
    if (err?.message === 'Phone number is not registered on WhatsApp') {
      throw err;
    }
    const msg = String(err?.message || err || '').toLowerCase();
    if (
      msg.includes('connection closed') ||
      msg.includes('not connected') ||
      msg.includes('socket') ||
      msg.includes('428') ||
      msg.includes('515')
    ) {
      throw err;
    }
    logger.warn({ err: err?.message, normalizedJid }, 'USync device pre-check soft warning (proceeding with send)');
  }

  return normalizedJid;
}

async function getWorkspaceSocket(wsId?: string | null): Promise<ReturnType<typeof makeWASocket>> {
  let resolvedWsId = wsId?.trim();

  // STRICT MULTI-TENANT ISOLATION: Never borrow another tenant's session!
  if (!resolvedWsId || resolvedWsId === 'null' || resolvedWsId === 'undefined') {
    if (WORKSPACE_ID) {
      resolvedWsId = WORKSPACE_ID;
    }
  }

  if (!resolvedWsId || resolvedWsId === 'null' || resolvedWsId === 'undefined') {
    throw new Error('WhatsApp is not connected yet. Workspace ID is required to access WhatsApp session.');
  }

  const effectiveId = resolvedWsId;

  // 1. Direct activeSessions lookup (must be BOTH authenticated AND WebSocket open)
  let sess = activeSessions.get(effectiveId);
  if (isSocketOpenAndAuthed(sess?.sock)) return sess!.sock;

  // 2. Check DB session mapping for user_id or workspace_id
  let mappedId = effectiveId;
  try {
    const { data: dbSess } = await supabase
      .from('baileys_sessions')
      .select('user_id, workspace_id')
      .or(`user_id.eq.${effectiveId},workspace_id.eq.${effectiveId}`)
      .maybeSingle();

    if (dbSess) {
      mappedId = dbSess.user_id || dbSess.workspace_id || effectiveId;
      sess = activeSessions.get(mappedId);
      if (isSocketOpenAndAuthed(sess?.sock)) return sess!.sock;
    }
  } catch {}

  const targetId = hasDiskSession(mappedId) ? mappedId : (hasDiskSession(effectiveId) ? effectiveId : mappedId);
  sess = activeSessions.get(targetId) || activeSessions.get(effectiveId);

  // 3. Trigger socket restore if missing or closed/closing
  const wsClient = (sess?.sock as any)?.ws;
  const isClosingOrClosed = !sess?.sock || wsClient?.isClosed === true || wsClient?.isClosing === true;
  if (isClosingOrClosed) {
    logger.info({ workspaceId: targetId, hasDisk: hasDiskSession(targetId) }, '🔌 Socket missing or closed — restoring Baileys socket...');
    await startBaileysSocket(false, targetId);
  }

  // 4. Wait up to 12s for handshake & WebSocket OPEN state if disk credentials exist
  if (hasDiskSession(targetId) || activeSessions.has(targetId) || activeSessions.has(effectiveId)) {
    for (let i = 0; i < 24; i++) {
      sess = activeSessions.get(targetId) || activeSessions.get(effectiveId);
      if (isSocketOpenAndAuthed(sess?.sock)) {
        return sess!.sock;
      }
      await new Promise(r => setTimeout(r, 500));
    }
  }

  sess = activeSessions.get(targetId) || activeSessions.get(effectiveId);
  if (isSocketOpenAndAuthed(sess?.sock)) {
    return sess!.sock;
  }

  if (hasDiskSession(targetId)) {
    throw new Error('Connection Closed (WhatsApp socket reconnecting)');
  }

  throw new Error('WhatsApp is not connected. Please scan the QR code in WhatsApp Web Integration before sending messages.');
}

// ─── Session State Helpers ────────────────────────────────────────────────────
async function updateSessionState(
  state: 'disconnected' | 'connecting' | 'open',
  extras: Record<string, unknown> = {},
  targetWorkspaceId?: string
): Promise<void> {
  const wsId = targetWorkspaceId || WORKSPACE_ID;
  if (!wsId || wsId.trim() === '' || wsId === 'null' || wsId === 'undefined') return;
  await supabase
    .from('baileys_sessions')
    .upsert({
      user_id: wsId,
      workspace_id: wsId,
      conn_state: state,
      ...extras,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'workspace_id' });
}

function formatActionLinksText(rawButtons: any[]): string {
  if (!rawButtons || rawButtons.length === 0) return '';
  const lines = rawButtons.map((btn: any) => {
    if (btn.type === 'url' || btn.type === 'cta_url') {
      return `🔗 ${btn.text}: ${btn.value}`;
    }
    if (btn.type === 'phone' || btn.type === 'call' || btn.type === 'cta_call') {
      return `📞 ${btn.text}: ${btn.value}`;
    }
    if (btn.type === 'quick_reply') {
      return `💬 ${btn.text}`;
    }
    return null;
  }).filter(Boolean);
  return lines.length > 0 ? '\n\n' + lines.join('\n') : '';
}

/**
 * Modern Interactive Native Flow Buttons Dispatcher for WhatsApp / Baileys
 * =========================================================================
 * Formats buttons into WhatsApp Native Flow parameters:
 * - cta_url: URL Link Button
 * - quick_reply: Quick Reply Button
 * - cta_call: Call Button
 *
 * Wraps the interactive message inside viewOnceMessage and relays via sock.relayMessage
 * with a zero-regression fallback to standard sock.sendMessage.
 */
async function sendInteractiveTemplateMessage(
  sock: any,
  toJid: string,
  bodyText: string,
  footerText: string = "",
  buttonsList: Array<{ id: string; type: 'cta_url' | 'quick_reply' | 'cta_call' | 'url' | 'phone'; text: string; value: string }>,
  mediaUrl?: string
): Promise<{ success: boolean; messageId: string }> {
  // If no buttons exist, fallback to regular message
  if (!buttonsList || buttonsList.length === 0) {
    const res = await sock.sendMessage(toJid, { text: bodyText });
    return { success: true, messageId: res?.key?.id || '' };
  }

  const actionBlocks = (buttonsList || []).map((btn: any) => {
    if (btn.type === 'cta_url' || btn.type === 'url') {
      return `🌐 *${btn.text}*\n👉 ${btn.value}`;
    }
    if (btn.type === 'cta_call' || btn.type === 'phone' || (btn.type as any) === 'call') {
      const cleanPhone = String(btn.value || '').replace(/[^0-9+]/g, '');
      return `📞 *${btn.text}*\n👉 tel:${cleanPhone}`;
    }
    return `⚡ *[ ${String(btn.text || '').toUpperCase()} ]*`;
  }).join('\n\n');

  const cardMessage = `${bodyText || ''}\n\n━━━━━━━━━━━━━━━━━━━━\n${actionBlocks}\n━━━━━━━━━━━━━━━━━━━━${footerText ? `\n_${footerText}_` : ''}`;

  if (mediaUrl && mediaUrl !== 'null' && mediaUrl.trim() !== '') {
    const mimeType = detectMimeTypeFromUrl(mediaUrl);
    const mediaId = await sendMediaMessage(toJid, mediaUrl, cardMessage, mimeType);
    return { success: true, messageId: mediaId || '' };
  }

  const sentResult = await sock.sendMessage(toJid, {
    text: cardMessage
  });

  console.log(`✅ Action card message delivered to ${toJid}, ID:`, sentResult?.key?.id);
  return { success: true, messageId: sentResult?.key?.id || '' };
}

// ─── Media Helpers ──────────────────────────────────────────────────────────
function detectMimeTypeFromUrl(url: string): string {
  const clean = url.toLowerCase().split('?')[0].split('#')[0];
  if (clean.endsWith('.mp4') || clean.endsWith('.m4v') || clean.includes('.mp4')) return 'video/mp4';
  if (clean.endsWith('.webm')) return 'video/webm';
  if (clean.endsWith('.mov')) return 'video/quicktime';
  if (clean.endsWith('.mp3')) return 'audio/mpeg';
  if (clean.endsWith('.ogg') || clean.endsWith('.oga')) return 'audio/ogg';
  if (clean.endsWith('.m4a')) return 'audio/mp4';
  if (clean.endsWith('.wav')) return 'audio/wav';
  if (clean.endsWith('.pdf')) return 'application/pdf';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.svg')) return 'image/svg+xml';
  if (clean.endsWith('.bmp')) return 'image/bmp';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.txt') || clean.endsWith('.csv')) return 'text/plain';
  if (clean.endsWith('.doc') || clean.endsWith('.docx')) return 'application/msword';
  if (clean.endsWith('.xls') || clean.endsWith('.xlsx')) return 'application/vnd.ms-excel';
  return 'image/jpeg';
}

function cleanMimeType(mime?: string | null, fallback = 'image/jpeg'): string {
  if (!mime || typeof mime !== 'string') return fallback;
  const clean = mime.toLowerCase().trim();
  if (clean.includes('image/png') || clean.endsWith('.png')) return 'image/png';
  if (clean.includes('image/webp') || clean.endsWith('.webp')) return 'image/webp';
  if (clean.includes('image/gif') || clean.endsWith('.gif')) return 'image/gif';
  if (clean.includes('image/jpeg') || clean.includes('image/jpg') || clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.includes('video/mp4') || clean.endsWith('.mp4')) return 'video/mp4';
  if (clean.includes('video/webm')) return 'video/webm';
  if (clean.includes('video/quicktime') || clean.endsWith('.mov')) return 'video/quicktime';
  if (clean.includes('audio/mpeg') || clean.endsWith('.mp3')) return 'audio/mpeg';
  if (clean.includes('audio/ogg') || clean.endsWith('.ogg')) return 'audio/ogg';
  if (clean.includes('application/pdf') || clean.endsWith('.pdf')) return 'application/pdf';
  if (clean.includes('or')) {
    // If user saved placeholder text e.g. "image/jpeg or video/mp4"
    return fallback;
  }
  return clean.split(';')[0].trim() || fallback;
}

function detectMediaCategory(mimeType: string): 'image' | 'video' | 'audio' | 'document' {
  const clean = cleanMimeType(mimeType);
  if (clean.startsWith('image/')) return 'image';
  if (clean.startsWith('video/')) return 'video';
  if (clean.startsWith('audio/')) return 'audio';
  return 'document';
}

/**
 * ⚡ Universal Template Dynamic Field Resolver for Baileys Worker
 * Accurately extracts and derives every single dynamic variable:
 * - first_name / fname: strictly the first word of full name (e.g. "Riya")
 * - last_name / lname: strictly the remaining words (e.g. "Sharma")
 * - full_name / lead_name: the complete name (e.g. "Riya Sharma")
 * - phone / phone_short: 10-digit number without country code (e.g. "9876543210")
 * - phone_number: full formatted phone number
 * - city: city name (or first part of location)
 * - location: full location / venue
 * - current_date: DD/MM/YYYY in IST
 * - time: hh:mm AM/PM in IST
 * - created_time: DD MMM YYYY, hh:mm am/pm in IST
 * - timestamp: ISO string
 */
function resolveTemplateVariable(rawKey: string, variables: any): string {
  if (!variables || typeof variables !== 'object') return '';
  const key = rawKey.trim();
  const normalizedKey = key.toLowerCase();

  const cleanStr = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const targetClean = cleanStr(key);

  const searchObj = (obj: any): string => {
    if (!obj || typeof obj !== 'object') return '';
    // 1. Direct key match
    if (obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== '') {
      return String(obj[key]).trim();
    }
    // 2. Case-insensitive key match
    const keys = Object.keys(obj);
    const directMatch = keys.find(k => k.toLowerCase() === normalizedKey);
    if (directMatch && obj[directMatch] !== undefined && obj[directMatch] !== null && String(obj[directMatch]).trim() !== '') {
      return String(obj[directMatch]).trim();
    }
    // 3. Alphanumeric normalized match (handles what_type_of_shoot_you_are_looking_for_? -> whattypeofshootyouarelookingfor)
    if (targetClean.length > 2) {
      const normMatch = keys.find(k => cleanStr(k) === targetClean);
      if (normMatch && obj[normMatch] !== undefined && obj[normMatch] !== null && String(obj[normMatch]).trim() !== '') {
        return String(obj[normMatch]).trim();
      }
    }
    return '';
  };

  const getRawVal = (field: string): string => {
    const fieldClean = cleanStr(field);
    const checkMatch = (k: string) => k.toLowerCase() === field.toLowerCase() || (fieldClean.length > 2 && cleanStr(k) === fieldClean);

    // Check root variables
    let res = searchObj(variables);
    if (res) return res;

    // Check direct field
    if (variables[field] !== undefined && variables[field] !== null && String(variables[field]).trim() !== '') {
      return String(variables[field]).trim();
    }

    // Check raw_payload & raw_lead_form_data
    if (variables.raw_payload && typeof variables.raw_payload === 'object') {
      res = searchObj(variables.raw_payload);
      if (res) return res;
      if (variables.raw_payload.raw_lead_form_data && typeof variables.raw_payload.raw_lead_form_data === 'object') {
        res = searchObj(variables.raw_payload.raw_lead_form_data);
        if (res) return res;
      }
    }

    // Check lead_payload
    if (variables.lead_payload && typeof variables.lead_payload === 'object') {
      res = searchObj(variables.lead_payload);
      if (res) return res;
    }

    // Check field_data array from Meta webhook payload
    if (Array.isArray(variables.field_data)) {
      for (const item of variables.field_data) {
        const itemKey = item.name || '';
        if (checkMatch(itemKey)) {
          const val = Array.isArray(item.values) ? item.values[0] : (item.value || item.values);
          if (val !== undefined && val !== null && String(val).trim() !== '') return String(val).trim();
        }
      }
    }

    return '';
  };

  // Fuzzy keyword search for common Meta lead fields
  const getFuzzyVal = (keywords: string[]): string => {
    const checkKey = (k: string) => {
      const kl = k.toLowerCase();
      return keywords.some(kw => kl.includes(kw));
    };

    const scanObj = (obj: any): string => {
      if (!obj || typeof obj !== 'object') return '';
      for (const k of Object.keys(obj)) {
        if (checkKey(k)) {
          const v = obj[k];
          if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
        }
      }
      return '';
    };

    let found = scanObj(variables);
    if (found) return found;
    if (variables.raw_payload) {
      found = scanObj(variables.raw_payload);
      if (found) return found;
      if (variables.raw_payload.raw_lead_form_data) {
        found = scanObj(variables.raw_payload.raw_lead_form_data);
        if (found) return found;
      }
    }
    if (variables.lead_payload) {
      found = scanObj(variables.lead_payload);
      if (found) return found;
    }
    if (Array.isArray(variables.field_data)) {
      for (const item of variables.field_data) {
        if (checkKey(item.name || '')) {
          const val = Array.isArray(item.values) ? item.values[0] : (item.value || item.values);
          if (val !== undefined && val !== null && String(val).trim() !== '') return String(val).trim();
        }
      }
    }
    return '';
  };

  // 1. System Dates & Times (Indian Standard Time Asia/Kolkata)
  if (normalizedKey === 'current_date' || normalizedKey === 'date') {
    return new Date().toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit', month: '2-digit', year: 'numeric'
    });
  }
  if (normalizedKey === 'time' || normalizedKey === 'current_time') {
    return new Date().toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit', minute: '2-digit', hour12: true
    });
  }
  if (normalizedKey === 'created_time') {
    const rawTime = getRawVal('created_time') || getRawVal('created_at') || getRawVal('timestamp');
    try {
      const d = rawTime ? new Date(rawTime) : new Date();
      if (!isNaN(d.getTime())) {
        return d.toLocaleString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit', month: 'short', year: 'numeric',
          hour: '2-digit', minute: '2-digit', hour12: true
        });
      }
    } catch {}
    return new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true
    });
  }
  if (normalizedKey === 'timestamp') {
    const rawTs = getRawVal('timestamp') || getRawVal('created_at');
    if (rawTs) return rawTs;
    return new Date().toISOString();
  }

  // 2. Name derivations
  const fullName = getRawVal('full_name') || getRawVal('name') || getRawVal('lead_name') || getRawVal('client_name') || getRawVal('leadName') || getRawVal('Name') || getRawVal('Name_1') || '';
  
  if (normalizedKey === 'first_name' || normalizedKey === 'fname') {
    const explicitFirst = getRawVal('first_name') || getRawVal('fname');
    if (explicitFirst && !explicitFirst.includes(' ')) {
      return explicitFirst;
    }
    if (fullName) {
      const parts = fullName.trim().split(/\s+/);
      if (parts[0]) return parts[0];
    }
    return explicitFirst || 'there';
  }

  if (normalizedKey === 'last_name' || normalizedKey === 'lname') {
    const explicitLast = getRawVal('last_name') || getRawVal('lname');
    if (explicitLast) return explicitLast;
    if (fullName) {
      const parts = fullName.trim().split(/\s+/);
      if (parts.length > 1) {
        return parts.slice(1).join(' ');
      }
    }
    return '';
  }

  if (normalizedKey === 'full_name' || normalizedKey === 'name' || normalizedKey === 'lead_name' || normalizedKey === 'client_name') {
    return fullName || 'Guest';
  }

  // 3. Phone derivations
  const rawPhone = getRawVal('phone_number') || getRawVal('phone') || getRawVal('mobile') || getRawVal('contact') || getRawVal('whatsapp_number') || '';
  const digitsOnly = rawPhone.replace(/[^0-9]/g, '');

  if (normalizedKey === 'phone' || normalizedKey === 'phone_short') {
    if (digitsOnly.length >= 10) {
      return digitsOnly.slice(-10);
    }
    return digitsOnly || rawPhone;
  }

  if (normalizedKey === 'phone_number' || normalizedKey === 'whatsapp_number' || normalizedKey === 'mobile' || normalizedKey === 'contact') {
    if (rawPhone.startsWith('+')) return rawPhone;
    if (digitsOnly.length === 10) return `+91 ${digitsOnly}`;
    if (digitsOnly.length > 10) return `+${digitsOnly}`;
    return rawPhone;
  }

  // 4. City & Location
  if (normalizedKey === 'city' || normalizedKey === 'which_city') {
    const directCity = getRawVal('city') || getRawVal('which_city');
    if (directCity) return directCity;
    const loc = getRawVal('location') || getRawVal('event_location') || getRawVal('venue') || '';
    if (loc) {
      return loc.split(',')[0].trim();
    }
    return '';
  }

  if (normalizedKey === 'location' || normalizedKey === 'full_location') {
    return getRawVal('location') || getRawVal('event_location') || getRawVal('shoot_location') || getRawVal('city') || getRawVal('venue') || getRawVal('address') || '';
  }

  if (normalizedKey === 'address') {
    return getRawVal('address') || getRawVal('location') || getRawVal('city') || '';
  }

  // 5. Wedding / Event specs
  if (normalizedKey === 'event_date' || normalizedKey === 'wedding_date' || normalizedKey === 'shoot_date' || normalizedKey === 'date_of_event') {
    return getRawVal('event_date') || getRawVal('wedding_date') || getRawVal('shoot_date') || getRawVal('date_of_event') || getFuzzyVal(['event_date', 'wedding_date', 'shoot_date']) || '';
  }

  if (normalizedKey === 'groom_name') return getRawVal('groom_name');
  if (normalizedKey === 'bride_name') return getRawVal('bride_name');

  if (normalizedKey === 'shoot_type' || normalizedKey === 'kind_of_shoot' || normalizedKey === 'what_kind_of_shoot' || normalizedKey === 'services' || normalizedKey === 'photography_services') {
    return getRawVal('shoot_type') || getRawVal('kind_of_shoot') || getRawVal('what_kind_of_shoot') || getRawVal('photography_services') || getRawVal('service') || getFuzzyVal(['shoot', 'looking_for', 'event_type', 'service']) || '';
  }

  if (normalizedKey === 'venue' || normalizedKey === 'event_venue') {
    return getRawVal('venue') || getRawVal('event_venue') || getRawVal('location') || '';
  }

  if (normalizedKey === 'budget' || normalizedKey === 'max_budget' || normalizedKey === 'approximate_budget' || normalizedKey === 'price' || normalizedKey === 'expected_budget') {
    return getRawVal('budget') || getRawVal('max_budget') || getRawVal('approximate_budget') || getRawVal('expected_budget') || getRawVal('price') || getFuzzyVal(['budget', 'package', 'price', 'range']) || '';
  }

  if (normalizedKey === 'expected_guests') return getRawVal('expected_guests');
  if (normalizedKey === 'call_time') return getRawVal('call_time');
  if (normalizedKey === 'wedding_events') return getRawVal('wedding_events');
  if (normalizedKey === 'instagram_handle') return getRawVal('instagram_handle');
  if (normalizedKey === 'notes') return getRawVal('notes');

  // 6. Meta / Campaign Info
  if (normalizedKey === 'form_name') return getRawVal('form_name');
  if (normalizedKey === 'campaign_name') return getRawVal('campaign_name');
  if (normalizedKey === 'ad_name') return getRawVal('ad_name');
  if (normalizedKey === 'adset_name') return getRawVal('adset_name');
  if (normalizedKey === 'platform' || normalizedKey === 'source' || normalizedKey === 'lead_source') {
    return getRawVal('source') || getRawVal('platform') || getRawVal('lead_source') || 'Facebook Ads';
  }
  if (normalizedKey === 'facebook_lead_id') return getRawVal('facebook_lead_id') || getRawVal('leadgen_id') || '';

  // 7. Lead Info
  if (normalizedKey === 'lead_owner') return getRawVal('lead_owner') || getRawVal('owner_name') || '';
  if (normalizedKey === 'status' || normalizedKey === 'lead_status') return getRawVal('status') || getRawVal('lead_status') || '';
  if (normalizedKey === 'score' || normalizedKey === 'lead_score') {
    const rawScore = getRawVal('score') || getRawVal('lead_score');
    if (rawScore) return rawScore;
    // Fallback to source when used in template as "Source : {{score}}"
    return getRawVal('source') || getRawVal('platform') || 'Facebook Ads';
  }
  if (normalizedKey === 'email' || normalizedKey === 'email_address' || normalizedKey === 'mail') return getRawVal('email') || getRawVal('email_address') || '';

  return getRawVal(key);
}

async function downloadMediaAsBuffer(
  mediaSource: string,
  overrideMimeType?: string,
  maxRetries = 2
): Promise<{ buffer: Buffer; mimeType: string; fileName?: string }> {
  // If mediaSource is a B2 proxy path (/api/media/...) or B2 file key, resolve directly to Backblaze S3 pre-signed URL
  if (
    mediaSource.includes('/api/media/') ||
    (!mediaSource.startsWith('http://') &&
     !mediaSource.startsWith('https://') &&
     !mediaSource.startsWith('/tmp') &&
     !mediaSource.startsWith('./') &&
     !mediaSource.startsWith('../') &&
     !mediaSource.includes('\\'))
  ) {
    mediaSource = await resolveB2DirectFetchUrl(mediaSource);
  } else if (mediaSource.startsWith('/api/') || mediaSource.startsWith('/api')) {
    const appBase = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    mediaSource = `${appBase}${mediaSource}`;
  }

  // ── LOCAL FILE PATH: /tmp/fw_comp_*.jpg, /var/www/..., relative paths ──
  const isLocalPath = mediaSource.startsWith('/') || mediaSource.startsWith('./') || mediaSource.startsWith('../');
  if (isLocalPath) {
    try {
      logger.info({ path: mediaSource }, '📂 Reading local media file...');
      
      if (!fs.existsSync(mediaSource)) {
        throw new Error(`Local file not found: ${mediaSource}`);
      }
      
      const stat = fs.statSync(mediaSource);
      if (stat.size === 0) {
        throw new Error(`Local file is empty: ${mediaSource}`);
      }
      
      const buffer = fs.readFileSync(mediaSource);
      const detectedMime = overrideMimeType || detectMimeTypeFromUrl(mediaSource);
      
      logger.info({
        path: mediaSource,
        bufferSize: buffer.length,
        mimeType: detectedMime,
      }, '✅ Local media file read successfully');
      
      return { buffer, mimeType: detectedMime };
    } catch (err: any) {
      logger.error({ path: mediaSource, error: err.message }, '❌ Failed to read local media file');
      throw err;
    }
  }

  // ── HTTP/HTTPS URL: download via fetch ──
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      logger.info({ url: mediaSource.slice(0, 120), attempt }, '📥 Downloading media from URL...');

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30_000);

      const response = await fetch(mediaSource, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FWCore/1.0)' },
      });

      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText} fetching media from ${mediaSource.slice(0, 100)}`);
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      if (buffer.length === 0) {
        throw new Error('Downloaded media buffer is empty');
      }

      const serverMimeType = response.headers.get('content-type')?.split(';')[0]?.trim() || '';
      const detectedFromUrl = detectMimeTypeFromUrl(mediaSource);
      const finalMime = overrideMimeType || serverMimeType || detectedFromUrl;

      logger.info({
        url: mediaSource.slice(0, 80),
        bufferSize: buffer.length,
        serverMimeType,
        detectedFromUrl,
        finalMime,
      }, '✅ Media downloaded successfully');

      return { buffer, mimeType: finalMime };

    } catch (err: any) {
      lastError = err;
      logger.warn({ url: mediaSource.slice(0, 100), attempt, error: err.message }, '⚠️ Media download attempt failed');
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
  }

  throw new Error(`Failed to download media after ${maxRetries + 1} attempts: ${lastError?.message}`);
}

// ─── Video Metadata Extraction (Thumbnail & Duration via ffmpeg/ffprobe) ────────
/**
 * ⚡ Extracts genuine thumbnail buffer (96x96 JPEG) and duration (seconds)
 * from video buffer using ffmpeg / ffprobe and sharp.
 * Fixes the gray placeholder box and 0:00 duration on WhatsApp iOS & Android!
 */
async function extractVideoMetadata(videoBuffer: Buffer): Promise<{ jpegThumbnail?: Buffer; durationSeconds?: number }> {
  const tempDir = os.tmpdir();
  const tempFile = path.join(tempDir, `wa_vid_${Date.now()}_${Math.random().toString(36).substring(7)}.mp4`);
  try {
    fs.writeFileSync(tempFile, videoBuffer);

    let durationSeconds: number | undefined;
    let jpegThumbnail: Buffer | undefined;

    // 1. Extract duration in seconds via ffprobe
    try {
      const probeOutput = child_process.execSync(
        `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${tempFile}"`,
        { timeout: 5000, encoding: 'utf-8' }
      ).trim();
      const parsedDur = parseFloat(probeOutput);
      if (!isNaN(parsedDur) && parsedDur > 0) {
        durationSeconds = Math.round(parsedDur);
      }
    } catch (e: any) {
      logger.warn({ err: e?.message }, '⚠️ ffprobe duration extraction warning');
    }

    // 2. Extract video frame at 1s (or 0s if shorter) via ffmpeg
    try {
      const seekTime = (durationSeconds && durationSeconds > 1) ? '00:00:01' : '00:00:00';
      const frameBuffer = child_process.execSync(
        `ffmpeg -y -ss ${seekTime} -i "${tempFile}" -vframes 1 -f image2pipe -vcodec mjpeg -`,
        { timeout: 8000, maxBuffer: 10 * 1024 * 1024 }
      );
      if (frameBuffer && frameBuffer.length > 0) {
        const sharp = (await import('sharp')).default;
        jpegThumbnail = await sharp(frameBuffer)
          .resize(96, 96, { fit: 'inside' })
          .jpeg({ quality: 70 })
          .toBuffer();
      }
    } catch (e: any) {
      logger.warn({ err: e?.message }, '⚠️ ffmpeg thumbnail frame extraction warning');
    }

    return { jpegThumbnail, durationSeconds };
  } catch (err: any) {
    logger.warn({ err: err?.message }, '⚠️ extractVideoMetadata overall warning');
    return {};
  } finally {
    try {
      if (fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile);
      }
    } catch (_) {}
  }
}

async function simulateHumanTyping(sock: ReturnType<typeof makeWASocket>, to: string): Promise<void> {
  if (!to || to.endsWith('@g.us')) return;
  try {
    await (sock as any).presenceSubscribe?.(to).catch(() => {});
    await (sock as any).sendPresenceUpdate?.('composing', to).catch(() => {});
    const typingMs = 2200 + Math.floor(Math.random() * 1800); // 2.2s - 4.0s human typing
    await new Promise(r => setTimeout(r, typingMs));
    await (sock as any).sendPresenceUpdate?.('paused', to).catch(() => {});
  } catch {}
}

// ─── Message Sending Helpers ──────────────────────────────────────────────────
async function sendTextMessage(to: string, text: string, wsId = WORKSPACE_ID): Promise<string | null> {
  const targetSock = await getWorkspaceSocket(wsId);
  await simulateHumanTyping(targetSock, to);
  const result = await targetSock.sendMessage(to, { text });
  return result?.key?.id ?? null;
}

async function sendMediaMessage(
  to: string,
  mediaUrl: string,
  caption: string,
  mimeType: string,
  wsId = WORKSPACE_ID,
  fileName?: string
): Promise<string | null> {
  const targetSock = await getWorkspaceSocket(wsId);
  if (!targetSock?.user?.id) {
    throw new Error('WhatsApp is not connected. Please scan the QR code in WhatsApp Web Integration before sending messages.');
  }

  const resolvedUrl = await resolveB2DirectFetchUrl(mediaUrl);
  const mediaCategory = detectMediaCategory(mimeType);

  // 1. Documents / PDFs: Direct B2 / HTTP streaming to save RAM
  if (mediaCategory === 'document' || mimeType === 'application/pdf') {
    if (typeof resolvedUrl === 'string' && (resolvedUrl.startsWith('http://') || resolvedUrl.startsWith('https://'))) {
      try {
        const streamResult = await targetSock.sendMessage(to, {
          document: { url: resolvedUrl },
          mimetype: mimeType || 'application/pdf',
          fileName: fileName || caption || 'document.pdf',
          caption: caption || undefined,
        } as any);
        return streamResult?.key?.id ?? null;
      } catch (streamErr: any) {
        logger.warn({ err: streamErr?.message, resolvedUrl }, 'Direct B2 document streaming failed, falling back to buffer download');
      }
    }
  }

  // 2. Download media to buffer
  const { buffer, mimeType: resolvedMime } = await downloadMediaAsBuffer(resolvedUrl, mimeType);
  const finalCategory = detectMediaCategory(resolvedMime);

  let result;
  try {
    if (finalCategory === 'image') {
      let finalBuffer = buffer;
      let finalMime = cleanMimeType(resolvedMime || mimeType, 'image/jpeg');

      // WhatsApp phone apps require genuine JPEG/PNG for photo messages (WebP is rejected or displays blank)
      if (finalMime === 'image/webp' || resolvedUrl.toLowerCase().includes('.webp') || mimeType === 'image/webp') {
        try {
          const sharp = (await import('sharp')).default;
          finalBuffer = await sharp(buffer).jpeg({ quality: 85, progressive: true }).toBuffer();
          finalMime = 'image/jpeg';
          logger.info({ to }, '🖼️ Successfully converted WebP image to standard JPEG for WhatsApp delivery');
        } catch (sharpErr: any) {
          logger.warn({ err: sharpErr?.message }, '⚠️ Sharp WebP to JPEG conversion failed, sending original buffer');
        }
      }

      // ⚡ Generate 96x96 JPEG thumbnail buffer to prevent blank/gray placeholder boxes on WhatsApp!
      let jpegThumbnail: Buffer | undefined;
      try {
        const sharp = (await import('sharp')).default;
        jpegThumbnail = await sharp(finalBuffer)
          .resize(96, 96, { fit: 'inside' })
          .jpeg({ quality: 70 })
          .toBuffer();
      } catch (thumbErr: any) {
        logger.warn({ err: thumbErr?.message }, '⚠️ Thumbnail generation soft fallback');
      }

      result = await targetSock.sendMessage(to, {
        image: finalBuffer,
        caption: caption || undefined,
        mimetype: finalMime,
        jpegThumbnail,
      } as any);
    } else if (finalCategory === 'video') {
      // ⚡ Extract video thumbnail & duration for crisp preview and actual duration display
      const { jpegThumbnail, durationSeconds } = await extractVideoMetadata(buffer);

      if (buffer.length > 16 * 1024 * 1024) {
        logger.warn({ to, sizeMb: (buffer.length / (1024 * 1024)).toFixed(1) }, '⚠️ Video exceeds WhatsApp 16 MB playable limit, sending as document');
        result = await targetSock.sendMessage(to, {
          document: buffer,
          mimetype: resolvedMime || 'video/mp4',
          fileName: fileName || 'video.mp4',
          caption: caption || undefined,
          jpegThumbnail,
        } as any);
      } else {
        result = await targetSock.sendMessage(to, {
          video: buffer,
          caption: caption || undefined,
          mimetype: resolvedMime || 'video/mp4',
          jpegThumbnail,
          seconds: durationSeconds,
        } as any);
      }
    } else if (finalCategory === 'audio') {
      result = await targetSock.sendMessage(to, { audio: buffer, mimetype: resolvedMime, ptt: false } as any);
    } else {
      result = await targetSock.sendMessage(to, {
        document: buffer,
        mimetype: resolvedMime || 'application/pdf',
        fileName: fileName || caption || 'document.pdf',
        caption: caption || undefined,
      } as any);
    }
  } catch (sendErr: any) {
    logger.error({ err: sendErr?.message, to, wsId }, 'Error sending media message via WhatsApp');
    throw new Error(sendErr?.message || 'Failed to dispatch media message via WhatsApp');
  }
  return result?.key?.id ?? null;
}

async function sendTemplateMessage(
  to: string,
  templateId: string,
  variables: Record<string, string>,
  wsId = WORKSPACE_ID,
  fallbackTemplateName?: string
): Promise<string | null> {
  const targetSock = await getWorkspaceSocket(wsId);

  // Full template row including type, buttons, and payload_json
  type TplRow = {
    body_text: string;
    media_url: string | null;
    media_type: string | null;
    tpl_type?: string | null;
    tpl_buttons?: any[] | null;
    tpl_payload?: any | null;
  };
  let tpl: TplRow | null = null;

  // 1. Query tenant_whatsapp_templates first (new schema with type/buttons/payload_json)
  const { data: tenantTpl } = await supabase
    .from('tenant_whatsapp_templates')
    .select('body_text, media_url_payload, type, buttons, payload_json')
    .eq('id', templateId)
    .eq('tenant_id', wsId)
    .maybeSingle();

  if (tenantTpl) {
    const pj = (tenantTpl.payload_json as any) || {};
    const mediaUrl = tenantTpl.media_url_payload || pj.mediaUrl || null;
    let mediaType: string | null = null;
    if (mediaUrl) {
      mediaType = detectMediaCategory(detectMimeTypeFromUrl(mediaUrl));
    }
    tpl = {
      body_text: tenantTpl.body_text || pj.body || pj.question || '',
      media_url: mediaUrl,
      media_type: mediaType,
      tpl_type: (tenantTpl as any).type || null,
      tpl_buttons: (tenantTpl as any).buttons || [],
      tpl_payload: pj,
    };
  } else {
    // 2. Fallback to legacy whatsapp_templates
    const { data: legacyTpl } = await supabase
      .from('whatsapp_templates')
      .select('payload, type, buttons')
      .eq('id', templateId)
      .eq('workspace_id', wsId)
      .maybeSingle();

    if (legacyTpl) {
      const payloadObj = (legacyTpl.payload as any) || {};
      const legacyMediaUrl = payloadObj.mediaUrl || null;
      let legacyMediaType: string | null = null;
      if (legacyMediaUrl) {
        legacyMediaType = detectMediaCategory(detectMimeTypeFromUrl(legacyMediaUrl));
      }
      tpl = {
        body_text: payloadObj.body || payloadObj.question || '',
        media_url: legacyMediaUrl,
        media_type: legacyMediaType,
        tpl_type: (legacyTpl as any).type || null,
        tpl_buttons: (legacyTpl as any).buttons || [],
        tpl_payload: payloadObj,
      };
    }
  }

  // 3. Fallback to baileys_templates
  if (!tpl) {
    const { data: baileysTpl } = await supabase
      .from('baileys_templates')
      .select('body_text, media_url, media_type')
      .eq('id', templateId)
      .eq('workspace_id', wsId)
      .maybeSingle();

    if (baileysTpl) {
      tpl = {
        body_text: baileysTpl.body_text || '',
        media_url: baileysTpl.media_url || null,
        media_type: baileysTpl.media_type || null,
        tpl_type: baileysTpl.media_url ? 'media' : 'text',
        tpl_buttons: [],
        tpl_payload: {},
      };
    }
  }

  // 4. Resilient Fallback: If not found by ID within wsId, check tenant_whatsapp_templates globally by ID
  if (!tpl && templateId) {
    const { data: globalTenantTpl } = await supabase
      .from('tenant_whatsapp_templates')
      .select('body_text, media_url_payload, type, buttons, payload_json')
      .eq('id', templateId)
      .maybeSingle();

    if (globalTenantTpl) {
      const pj = (globalTenantTpl.payload_json as any) || {};
      const mediaUrl = globalTenantTpl.media_url_payload || pj.mediaUrl || null;
      let mediaType: string | null = null;
      if (mediaUrl) mediaType = detectMediaCategory(detectMimeTypeFromUrl(mediaUrl));
      tpl = {
        body_text: globalTenantTpl.body_text || pj.body || pj.question || '',
        media_url: mediaUrl,
        media_type: mediaType,
        tpl_type: (globalTenantTpl as any).type || null,
        tpl_buttons: (globalTenantTpl as any).buttons || [],
        tpl_payload: pj,
      };
    }
  }

  // 5. Resilient Fallback: If not found by ID, look up by template_name
  const nameToSearch = fallbackTemplateName || (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(templateId) ? templateId : null);
  if (!tpl && nameToSearch) {
    // 5a. Check tenant_whatsapp_templates by template_name within wsId
    const { data: nameTpl } = await supabase
      .from('tenant_whatsapp_templates')
      .select('body_text, media_url_payload, type, buttons, payload_json, id')
      .eq('template_name', nameToSearch)
      .eq('tenant_id', wsId)
      .maybeSingle();

    if (nameTpl) {
      const pj = (nameTpl.payload_json as any) || {};
      const mediaUrl = nameTpl.media_url_payload || pj.mediaUrl || null;
      let mediaType: string | null = null;
      if (mediaUrl) mediaType = detectMediaCategory(detectMimeTypeFromUrl(mediaUrl));
      tpl = {
        body_text: nameTpl.body_text || pj.body || pj.question || '',
        media_url: mediaUrl,
        media_type: mediaType,
        tpl_type: (nameTpl as any).type || null,
        tpl_buttons: (nameTpl as any).buttons || [],
        tpl_payload: pj,
      };
      logger.info({ wsId, templateId, fallbackTemplateName, resolvedId: nameTpl.id }, '✅ Auto-resolved template by template_name in tenant_whatsapp_templates');
    } else {
      // 5b. Check whatsapp_templates by name
      const { data: legacyNameTpl } = await supabase
        .from('whatsapp_templates')
        .select('payload, type, buttons, id')
        .eq('name', nameToSearch)
        .eq('workspace_id', wsId)
        .maybeSingle();

      if (legacyNameTpl) {
        const payloadObj = (legacyNameTpl.payload as any) || {};
        const legacyMediaUrl = payloadObj.mediaUrl || null;
        let legacyMediaType: string | null = null;
        if (legacyMediaUrl) legacyMediaType = detectMediaCategory(detectMimeTypeFromUrl(legacyMediaUrl));
        tpl = {
          body_text: payloadObj.body || payloadObj.question || '',
          media_url: legacyMediaUrl,
          media_type: legacyMediaType,
          tpl_type: (legacyNameTpl as any).type || null,
          tpl_buttons: (legacyNameTpl as any).buttons || [],
          tpl_payload: payloadObj,
        };
        logger.info({ wsId, templateId, fallbackTemplateName, resolvedId: legacyNameTpl.id }, '✅ Auto-resolved template by name in whatsapp_templates');
      }
    }
  }

  // 6. Case-insensitive name search fallback across tenant
  if (!tpl && nameToSearch) {
    const { data: ilikeTpl } = await supabase
      .from('tenant_whatsapp_templates')
      .select('body_text, media_url_payload, type, buttons, payload_json, id')
      .ilike('template_name', nameToSearch)
      .eq('tenant_id', wsId)
      .maybeSingle();

    if (ilikeTpl) {
      const pj = (ilikeTpl.payload_json as any) || {};
      const mediaUrl = ilikeTpl.media_url_payload || pj.mediaUrl || null;
      let mediaType: string | null = null;
      if (mediaUrl) mediaType = detectMediaCategory(detectMimeTypeFromUrl(mediaUrl));
      tpl = {
        body_text: ilikeTpl.body_text || pj.body || pj.question || '',
        media_url: mediaUrl,
        media_type: mediaType,
        tpl_type: (ilikeTpl as any).type || null,
        tpl_buttons: (ilikeTpl as any).buttons || [],
        tpl_payload: pj,
      };
      logger.info({ wsId, templateId, fallbackTemplateName, resolvedId: ilikeTpl.id }, '✅ Auto-resolved template by ilike template_name');
    }
  }

  if (!tpl) throw new Error(`Template ${templateId} not found`);

  // Replace placeholders (supports {{key}} and {key})
  let body = tpl.body_text;
  if (body) {
    const replaceFn = (match: string, rawKey: string) => {
      const resolved = resolveTemplateVariable(rawKey, variables);
      return resolved !== '' ? resolved : '';
    };

    body = body.replace(/\{\{([^{}]+)\}\}/g, replaceFn).replace(/\{([^{}]+)\}/g, replaceFn);
  }

  // ── POLL TEMPLATE ────────────────────────────────────────────────────────
  if (tpl.tpl_type === 'poll' || (tpl.tpl_payload && (tpl.tpl_payload.pollOptions || tpl.tpl_payload.options))) {
    const rawOpts = tpl.tpl_payload.pollOptions || tpl.tpl_payload.options || [];
    const cleanOpts: string[] = (Array.isArray(rawOpts) ? rawOpts : [])
      .map((o: any) => typeof o === 'string' ? o.trim() : (o?.text || o?.value || o?.option || '').trim())
      .filter((s: string) => s.length > 0);

    if (cleanOpts.length < 2) {
      if (cleanOpts.length === 1) cleanOpts.push('No / Other');
      else cleanOpts.push('Yes', 'No');
    }

    const allowMultiple = tpl.tpl_payload.allowMultipleChoice ?? tpl.tpl_payload.allowMultiple ?? false;
    const safeSelectableCount = allowMultiple
      ? cleanOpts.length
      : Math.min(1, cleanOpts.length);

    try {
      const result = await targetSock.sendMessage(to, {
        poll: {
          name: body || 'Poll',
          values: cleanOpts,
          selectableCount: safeSelectableCount,
        }
      });
      return result?.key?.id ?? null;
    } catch (pollErr: any) {
      logger.warn({ err: pollErr?.message }, '⚠️ Poll dispatch failed, falling back to clean text dispatch');
      const textPoll = `${body || 'Poll'}\n\n` + cleanOpts.map((opt, i) => `${i + 1}. ${opt}`).join('\n');
      const result = await targetSock.sendMessage(to, { text: textPoll });
      return result?.key?.id ?? null;
    }
  }

  // ── ACTION BUTTONS (Interactive Native Flow with graceful text fallback) ────
  const rawButtons: any[] = tpl.tpl_buttons || [];
  if (rawButtons.length > 0) {
    try {
      logger.info({ to, buttonCount: rawButtons.length }, '📤 Sending template with interactive native flow buttons');
      const interactiveMediaUrl = tpl.media_url ? await resolveB2DirectFetchUrl(tpl.media_url) : undefined;
      const interactiveRes = await sendInteractiveTemplateMessage(
        targetSock,
        to,
        body || '',
        tpl.tpl_payload?.footer || '',
        rawButtons,
        interactiveMediaUrl
      );
      if (interactiveRes?.messageId) {
        return interactiveRes.messageId;
      }
    } catch (interactiveErr: any) {
      logger.warn({ err: interactiveErr?.message }, '⚠️ Interactive buttons relay failed, falling back to clean text dispatch');
    }
  }

  const actionLinksText = formatActionLinksText(rawButtons);
  const finalBody = (body || '') + actionLinksText;

  if (actionLinksText) {
    logger.info({ to, linkCount: rawButtons.length }, '📤 Sending template with action links as text fallback');
  }

  // ── MEDIA (with or without action links) ─────────────────────────────────
  if (tpl.media_url) {
    const directMediaUrl = await resolveB2DirectFetchUrl(tpl.media_url);
    const mimeType = detectMimeTypeFromUrl(directMediaUrl || tpl.media_url);
    return sendMediaMessage(to, directMediaUrl || tpl.media_url, finalBody, mimeType, wsId);
  }

  // ── PLAIN TEXT ────────────────────────────────────────────────────────────
  return sendTextMessage(to, finalBody, wsId);
}

async function dispatchGroupCard(groupJid: string, leadData: Record<string, unknown>, wsId = WORKSPACE_ID): Promise<void> {
  const targetSock = await getWorkspaceSocket(wsId);

  const name = (leadData.name as string) ?? 'New Lead';
  const source = (leadData.source as string) ?? 'Unknown';
  const phone = (leadData.phone as string) ?? '—';
  const email = (leadData.email as string) ?? '—';

  const card = `🎯 *NEW LEAD ALERT*\n\n` +
    `👤 *Name:* ${name}\n` +
    `📞 *Phone:* ${phone}\n` +
    `📧 *Email:* ${email}\n` +
    `🔗 *Source:* ${source}\n` +
    `🕐 *Time:* ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}\n\n` +
    `_FW Core — Automated Lead Alert_`;

  await targetSock.sendMessage(groupJid, { text: card });
  logger.info({ groupJid, name, workspaceId: wsId }, '📤 Group dispatch sent');
}

/**
 * Parses a dynamic lead alert template and sends it to a WhatsApp group.
 * Placeholders: {{created_time}}, {{full_name}}, {{shoot_type}}, {{location}},
 *               {{budget}}, {{phone}}, {{email}}, {{source}}, etc.
 */
async function sendGroupAlert(
  groupId: string,
  leadData: Record<string, any>,
  templateStr: string,
  wsId = WORKSPACE_ID
): Promise<string | null> {
  const targetSock = await getWorkspaceSocket(wsId);
  if (!templateStr || !templateStr.trim()) {
    throw new Error('Template string is empty');
  }

  const replaceFn = (match: string, key: string) => {
    const resolved = resolveTemplateVariable(key, leadData);
    return resolved !== '' ? resolved : '';
  };

  const formatted = templateStr
    .replace(/\{\{([^{}]+)\}\}/g, replaceFn)
    .replace(/\{([^{}]+)\}/g, replaceFn);
  const result = await targetSock.sendMessage(groupId, { text: formatted });
  const waMessageId = result?.key?.id ?? null;
  logger.info({ groupId, waMessageId, workspaceId: wsId }, '📤 Group lead alert sent');
  return waMessageId;
}

// ─── Action Handler (implements ActionHandler interface from queue-processor) ──
/**
 * Executes a single action from the queue.
 * Called by the queue-processor engine for each dequeued action.
 *
 * ACID GUARANTEE: This function writes status='done' to the DB IMMEDIATELY after
 * sock.sendMessage succeeds. This prevents the infinite-loop bug where the processor's
 * own DB update fails after dispatch, leaving the row as 'pending' and re-queuing it.
 *
 * Must return { success: boolean, waMessageId?, error? }
 */
async function cancelOrDeleteQueueRow(actionId: string, reason: string): Promise<void> {
  const { error: cancelErr } = await supabase
    .from('baileys_action_queue')
    .update({ status: 'cancelled', error_message: reason, failure_reason: reason, processed_at: new Date().toISOString() })
    .eq('id', actionId);

  if (cancelErr) {
    logger.warn({ actionId, err: cancelErr.message }, 'Update to cancelled rejected by DB constraint; deleting obsolete queue row');
    const { error: delErr } = await supabase.from('baileys_action_queue').delete().eq('id', actionId);
    if (delErr) {
      logger.error({ actionId, err: delErr.message }, 'Failed to delete obsolete queue row');
    }
  }
}

async function executeAction(action: {
  id: string;
  action_type: string;
  payload: Record<string, unknown>;
  workspace_id: string;
  attempt_count: number;
  status: string;
  priority: number;
  created_at: string;
}): Promise<{ success: boolean; skipped?: boolean; waMessageId?: string | null; error?: string }> {
  // Extract workspace / user ID from action payload safely
  let targetWsId =
    action.workspace_id ||
    (action as any).user_id ||
    (action as any).workspaceId ||
    (action as any).userId ||
    (action.payload as any)?.workspace_id ||
    (action.payload as any)?.workspaceId ||
    (action.payload as any)?.user_id ||
    (action.payload as any)?.userId;

  // IF still missing, fetch the workspace_id/user_id directly from DB for this action row before calling getWorkspaceSocket
  if (!targetWsId && action.id) {
    try {
      const { data: actionRow } = await supabase
        .from('baileys_action_queue')
        .select('workspace_id, user_id')
        .eq('id', action.id)
        .maybeSingle();

      targetWsId = actionRow?.workspace_id || actionRow?.user_id;
    } catch (dbErr) {
      logger.error({ actionId: action.id, err: dbErr }, 'Error fetching targetWsId from DB');
    }
  }

  // IF targetWsId is missing/empty, do NOT borrow another workspace's session!
  if (!targetWsId || targetWsId.trim() === '' || targetWsId === 'null' || targetWsId === 'undefined') {
    logger.error({ actionId: action.id, action }, '[QueueProcessor Trace Error] Missing user_id/workspace_id in action payload');
    throw new Error(`[QueueProcessor Error] Missing user_id/workspace_id for action ${action.id}`);
  }

  console.log(`[QueueProcessor Trace] Processing action ${action.id} with resolved targetWsId: ${targetWsId}`);

  // Pre-flight check: If workflow log, lead, or workflow execution was stopped/deleted/already-sent, abort dispatch immediately
  const actPayload = (action.payload || {}) as Record<string, any>;
  const checkLogId = actPayload.workflowLogId || actPayload.logId;
  const guestDeliveryLogId = actPayload._guestDeliveryLogId;
  const guestRegId = actPayload._guestId;
  let checkLeadId =
    actPayload.leadId ||
    actPayload.lead_id ||
    actPayload.variables?.id ||
    actPayload.variables?.lead_id;
  let checkWfId = actPayload.workflowId || actPayload.workflow_id;
  const rawStepIndex = actPayload.stepIndex ?? actPayload.step_index;
  const checkStepIndex = rawStepIndex !== undefined ? Number(rawStepIndex) : undefined;

  const isLeadWfStopped = (leadRaw: any, targetWfId?: string): boolean => {
    if (!leadRaw || typeof leadRaw !== 'object') return false;
    const stoppedIds: string[] = Array.from(new Set([
      ...(Array.isArray(leadRaw.stopped_workflow_ids) ? leadRaw.stopped_workflow_ids : []),
      ...(leadRaw.stopped_workflows && typeof leadRaw.stopped_workflows === 'object' ? Object.keys(leadRaw.stopped_workflows) : []),
    ].map((x: any) => String(x || '').trim()).filter(Boolean)));
    if (targetWfId) {
      if (stoppedIds.includes(targetWfId)) return true;
      if (leadRaw.stop_all_workflows === true) return true;
      if (stoppedIds.length === 0 && (leadRaw.stop_followup === true || leadRaw.workflow_status === 'stopped')) return true;
      return false;
    }
    return leadRaw.stop_all_workflows === true || leadRaw.stop_followup === true || leadRaw.workflow_status === 'stopped';
  };

  if (checkLogId) {
    const { data: wfLog, error: wfLogErr } = await supabase
      .from('whatsapp_workflow_logs')
      .select('id, lead_id, status, error_message, workflow_id')
      .eq('id', checkLogId)
      .maybeSingle();

    if (!wfLogErr) {
      if (wfLog) {
        if (!checkLeadId && wfLog.lead_id) checkLeadId = wfLog.lead_id;
        if (!checkWfId && wfLog.workflow_id) checkWfId = wfLog.workflow_id;
      }
      const isAlreadySent = wfLog && ['sent', 'delivered', 'read'].includes(wfLog.status);
      const isStoppedOrDeleted = !wfLog || wfLog.status === 'stopped' || wfLog.status === 'cancelled' || wfLog.error_message === 'STOPPED' || wfLog.error_message === 'Cancelled by user stop action.';

      if (isStoppedOrDeleted || isAlreadySent) {
        const reason = !wfLog
          ? 'Skipped: workflow log deleted'
          : isAlreadySent
            ? `Skipped: workflow step already ${wfLog.status}`
            : 'Skipped: workflow step stopped';
        logger.info({ actionId: action.id, checkLogId, reason }, '🛑 Skipping dispatch safely.');
        await cancelOrDeleteQueueRow(action.id, reason);
        return { success: true, skipped: true, waMessageId: null };
      }
    }
  }

  if (checkWfId) {
    const { data: wfObj } = await supabase
      .from('whatsapp_custom_workflows')
      .select('id, status')
      .eq('id', checkWfId)
      .maybeSingle();
    if (wfObj && (wfObj.status === 'Inactive' || wfObj.status === 'stopped' || wfObj.status === 'paused')) {
      logger.info({ actionId: action.id, checkWfId }, '🛑 Workflow is inactive/stopped. Skipping dispatch.');
      await cancelOrDeleteQueueRow(action.id, 'Skipped: parent workflow is inactive/stopped');
      return { success: true, skipped: true, waMessageId: null };
    }
  }

  if (checkLeadId) {
    const { data: leadRow, error: leadErr } = await supabase
      .from('leads')
      .select('id, raw_payload')
      .eq('id', checkLeadId)
      .maybeSingle();

    if (!leadErr && !leadRow) {
      logger.info({ actionId: action.id, checkLeadId }, '🛑 Lead was deleted from CRM. Skipping dispatch.');
      await cancelOrDeleteQueueRow(action.id, 'Skipped: lead deleted');
      return { success: true, skipped: true, waMessageId: null };
    }

    if (isLeadWfStopped(leadRow?.raw_payload, checkWfId)) {
      logger.info({ actionId: action.id, checkLeadId, checkWfId }, '🛑 Lead workflow is STOPPED in CRM. Skipping dispatch.');
      await cancelOrDeleteQueueRow(action.id, checkWfId ? `Skipped: workflow ${checkWfId} stopped` : 'Skipped: lead follow-up stopped');
      return { success: true, skipped: true, waMessageId: null };
    }

    if (checkWfId) {
      const { data: execRow } = await supabase
        .from('workflow_executions')
        .select('id, status')
        .eq('lead_id', checkLeadId)
        .eq('workflow_id', checkWfId)
        .maybeSingle();
      if (execRow && execRow.status === 'STOPPED') {
        logger.info({ actionId: action.id, checkLeadId, checkWfId }, '🛑 Lead execution stopped. Skipping dispatch.');
        await cancelOrDeleteQueueRow(action.id, 'Skipped: lead execution stopped');
        return { success: true, skipped: true, waMessageId: null };
      }
    }
  }

  // Predecessor step dependency check (never send Step N before Step N-1 has completed)
  if (checkStepIndex !== undefined && checkStepIndex > 0 && checkLeadId && checkWfId) {
    const { data: prevLog } = await supabase
      .from('whatsapp_workflow_logs')
      .select('id, status')
      .eq('lead_id', checkLeadId)
      .eq('workflow_id', checkWfId)
      .eq('step_index', checkStepIndex - 1)
      .maybeSingle();

    if (prevLog && !['sent', 'delivered', 'read'].includes(prevLog.status)) {
      if (['stopped', 'cancelled'].includes(prevLog.status)) {
        logger.info({ actionId: action.id, checkStepIndex }, '🛑 Preceding step stopped/cancelled. Cancelling current step.');
        await cancelOrDeleteQueueRow(action.id, `Preceding step ${checkStepIndex - 1} was stopped`);
        return { success: true, skipped: true, waMessageId: null };
      }

      logger.warn({ actionId: action.id, checkStepIndex, prevStatus: prevLog.status }, '⏳ Waiting for predecessor step to dispatch first. Deferring by 20s.');
      const deferredIso = new Date(Date.now() + 20_000).toISOString();
      await supabase
        .from('baileys_action_queue')
        .update({
          next_retry_at: deferredIso,
          updated_at: new Date().toISOString()
        })
        .eq('id', action.id);
      return { success: true, skipped: true, waMessageId: null };
    }
  }

  let targetSock: ReturnType<typeof makeWASocket>;

  try {
    targetSock = await getWorkspaceSocket(targetWsId);
  } catch (err: any) {
    logger.error({ actionId: action.id, workspaceId: targetWsId, err: err?.message || err }, '🔴 [Pre-Send Check] Workspace socket is unauthenticated or missing.');
    throw new Error(`Workspace ${targetWsId} socket not ready: ${err?.message || err}`);
  }

  let waMessageId: string | null = null;

  try {
    // ── Pre-flight recipient normalization & message-context USync device check ──
    const rawTargetTo = (action.payload as any)?.to || (action.payload as any)?.jid || (action.payload as any)?.recipientJid || (action.payload as any)?.phone;
    if (rawTargetTo && typeof rawTargetTo === 'string' && !rawTargetTo.endsWith('@g.us')) {
      try {
        const verifiedJid = await verifyWhatsAppRecipient(targetSock, rawTargetTo);
        if ((action.payload as any)?.to) (action.payload as any).to = verifiedJid;
        if ((action.payload as any)?.jid) (action.payload as any).jid = verifiedJid;
      } catch (checkErr: any) {
        if (
          checkErr?.message === 'Phone number is not registered on WhatsApp' ||
          String(checkErr?.message || '').startsWith('Invalid phone number')
        ) {
          logger.warn({ rawTargetTo, err: checkErr.message }, `⚠️ ${checkErr.message}`);
          if (checkLogId) {
            await supabase
              .from('whatsapp_workflow_logs')
              .update({
                status: 'failed',
                error_message: checkErr.message,
                updated_at: new Date().toISOString()
              })
              .eq('id', checkLogId);
          }
          throw checkErr;
        }
        throw checkErr;
      }
    }

    // ── Dispatch: throws on failure so the processor marks it 'failed' ──────────
    switch (action.action_type) {
      case 'send_text': {
        const { to, text } = action.payload as { to: string; text: string };
        waMessageId = await sendTextMessage(to, text, targetWsId);
        break;
      }
      case 'send_image':
      case 'send_video':
      case 'send_document':
      case 'send_audio':
      case 'send_media': {
        const payload = action.payload as any;
        const to = payload.to;

        // Resolve any Backblaze B2 URLs or keys to direct signed URLs
        let targetDocUrl = payload.document?.url;
        let targetImgUrl = payload.image?.url;
        let targetMediaUrl = payload.mediaUrl;

        if (targetDocUrl) targetDocUrl = await resolveB2DirectFetchUrl(targetDocUrl);
        if (targetImgUrl) targetImgUrl = await resolveB2DirectFetchUrl(targetImgUrl);
        if (targetMediaUrl) targetMediaUrl = await resolveB2DirectFetchUrl(targetMediaUrl);

        // Requirement 3: Stream directly from Backblaze B2 Signed URLs without keeping large buffers in RAM
        if (targetDocUrl) {
          const targetSock = await getWorkspaceSocket(targetWsId);
          const result = await targetSock.sendMessage(to, {
            document: { url: targetDocUrl },
            fileName: payload.fileName || payload.caption || 'document.pdf',
            mimetype: payload.mimetype || payload.mimeType || 'application/pdf',
            caption: payload.caption || undefined,
          } as any);
          waMessageId = result?.key?.id ?? null;
        } else if (targetImgUrl) {
          const mime = payload.mimetype || payload.mimeType || 'image/jpeg';
          waMessageId = await sendMediaMessage(to, targetImgUrl, payload.caption, mime, targetWsId, payload.fileName);
        } else {
          const { caption, mimeType, fileName } = payload;
          waMessageId = await sendMediaMessage(to, targetMediaUrl, caption, mimeType, targetWsId, fileName);
        }
        break;
      }
      case 'send_template': {
        const payload = action.payload as any;
        const to = payload.to || payload.recipientJid || payload.phone || '';
        const templateId = payload.templateId || payload.template_id;
        const fallbackName = payload.template_name || payload.templateName;
        const variables = payload.variables || payload.leadData || {
          leadId: payload.leadId,
          name: payload.leadName,
          leadName: payload.leadName,
          full_name: payload.leadName,
          phone: payload.phone,
          ...(payload.lead_payload && typeof payload.lead_payload === 'object' ? payload.lead_payload : {})
        };
        waMessageId = await sendTemplateMessage(to, templateId, variables, targetWsId, fallbackName);
        break;
      }
      case 'send_poll': {
        const payload = action.payload as any;
        const to = payload.to;
        const text = payload.text;
        const rawOpts = payload.pollOptions || payload.options || [];
        const cleanOpts: string[] = (Array.isArray(rawOpts) ? rawOpts : [])
          .map((o: any) => typeof o === 'string' ? o.trim() : (o?.text || o?.value || o?.option || '').trim())
          .filter((s: string) => s.length > 0);
        if (cleanOpts.length < 2) {
          if (cleanOpts.length === 1) cleanOpts.push('No / Other');
          else cleanOpts.push('Yes', 'No');
        }
        const safeSelectableCount = Math.min(Math.max(1, payload.pollSelectableCount || 1), cleanOpts.length);
        const sock = await getWorkspaceSocket(targetWsId);
        try {
          const pollResult = await sock.sendMessage(to, {
            poll: { name: text, values: cleanOpts, selectableCount: safeSelectableCount }
          });
          waMessageId = pollResult?.key?.id ?? null;
        } catch (pollErr: any) {
          const textPoll = `${text}\n\n` + cleanOpts.map((opt, i) => `${i + 1}. ${opt}`).join('\n');
          const textRes = await sock.sendMessage(to, { text: textPoll });
          waMessageId = textRes?.key?.id ?? null;
        }
        break;
      }
      case 'send_buttons': {
        const payload = action.payload as any;
        const to = payload.to;
        const text = payload.text;
        const rawButtons = payload.rawButtons || payload.buttons || [];
        const footer = payload.footer || '';
        const buttonsList = rawButtons || [];
        const actionBlocks = buttonsList.map((btn: any) => {
          if (btn.type === 'cta_url' || btn.type === 'url') {
            return `🌐 *${btn.text}*\n👉 ${btn.value}`;
          }
          if (btn.type === 'cta_call' || btn.type === 'phone' || btn.type === 'call') {
            const cleanPhone = String(btn.value || '').replace(/[^0-9+]/g, '');
            return `📞 *${btn.text}*\n👉 tel:${cleanPhone}`;
          }
          return `⚡ *[ ${String(btn.text || '').toUpperCase()} ]*`;
        }).join('\n\n');
        const cardMessage = `${text || ''}\n\n━━━━━━━━━━━━━━━━━━━━\n${actionBlocks}\n━━━━━━━━━━━━━━━━━━━━${footer ? `\n_${footer}_` : ''}`;
        const sock = await getWorkspaceSocket(targetWsId);
        const sentResult = await sock.sendMessage(to, { text: cardMessage });
        waMessageId = sentResult?.key?.id ?? null;
        break;
      }
      case 'group_dispatch':
      case 'group_lead_alert': {
        const payload = action.payload as any;
        const targetGroup = payload.groupId || payload.groupJid || payload.to || '';
        const leadData = payload.leadData || payload.variables || {};
        const templateId = payload.templateId || payload.template_id;
        const templateName = payload.template_name || payload.templateName;

        if (templateId) {
          logger.info({ targetGroup, templateId, workspaceId: targetWsId }, '📤 Dispatching user-configured Group Template');
          waMessageId = await sendTemplateMessage(targetGroup, templateId, leadData, targetWsId, templateName);
        } else if (payload.templateStr) {
          logger.info({ targetGroup, workspaceId: targetWsId }, '📤 Dispatching dynamic Group Alert template');
          waMessageId = await sendGroupAlert(targetGroup, leadData, payload.templateStr, targetWsId);
        } else {
          logger.info({ targetGroup, workspaceId: targetWsId }, '📤 Dispatching fallback lead card (no template specified)');
          await dispatchGroupCard(targetGroup, leadData, targetWsId);
        }
        break;
      }
      default:
        logger.warn({ type: action.action_type }, 'Unknown action type — skipping');
    }
  } catch (err: any) {
    const errStr = String(err?.message || err);

    const isPermanentLogout =
      errStr.includes('401') ||
      errStr.includes('403') ||
      errStr.toLowerCase().includes('logged out') ||
      errStr.toLowerCase().includes('unlinked');

    const isTransientSocketError =
      errStr.includes('428') ||
      errStr.includes('515') ||
      errStr.toLowerCase().includes('connection closed') ||
      errStr.toLowerCase().includes('not connected') ||
      errStr.toLowerCase().includes('timed out') ||
      errStr.toLowerCase().includes('timeout') ||
      errStr.toLowerCase().includes('socket is closed') ||
      errStr.toLowerCase().includes('socket closed') ||
      errStr.toLowerCase().includes('econnreset') ||
      errStr.toLowerCase().includes('fetch failed');

    if (isPermanentLogout) {
      logger.error({ err: errStr, actionId: action.id }, '🔴 [Execute Action] True permanent unpair/logout detected!');

      if (checkLogId) {
        try {
          await supabase
            .from('whatsapp_workflow_logs')
            .update({
              status: 'failed',
              error_message: 'WhatsApp Session Expired. Please reconnect QR code.',
              updated_at: new Date().toISOString(),
            })
            .eq('id', checkLogId);
        } catch (logErr) {
          logger.warn({ logErr, checkLogId }, 'Failed to update workflow log error status');
        }
      }

      if (guestDeliveryLogId) {
        try {
          await supabase
            .from('guest_delivery_logs')
            .update({ status: 'FAILED', error_message: 'WhatsApp Session Expired. Please reconnect QR code.' })
            .eq('id', guestDeliveryLogId);
          if (guestRegId) {
            await supabase
              .from('event_guest_registrations')
              .update({ notification_status: 'FAILED', updated_at: new Date().toISOString() })
              .eq('id', guestRegId);
          }
        } catch (_) {}
      }

      await dbWriteCritical(
        supabase
          .from('baileys_sessions')
          .update({
            conn_state: 'disconnected',
            status: 'disconnected',
            updated_at: new Date().toISOString(),
          })
          .eq('workspace_id', action.workspace_id),
        'execute-action-disconnect'
      );

      throw new Error('WhatsApp Session Expired. Please reconnect QR code.');
    }

    if (isTransientSocketError) {
      logger.warn({ err: errStr, actionId: action.id, workspaceId: action.workspace_id }, '⚠️ [Execute Action] Transient socket drop detected — preserving session and triggering auto-reconnect');

      if (hasDiskSession(action.workspace_id)) {
        startBaileysSocket(false, action.workspace_id).catch(() => {});
      }

      // Keep workflow log in pending so it auto-retries when socket recovers
      throw new Error(`[Transient Socket Error - Will Auto Retry] ${errStr}`);
    }

    // Standard non-socket error (invalid number, etc.)
    if (checkLogId) {
      try {
        await supabase
          .from('whatsapp_workflow_logs')
          .update({
            status: 'failed',
            error_message: errStr,
            updated_at: new Date().toISOString(),
          })
          .eq('id', checkLogId);
      } catch (logErr) {
        logger.warn({ logErr, checkLogId }, 'Failed to update workflow log error status');
      }
    }

    if (guestDeliveryLogId) {
      try {
        await supabase
          .from('guest_delivery_logs')
          .update({ status: 'FAILED', error_message: errStr })
          .eq('id', guestDeliveryLogId);
        if (guestRegId) {
          await supabase
            .from('event_guest_registrations')
            .update({ notification_status: 'FAILED', updated_at: new Date().toISOString() })
            .eq('id', guestRegId);
        }
      } catch (_) {}
    }

    throw err;
  }

  // ── ACID: Write 'done' to DB immediately after successful dispatch ──────────
  // This is the critical mutation that prevents re-queuing. Even if the processor's
  // own update after this point fails, the row will already be 'done'.
  try {
    const { error: doneErr } = await supabase
      .from('baileys_action_queue')
      .update({
        status: 'done',
        result_message_id: waMessageId,
        failure_reason: null,
      })
      .eq('id', action.id)
      .eq('status', 'processing'); // Only update if still 'processing' (idempotent)

    if (doneErr) {
      logger.error({ actionId: action.id, err: doneErr.message }, '⚠️  Message sent but done-write failed. Processor will handle.');
    } else {
      logger.info({ actionId: action.id, type: action.action_type, waMessageId }, '✅ Action executed and status=done written immediately');
    }

    // Sync workflow log to sent
    if (checkLogId) {
      try {
        await supabase
          .from('whatsapp_workflow_logs')
          .update({
            status: 'sent',
            sent_at: new Date().toISOString(),
            error_message: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', checkLogId);
      } catch (logErr) {
        logger.warn({ logErr, checkLogId }, 'Failed to update workflow log sent status');
      }
    }

    if (guestDeliveryLogId) {
      try {
        const nowIso = new Date().toISOString();
        const { data: gLog } = await supabase
          .from('guest_delivery_logs')
          .select('payload')
          .eq('id', guestDeliveryLogId)
          .maybeSingle();
        await supabase
          .from('guest_delivery_logs')
          .update({
            status: 'DELIVERED',
            error_message: null,
            payload: { ...(gLog?.payload || {}), wa_message_id: waMessageId, delivered_at: nowIso },
          })
          .eq('id', guestDeliveryLogId);
        if (guestRegId) {
          await supabase
            .from('event_guest_registrations')
            .update({
              whatsapp_sent_at: nowIso,
              notification_status: 'SENT',
              updated_at: nowIso,
            })
            .eq('id', guestRegId);
        }
      } catch (gLogErr) {
        logger.warn({ gLogErr, guestDeliveryLogId }, 'Failed to update guest_delivery_logs sent status');
      }
    }
  } catch (dbWriteErr: unknown) {
    // DB write failed but message was already sent — log and continue.
    // The processor's status check in processQueueAction will not re-queue because
    // we still return { success: true } here.
    logger.error({ actionId: action.id, err: dbWriteErr }, '⚠️  ACID done-write threw unexpectedly. Message was sent.');
  }

  return { success: true, waMessageId };
}

// ─── Queue Drain Wrapper (calls the processor engine) ─────────────────────────
async function runQueueDrain(): Promise<void> {
  try {
    const { drainQueue } = await import('./src/queue-processor.js');

    // 1. Drain active authenticated sessions
    for (const wsId of activeSessions.keys()) {
      if (!wsId || wsId.trim() === '' || wsId === 'null' || wsId === 'undefined') continue;
      const sess = activeSessions.get(wsId);
      if (!sess?.sock?.user?.id) continue;
      await drainQueue(wsId, executeAction as any, 5);
    }

    // 2. Discover workspaces that have pending actions due but no active in-memory socket
    // (auto-revives sockets from disk so pending actions are never stuck indefinitely)
    const nowIso = new Date().toISOString();
    const { data: pendingWorkspaces } = await supabase
      .from('baileys_action_queue')
      .select('workspace_id')
      .eq('status', 'pending')
      .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`)
      .limit(10);

    if (pendingWorkspaces && pendingWorkspaces.length > 0) {
      const uniqueWs = Array.from(new Set(pendingWorkspaces.map((p: any) => p.workspace_id).filter(Boolean))) as string[];
      for (const targetWs of uniqueWs) {
        if (!activeSessions.has(targetWs) && hasDiskSession(targetWs)) {
          logger.info({ workspaceId: targetWs }, '🔌 Auto-restoring offline socket from disk for pending queue actions...');
          startBaileysSocket(false, targetWs).catch(() => {});
        }
      }
    }
  } catch (err: unknown) {
    logger.error({ err }, 'Queue drain error');
  }
}

async function runSweeper(): Promise<void> {
  try {
    const { sweepExpiredRetries } = await import('./src/queue-processor.js');
    for (const wsId of activeSessions.keys()) {
      if (!wsId || wsId.trim() === '' || wsId === 'null' || wsId === 'undefined') continue;
      const recovered = await sweepExpiredRetries(wsId);
      if (recovered > 0) logger.info({ wsId, recovered }, '🧹 Sweeper recovered stuck actions');
    }
  } catch (err: unknown) {
    logger.error({ err }, 'Sweeper error');
  }
}

// ─── Supabase Realtime: baileys_action_queue Listener ────────────────────────
// Triggers an immediate drain when a new action is inserted.
// No polling interval — Realtime drives instant actions;
// scheduleNextDelayedCheck() handles time-delayed nodes.
function startActionQueueListener(): void {
  logger.info('📡 Subscribing to baileys_action_queue realtime...');

  supabase
    .channel('baileys_worker_queue')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'baileys_action_queue',
      },
      async (payload) => {
        const action = payload.new as { id: string; status: string; action_type: string; next_retry_at?: string };
        if (action.status !== 'pending') return;

        // If this action has a future next_retry_at it's a delayed node — reschedule
        if (action.next_retry_at && new Date(action.next_retry_at) > new Date()) {
          logger.info(
            { actionId: action.id, type: action.action_type, next_retry_at: action.next_retry_at },
            '⏱  Delayed action inserted — rescheduling next check'
          );
          await scheduleNextDelayedCheck();
          return;
        }

        logger.info({ actionId: action.id, type: action.action_type }, '🎯 Realtime trigger — draining queue immediately');
        await runQueueDrain();
        // After drain, reschedule in case delayed actions remain
        await scheduleNextDelayedCheck();
      }
    )
    .subscribe((status) => {
      logger.info({ status }, '📡 baileys_action_queue realtime subscription status');
    });

  // Startup drain: catch any pending actions that arrived while worker was offline
  logger.info('📋 Running startup queue drain...');
  runQueueDrain().then(() => scheduleNextDelayedCheck());
}

// ─── Connection Timeout Monitor ──────────────────────────────────────────────
function startConnectingTimeout(wsId: string): void {
  clearConnectingTimeout(wsId);
  const timer = setTimeout(async () => {
    const { data: cur } = await supabase
      .from('baileys_sessions')
      .select('conn_state, creds_json, phone_number')
      .eq('workspace_id', wsId)
      .maybeSingle();

    if (hasDiskSession(wsId) || cur?.conn_state === 'open' || (cur?.creds_json && cur.creds_json !== 'null') || cur?.phone_number) {
      logger.info({ workspaceId: wsId }, '⏰ Watchdog: session already open, disk credentials exist, or creds saved — skipping force-reset.');
      return;
    }
    logger.warn({ workspaceId: wsId }, '⏰ QR pairing inactive for 120s — safely clearing unauthenticated in-memory socket (preserving disk credentials).');
    const sess = activeSessions.get(wsId);
    if (sess && !sess.sock?.user?.id) {
      try {
        (sess.sock.ev as any).removeAllListeners();
        sess.sock.end(undefined);
      } catch {}
      activeSessions.delete(wsId);
    }
  }, 120_000);

  const sess = activeSessions.get(wsId);
  if (sess) sess.connectingTimeoutTimer = timer;
}

function clearConnectingTimeout(wsId: string): void {
  const sess = activeSessions.get(wsId);
  if (sess?.connectingTimeoutTimer) {
    clearTimeout(sess.connectingTimeoutTimer);
    sess.connectingTimeoutTimer = undefined;
  }
}

// ─── Force Reset (shared between timeout handler and /force-reset endpoint) ──
async function initiateForceReset(targetWorkspaceId?: string): Promise<void> {
  const wsId = targetWorkspaceId || WORKSPACE_ID;
  const existing = activeSessions.get(wsId);
  if (existing) {
    if (existing.reconnectTimer) clearTimeout(existing.reconnectTimer);
    if (existing.connectingTimeoutTimer) clearTimeout(existing.connectingTimeoutTimer);
    try {
      (existing.sock.ev as any).removeAllListeners();
      existing.sock.end(undefined);
    } catch {}
    activeSessions.delete(wsId);
  }

  // Purge local disk session files for target workspace ONLY
  purgeSessionDir(wsId);

  // Update Supabase metadata ONLY (no heavy JSONs written to DB)
  await supabase
    .from('baileys_sessions')
    .update({
      conn_state: 'connecting',
      status: 'disconnected',
      qr_string: null,
      qr_expires_at: null,
      phone_number: null,
      creds_json: null,
      keys_json: null,
      updated_at: new Date().toISOString(),
    })
    .or(`workspace_id.eq.${wsId},user_id.eq.${wsId}`);

  startBaileysSocket(true, wsId).catch(err => {
    logger.error({ err, workspaceId: wsId }, 'Failed to start Baileys socket after force-reset');
  });
}

/**
 * Multi-Event Phone Number & Session State Sync Helper
 */
async function syncOpenSessionToDb(wsId: string, sock: any, authState?: any): Promise<void> {
  if (!wsId || wsId.trim() === '' || wsId === 'null' || wsId === 'undefined') return;

  let phoneNum: string | null = null;
  const rawJid = sock?.user?.id || (sock?.user as any)?.jid || (authState?.state?.creds as any)?.me?.id || (authState?.state?.creds as any)?.me?.jid;

  if (rawJid) {
    const match = String(rawJid).match(/^(\d+)/);
    if (match && match[1]) {
      phoneNum = match[1];
    }
  }

  if (!phoneNum) {
    phoneNum = 'Connected Device';
  }

  console.log(`[WA Sync] Extracted phone number: ${phoneNum} for workspace: ${wsId}`);

  try {
    const { error: dbErr } = await supabase.from('baileys_sessions').upsert({
      user_id: wsId,
      workspace_id: wsId,
      conn_state: 'open',
      status: 'open',
      phone_number: phoneNum,
      qr_string: null,
      qr_expires_at: null,
      last_connected: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'workspace_id' });

    if (dbErr) {
      console.error('[WA Sync DB Error]:', dbErr);
    }
  } catch (err) {
    console.error('[WA Sync Exception]:', err);
  }
}

const activeSocketStarts = new Map<string, Promise<void>>();

// ─── Main: Initialize Baileys Socket ─────────────────────────────────────────
async function startBaileysSocket(forceFresh = false, targetWorkspaceId?: string): Promise<void> {
  const wsId = targetWorkspaceId || WORKSPACE_ID;
  if (!wsId || wsId.trim() === '' || wsId === 'null' || wsId === 'undefined') {
    logger.warn('Skipping startBaileysSocket for empty or invalid workspaceId');
    return;
  }

  const existingStart = activeSocketStarts.get(wsId);
  if (existingStart && !forceFresh) {
    logger.info({ workspaceId: wsId }, '🔒 Concurrent startBaileysSocket in progress — reusing active promise');
    return existingStart;
  }

  const startPromise = (async () => {
    try {
      logger.info({ forceFresh, workspaceId: wsId }, '🚀 Starting Baileys socket for workspace...');

      const existing = activeSessions.get(wsId);
      if (existing) {
        if (existing.reconnectTimer) clearTimeout(existing.reconnectTimer);
        if (existing.connectingTimeoutTimer) clearTimeout(existing.connectingTimeoutTimer);
        try {
          (existing.sock.ev as any).removeAllListeners();
          existing.sock.end(undefined);
        } catch {}
        activeSessions.delete(wsId);
      }

      clearConnectingTimeout(wsId);

      if (forceFresh) {
        logger.info({ workspaceId: wsId }, '🔄 Force-fresh mode: purging local session dir and initializing fresh auth');
        purgeSessionDir(wsId);
        getSessionDir(wsId); // Guarantee directory re-creation immediately after purge
        await updateSessionState('connecting', { status: 'disconnected', phone_number: null, qr_string: null }, wsId);
      } else {
        getSessionDir(wsId); // Guarantee directory exists
      }

      const authState = await useSupabaseAuthState(supabase, wsId);
      const hasCredsMe = !forceFresh && !!(authState.state.creds as any)?.me?.id;

      if (!forceFresh) {
        logger.info({ workspaceId: wsId, hasCredsMe }, '🧠 Reconnect mode: loading file-based auth state from local disk');
        if (!hasCredsMe) {
          await updateSessionState('connecting', { status: 'disconnected', phone_number: null }, wsId);
        }
      }

  let { version } = await fetchLatestBaileysVersion().catch(() => ({ 
    version: [2, 3000, 1017531287] as [number, number, number], 
  }));

  const minVersion = [2, 3000, 1017531287];
  if (version[0] < minVersion[0] || (version[0] === minVersion[0] && version[1] < minVersion[1]) || (version[0] === minVersion[0] && version[1] === minVersion[1] && version[2] < minVersion[2])) {
    version = minVersion as [number, number, number];
  }

  const localSock = makeWASocket({
    version,
    logger: logger.child({ module: `baileys-${wsId.slice(0, 8)}` }),
    auth: authState.state,
    printQRInTerminal: false,
    generateHighQualityLinkPreview: true,
    keepAliveIntervalMs: 10_000,
    connectTimeoutMs: 60_000,
    defaultQueryTimeoutMs: 60_000,
    retryRequestDelayMs: 2500,
    markOnlineOnConnect: false,
    browser: ['Studio Core', 'Chrome', '1.0.0'] as [string, string, string],
    syncFullHistory: false,
  });

  const currentSess: WorkspaceSession = {
    wsId,
    sock: localSock,
    authState,
    lastQrTime: 0,
  };
  activeSessions.set(wsId, currentSess);

  localSock.ev.on('creds.update', async () => {
    try {
      await authState.saveCreds();
      const hasUser = !!localSock.user?.id;
      if (hasUser) {
        await syncOpenSessionToDb(wsId, localSock, authState);
      }
    } catch (err) {
      logger.error({ err, workspaceId: wsId }, 'Failed to save creds to disk');
    }
  });

  localSock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    console.log(`⚡ Connection state changed [${wsId.slice(0, 8)}]:`, connection || 'qr_event');
    logger.info({ update, workspaceId: wsId }, '🔌 Received connection update event');

    if (qr) {
      const isAlreadyPaired = !!localSock.user?.id;
      if (isAlreadyPaired) {
        logger.info({ workspaceId: wsId }, '🛡️ Guard: Ignoring residual QR event because session already has paired user credentials');
      } else {
        clearConnectingTimeout(wsId);
        startConnectingTimeout(wsId);

        // Always cache current QR in memory for instant zero-latency retrieval
        currentSess.currentQr = qr;
        currentSess.qrExpiresAt = Date.now() + 60_000;

        const now = Date.now();
        if (now - currentSess.lastQrTime > 5_000) {
          currentSess.lastQrTime = now;
          logger.info({ workspaceId: wsId }, '📱 Storing fresh QR code in database...');
          console.log(`📱 Storing fresh QR code for workspace ${wsId.slice(0, 8)}`);
          await dbWrite(
            supabase
              .from('baileys_sessions')
              .upsert({
                user_id: wsId,
                workspace_id: wsId,
                qr_string: qr,
                qr_expires_at: new Date(Date.now() + 60_000).toISOString(),
                conn_state: 'connecting',
                status: 'disconnected',
                phone_number: null,
                updated_at: new Date().toISOString(),
              }, { onConflict: 'workspace_id' }),
            `upsert-qr-${wsId}`
          );
        }
      }
    }

    if (connection === 'open' || (localSock.user?.id && connection !== 'close')) {
      currentSess.currentQr = null;
      currentSess.qrExpiresAt = undefined;
      clearConnectingTimeout(wsId);

      // Guarantee local disk save
      try {
        await authState.saveCreds();
      } catch {}

      await syncOpenSessionToDb(wsId, localSock, authState);

      // ── AUTO-SYNC ALL PARTICIPATING WHATSAPP GROUPS ON CONNECT ──
      // Whenever a user connects or reconnects, auto-discover and sync all their groups to baileys_chats
      // so their group names and group JIDs are instantly available in StudioCore without any error!
      setTimeout(async () => {
        try {
          logger.info({ workspaceId: wsId }, '🔄 Auto-fetching all participating WhatsApp groups on connect...');
          const groupMap = await localSock.groupFetchAllParticipating();
          const groups = Object.values(groupMap).map((g: any) => ({
            jid: g.id,
            display_name: g.subject || g.id.split('@')[0],
            participant_count: g.participants?.length ?? 0,
            is_group: true,
          }));

          const rows = groups.map((g: any) => ({
            workspace_id: wsId,
            jid: g.jid,
            display_name: g.display_name,
            metadata: { participant_count: g.participant_count ?? 0 },
            is_group: true,
            updated_at: new Date().toISOString(),
          }));

          if (rows.length > 0) {
            await supabase
              .from('baileys_chats')
              .upsert(rows, { onConflict: 'workspace_id, jid', ignoreDuplicates: false });
            logger.info({ count: rows.length, workspaceId: wsId }, '✅ Auto-synced WhatsApp groups into database successfully');
          }
        } catch (groupErr: any) {
          logger.warn({ err: groupErr?.message, workspaceId: wsId }, '⚠️ Auto group sync on connect skipped/delayed');
        }
      }, 3000);
    }

    if (connection === 'close') {
      clearConnectingTimeout(wsId);
      const error = lastDisconnect?.error as Boom;
      const statusCode = error?.output?.statusCode;
      const hasCredsMe = !!(authState.state.creds as any)?.me?.id;

      // If we have paired user creds on disk, auto-reconnect on transient drops (network drop, 515 restart required, 428, etc.)
      const isLoggedOutFromPhone = statusCode === DisconnectReason.loggedOut && !hasCredsMe;

      console.log(`🔌 Connection CLOSED [${wsId.slice(0, 8)}] — statusCode:`, statusCode, 'hasCredsMe:', hasCredsMe, 'isLoggedOutFromPhone:', isLoggedOutFromPhone);
      logger.error({ statusCode, isLoggedOutFromPhone, hasCredsMe, message: error?.message, lastDisconnect, workspaceId: wsId }, '🔌 Connection closed details');

      if (!isLoggedOutFromPhone) {
        logger.info({ statusCode, workspaceId: wsId, hasCredsMe }, '♻️ Non-logged-out disconnect — auto-reconnecting in 2s with local disk auth...');
        console.log(`♻️ Auto-reconnecting socket for workspace ${wsId} in 2s (preserving session)...`);

        if (currentSess.reconnectTimer) clearTimeout(currentSess.reconnectTimer);
        currentSess.reconnectTimer = setTimeout(() => startBaileysSocket(false, wsId), 2000);
        return;
      }

      // Explicit logout from WhatsApp mobile app (where creds were wiped/invalidated by phone unpair)
      logger.warn({ workspaceId: wsId, statusCode }, '🚪 WhatsApp session unlinked from device — cleaning in-memory socket');
      
      try {
        (localSock.ev as any).removeAllListeners();
        (localSock.ws as any)?.close();
      } catch {}

      if (currentSess.reconnectTimer) clearTimeout(currentSess.reconnectTimer);
      if (currentSess.connectingTimeoutTimer) clearTimeout(currentSess.connectingTimeoutTimer);
      activeSessions.delete(wsId);

      // NOTE: We do NOT call purgeSessionDir here to protect against false positives!
      // Disk purge is strictly reserved for explicit user-initiated Force Reset (/force-reset).

      await supabase
        .from('baileys_sessions')
        .update({
          conn_state: 'disconnected',
          status: 'disconnected',
          qr_string: null,
          qr_expires_at: null,
          updated_at: new Date().toISOString()
        })
        .or(`user_id.eq.${wsId},workspace_id.eq.${wsId}`);

      // NOTE: We do NOT auto-restart in forceFresh loop.
      // Sockets should only be spawned on user demand (e.g., viewing WhatsApp Web dashboard).
    }
  });

  localSock.ev.on('messages.upsert', async ({ messages, type }: { messages: any[]; type: string }) => {
    // CRITICAL DATA SAVER: Only process real-time notifications ('notify').
    // Completely ignore historical sync backfills ('append') which would flood the database with thousands of past messages.
    if (type !== 'notify') return;

    for (const msg of messages) {
      const chatJid = msg.key?.remoteJid;
      if (!chatJid || chatJid === 'status@broadcast') continue;

      const isOutbound = !!msg.key?.fromMe;
      const isGroup = chatJid.endsWith('@g.us');

      // If message is in a group, automatically ensure group exists and updates in baileys_chats
      if (isGroup) {
        const stubType = (msg as any).messageStubType;
        const stubParams = (msg as any).messageStubParameters || [];
        let newSubject = '';

        // Check if message is a group rename or create event
        if (stubParams && stubParams.length > 0) {
          // 21: GROUP_CHANGE_SUBJECT, 20: GROUP_CREATE
          if (stubType === 21 || stubType === 20 || String(stubType).includes('CHANGE_SUBJECT') || String(stubType).includes('CREATE')) {
            newSubject = stubParams[0];
          }
        }

        if (newSubject) {
          logger.info({ workspaceId: wsId, chatJid, newSubject }, '🔄 Real-time WhatsApp group rename detected via message stub');
          (supabase.from('baileys_chats') as any).upsert({
            workspace_id: wsId,
            jid: chatJid,
            display_name: newSubject,
            is_group: true,
            updated_at: new Date().toISOString(),
          }, {
            onConflict: 'workspace_id, jid',
            ignoreDuplicates: false,
          }).catch(() => {});
        } else {
          localSock.groupMetadata(chatJid).then((meta: any) => {
            if (meta?.subject) {
              (supabase.from('baileys_chats') as any).upsert({
                workspace_id: wsId,
                jid: chatJid,
                display_name: meta.subject || chatJid.split('@')[0],
                metadata: { participant_count: meta.participants?.length ?? 0 },
                is_group: true,
                updated_at: new Date().toISOString(),
              }, {
                onConflict: 'workspace_id, jid',
                ignoreDuplicates: false,
              }).catch(() => {});
            }
          }).catch(() => {});
        }

        // CRITICAL: Skip logging incoming group chatter to baileys_messages to prevent bloat
        if (!isOutbound) continue;
      }

      const text = msg.message?.conversation ?? 
                   msg.message?.extendedTextMessage?.text ?? 
                   msg.message?.imageMessage?.caption ?? 
                   (msg.message?.imageMessage ? '[image]' : msg.message?.documentMessage ? '[document]' : msg.message?.audioMessage ? '[audio]' : '[media]');
      
      const sentAt = new Date(Number(msg.messageTimestamp || Date.now() / 1000) * 1000).toISOString();

      logger.info({ workspaceId: wsId, chatJid, isOutbound, text }, `📩 WhatsApp message ${isOutbound ? 'OUTBOUND' : 'INBOUND'}`);

      // 1. Insert or update baileys_messages (CRM outbound delivery logs & 1-on-1 direct lead communications)
      try {
        await (supabase.from('baileys_messages') as any).upsert({
          workspace_id: wsId,
          wa_message_id: msg.key?.id,
          chat_jid: chatJid,
          direction: isOutbound ? 'outbound' : 'inbound',
          message_text: text,
          status: isOutbound ? 'sent' : 'read',
          sent_at: sentAt,
        }, { onConflict: 'workspace_id,wa_message_id' });
      } catch (err: any) {
        // Fallback to normal insert if onConflict is not configured on wa_message_id
        await (supabase.from('baileys_messages') as any).insert({
          workspace_id: wsId,
          wa_message_id: msg.key?.id,
          chat_jid: chatJid,
          direction: isOutbound ? 'outbound' : 'inbound',
          message_text: text,
          status: isOutbound ? 'sent' : 'read',
          sent_at: sentAt,
        });
      }

      // 2. If it's a group and outbound, update last message in baileys_chats
      if (isGroup && isOutbound) {
        try {
          await (supabase.from('baileys_chats') as any).upsert({
            workspace_id: wsId,
            jid: chatJid,
            is_group: true,
            last_message: text,
            last_message_at: sentAt,
            updated_at: new Date().toISOString(),
          }, { 
            onConflict: 'workspace_id, jid', 
            ignoreDuplicates: false 
          });
        } catch (_) {}
      }
    }
  });

  localSock.ev.on('messages.update', async (updates: any[]) => {
    for (const update of updates) {
      const waId = update.key?.id;
      const statusNum = update.update?.status;
      if (!waId) continue;

      let statusStr: string | null = null;
      if (statusNum === 2) statusStr = 'sent'; // SERVER_ACK (single tick)
      else if (statusNum === 3) statusStr = 'delivered'; // DELIVERY_ACK (double tick)
      else if (statusNum === 4) statusStr = 'read'; // READ (blue tick)
      else if (statusNum === 5) statusStr = 'played';

      logger.info({ workspaceId: wsId, waId, statusNum, statusStr }, '📬 WhatsApp message receipt status update');

      if (statusStr) {
        const updateData: any = { status: statusStr };
        if (statusStr === 'delivered') updateData.delivered_at = new Date().toISOString();
        if (statusStr === 'read') updateData.read_at = new Date().toISOString();

        try {
          await supabase
            .from('baileys_messages')
            .update(updateData)
            .eq('workspace_id', wsId)
            .eq('wa_message_id', waId);
        } catch (_) {}
      }
    }
  });

  // Listen for real-time group metadata updates (e.g. group name changed, new group created)
  localSock.ev.on('groups.update', async (groupUpdates: any[]) => {
    for (const update of groupUpdates) {
      if (!update.id) continue;
      const patch: any = {
        workspace_id: wsId,
        jid: update.id,
        is_group: true,
        updated_at: new Date().toISOString(),
      };
      if (update.subject) {
        patch.display_name = update.subject;
      }
      try {
        await (supabase.from('baileys_chats') as any).upsert(patch, {
          onConflict: 'workspace_id, jid',
          ignoreDuplicates: false,
        });
      } catch (_) {}
    }
  });

  localSock.ev.on('group-participants.update', async ({ id }: any) => {
    if (!id) return;
    try {
      const meta = await localSock.groupMetadata(id).catch(() => null);
      if (meta) {
        await (supabase.from('baileys_chats') as any).upsert({
          workspace_id: wsId,
          jid: id,
          display_name: meta.subject || id.split('@')[0],
          metadata: { participant_count: meta.participants?.length ?? 0 },
          is_group: true,
          updated_at: new Date().toISOString(),
        }, {
          onConflict: 'workspace_id, jid',
          ignoreDuplicates: false,
        });
      }
    } catch (_) {}
  });

  // Real-time listener for newly created or joined WhatsApp groups
  localSock.ev.on('groups.upsert', async (newGroups: any[]) => {
    for (const group of newGroups) {
      if (!group.id) continue;
      try {
        await (supabase.from('baileys_chats') as any).upsert({
          workspace_id: wsId,
          jid: group.id,
          display_name: group.subject || group.id.split('@')[0],
          metadata: { participant_count: group.participants?.length ?? 0 },
          is_group: true,
          updated_at: new Date().toISOString(),
        }, {
          onConflict: 'workspace_id, jid',
          ignoreDuplicates: false,
        });
        logger.info({ jid: group.id, subject: group.subject }, '✨ Realtime new WhatsApp group synced');
      } catch (_) {}
    }
  });

  // Real-time listener for chats upsert to catch group creations
  localSock.ev.on('chats.upsert', async (chats: any[]) => {
    for (const chat of chats) {
      if (!chat.id || !chat.id.endsWith('@g.us')) continue;
      try {
        await (supabase.from('baileys_chats') as any).upsert({
          workspace_id: wsId,
          jid: chat.id,
          display_name: chat.name || chat.subject || chat.id.split('@')[0],
          is_group: true,
          updated_at: new Date().toISOString(),
        }, {
          onConflict: 'workspace_id, jid',
          ignoreDuplicates: false,
        });
      } catch (_) {}
    }
  });

  // Real-time listener for chats update to catch group rename or updates
  localSock.ev.on('chats.update', async (chats: any[]) => {
    for (const chat of chats) {
      if (!chat.id || !chat.id.endsWith('@g.us')) continue;
      try {
        const patch: any = {
          workspace_id: wsId,
          jid: chat.id,
          is_group: true,
          updated_at: new Date().toISOString(),
        };
        if (chat.name || chat.subject) {
          patch.display_name = chat.name || chat.subject;
        }
        await (supabase.from('baileys_chats') as any).upsert(patch, {
          onConflict: 'workspace_id, jid',
          ignoreDuplicates: false,
        });
      } catch (_) {}
    }
  });

  // History sync listeners - ONLY preserve Groups for workflows; strictly ignore personal chats and contacts
  localSock.ev.on('messaging-history.set' as any, async ({ chats: histChats }: any) => {
    try {
      if (histChats && histChats.length > 0) {
        const groupRows = histChats
          .filter((c: any) => c.id?.endsWith('@g.us'))
          .map((c: any) => ({
            workspace_id: wsId,
            jid: c.id,
            display_name: c.name || c.subject || c.id.split('@')[0],
            unread_count: 0,
            is_group: true,
            updated_at: new Date().toISOString(),
          }));

        if (groupRows.length > 0) {
          await (supabase.from('baileys_chats') as any).upsert(groupRows, {
            onConflict: 'workspace_id, jid',
            ignoreDuplicates: false,
          });
          logger.info({ count: groupRows.length, workspaceId: wsId }, '✅ Synced WhatsApp groups from history');
        }
      }
    } catch (_) {}
  });

  localSock.ev.on('contacts.set' as any, async () => {
    // No-op: Do not dump user personal contacts into database
  });
    } finally {
      activeSocketStarts.delete(wsId);
    }
  })();

  activeSocketStarts.set(wsId, startPromise);
  return startPromise;
}

function getRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
    });
    req.on('end', () => {
      resolve(body);
    });
    req.on('error', err => {
      reject(err);
    });
  });
}

// ─── Health Check & API Bridge HTTP Server ───────────────────────────────────
let healthServer: http.Server | null = null;

function startHealthServer(): http.Server {
  const server = http.createServer(async (req, res) => {
    // ── CORS Headers ────────────────────────────────────────────────────────
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Content-Type', 'application/json');

    // Handle CORS preflight
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      const parsedUrl = new URL(req.url ?? '', `http://localhost:${PORT}`);

      if (req.method === 'GET' && parsedUrl.pathname === '/health') {
        const targetWs = parsedUrl.searchParams.get('workspace_id') || WORKSPACE_ID;
        if (!targetWs || targetWs === 'null' || targetWs === 'undefined') {
          res.writeHead(200);
          res.end(JSON.stringify({ status: 'ok', worker: 'baileys', active_sessions_count: activeSessions.size }));
          return;
        }

        const { data } = await supabase
          .from('baileys_sessions')
          .select('conn_state, phone_number, qr_string, last_connected')
          .or(`workspace_id.eq.${targetWs},user_id.eq.${targetWs}`)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        let sess = activeSessions.get(targetWs);

        // If not in memory but disk session exists, auto-restore socket into memory in background!
        if ((!sess || !(sess.sock as any)?.user?.id) && hasDiskSession(targetWs)) {
          startBaileysSocket(false, targetWs).catch(() => {});
          sess = activeSessions.get(targetWs);
        }

        const socketAlive = !!sess?.sock;
        const socketReadyState = (sess?.sock as any)?.ws?.readyState;
        const socketAuthenticated = !!(sess?.sock as any)?.user?.id;
        const socketConnState = socketAuthenticated ? 'open' : (socketReadyState === 1 ? 'connecting' : (socketAlive ? 'connecting' : 'disconnected'));

        const authenticatedPhone = (sess?.sock as any)?.user?.id ? (sess?.sock as any).user.id.split(':')[0].replace(/\D/g, '') : null;
        const effectivePhone = authenticatedPhone || data?.phone_number || null;
        const isEffectiveConnected = socketAuthenticated || (data?.conn_state === 'open' && !!data?.phone_number);

        res.writeHead(200);
        res.end(JSON.stringify({
          status: 'ok',
          worker: 'baileys',
          workspace_id: targetWs,
          active_sessions_count: activeSessions.size,
          socket: socketAlive ? 'alive' : 'null',
          socket_conn_state: isEffectiveConnected ? 'open' : socketConnState,
          socket_authenticated: isEffectiveConnected,
          phone_number: effectivePhone,
          qr: sess?.currentQr || data?.qr_string || null,
          qr_string: sess?.currentQr || data?.qr_string || null,
          session: data,
        }));
        return;
      }

      if (req.method === 'GET' && parsedUrl.pathname === '/qr') {
        const targetWs = parsedUrl.searchParams.get('workspace_id') || WORKSPACE_ID;
        const sess = activeSessions.get(targetWs);
        const qr = sess?.currentQr || null;
        res.writeHead(200);
        res.end(JSON.stringify({
          success: true,
          workspace_id: targetWs,
          qr: qr,
          qr_string: qr,
          conn_state: sess?.sock?.user?.id ? 'open' : (qr ? 'connecting' : 'disconnected'),
        }));
        return;
      }

      if (req.method === 'GET' && parsedUrl.pathname === '/check-phone') {
        const targetWs = parsedUrl.searchParams.get('workspace_id') || WORKSPACE_ID;
        const phone = parsedUrl.searchParams.get('phone');
        if (!phone) {
          res.writeHead(400);
          res.end(JSON.stringify({ error: 'Missing phone' }));
          return;
        }
        try {
          const targetSock = await getWorkspaceSocket(targetWs);
          const jid = normalizeRecipientJid(phone);
          await verifyWhatsAppRecipient(targetSock, jid);
          res.writeHead(200);
          res.end(JSON.stringify({ phone, jid, exists: true, results: [{ jid, exists: true }] }));
        } catch (checkErr: any) {
          if (checkErr?.message === 'Phone number is not registered on WhatsApp') {
            const jid = normalizeRecipientJid(phone);
            res.writeHead(200);
            res.end(JSON.stringify({ phone, jid, exists: false, results: [] }));
            return;
          }
          res.writeHead(500);
          res.end(JSON.stringify({ error: checkErr.message }));
        }
        return;
      }

      if (req.method === 'POST' && parsedUrl.pathname === '/trigger') {
        logger.info('Manual trigger hit — executing queue drain & scheduling delayed checks');
        runQueueDrain()
          .then(() => scheduleNextDelayedCheck())
          .catch(err => logger.error({ err }, 'Manual trigger queue drain error'));
        res.writeHead(200);
        res.end(JSON.stringify({ success: true, message: 'Queue drain triggered.' }));
        return;
      }

      if (req.method === 'POST' && parsedUrl.pathname === '/init-qr') {
        const qsWorkspace = parsedUrl.searchParams.get('workspace_id') || WORKSPACE_ID;
        const forceFresh = parsedUrl.searchParams.get('force') === 'true' || parsedUrl.searchParams.get('force_fresh') === 'true';
        const sess = activeSessions.get(qsWorkspace);
        const now = Date.now();

        // 1. If already connected in memory:
        if (!forceFresh && sess?.sock && (sess.sock as any).user && (sess.sock as any).user.id) {
          const p = (sess.sock as any).user.id.split(':')[0].replace(/\D/g, '');
          logger.info({ workspace_id: qsWorkspace }, 'Session is ALREADY CONNECTED! Skipping reset on /init-qr.');
          res.writeHead(200);
          res.end(JSON.stringify({ success: true, isConnected: true, phone: p, message: `Workspace ${qsWorkspace} is already connected.` }));
          return;
        }

        // 2. If disk credentials exist and not forceFresh, restore socket instead of throwing it away!
        if (!forceFresh && hasDiskSession(qsWorkspace)) {
          logger.info({ workspace_id: qsWorkspace }, 'Disk credentials exist — restoring existing session instead of new QR');
          startBaileysSocket(false, qsWorkspace).catch(() => {});
          res.writeHead(200);
          res.end(JSON.stringify({ success: true, restoring: true, message: `Restoring existing session for ${qsWorkspace}.` }));
          return;
        }

        // 3. If DB already has open session with phone number:
        const { data: dbSess } = await supabase
          .from('baileys_sessions')
          .select('conn_state, status, phone_number, qr_string, updated_at')
          .or(`workspace_id.eq.${qsWorkspace},user_id.eq.${qsWorkspace}`)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!forceFresh && dbSess?.conn_state === 'open' && dbSess?.phone_number) {
          logger.info({ workspace_id: qsWorkspace }, 'DB shows session open — skipping force-reset.');
          startBaileysSocket(false, qsWorkspace).catch(() => {});
          res.writeHead(200);
          res.end(JSON.stringify({ success: true, isConnected: true, phone: dbSess.phone_number }));
          return;
        }

        // 4. Debounce if valid QR already exists
        const validMemoryQr = !!(sess?.currentQr && sess?.qrExpiresAt && (sess.qrExpiresAt > now));
        const validDbQr = !!(dbSess?.qr_string && dbSess?.updated_at && (now - new Date(dbSess.updated_at).getTime() < 30_000));

        if (!forceFresh && (validMemoryQr || validDbQr)) {
          const existingQr = sess?.currentQr || dbSess?.qr_string;
          logger.info({ workspace_id: qsWorkspace }, '⏳ Active QR pairing in progress with valid QR — Returning current QR on /init-qr.');
          res.writeHead(200);
          res.end(JSON.stringify({ success: true, qr: existingQr, qr_string: existingQr, message: `Active QR pairing in progress.` }));
          return;
        }

        // 5. If forceFresh explicitly requested, perform hard reset. Otherwise preserve credentials and start pairing socket.
        if (forceFresh) {
          logger.info({ workspace_id: qsWorkspace }, '🚀 Starting clean Baileys socket for fresh QR pairing (hard reset requested)...');
          await initiateForceReset(qsWorkspace);
        } else {
          logger.info({ workspace_id: qsWorkspace }, '🚀 Starting Baileys socket for QR pairing (preserving credentials)...');
          startBaileysSocket(false, qsWorkspace).catch(err => {
            logger.error({ err, workspaceId: qsWorkspace }, 'Failed to start socket on /init-qr');
          });
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, message: `Pairing flow initialized for ${qsWorkspace}. QR code is being generated.` }));
        return;
      }

      if (req.method === 'POST' && parsedUrl.pathname === '/force-reset') {
        const qsWorkspace = parsedUrl.searchParams.get('workspace_id') || WORKSPACE_ID;
        logger.info({ workspace_id: qsWorkspace }, '🔴 Hard force-reset requested for workspace...');
        await initiateForceReset(qsWorkspace);
        res.writeHead(200);
        res.end(JSON.stringify({ success: true, message: `Hard reset complete for ${qsWorkspace}. Fresh QR will be generated in 1s.` }));
        return;
      }
      if (req.method === 'POST' && parsedUrl.pathname === '/send') {
        const bodyStr = await getRequestBody(req);
        const payload = JSON.parse(bodyStr);
        let targetWsId = payload.workspace_id || payload.workspaceId || payload.user_id || payload.userId || WORKSPACE_ID;

        if (!targetWsId || targetWsId.trim() === '' || targetWsId === 'null' || targetWsId === 'undefined') {
          console.error(`[Workflow Trigger Error] Missing user_id/workspace_id in payload for /send request (Contact: ${payload.to || payload.jid || 'unknown'}, Step ID: ${payload.step_id || payload.stepId || 'N/A'})`);
          logger.error({ payload }, '[Workflow Trigger Error] Missing user_id/workspace_id in payload');
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: `[Workflow Trigger Error] Missing user_id/workspace_id in payload: ${targetWsId}` }));
          return;
        }

        let targetSock: ReturnType<typeof makeWASocket>;
        try {
          targetSock = await getWorkspaceSocket(targetWsId);
        } catch (sockErr: any) {
          logger.warn({ err: sockErr?.message, workspaceId: targetWsId }, '⚠️ /send: Socket not connected');
          res.writeHead(400);
          res.end(JSON.stringify({ 
            success: false, 
            error: sockErr?.message || 'WhatsApp is not connected. Please scan the QR code in WhatsApp Web Integration before sending messages.' 
          }));
          return;
        }

        if (!targetSock?.user?.id) {
          res.writeHead(400);
          res.end(JSON.stringify({ 
            success: false, 
            error: 'WhatsApp is not connected. Please scan the QR code in WhatsApp Web Integration before sending messages.' 
          }));
          return;
        }

        // ── Intercept: if rawButtons/buttons are present, force 'buttons' route ──
        if (Array.isArray(payload.rawButtons) && payload.rawButtons.length > 0) {
          payload.type = 'buttons';
        }
        if (Array.isArray(payload.buttons) && payload.buttons.length > 0) {
          payload.type = 'buttons';
        }

        const to = payload.to || payload.jid;
        const type = payload.type;
        const text = payload.text;
        const mediaUrl = payload.mediaUrl;
        const caption = payload.caption;
        const mimeType = payload.mimeType;
        const pollOptions = payload.pollOptions;
        const pollSelectableCount = payload.pollSelectableCount;

        if (!to) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Missing field: to or jid' }));
          return;
        }

        let waMessageId: string | null = null;
        let jid = to;

        // ── Pre-flight recipient normalization & message-context USync device check ──
        if (typeof jid === 'string' && !jid.endsWith('@g.us')) {
          try {
            jid = await verifyWhatsAppRecipient(targetSock, jid);
          } catch (checkErr: any) {
            if (
              checkErr?.message === 'Phone number is not registered on WhatsApp' ||
              String(checkErr?.message || '').startsWith('Invalid phone number')
            ) {
              logger.warn({ jid, err: checkErr.message }, `⚠️ ${checkErr.message}`);
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: checkErr.message }));
              return;
            }
            logger.warn({ err: checkErr?.message, jid }, 'Recipient verification soft-error (will proceed with send)');
            jid = normalizeRecipientJid(jid) || jid;
          }
        }

        switch (type) {
          case 'text':
            if (!text) throw new Error('Missing: text');
            waMessageId = await sendTextMessage(jid, text, targetWsId);
            break;
          case 'image':
          case 'video':
          case 'audio':
          case 'document':
            if (!mediaUrl || !mimeType) throw new Error('Missing: mediaUrl, mimeType');
            waMessageId = await sendMediaMessage(jid, mediaUrl, caption ?? '', mimeType, targetWsId);
            break;
          case 'poll': {
            if (!text) throw new Error('Missing: text (poll name)');
            const rawOpts = pollOptions || payload.options || [];
            const cleanOpts: string[] = (Array.isArray(rawOpts) ? rawOpts : [])
              .map((o: any) => typeof o === 'string' ? o.trim() : (o?.text || o?.value || o?.option || '').trim())
              .filter((s: string) => s.length > 0);

            if (cleanOpts.length < 2) {
              if (cleanOpts.length === 1) cleanOpts.push('No / Other');
              else cleanOpts.push('Yes', 'No');
            }

            const safeSelectableCount = Math.min(
              Math.max(1, pollSelectableCount || 1),
              cleanOpts.length
            );

            try {
              const pollResult = await targetSock.sendMessage(jid, {
                poll: {
                  name: text,
                  values: cleanOpts,
                  selectableCount: safeSelectableCount
                }
              });
              waMessageId = pollResult?.key?.id ?? null;
            } catch (pollErr: any) {
              logger.warn({ err: pollErr?.message }, '⚠️ /send Poll dispatch failed, falling back to clean text dispatch');
              const textPoll = `${text}\n\n` + cleanOpts.map((opt, i) => `${i + 1}. ${opt}`).join('\n');
              const textRes = await targetSock.sendMessage(jid, { text: textPoll });
              waMessageId = textRes?.key?.id ?? null;
            }
            break;
          }
          case 'buttons': {
            const rawButtons = payload.rawButtons || payload.buttons || [];
            const footer = payload.footer || '';
            const buttonsList = rawButtons || [];

            const actionBlocks = buttonsList.map((btn: any) => {
              if (btn.type === 'cta_url' || btn.type === 'url') {
                return `🌐 *${btn.text}*\n👉 ${btn.value}`;
              }
              if (btn.type === 'cta_call' || btn.type === 'phone' || btn.type === 'call') {
                const cleanPhone = String(btn.value || '').replace(/[^0-9+]/g, '');
                return `📞 *${btn.text}*\n👉 tel:${cleanPhone}`;
              }
              return `⚡ *[ ${String(btn.text || '').toUpperCase()} ]*`;
            }).join('\n\n');

            const cardMessage = `${text || ''}\n\n━━━━━━━━━━━━━━━━━━━━\n${actionBlocks}\n━━━━━━━━━━━━━━━━━━━━${footer ? `\n_${footer}_` : ''}`;

            if (mediaUrl && typeof mediaUrl === 'string' && mediaUrl.trim() !== '' && mediaUrl !== 'null') {
              const detectedMime = mimeType || detectMimeTypeFromUrl(mediaUrl);
              logger.info({ jid, mediaUrl: mediaUrl.slice(0, 80), detectedMime }, '📤 Sending action card message WITH media attachment');
              waMessageId = await sendMediaMessage(jid, mediaUrl, cardMessage, detectedMime, targetWsId);
            } else {
              const sentResult = await targetSock.sendMessage(jid, {
                text: cardMessage
              });
              logger.info({ jid, id: sentResult?.key?.id }, '✅ Action card message delivered');
              waMessageId = sentResult?.key?.id ?? null;
            }
            break;
          }
          default:
            throw new Error(`Unsupported type: ${type}`);
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, waMessageId, messageId: waMessageId }));
        return;
      }

      if (req.method === 'POST' && parsedUrl.pathname === '/fetch-groups') {
        const bodyStr = await getRequestBody(req).catch(() => '{}');
        const payload = JSON.parse(bodyStr || '{}');
        let targetWsId = payload.workspace_id || payload.workspaceId || parsedUrl.searchParams.get('workspace_id') || WORKSPACE_ID;

        if (!targetWsId || targetWsId.trim() === '' || targetWsId === 'null' || targetWsId === 'undefined') {
          if (activeSessions.size > 0) {
            targetWsId = Array.from(activeSessions.keys())[0];
          }
        }

        logger.info({ workspaceId: targetWsId }, 'Fetch groups requested');

        let groups: any[] = [];

        try {
          const targetSock = await getWorkspaceSocket(targetWsId);
          const groupMap = await targetSock.groupFetchAllParticipating();
          groups = Object.values(groupMap).map((g: any) => ({
            jid: g.id,
            display_name: g.subject || g.id.split('@')[0],
            participant_count: g.participants?.length ?? 0,
            is_group: true,
          }));

          const rows = groups.map((g: any) => ({
            workspace_id: targetWsId || WORKSPACE_ID,
            jid: g.jid,
            display_name: g.display_name,
            metadata: { participant_count: g.participant_count ?? 0 },
            is_group: true,
            updated_at: new Date().toISOString(),
          }));

          if (rows.length > 0) {
            await supabase
              .from('baileys_chats')
              .upsert(rows, { onConflict: 'workspace_id, jid', ignoreDuplicates: false });
          }

          logger.info({ count: groups.length, workspaceId: targetWsId }, '✅ Groups fetched and synced');
          res.writeHead(200);
          res.end(JSON.stringify({ success: true, groups }));
          return;
        } catch (sockErr: any) {
          logger.warn({ err: sockErr?.message, workspaceId: targetWsId }, '⚠️ Live groupFetchAllParticipating failed/rate-limited, reading from baileys_chats cache...');

          // Fallback to cached groups from database
          try {
            let dbQuery = supabase
              .from('baileys_chats')
              .select('jid, display_name, metadata, is_group')
              .eq('is_group', true)
              .limit(5000);

            if (targetWsId && targetWsId !== '00000000-0000-0000-0000-000000000000') {
              dbQuery = dbQuery.or(`workspace_id.eq.${targetWsId},workspace_id.is.null`);
            }

            const { data: dbGroups } = await dbQuery.order('display_name', { ascending: true });

            if (dbGroups && dbGroups.length > 0) {
              const mapped = dbGroups.map((g: any) => ({
                jid: g.jid,
                display_name: g.display_name || g.jid.split('@')[0],
                participant_count: g.metadata?.participant_count ?? 0,
                is_group: true,
              }));
              res.writeHead(200);
              res.end(JSON.stringify({ success: true, groups: mapped, cached: true }));
              return;
            }
          } catch (_) {}

          res.writeHead(200);
          res.end(JSON.stringify({ 
            success: true, 
            groups: [],
            warning: sockErr?.message || 'Rate limit in effect, try again shortly.' 
          }));
          return;
        }
      }

      if (req.method === 'POST' && parsedUrl.pathname === '/send-group-alert') {
        const bodyStr = await getRequestBody(req);
        const payload = JSON.parse(bodyStr);
        const targetWsId = payload.workspace_id || payload.workspaceId || WORKSPACE_ID;

        logger.info({ payload, workspaceId: targetWsId }, 'Received send-group-alert request');

        const { groupId, leadData, templateStr } = payload;
        if (!groupId || !templateStr) {
          res.writeHead(400);
          res.end(JSON.stringify({ success: false, error: 'Missing required fields: groupId, templateStr' }));
          return;
        }

        try {
          const waMessageId = await sendGroupAlert(groupId, leadData || {}, templateStr, targetWsId);
          res.writeHead(200);
          res.end(JSON.stringify({ success: true, waMessageId }));
        } catch (err: any) {
          res.writeHead(500);
          res.end(JSON.stringify({ success: false, error: err.message }));
        }
        return;
      }

      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not Found' }));

    } catch (err: any) {
      logger.error({ err }, 'Error handling server request');
      res.writeHead(500);
      res.end(JSON.stringify({ success: false, error: err.message || 'Internal Server Error' }));
    }
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      logger.fatal({ port: PORT }, `🔴 Port ${PORT} is already in use. Is another baileys-worker running?`);
      logger.fatal('Run: pm2 delete baileys-worker && pm2 start ecosystem.config.js');
      process.exit(1);
    } else {
      logger.error({ err }, '🔴 Health server encountered an error');
    }
  });

  server.on('listening', () => {
    logger.info({ port: PORT }, `🌐 Health server running on port ${PORT}`);
  });

  // Single attempt to bind — fail fast instead of looping
  try {
    server.listen(PORT);
  } catch (listenErr: any) {
    logger.fatal({ port: PORT, err: listenErr.message }, '🔴 Failed to bind health server');
    process.exit(1);
  }

  return server;
}

// ─── Dynamic Delayed-Check Scheduler ─────────────────────────────────────────
// Replaces the 5-second setInterval. Queries the earliest pending action whose
// next_retry_at has not yet passed, then sets a single setTimeout to fire
// exactly when that window opens. Eliminates constant polling egress.
let delayedCheckTimer: ReturnType<typeof setTimeout> | null = null;

async function scheduleNextDelayedCheck(): Promise<void> {
  if (delayedCheckTimer) {
    clearTimeout(delayedCheckTimer);
    delayedCheckTimer = null;
  }

  try {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const candidateWsIds = new Set<string>();
    for (const wsId of activeSessions.keys()) {
      if (uuidRegex.test(wsId)) candidateWsIds.add(wsId);
    }
    if (WORKSPACE_ID && uuidRegex.test(WORKSPACE_ID)) {
      candidateWsIds.add(WORKSPACE_ID);
    }
    const activeWsIds = Array.from(candidateWsIds);

    if (activeWsIds.length === 0) {
      delayedCheckTimer = setTimeout(async () => {
        delayedCheckTimer = null;
        await scheduleNextDelayedCheck();
      }, 10_000);
      return;
    }

    const now = new Date().toISOString();

    // 1. DRAIN OVERDUE/DUE ACTIONS FIRST: Check if any pending action is due now or in the past
    const { data: overdueAction } = await supabase
      .from('baileys_action_queue')
      .select('id')
      .in('workspace_id', activeWsIds)
      .eq('status', 'pending')
      .or(`next_retry_at.is.null,next_retry_at.lte.${now}`)
      .limit(1)
      .maybeSingle();

    if (overdueAction) {
      logger.info('⚡ Overdue or immediate pending action found — draining queue now');
      await runQueueDrain().catch(err => logger.error({ err }, 'Queue drain error'));
    }

    // 2. Query for next future action across all active workspaces
    const { data: nextAction } = await supabase
      .from('baileys_action_queue')
      .select('next_retry_at')
      .in('workspace_id', activeWsIds)
      .eq('status', 'pending')
      .not('next_retry_at', 'is', null)
      .gt('next_retry_at', new Date().toISOString())
      .order('next_retry_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (nextAction?.next_retry_at) {
      const fireAt = new Date(nextAction.next_retry_at).getTime();
      const delayMs = Math.max(fireAt - Date.now(), 500); // at least 500ms
      logger.info({ delayMs, fireAt: nextAction.next_retry_at }, '⏱  Scheduling next delayed queue drain');
      delayedCheckTimer = setTimeout(async () => {
        delayedCheckTimer = null;
        await runQueueDrain().catch(err => logger.error({ err }, 'Delayed drain error'));
        await scheduleNextDelayedCheck();
      }, delayMs);
    } else {
      // Safety net: check again in 10 seconds
      delayedCheckTimer = setTimeout(async () => {
        delayedCheckTimer = null;
        await scheduleNextDelayedCheck();
      }, 10_000);
    }
  } catch (err) {
    logger.error({ err }, 'scheduleNextDelayedCheck error — retrying in 10s');
    delayedCheckTimer = setTimeout(() => {
      delayedCheckTimer = null;
      scheduleNextDelayedCheck();
    }, 10_000);
  }
}

// ─── triggerWorkflowsForLead ──────────────────────────────────────────────────
// Maps a newly inserted lead's source field → trigger_type and fires all
// matching enabled custom_workflows for that workspace.
async function triggerWorkflowsForLead(
  lead: Record<string, unknown>,
  workspaceId: string
): Promise<void> {
  try {
    const source = String(lead.source || 'manual').toLowerCase();

    // Map raw lead source → workflow trigger_type
    let triggerType: string;
    if (source === 'facebook' || source === 'meta' || source === 'facebook_lead') {
      triggerType = 'facebook_lead';
    } else if (source === 'google_sheets' || source === 'sheets') {
      triggerType = 'facebook_lead'; // Sheets leads re-use the same pipeline trigger
    } else if (source === 'webhook' || source === 'website' || source === 'wordpress') {
      triggerType = 'webhook';
    } else if (source === 'manual' || source === 'crm') {
      triggerType = 'crm_entry';
    } else {
      triggerType = 'crm_entry'; // default
    }

    // Fetch all enabled workflows matching this workspace + trigger
    const { data: workflows, error } = await supabase
      .from('custom_workflows')
      .select('id, name, trigger_type, trigger_config, steps')
      .eq('workspace_id', workspaceId)
      .eq('is_enabled', true)
      .eq('trigger_type', triggerType);

    if (error) {
      logger.error({ err: error.message, workspaceId, triggerType }, 'triggerWorkflowsForLead: DB query error');
      return;
    }

    if (!workflows || workflows.length === 0) {
      logger.debug({ workspaceId, triggerType, leadId: lead.id }, 'No matching workflows for lead trigger');
      return;
    }

    logger.info(
      { count: workflows.length, triggerType, leadId: lead.id, workspaceId },
      '⚡ Triggering custom workflows for new lead'
    );

    // Fire each workflow asynchronously without blocking the Realtime callback
    for (const wf of workflows) {
      (async () => {
        try {
          // Import the workflow engine dynamically (avoids circular dependency)
          const enginePath = '../src/lib/workflow-engine.js';
          const { executeWorkflow } = await import(enginePath);

          await executeWorkflow(
            supabase,
            {
              id: wf.id,
              workspace_id: workspaceId,
              name: wf.name,
              trigger_type: wf.trigger_type,
              trigger_config: wf.trigger_config || {},
              steps: wf.steps || [],
              is_enabled: true,
            },
            triggerType as any,
            lead // trigger payload
          );

          // Bump run stats
          await supabase.rpc('rpc_bump_workflow_run_stats', {
            p_workflow_id: wf.id,
            p_status: 'success',
          });

          logger.info({ workflowId: wf.id, workflowName: wf.name }, '✅ Workflow executed successfully');
        } catch (wfErr: unknown) {
          const errMsg = wfErr instanceof Error ? wfErr.message : String(wfErr);
          logger.error({ workflowId: wf.id, err: errMsg }, '❌ Workflow execution failed');

          // Bump failed stat
          try {
            await supabase.rpc('rpc_bump_workflow_run_stats', {
              p_workflow_id: wf.id,
              p_status: 'failed',
            });
          } catch {}
        }
      })();
    }
  } catch (err: unknown) {
    logger.error({ err }, 'triggerWorkflowsForLead: unexpected error');
  }
}

// ─── Supabase Realtime: Leads INSERT Listener ────────────────────────────────
// Subscribes to INSERT events on the `leads` table.
// The moment a new lead lands (from Facebook webhook, manual CRM entry, or Google Sheets
// ingestion), this fires triggerWorkflowsForLead immediately — zero polling.
function startLeadsRealtimeListener(): void {
  logger.info('📡 Subscribing to leads table realtime (INSERT)...');

  supabase
    .channel('leads_ingestion_pipeline')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'leads',
      },
      async (payload) => {
        const lead = payload.new as Record<string, unknown>;
        const leadWsId = (lead.workspace_id as string) || WORKSPACE_ID;
        logger.info(
          { leadId: lead.id, source: lead.source, name: lead.name, workspaceId: leadWsId },
          '🎯 Realtime: new lead inserted — triggering workflows'
        );
        await triggerWorkflowsForLead(lead, leadWsId);

        // Asynchronously trigger Google Contacts Ingest Sync
        (async () => {
          try {
            const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
            const syncRes = await fetch(`${appUrl}/api/workflows/google-contacts/sync-lead`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ leadId: lead.id, workspaceId: leadWsId }),
            });
            if (syncRes.ok) {
              const resData = await syncRes.json();
              logger.info({ leadId: lead.id, resData }, 'Google Contacts sync triggered successfully.');
            } else {
              const errText = await syncRes.text();
              logger.warn({ leadId: lead.id, error: errText }, 'Google Contacts sync trigger response error.');
            }
          } catch (e: any) {
            logger.error({ leadId: lead.id, error: e.message }, 'Error triggering Google Contacts sync.');
          }
        })();
      }
    )
    .subscribe((status) => {
      logger.info({ status }, '📡 Leads realtime subscription status');
    });
}

// ─── Google Sheets Background Watcher ────────────────────────────────────────
// Polls every 60 seconds across all Google-connected workspaces.
// Detects newly appended rows (beyond the last known row count stored in
// integration_credentials.config.last_row_count), maps column headers to lead
// fields, and inserts new leads to kick off the realtime workflow pipeline.
async function runGoogleSheetsWatchCycle(): Promise<void> {
  try {
    // Fetch all google integrations that have a spreadsheet config
    const { data: integrations, error } = await supabase
      .from('integration_credentials')
      .select('user_id, access_token, refresh_token, config')
      .eq('provider', 'google')
      .eq('status', 'connected');

    if (error) {
      if (error.message?.includes('schema cache')) {
        logger.debug('integration_credentials not in schema cache — skipping Google Sheets watch');
        return;
      }
      logger.error({ err: error.message }, 'Google Sheets watcher: DB query error');
      return;
    }

    if (!integrations || integrations.length === 0) return;

    for (const integration of integrations) {
      const config = (integration.config as Record<string, any>) || {};
      if (!integration.access_token) continue;

      const activeSheetsList = config.active_sheets || {};
      const sheetsList = config.sheets || {};
      const activeSheets: { 
        spreadsheet_id: string; 
        name: string; 
        mappings: Record<string, string>; 
        last_row_count: number;
        composite_key?: string;
      }[] = [];

      if (Object.keys(activeSheetsList).length > 0) {
        Object.entries(activeSheetsList).forEach(([key, sheet]: [string, any]) => {
          if (sheet.enabled && sheet.sheet_name) {
            activeSheets.push({
              spreadsheet_id: sheet.spreadsheet_id || config.spreadsheet_id || '',
              name: sheet.sheet_name,
              mappings: sheet.mappings || { name: 'name', phone: 'phone', email: 'email' },
              last_row_count: sheet.last_row_count || 1,
              composite_key: key
            });
          }
        });
      } else if (Object.keys(sheetsList).length > 0) {
        Object.entries(sheetsList).forEach(([title, sheet]: [string, any]) => {
          if (sheet.enabled) {
            activeSheets.push({
              spreadsheet_id: config.spreadsheet_id || '',
              name: title,
              mappings: sheet.mappings || { name: 'name', phone: 'phone', email: 'email' },
              last_row_count: sheet.last_row_count || 1
            });
          }
        });
      } else if (config.spreadsheet_id) {
        // Fallback to legacy single sheet
        const sheetName = config.sheet_name || 'Sheet1';
        const lastRowCount = config.last_row_count || 1;
        activeSheets.push({
          spreadsheet_id: config.spreadsheet_id,
          name: sheetName,
          mappings: { name: 'name', phone: 'phone', email: 'email' },
          last_row_count: lastRowCount
        });
      }

      for (const activeSheet of activeSheets) {
        if (!activeSheet.spreadsheet_id) continue;
        try {
          // Fetch the spreadsheet values using correct spreadsheet ID
          const sheetsUrl = `https://sheets.googleapis.com/v4/spreadsheets/${activeSheet.spreadsheet_id}/values/${encodeURIComponent(activeSheet.name)}`;
          const res = await fetch(sheetsUrl, {
            headers: { Authorization: `Bearer ${integration.access_token}` },
          });

          if (!res.ok) {
            logger.warn(
              { workspaceId: integration.user_id, status: res.status, sheetName: activeSheet.name, spreadsheetId: activeSheet.spreadsheet_id },
              'Google Sheets API call failed for worksheet'
            );
            continue;
          }

          const sheetsData = await res.json() as { values?: string[][] };
          const rows = sheetsData.values || [];

          if (rows.length <= activeSheet.last_row_count) {
            continue;
          }

          // Row 0 = headers
          const headers: string[] = (rows[0] || []).map((h: string) => h.trim().toLowerCase());
          const newRows = rows.slice(activeSheet.last_row_count); // rows after last processed index

          logger.info(
            { workspaceId: integration.user_id, newRowCount: newRows.length, spreadsheetId: activeSheet.spreadsheet_id, sheetName: activeSheet.name },
            '📊 Google Sheets: new rows detected'
          );

          const leadsToInsert: Record<string, unknown>[] = [];
          const mapping = activeSheet.mappings;

          for (const row of newRows) {
            // Map columns to lead fields via header name matching
            const rowObj: Record<string, string> = {};
            headers.forEach((h, i) => { rowObj[h] = row[i] || ''; });

            let nameVal = '';
            let phoneVal = '';
            let emailVal = '';
            const customPayload: Record<string, string> = {};

            Object.entries(mapping).forEach(([field, headerCol]) => {
              const cleanHeader = String(headerCol || '').trim().toLowerCase();
              const matchedVal = rowObj[cleanHeader] || '';
              
              if (field === 'name') {
                nameVal = matchedVal;
              } else if (field === 'phone') {
                phoneVal = matchedVal;
              } else if (field === 'email') {
                emailVal = matchedVal;
              } else {
                // Custom mapping key (renamed/assigned by user)
                customPayload[field] = matchedVal;
              }
            });

            // Set fallbacks if not mapped or blank
            if (!nameVal) {
              nameVal = rowObj['name'] || rowObj['full name'] || rowObj['full_name'] || 
                        rowObj['client name'] || rowObj['lead name'] || `Sheet Lead`;
            }
            if (!phoneVal) {
              phoneVal = rowObj['phone'] || rowObj['mobile'] || rowObj['contact'] || rowObj['phone number'] || '';
            }
            if (!emailVal) {
              emailVal = rowObj['email'] || rowObj['email address'] || '';
            }

            leadsToInsert.push({
              workspace_id: integration.user_id,
              name: nameVal.trim(),
              phone: phoneVal.replace(/[^0-9]/g, ''),
              email: emailVal.trim(),
              source: 'google_sheets',
              status: 'new',
              raw_payload: {
                ...rowObj,
                ...customPayload
              },
            });
          }

          if (leadsToInsert.length > 0) {
            const { error: insertErr } = await supabase
              .from('leads')
              .insert(leadsToInsert);

            if (insertErr) {
              logger.error({ err: insertErr.message }, 'Google Sheets watcher: lead insert error');
            } else {
              logger.info(
                { count: leadsToInsert.length, workspaceId: integration.user_id, sheetName: activeSheet.name },
                '✅ Google Sheets leads ingested → Realtime pipeline will fire'
              );

              // Update last_row_count in config
              if (activeSheet.composite_key && config.active_sheets && config.active_sheets[activeSheet.composite_key]) {
                config.active_sheets[activeSheet.composite_key].last_row_count = rows.length;
              } else if (config.sheets && config.sheets[activeSheet.name]) {
                config.sheets[activeSheet.name].last_row_count = rows.length;
              } else {
                config.last_row_count = rows.length;
              }

              await supabase
                .from('integration_credentials')
                .update({ config })
                .eq('user_id', integration.user_id)
                .eq('provider', 'google');
            }
          }
        } catch (innerErr: unknown) {
          logger.error(
            { err: innerErr, workspaceId: integration.user_id, sheetName: activeSheet.name },
            'Google Sheets watcher: error processing sheet'
          );
        }
      }
    }
  } catch (err: unknown) {
    logger.error({ err }, 'runGoogleSheetsWatchCycle: unexpected error');
  }
}

function startGoogleSheetsWatcher(): void {
  logger.info('📊 Google Sheets watcher starting (60s interval)...');
  // Initial run after a short delay, then every 60s
  setTimeout(() => {
    runGoogleSheetsWatchCycle().catch(err => logger.error({ err }, 'Sheets initial watch error'));
    setInterval(() => {
      runGoogleSheetsWatchCycle().catch(err => logger.error({ err }, 'Sheets watch cycle error'));
    }, 60_000);
  }, 10_000);
}

// ─── Active Session Heartbeat (60s check for zombie sockets) ──────────────────
let heartbeatTimer: NodeJS.Timeout | null = null;

async function runSessionHeartbeatCheck(): Promise<void> {
  for (const [wsId, sess] of activeSessions.entries()) {
    try {
      const targetSock = sess.sock;

      // Only check zombie state if THIS worker actually has/had authenticated credentials for this session.
      // If targetSock.user is missing because credentials belong to another worker or were not loaded locally, skip!
      if (!targetSock?.user?.id && !hasDiskSession(wsId)) {
        continue;
      }

      const { data: dbSession } = await supabase
        .from('baileys_sessions')
        .select('conn_state, status, updated_at')
        .eq('workspace_id', wsId)
        .maybeSingle();

      // Only check zombie state if DB believes the workspace session IS OPEN or CONNECTED.
      // If it's in 'connecting', 'qr_event', or 'disconnected', skip check to allow QR scanning to complete safely.
      if (dbSession?.conn_state !== 'open' && dbSession?.status !== 'CONNECTED') {
        continue;
      }

      // If connection state changed within the last 30 seconds, give the socket handshake time to settle
      if (dbSession.updated_at) {
        const timeSinceChange = Date.now() - new Date(dbSession.updated_at).getTime();
        if (timeSinceChange < 30_000) {
          continue;
        }
      }

      let isDead = false;
      let reason = '';

      if (!targetSock) {
        isDead = true;
        reason = 'Socket instance is null/undefined';
      } else {
        const wsState = (targetSock as any).ws?.readyState;
        if (wsState !== undefined && wsState !== 1) {
          isDead = true;
          reason = `WebSocket readyState is ${wsState} (not OPEN)`;
        }
      }

      if (isDead) {
        logger.warn({ wsId, reason }, '⚠️ [Heartbeat] WhatsApp socket closed/unready — attempting graceful reconnect');
        try {
          (targetSock.ev as any).removeAllListeners();
          targetSock.end(undefined);
        } catch {}
        activeSessions.delete(wsId);

        // Attempt reconnection using disk session
        if (hasDiskSession(wsId)) {
          startBaileysSocket(false, wsId).catch(() => {});
        }
      }
    } catch (err: any) {
      logger.error({ wsId, err: err?.message }, '⚠️ Error checking heartbeat for workspace');
    }
  }
}

function startSessionHeartbeat(): void {
  logger.info('💓 WhatsApp 60s Session Heartbeat starting...');
  setTimeout(() => {
    runSessionHeartbeatCheck().catch(err => logger.error({ err }, 'Initial heartbeat error'));
    heartbeatTimer = setInterval(() => {
      runSessionHeartbeatCheck().catch(err => logger.error({ err }, 'Session heartbeat error'));
    }, 60_000);
  }, 15_000);
}

// ─── Graceful Shutdown ───────────────────────────────────────────────────────
async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, `🛑 Received ${signal} — initiating graceful shutdown...`);

  if (healthServer) {
    healthServer.close(() => {
      logger.info('✅ Health server closed');
    });
  }

  for (const [wsId, sess] of activeSessions.entries()) {
    try {
      if (sess.reconnectTimer) clearTimeout(sess.reconnectTimer);
      if (sess.connectingTimeoutTimer) clearTimeout(sess.connectingTimeoutTimer);
      (sess.sock.ev as any)?.removeAllListeners();
      sess.sock.end(undefined);
    } catch {}
  }
  activeSessions.clear();

  if (delayedCheckTimer) { clearTimeout(delayedCheckTimer); delayedCheckTimer = null; }
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }

  logger.info('👋 Goodbye. Multi-tenant worker shut down cleanly.');
  process.exit(0);
}

// ─── Bootstrap ───────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  logger.info('🔥 FW Core — Multi-Tenant Baileys Worker Starting...');

  healthServer = startHealthServer();

  startActionQueueListener();
  startLeadsRealtimeListener();

  startGoogleSheetsWatcher();
  startSessionHeartbeat();

  // Restore existing active workspace sessions ONLY if local disk credentials exist
  const { data: activeSessionsDb } = await supabase
    .from('baileys_sessions')
    .select('workspace_id, user_id, conn_state, phone_number')
    .or('conn_state.eq.open,phone_number.not.is.null');

  const restoredWorkspaces = new Set<string>();

  if (activeSessionsDb && activeSessionsDb.length > 0) {
    logger.info({ count: activeSessionsDb.length }, '🔁 Checking workspace sessions to restore from disk...');
    for (const s of activeSessionsDb) {
      const targetWs = s.workspace_id || s.user_id;
      if (!targetWs) continue;
      if (hasDiskSession(targetWs)) {
        logger.info({ workspaceId: targetWs }, 'Restoring local workspace session from disk...');
        restoredWorkspaces.add(targetWs);
        startBaileysSocket(false, targetWs).catch(err => {
          logger.error({ err, workspaceId: targetWs }, 'Failed to restore workspace session at startup');
        });
      } else {
        logger.info({ workspaceId: targetWs }, 'Skipping startup restore: no local disk session found (prevents unprompted QR generation)');
      }
    }
  }

  // Multi-Tenant Auto-Discovery: Scan sessions folder on disk for any authenticated credentials
  try {
    const basePath = getSessionsBasePath();
    if (fs.existsSync(basePath)) {
      const dirs = fs.readdirSync(basePath);
      for (const d of dirs) {
        if (!restoredWorkspaces.has(d) && hasDiskSession(d)) {
          logger.info({ workspaceId: d }, 'Restoring discovered disk session at startup...');
          restoredWorkspaces.add(d);
          startBaileysSocket(false, d).catch(err => {
            logger.error({ err, workspaceId: d }, 'Failed to restore discovered disk session');
          });
        }
      }
    }
  } catch (scanErr: any) {
    logger.warn({ err: scanErr?.message }, 'Session directory auto-scan skipped');
  }

  if (WORKSPACE_ID && hasDiskSession(WORKSPACE_ID) && !restoredWorkspaces.has(WORKSPACE_ID)) {
    logger.info({ workspaceId: WORKSPACE_ID }, 'Starting default workspace socket...');
    startBaileysSocket(false, WORKSPACE_ID).catch(() => {});
  }

  await scheduleNextDelayedCheck();

/**
 * Background Self-Healing Poll: Checks active sessions every 10 seconds.
 * If socket has user JID but DB has phone_number NULL or conn_state != 'open', force sync!
 */
async function runSelfHealingSessionSync(): Promise<void> {
  for (const [wsId, sess] of activeSessions.entries()) {
    if (!wsId || wsId.trim() === '' || wsId === 'null' || wsId === 'undefined') continue;

    const hasUser = !!(sess.sock?.user?.id || (sess.sock?.user as any)?.jid);
    if (hasUser) {
      try {
        const { data: dbSess } = await supabase
          .from('baileys_sessions')
          .select('phone_number, conn_state, status')
          .or(`user_id.eq.${wsId},workspace_id.eq.${wsId}`)
          .maybeSingle();

        if (!dbSess || dbSess.conn_state !== 'open' || dbSess.status !== 'open' || !dbSess.phone_number || dbSess.phone_number === 'null' || dbSess.phone_number === 'Connected Device') {
          console.log(`[Self-Healing Sync] Force-syncing active session for workspace: ${wsId}`);
          await syncOpenSessionToDb(wsId, sess.sock, sess.authState);
        }
      } catch {}
    }
  }
}

/**
 * Background Active Group Sync: Polls all participating WhatsApp groups every 20 seconds.
 * Guarantees that any group created or joined on WhatsApp is saved into baileys_chats automatically.
 */
async function syncAllActiveSessionGroups(): Promise<void> {
  for (const [wsId, sess] of activeSessions.entries()) {
    if (!sess.sock || !sess.sock.user?.id) continue;
    try {
      const groupMap = await sess.sock.groupFetchAllParticipating();
      const groups = Object.values(groupMap).map((g: any) => ({
        workspace_id: wsId,
        jid: g.id,
        display_name: g.subject || g.id.split('@')[0],
        metadata: { participant_count: g.participants?.length ?? 0 },
        is_group: true,
        updated_at: new Date().toISOString(),
      }));
      if (groups.length > 0) {
        await (supabase.from('baileys_chats') as any)
          .upsert(groups, { onConflict: 'workspace_id, jid', ignoreDuplicates: false });
      }
    } catch (_) {}
  }
}

  setInterval(() => {
    runQueueDrain().catch(err => logger.error({ err }, 'Periodic queue drain error'));
    runSelfHealingSessionSync().catch(err => logger.error({ err }, 'Self healing session sync error'));
  }, 10_000);

  // Poll participating groups periodically with safe 10-minute cadence to prevent WhatsApp rate limits
  setTimeout(() => {
    syncAllActiveSessionGroups().catch(() => {});
  }, 30_000);

  setInterval(() => {
    syncAllActiveSessionGroups().catch(() => {});
  }, 600_000);

  setInterval(() => {
    runSweeper().catch(err => logger.error({ err }, 'Sweeper cron error'));
  }, 60_000);

  logger.info('✅ Realtime listeners active. Dynamic delay scheduler + 10s queue drainer & self-healing syncer running. Sweeper (60s) active.');
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

main().catch((err) => {
  logger.fatal({ err }, '💥 Worker crashed');
  process.exit(1);
});
