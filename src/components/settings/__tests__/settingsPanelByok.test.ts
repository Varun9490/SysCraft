import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyByokSave, type ByokFormInput } from '@/components/settings/SettingsPanel';
import { getByokConfig } from '@/engine/aiClient';

const BYOK_KEY = 'syscraft.byok';
const VALID_KEY = 'abcdefgh1234';

const validForm: ByokFormInput = { provider: 'gemini', apiKey: VALID_KEY, model: '' };

function installLocalStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const storage = {
    get length() { return values.size; },
    key: vi.fn((index: number) => Array.from(values.keys())[index] ?? null),
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  };
  vi.stubGlobal('window', { localStorage: storage });
  return { storage, values };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SettingsPanel BYOK save outcome', () => {
  it('rejects a too-short key: no Saved state, specific alert, key retained for correction', () => {
    const { values } = installLocalStorage();
    const shortKey = 'short';

    const state = applyByokSave({ provider: 'gemini', apiKey: shortKey, model: '' });

    expect(state.saved).toBe(false);
    expect(state.error).toMatch(/8–256 characters/);
    expect(state.apiKey).toBe(shortKey);
    expect(state.model).toBe('');
    expect(values.has(BYOK_KEY)).toBe(false);
    expect(getByokConfig()).toBeNull();
  });

  it('rejects a key with invalid characters and explains which characters are allowed', () => {
    installLocalStorage();
    const invalidKey = 'has space key';

    const state = applyByokSave({ provider: 'gemini', apiKey: invalidKey, model: '' });

    expect(state.saved).toBe(false);
    expect(state.error).toMatch(/letters, digits/);
    expect(state.apiKey).toBe(invalidKey);
    expect(getByokConfig()).toBeNull();
  });

  it('saves a valid key: Saved state, no error, key written only to localStorage', () => {
    const { values } = installLocalStorage();

    const state = applyByokSave(validForm);

    expect(state.saved).toBe(true);
    expect(state.error).toBeNull();
    expect(values.has(BYOK_KEY)).toBe(true);
    expect(JSON.parse(values.get(BYOK_KEY)!)).toEqual({ provider: 'gemini', apiKey: VALID_KEY });
    expect(getByokConfig()?.apiKey).toBe(VALID_KEY);
  });

  it('shows Saved only when the storage helper reports success, even for a valid config', () => {
    const reject = vi.fn(() => false);
    const accept = vi.fn(() => true);

    const rejected = applyByokSave(validForm, reject);

    expect(reject).toHaveBeenCalledWith({ provider: 'gemini', apiKey: VALID_KEY });
    expect(rejected.saved).toBe(false);
    expect(rejected.error).toBeTruthy();
    expect(rejected.apiKey).toBe(VALID_KEY);
    expect(applyByokSave(validForm, accept).saved).toBe(true);
  });

  it('clears with saveByokConfig(null), empties the form, and reports success', () => {
    const { values } = installLocalStorage({
      [BYOK_KEY]: JSON.stringify({ provider: 'gemini', apiKey: VALID_KEY }),
    });
    const persist = vi.fn(() => true);

    const state = applyByokSave({ provider: 'gemini', apiKey: '', model: 'old-model' }, persist);

    expect(persist).toHaveBeenCalledWith(null);
    expect(state).toEqual({ apiKey: '', model: '', saved: true, error: null });

    const realClear = applyByokSave({ provider: 'gemini', apiKey: '', model: '' });
    expect(realClear.saved).toBe(true);
    expect(values.has(BYOK_KEY)).toBe(false);
    expect(getByokConfig()).toBeNull();
  });
});

describe('SettingsPanel BYOK UI contract', () => {
  const source = readFileSync(join(process.cwd(), 'src/components/settings/SettingsPanel.tsx'), 'utf8');
  const declarations = source
    .slice(0, source.indexOf('export function SettingsPanel()'))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');

  it('stays client-only with no browser API at module scope', () => {
    expect(source.startsWith("'use client';")).toBe(true);
    expect(declarations).not.toMatch(/\b(window|document|localStorage|navigator|AudioContext)\b/);
  });

  it('wires the storage helper result into an accessible alert instead of unconditional success', () => {
    expect(source, 'helper result is applied').toContain('const next = applyByokSave(');
    expect(source, 'Saved follows helper result').toContain('setByokSaved(next.saved)');
    expect(source, 'failure follows helper result').toContain('setByokError(next.error)');
    expect(source, 'no unconditional success').not.toContain('setByokSaved(true)');
    expect(source, 'alert role').toContain('role="alert"');
    expect(source, 'key input describes the alert').toContain("aria-describedby={byokError ? 'byok-error' : undefined}");
    expect(source, 'Saved label remains conditional').toContain("{byokSaved ? 'Saved' : 'Save key'}");
    expect(source, 'backup exclusion unchanged').toContain('BYOK keys, bridge tokens, and');
    expect(source, 'backup exclusion unchanged').toContain('all other credentials are never included.');
  });
});
