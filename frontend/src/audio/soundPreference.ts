// 効果音のオン/オフ設定（issue #155）。
// 他アプリで音声を使っているかはブラウザAPIでは検知できないため、
// 既定はオフとし、利用者が切り替えた設定をlocalStorageへ保存して次回も引き継ぐ。
const STORAGE_KEY = 'kingyo:sound-enabled';

export function loadSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    // プライベートモード等でlocalStorageが使えない場合は既定（オフ）
    return false;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // 保存できなくても、そのセッション内の切り替え自体は有効にする
  }
}
