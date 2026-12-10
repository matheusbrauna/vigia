import { describe, expect, it } from 'vitest';
import settingsDiverge from './fixtures/grok/settings-diverge.json';
import settingsMalformed from './fixtures/grok/settings-malformed.json';
import settingsMissing from './fixtures/grok/settings-missing.json';
import settingsNotBoolean from './fixtures/grok/settings-not-boolean.json';
import settingsNull from './fixtures/grok/settings-null.json';
import settingsOff from './fixtures/grok/settings-off.json';
import settingsOn from './fixtures/grok/settings-on.json';
import settingsStoredMissing from './fixtures/grok/settings-stored-missing.json';
import {
  GROK_DETECTOR_VERSION,
  GROK_HOST_PERMISSION,
  GROK_SETTINGS_URL,
  parseTrainingSettings,
  resultForHttpStatus,
} from '../detectors/grok-parse';
import { detectors } from '../detectors';

function leavesSettingsFieldsOut(result: unknown) {
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain('fixture-not-a-model');
  expect(serialized).not.toContain('fixture-not-an-id');
}

describe('detectors', () => {
  it('registers Grok last with the data-controls page', () => {
    expect(detectors.map((detector) => detector.id)).toEqual([
      'chatgpt',
      'claude',
      'perplexity',
      'gemini',
      'grok',
    ]);
    expect(detectors[4]).toMatchObject({
      name: 'Grok',
      settingsUrl: 'https://grok.com/?_s=data',
      hostPermission: 'https://grok.com/*',
      version: '0.1.0',
    });
  });

  it('exposes the read endpoint, the host permission and the version', () => {
    expect(GROK_SETTINGS_URL).toBe('https://grok.com/rest/user-settings');
    expect(GROK_HOST_PERMISSION).toBe('https://grok.com/*');
    expect(GROK_DETECTOR_VERSION).toBe('0.1.0');
  });
});

describe('parseTrainingSettings', () => {
  it('treats both flags false as on and both true as off', () => {
    const on = parseTrainingSettings(settingsOn);
    const off = parseTrainingSettings(settingsOff);

    expect(on).toMatchObject({ status: 'on', confidence: 0.85 });
    expect(off).toMatchObject({ status: 'off', confidence: 0.85 });
    expect(on.raw).toBeUndefined();
    expect(off.raw).toBeUndefined();
    leavesSettingsFieldsOut(on);
    leavesSettingsFieldsOut(off);
  });

  it('stays unknown when the two flags disagree', () => {
    const diverge = parseTrainingSettings(settingsDiverge);
    const opposite = parseTrainingSettings({
      excludeFromTraining: false,
      storedExcludeFromTraining: true,
    });

    expect(diverge.status).toBe('unknown');
    expect(diverge.confidence).toBe(0);
    expect(opposite.status).toBe('unknown');
    leavesSettingsFieldsOut(diverge);
  });

  it('stays unknown when a flag is missing and never defaults to on or off', () => {
    const missing = parseTrainingSettings(settingsMissing);
    const storedMissing = parseTrainingSettings(settingsStoredMissing);

    expect(missing.status).toBe('unknown');
    expect(storedMissing.status).toBe('unknown');
    expect(parseTrainingSettings({}).status).toBe('unknown');
    leavesSettingsFieldsOut(missing);
    leavesSettingsFieldsOut(storedMissing);
  });

  it('stays unknown when a flag is null in either position', () => {
    expect(parseTrainingSettings(settingsNull).status).toBe('unknown');
    expect(
      parseTrainingSettings({ excludeFromTraining: false, storedExcludeFromTraining: null }).status,
    ).toBe('unknown');
    expect(
      parseTrainingSettings({ excludeFromTraining: null, storedExcludeFromTraining: false }).status,
    ).toBe('unknown');
  });

  it('stays unknown when a flag is a string or a number', () => {
    expect(parseTrainingSettings(settingsNotBoolean).status).toBe('unknown');
    expect(
      parseTrainingSettings({ excludeFromTraining: false, storedExcludeFromTraining: 'false' })
        .status,
    ).toBe('unknown');
    expect(
      parseTrainingSettings({ excludeFromTraining: 1, storedExcludeFromTraining: false }).status,
    ).toBe('unknown');
  });

  it('stays unknown for arrays, missing bodies and non-JSON text', () => {
    const malformed = parseTrainingSettings(settingsMalformed);

    expect(malformed.status).toBe('unknown');
    expect(malformed.confidence).toBe(0);
    expect(parseTrainingSettings(undefined).status).toBe('unknown');
    expect(parseTrainingSettings(null).status).toBe('unknown');
    expect(parseTrainingSettings('not a json body').status).toBe('unknown');
    leavesSettingsFieldsOut(malformed);
  });

  it('ignores the other Grok controls in the response', () => {
    const on = parseTrainingSettings({
      ...settingsOn,
      allowXPersonalization: false,
      enableMemory: false,
    });
    const off = parseTrainingSettings({
      ...settingsOff,
      allowXPersonalization: true,
      enableMemory: false,
    });

    expect(on.status).toBe('on');
    expect(off.status).toBe('off');
    expect(JSON.stringify(on)).not.toContain('allowXPersonalization');
    expect(JSON.stringify(on)).not.toContain('enableMemory');
    expect(JSON.stringify(off)).not.toContain('allowXPersonalization');
    expect(JSON.stringify(off)).not.toContain('enableMemory');
  });
});

describe('resultForHttpStatus', () => {
  it('maps auth failures to not-logged-in and other errors to unknown', () => {
    expect(resultForHttpStatus(401)?.status).toBe('not-logged-in');
    expect(resultForHttpStatus(403)?.status).toBe('not-logged-in');
    expect(resultForHttpStatus(404)?.status).toBe('unknown');
    expect(resultForHttpStatus(429)?.status).toBe('unknown');
    expect(resultForHttpStatus(500)?.status).toBe('unknown');
    expect(resultForHttpStatus(302)?.status).toBe('unknown');
    expect(resultForHttpStatus(200)).toBeNull();
  });
});
