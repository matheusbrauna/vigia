import type { CheckResult, Detector } from './types';
import {
  GROK_DETECTOR_VERSION,
  GROK_HOST_PERMISSION,
  GROK_SETTINGS_URL,
  parseTrainingSettings,
  resultForHttpStatus,
  unknownResult,
} from './grok-parse';

/**
 * Reads "Improve the model" for the logged-in grok.com session.
 *
 * The only network call is one credentialed GET to
 * https://grok.com/rest/user-settings with no body. The session cookie stays
 * in the browser and is not read. The response is read for
 * `excludeFromTraining` and `storedExcludeFromTraining` only and is then
 * discarded: it is not stored, logged, or returned. Writes are never sent,
 * so the observed POST to the same route is never reproduced. Without
 * https://grok.com/*, the check returns unknown and does not call Grok.
 */
export const grokDetector: Detector = {
  id: 'grok',
  name: 'Grok',
  settingsUrl: 'https://grok.com/?_s=data',
  hostPermission: GROK_HOST_PERMISSION,
  version: GROK_DETECTOR_VERSION,

  async check(): Promise<CheckResult> {
    const granted = await chrome.permissions.contains({ origins: [GROK_HOST_PERMISSION] });
    if (!granted) {
      return unknownResult('Permita a leitura de grok.com para verificar o treinamento.');
    }

    try {
      const response = await fetch(GROK_SETTINGS_URL, {
        credentials: 'include',
        redirect: 'error',
        headers: { Accept: 'application/json' },
      });
      const httpResult = resultForHttpStatus(response.status);
      if (httpResult) return httpResult;

      return parseTrainingSettings(await readJson(response));
    } catch {
      return unknownResult('Não foi possível consultar o Grok.');
    }
  },
};

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}
