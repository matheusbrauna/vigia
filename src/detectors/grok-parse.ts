import type { CheckResult } from './types';

/** Bumped when the Grok read path or its interpretation changes. */
export const GROK_DETECTOR_VERSION = '0.1.0';

export const GROK_HOST_PERMISSION = 'https://grok.com/*';

/**
 * Settings read used by the signed-in grok.com web client (2026-12-10).
 * GET with no body. The response carries `excludeFromTraining` and
 * `storedExcludeFromTraining` at the top level. `false` on both means the
 * "Improve the model" control is on and conversations may be used to improve
 * the model. `true` on both means the control is off. This detector never
 * writes, so the observed POST to the same route is never sent.
 */
export const GROK_SETTINGS_URL = 'https://grok.com/rest/user-settings';

const TRAINING_CONFIDENCE = 0.85;
const SESSION_CONFIDENCE = 0.9;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function unknownResult(message: string): CheckResult {
  return { status: 'unknown', confidence: 0, message };
}

export function notLoggedInResult(message: string): CheckResult {
  return { status: 'not-logged-in', confidence: SESSION_CONFIDENCE, message };
}

/** Maps an HTTP status. `null` means the body still has to be parsed. */
export function resultForHttpStatus(status: number): CheckResult | null {
  if (status === 401 || status === 403) {
    return notLoggedInResult('Entre no Grok neste navegador.');
  }
  if (status < 200 || status >= 300) {
    return unknownResult('O Grok respondeu de um jeito inesperado.');
  }
  return null;
}

/**
 * Reads only `excludeFromTraining` and `storedExcludeFromTraining`. Any other
 * field is ignored. Both must be booleans and agree: `false`/`false` is on and
 * `true`/`true` is off. A missing, null, non-boolean, or diverging pair stays
 * `unknown`, so an unrecognized schema is never reported as on or off.
 */
export function parseTrainingSettings(body: unknown): CheckResult {
  if (!isRecord(body)) {
    return unknownResult('A resposta do Grok não trouxe o estado do treinamento.');
  }

  const exclude = body.excludeFromTraining;
  const storedExclude = body.storedExcludeFromTraining;
  if (typeof exclude !== 'boolean' || typeof storedExclude !== 'boolean') {
    return unknownResult('A resposta do Grok não trouxe o estado do treinamento.');
  }
  if (exclude !== storedExclude) {
    return unknownResult('A resposta do Grok trouxe estados divergentes para o treinamento.');
  }

  if (exclude === false) {
    return {
      status: 'on',
      confidence: TRAINING_CONFIDENCE,
      message: 'O Grok pode usar suas conversas para melhorar o modelo.',
    };
  }
  return {
    status: 'off',
    confidence: TRAINING_CONFIDENCE,
    message: 'O Grok não usa suas conversas para melhorar o modelo.',
  };
}
