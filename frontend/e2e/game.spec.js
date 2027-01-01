import { mergeTests } from '@playwright/test';
import { expect, test as coverageTest } from './coverageFixture.js';
import { test as pageErrorTest } from './pageErrorFixture.js';
import { captureScreenshot } from './screenshot.js';

// ビルド成果物を実ブラウザで動かし、フォールバック操作（ポインタでポイを動かし、
// タップで掬う、issue #124）で一通り遊ぶE2E（issue #170）。
// センサー操作の検証は、vitest（usePoiMotion.test.ts・Poi.test.tsx等）に任せる
const test = mergeTests(coverageTest, pageErrorTest);

// 検証端末（iPhone）に近い画面にする。Service Workerは止める。本番のランキングAPIは
// 別オリジンでキャッシュ対象外だが、E2Eでは同一オリジンへ中継するため、有効だと
// 古い応答が返りうる
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  serviceWorkers: 'block',
});

const INITIAL_GOLDFISH_COUNT = 8;
const MANUAL_CONTROL_HINT = /画面をなぞってポイを操作してください/;

// 当たり判定（catchGoldfish.ts）は、金魚との距離を画面の幅・高さに対する割合で見る。
// 10以内で捕獲、3以内は金魚が1匹増えるボーナスになる。金魚は読み取りからタップまでの間にも
// 動くため、境界から余裕を取る
const CATCH_MIN = 4.5;
const CATCH_MAX = 8;
const MISS_MIN = 14;

/**
 * pond内を格子状に調べ、条件に合うタップ位置（CSSピクセル）を返す。無ければnull。
 * kind 'catch': 最も近い金魚がCATCH_MIN〜CATCH_MAXの位置。'miss': どの金魚からもMISS_MIN以上離れた位置
 */
function findTapPoint(page, kind) {
  return page.evaluate(
    ({ kind, catchMin, catchMax, missMin }) => {
      const pond = document.querySelector('[data-testid="pond"]').getBoundingClientRect();
      const fish = [...document.querySelectorAll('[data-testid="goldfish"]')].map((element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      });
      for (let y = pond.top + 8; y < pond.bottom - 8; y += 6) {
        for (let x = pond.left + 8; x < pond.right - 8; x += 6) {
          const nearest = Math.min(
            ...fish.map((f) => Math.hypot(((f.x - x) / window.innerWidth) * 100, ((f.y - y) / window.innerHeight) * 100)),
          );
          const matched = kind === 'catch' ? nearest >= catchMin && nearest <= catchMax : nearest >= missMin;
          if (matched) {
            return { x, y };
          }
        }
      }
      return null;
    },
    { kind, catchMin: CATCH_MIN, catchMax: CATCH_MAX, missMin: MISS_MIN },
  );
}

/** 条件に合う位置が現れるまで待って、タップする */
async function tapPond(page, kind) {
  let point = null;
  await expect
    .poll(
      async () => {
        point = await findTapPoint(page, kind);
        return point !== null;
      },
      { timeout: 30_000, intervals: [50, 100, 200] },
    )
    .toBe(true);
  await page.touchscreen.tap(point.x, point.y);
  return point;
}

async function openGame(page) {
  await page.goto('/');
  await expect(page.getByTestId('goldfish')).toHaveCount(INITIAL_GOLDFISH_COUNT);
}

test.describe('加速度センサーが無い環境', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      delete window.DeviceMotionEvent;
    });
  });

  test('起動すると、フォールバック操作の案内と金魚が表示される', async ({ page }, testInfo) => {
    await openGame(page);

    await expect(page.getByRole('heading', { name: '金魚掬い' })).toBeVisible();
    await expect(page.getByText(MANUAL_CONTROL_HINT)).toBeVisible();
    await expect(page.getByTestId('poi-debug')).toContainText('許可: unsupported');
    // カメラはアプリから許可を求めない（issue #77）。映像なしの背景で遊べる
    await expect(page.getByTestId('camera-background')).toBeAttached();
    await expect(page.getByTestId('camera-video')).toHaveCount(0);

    await captureScreenshot(page, testInfo, 'game-start', '起動直後のゲーム画面（センサーなし）');
  });

  test('掬い損ねると、金魚は減らず、タップした位置へポイが動いてタイマーが始まる', async ({ page }, testInfo) => {
    await openGame(page);
    await expect(page.getByTestId('elapsed-timer')).toHaveText('タイム: 00:00.0');

    const point = await tapPond(page, 'miss');

    await expect(page.getByTestId('elapsed-timer')).not.toHaveText('タイム: 00:00.0');
    await expect(page.getByTestId('goldfish')).toHaveCount(INITIAL_GOLDFISH_COUNT);
    await expect(page.getByTestId('game-over-message')).toHaveCount(0);
    const marker = await page.getByTestId('poi-marker').boundingBox();
    expect(Math.abs(marker.x + marker.width / 2 - point.x)).toBeLessThan(5);
    expect(Math.abs(marker.y + marker.height / 2 - point.y)).toBeLessThan(5);

    await captureScreenshot(page, testInfo, 'scoop-miss', '掬い損ねた直後（金魚は8匹のまま）');
  });

  test('全ての金魚を掬うとクリアになり、記録がランキングに残る', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await openGame(page);
    const goldfish = page.getByTestId('goldfish');

    for (let remaining = INITIAL_GOLDFISH_COUNT; remaining > 0; remaining -= 1) {
      await tapPond(page, 'catch');
      // 捕獲の演出が終わると、金魚が取り除かれる
      await expect(goldfish).toHaveCount(remaining - 1);
      if (remaining === INITIAL_GOLDFISH_COUNT) {
        await captureScreenshot(page, testInfo, 'scoop-success', '1匹掬った直後');
      }
    }

    await expect(page.getByTestId('game-clear-message')).toBeVisible();
    await captureScreenshot(page, testInfo, 'game-clear', '全ての金魚を掬ったクリア画面');

    await page.getByTestId('show-ranking-button').click();
    const record = page.getByTestId('ranking-list').getByText(`（${INITIAL_GOLDFISH_COUNT}匹）`);
    await expect(record.first()).toBeVisible();
    await captureScreenshot(page, testInfo, 'ranking', 'ランキング画面');

    // 読み込み直しても残ることで、APIへ保存されたことを確かめる
    await page.reload();
    await page.getByTestId('show-ranking-button').click();
    await expect(record.first()).toBeVisible();

    await page.getByTestId('back-to-game-button').click();
    await expect(goldfish).toHaveCount(INITIAL_GOLDFISH_COUNT);
  });
});

test('iOSのようにセンサーの許可が拒否されても、フォールバック操作へ切り替わる', async ({ page }) => {
  await page.addInitScript(() => {
    window.DeviceMotionEvent.requestPermission = () => Promise.resolve('denied');
  });
  await openGame(page);
  await expect(page.getByTestId('poi-debug')).toContainText('許可: unknown');

  // 画面への最初のタップが、許可の要求になる（issue #63）
  await page.getByRole('heading', { name: '金魚掬い' }).tap();

  await expect(page.getByTestId('poi-debug')).toContainText('許可: denied');
  await expect(page.getByText(MANUAL_CONTROL_HINT)).toBeVisible();
});
