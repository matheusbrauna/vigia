import { describe, expect, it } from 'vitest';
import { detectors } from '../detectors';
import {
  CHAT_TRAINING_SETTING_ID,
  HISTORY_SETTING_ID,
  classifyPage,
  pageToResult,
  parseSettingPayload,
  parseTrainingBatch,
  settingsRequestBody,
  settingsRequestUrl,
} from '../detectors/gemini-parse';

const signedInPage = [
  '<script>window.WIZ_global_data = {',
  '"SNlM0e":"fixtureAtToken01",',
  '"FdrFJe":"-12345",',
  '"cfb2h":"boq_footprintsmyactivityuiserver_20261125.00_p0",',
  '"email":"fixture-not-an-email"',
  '};</script>',
].join('');

function frame(json: string): string {
  return `${json.length}\n${json}`;
}

function batch(rows: unknown[][]): string {
  const inner = JSON.stringify([rows]);
  const envelope = JSON.stringify([['wrb.fr', 'k4b1Td', inner, null, null, null, 'generic']]);
  const noise = JSON.stringify([['di', 1]]);
  return `)]}'\n\n${frame(envelope)}\n${frame(noise)}`;
}

describe('detectors', () => {
  it('registers Gemini with the Gemini History page', () => {
    expect(detectors.map((detector) => detector.id)).toEqual([
      'chatgpt',
      'claude',
      'perplexity',
      'gemini',
      'grok',
    ]);
    expect(detectors[3]).toMatchObject({
      name: 'Gemini',
      settingsUrl: 'https://myactivity.google.com/product/gemini',
      hostPermission: 'https://myactivity.google.com/*',
      version: '0.1.0',
    });
  });
});

describe('classifyPage', () => {
  it('keeps the three session fields and drops the rest of the document', () => {
    const page = classifyPage(signedInPage);
    expect(page).toEqual({
      kind: 'authenticated',
      at: 'fixtureAtToken01',
      fsid: '-12345',
      bl: 'boq_footprintsmyactivityuiserver_20261125.00_p0',
    });
    expect(JSON.stringify(page)).not.toContain('fixture-not-an-email');
  });

  it('treats the signed-out shell as logged out and other documents as unknown', () => {
    expect(classifyPage('<html>FootprintsMyactivitySignedoutUi</html>')).toEqual({
      kind: 'not-logged-in',
    });
    expect(classifyPage('<html>no session</html>')).toEqual({ kind: 'unknown' });
    expect(pageToResult({ kind: 'not-logged-in' }).status).toBe('not-logged-in');
    expect(JSON.stringify(pageToResult({ kind: 'not-logged-in' }))).not.toContain('fixture-not-an-email');
  });
});

describe('settings request', () => {
  it('asks only for History and chat-content training', () => {
    const body = decodeURIComponent(settingsRequestBody('fixtureAtToken01'));
    expect(body).toContain(`[[${HISTORY_SETTING_ID},${CHAT_TRAINING_SETTING_ID}],1]`);
    expect(body).not.toContain('149');
    expect(body).not.toContain('147');
    expect(body).not.toContain('y3VFHd');
    expect(body).not.toContain('bard');

    const url = new URL(settingsRequestUrl('-12345', 'boq_footprintsmyactivityuiserver_20261125.00_p0'));
    expect(url.origin).toBe('https://myactivity.google.com');
    expect(url.pathname).toBe('/_/FootprintsMyactivityUi/data/batchexecute');
    expect(url.searchParams.get('rpcids')).toBe('k4b1Td');
    expect(url.searchParams.get('f.sid')).toBe('-12345');
  });
});

describe('parseSettingPayload', () => {
  it('reads chat-content training on and off without copying labels', () => {
    const on = parseSettingPayload([
      [
        [HISTORY_SETTING_ID, true, null, null, null, null, null, 'fixture-not-a-label'],
        [CHAT_TRAINING_SETTING_ID, true, null, null, null, null, null, 'fixture-not-a-label'],
        [147, false],
        [149, true],
      ],
    ]);
    const off = parseSettingPayload([
      [
        [HISTORY_SETTING_ID, true],
        [CHAT_TRAINING_SETTING_ID, false],
      ],
    ]);

    expect(on).toMatchObject({ status: 'on', confidence: 0.85 });
    expect(off).toMatchObject({ status: 'off', confidence: 0.85 });
    expect(JSON.stringify(on)).not.toContain('fixture-not-a-label');
    expect(JSON.stringify(off)).not.toContain('fixture-not-a-label');
  });

  it('treats History off as training off only when the chat-content flag is absent', () => {
    expect(parseSettingPayload([[[HISTORY_SETTING_ID, false]]]).status).toBe('off');
    expect(parseSettingPayload([[[HISTORY_SETTING_ID, true]]]).status).toBe('unknown');
    expect(parseSettingPayload([[[149, true]]]).status).toBe('unknown');
  });

  it('does not guess when a requested flag is not a boolean', () => {
    expect(parseSettingPayload([[[CHAT_TRAINING_SETTING_ID, 'true']]]).status).toBe('unknown');
    expect(parseSettingPayload([[[HISTORY_SETTING_ID, 1], [CHAT_TRAINING_SETTING_ID, false]]]).status).toBe(
      'unknown',
    );
    expect(parseSettingPayload(null).status).toBe('unknown');
    expect(parseSettingPayload([[]]).status).toBe('unknown');
  });
});

describe('parseTrainingBatch', () => {
  it('reads the k4b1Td frame and ignores the other frames', () => {
    const on = parseTrainingBatch(
      batch([
        [HISTORY_SETTING_ID, true, null, null, null, null, null, 'fixture-not-a-label'],
        [CHAT_TRAINING_SETTING_ID, true],
      ]),
    );
    expect(on.status).toBe('on');
    expect(JSON.stringify(on)).not.toContain('fixture-not-a-label');
  });

  it('accepts a length that includes the trailing CRLF', () => {
    const inner = JSON.stringify([[[HISTORY_SETTING_ID, true], [CHAT_TRAINING_SETTING_ID, false]]]);
    const json = JSON.stringify([['wrb.fr', 'k4b1Td', inner, null, null, null, '11']]);
    const chunk = `${json}\r\n`;
    const body = `)]}'\r\n${chunk.length}\r\n${chunk}`;
    expect(parseTrainingBatch(body).status).toBe('off');
  });

  it('keeps the chat-content row when a short History row is also present', () => {
    const historyOnly = JSON.stringify([
      ['wrb.fr', 'k4b1Td', JSON.stringify([[[HISTORY_SETTING_ID, true]]]), null, null, null, '2'],
    ]);
    const training = JSON.stringify([
      [
        'wrb.fr',
        'k4b1Td',
        JSON.stringify([[[HISTORY_SETTING_ID, true], [CHAT_TRAINING_SETTING_ID, true]]]),
        null,
        null,
        null,
        '11',
      ],
    ]);
    const body = `)]}'\n${historyOnly.length + 9}\n${historyOnly}\n${training.length}\n${training}\n`;
    expect(parseTrainingBatch(body).status).toBe('on');
  });

  it('stays unknown when the settings frame is missing', () => {
    expect(parseTrainingBatch(`)]}'\n\n${frame(JSON.stringify([['di', 1]]))}`).status).toBe('unknown');
    expect(parseTrainingBatch('not a batch').status).toBe('unknown');
  });
});
