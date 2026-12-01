import type { CheckResult } from './types';

/** Bumped when the Gemini read path or its interpretation changes. */
export const GEMINI_DETECTOR_VERSION = '0.1.0';

export const GEMINI_HOST_PERMISSION = 'https://myactivity.google.com/*';

/**
 * Gemini History page. Observed on myactivity.google.com (2026-12-01).
 * The signed-in document embeds `WIZ_global_data`: `SNlM0e` is the
 * batchexecute `at` token, `FdrFJe` is `f.sid`, and `cfb2h` is the `bl`
 * build label. A signed-out document is `FootprintsMyactivitySignedoutUi`
 * and has none of those three. This detector never writes.
 */
export const GEMINI_PAGE_URL = 'https://myactivity.google.com/product/gemini';

/**
 * History, the on/off control at the top of Gemini History.
 * `Kon6Vc` on the same page points at this id. `false` means future chats
 * are not used to train generative models.
 */
export const HISTORY_SETTING_ID = 57;

/**
 * "Chat content including text & attachments", under
 * "Help train generative AI models with". `true` is training on.
 * Audio and Gemini Live are a separate id and are not requested.
 */
export const CHAT_TRAINING_SETTING_ID = 313;

const TRAINING_CONFIDENCE = 0.85;
const SESSION_CONFIDENCE = 0.9;

/** Header-safe csrf token. Rejects characters that are not part of the observed token. */
const AT_TOKEN = /^[A-Za-z0-9:_-]{8,256}$/;
/** Session id observed as a decimal integer string. */
const SESSION_ID = /^-?[0-9]{1,32}$/;
/** Build label. The signed-in page sends it as `bl`. */
const BUILD_LABEL = /^boq_footprints[A-Za-z0-9._-]{0,80}$/;

const SIGNED_OUT_MARKER = 'FootprintsMyactivitySignedoutUi';

export type PageClassification =
  | { kind: 'authenticated'; at: string; fsid: string; bl: string }
  | { kind: 'not-logged-in' }
  | { kind: 'unknown' };

export function unknownResult(message: string): CheckResult {
  return { status: 'unknown', confidence: 0, message };
}

export function notLoggedInResult(message: string): CheckResult {
  return { status: 'not-logged-in', confidence: SESSION_CONFIDENCE, message };
}

/** Maps an HTTP status. `null` means the body still has to be parsed. */
export function resultForHttpStatus(status: number): CheckResult | null {
  if (status === 401 || status === 403) {
    return notLoggedInResult('Entre no Gemini neste navegador.');
  }
  if (status < 200 || status >= 300) {
    return unknownResult('O Gemini respondeu de um jeito inesperado.');
  }
  return null;
}

function wizString(html: string, key: string): string | undefined {
  const match = new RegExp(`"${key}"\\s*:\\s*"([^"\\\\]*)"`).exec(html);
  return match?.[1];
}

/**
 * Reads only `SNlM0e`, `FdrFJe`, and `cfb2h`. Any other part of the document,
 * including activity embedded in the page, is ignored.
 */
export function classifyPage(html: string): PageClassification {
  const at = wizString(html, 'SNlM0e');
  const fsid = wizString(html, 'FdrFJe');
  const bl = wizString(html, 'cfb2h');
  if (
    at !== undefined &&
    fsid !== undefined &&
    bl !== undefined &&
    AT_TOKEN.test(at) &&
    SESSION_ID.test(fsid) &&
    BUILD_LABEL.test(bl)
  ) {
    return { kind: 'authenticated', at, fsid, bl };
  }
  if (html.includes(SIGNED_OUT_MARKER)) return { kind: 'not-logged-in' };
  return { kind: 'unknown' };
}

export function pageToResult(page: Exclude<PageClassification, { kind: 'authenticated' }>): CheckResult {
  if (page.kind === 'not-logged-in') {
    return notLoggedInResult('Entre no Gemini neste navegador.');
  }
  return unknownResult('Não foi possível ler a sessão do Gemini.');
}

/** One settings read. The body asks for History (57) and chat-content training (313). */
export function settingsRequestUrl(fsid: string, bl: string): string {
  const params = new URLSearchParams({
    rpcids: 'k4b1Td',
    'source-path': '/product/gemini',
    'f.sid': fsid,
    bl,
    hl: 'en',
    'soc-app': '712',
    'soc-platform': '1',
    'soc-device': '1',
    _reqid: '100000',
    rt: 'c',
  });
  return `https://myactivity.google.com/_/FootprintsMyactivityUi/data/batchexecute?${params}`;
}

export function settingsRequestBody(at: string): string {
  const payload = JSON.stringify([[HISTORY_SETTING_ID, CHAT_TRAINING_SETTING_ID], 1]);
  const freq = JSON.stringify([[['k4b1Td', payload, null, 'generic']]]);
  return `f.req=${encodeURIComponent(freq)}&at=${encodeURIComponent(at)}`;
}

function isWhitespace(char: string | undefined): boolean {
  return char === '\n' || char === '\r' || char === ' ' || char === '\t';
}

/** Index just past the JSON value that starts at `start`. Strings hide brackets. */
function endOfJsonValue(text: string, start: number): number | undefined {
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 34) {
      index += 1;
      while (index < text.length) {
        const next = text.charCodeAt(index);
        if (next === 92) {
          index += 2;
          continue;
        }
        if (next === 34) break;
        index += 1;
      }
      continue;
    }
    if (code === 91 || code === 123) depth += 1;
    else if (code === 93 || code === 125) {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return undefined;
}

/**
 * batchexecute body (`rt=c`), optionally starting with `)]}'`.
 * Each chunk is a length line followed by JSON. The length is not trusted:
 * the JSON value is read by its brackets, so a length that includes the
 * following chunk cannot swallow it.
 */
export function parseBatchFrames(body: string): unknown[] | undefined {
  let text = body.replace(/^\uFEFF?/, '');
  if (text.startsWith(")]}'")) text = text.slice(4);

  const frames: unknown[] = [];
  let index = 0;
  while (index < text.length) {
    while (isWhitespace(text[index])) index += 1;
    if (index >= text.length) break;

    const newline = text.indexOf('\n', index);
    const line = (newline === -1 ? text.slice(index) : text.slice(index, newline)).trim();
    if (/^\d+$/.test(line)) {
      if (newline === -1) break;
      index = newline + 1;
      while (isWhitespace(text[index])) index += 1;
    }

    if (text[index] !== '[' && text[index] !== '{') break;
    const end = endOfJsonValue(text, index);
    if (end === undefined) break;
    try {
      frames.push(JSON.parse(text.slice(index, end)));
    } catch {
      break;
    }
    index = end;
  }
  return frames.length > 0 ? frames : undefined;
}

type Flag = boolean | 'missing' | 'malformed';

function flag(rows: unknown[][], id: number): Flag {
  const row = rows.find((candidate) => Array.isArray(candidate) && candidate[0] === id);
  if (!row) return 'missing';
  if (typeof row[1] !== 'boolean') return 'malformed';
  return row[1];
}

/**
 * Reads History (`57`) and chat-content training (`313`) from a `k4b1Td` payload.
 * `313: true` is training on and `313: false` is training off. Any other value
 * for either id is `unknown`. When `313` is absent and History is `false`,
 * the result is off. When `313` is absent and History is on or absent, the
 * result stays `unknown`: History on is not reported as training on.
 * Labels and every other row are ignored.
 */
export function parseSettingPayload(payload: unknown): CheckResult {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    return unknownResult('A resposta do Gemini não trouxe o estado do treinamento.');
  }
  const rows = payload[0].filter((row): row is unknown[] => Array.isArray(row));
  if (rows.length !== payload[0].length) {
    return unknownResult('A resposta do Gemini não trouxe o estado do treinamento.');
  }

  const history = flag(rows, HISTORY_SETTING_ID);
  const chat = flag(rows, CHAT_TRAINING_SETTING_ID);
  if (history === 'malformed' || chat === 'malformed') {
    return unknownResult('A resposta do Gemini não trouxe o estado do treinamento.');
  }
  if (chat === true) {
    return {
      status: 'on',
      confidence: TRAINING_CONFIDENCE,
      message: 'O conteúdo dos chats do Gemini está sendo usado para treinar.',
    };
  }
  if (chat === false || history === false) {
    return {
      status: 'off',
      confidence: TRAINING_CONFIDENCE,
      message: 'O conteúdo dos chats do Gemini não está sendo usado para treinar.',
    };
  }
  return unknownResult('A resposta do Gemini não trouxe o estado do treinamento.');
}

function rpcRows(frames: unknown[]): unknown[][] {
  const rows: unknown[][] = [];
  for (const frame of frames) {
    if (!Array.isArray(frame)) continue;
    const entries = Array.isArray(frame[0]) ? frame : [frame];
    for (const entry of entries) {
      if (Array.isArray(entry)) rows.push(entry);
    }
  }
  return rows;
}

function payloadOf(row: unknown[]): unknown | undefined {
  const inner = row[2];
  if (typeof inner === 'string') {
    try {
      return JSON.parse(inner);
    } catch {
      return undefined;
    }
  }
  return inner;
}

function hasChatFlag(payload: unknown): boolean {
  if (!Array.isArray(payload)) return false;
  const rows = Array.isArray(payload[0]) && Array.isArray(payload[0][0]) ? payload[0] : payload;
  return rows.some((row) => Array.isArray(row) && row[0] === CHAT_TRAINING_SETTING_ID);
}

/**
 * Reads `k4b1Td`. The page asks for History alone and again with the other
 * ids, so more than one row can come back. The row that carries id 313 is
 * the training read. Any other row is ignored.
 */
export function parseTrainingBatch(body: string): CheckResult {
  const frames = parseBatchFrames(body);
  if (!frames) return unknownResult('A resposta do Gemini não trouxe o estado do treinamento.');

  const payloads = rpcRows(frames)
    .filter((row) => row[0] === 'wrb.fr' && row[1] === 'k4b1Td')
    .map(payloadOf)
    .filter((payload): payload is unknown => payload !== undefined);
  const withChat = payloads.filter(hasChatFlag);
  const payload = withChat[0] ?? (payloads.length === 1 ? payloads[0] : undefined);
  if (payload === undefined) {
    return unknownResult('A resposta do Gemini não trouxe o estado do treinamento.');
  }
  return parseSettingPayload(payload);
}
