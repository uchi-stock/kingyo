import { afterEach, describe, expect, it } from 'vitest';
import { loadSoundEnabled, saveSoundEnabled } from './soundPreference';

describe('soundPreference', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it('未保存の場合は既定でオフ（issue #155）', () => {
    expect(loadSoundEnabled()).toBe(false);
  });

  it('保存した設定を読み戻せる', () => {
    saveSoundEnabled(true);
    expect(loadSoundEnabled()).toBe(true);
    saveSoundEnabled(false);
    expect(loadSoundEnabled()).toBe(false);
  });
});
