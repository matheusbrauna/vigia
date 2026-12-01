import type { CheckResult, Detector } from './types';
import {
  GEMINI_DETECTOR_VERSION,
  GEMINI_HOST_PERMISSION,
  GEMINI_PAGE_URL,
  classifyPage,
  pageToResult,
  parseTrainingBatch,
  resultForHttpStatus,
  settingsRequestBody,
  settingsRequestUrl,
  unknownResult,
} from './gemini-parse';

/**
 * Reads "Chat content including text & attachments" for the logged-in
 * Gemini History session.
 *
 * Observed on myactivity.google.com (2026-12-01). The only network calls
 * are two credentialed reads: GET /product/gemini, then one POST
 * `/_/FootprintsMyactivityUi/data/batchexecute` for RPC `k4b1Td` with
 * setting ids 57 (History) and 313 (chat-content training). The `at`
 * token from `SNlM0e` is sent only on that POST. It is not stored, logged,
 * returned, or sent to any host other than myactivity.google.com. The rest
 * of the HTML, including any activity in the document, is discarded.
 * The session cookie is not read. Writes are never sent. Without
 * https://myactivity.google.com/*, the check returns unknown and does not
 * call My Activity.
 */
export const geminiDetector: Detector = {
  id: 'gemini',
  name: 'Gemini',
  settingsUrl: GEMINI_PAGE_URL,
  hostPermission: GEMINI_HOST_PERMISSION,
  version: GEMINI_DETECTOR_VERSION,

  async check(): Promise<CheckResult> {
    const granted = await chrome.permissions.contains({ origins: [GEMINI_HOST_PERMISSION] });
    if (!granted) {
      return unknownResult('Permita a leitura de myactivity.google.com para verificar o treinamento.');
    }

    let at: string | undefined;
    try {
      const pageResponse = await fetch(GEMINI_PAGE_URL, {
        credentials: 'include',
        redirect: 'error',
        headers: { Accept: 'text/html' },
      });
      const pageHttp = resultForHttpStatus(pageResponse.status);
      if (pageHttp) return pageHttp;

      const page = classifyPage(await pageResponse.text());
      if (page.kind !== 'authenticated') return pageToResult(page);
      at = page.at;

      const settingsResponse = await fetch(settingsRequestUrl(page.fsid, page.bl), {
        method: 'POST',
        credentials: 'include',
        redirect: 'error',
        headers: {
          Accept: '*/*',
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'x-same-domain': '1',
        },
        body: settingsRequestBody(at),
      });
      const settingsHttp = resultForHttpStatus(settingsResponse.status);
      if (settingsHttp) return settingsHttp;

      return parseTrainingBatch(await settingsResponse.text());
    } catch {
      return unknownResult('Não foi possível consultar o Gemini.');
    } finally {
      at = undefined;
    }
  },
};
