async (page) => {
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://127.0.0.1:8765/index.html?v=' + Date.now());
  await page.waitForFunction(() => window.__game && window.__game.forest, null, { timeout: 60000 });
  await page.evaluate(() => window.__game.startGame());
  await page.waitForTimeout(5000);
  await page.screenshot({ path: 'shots/v-play.png' });
  const set = async (name, f) => {
    await page.evaluate((f) => { window.__game.debugCam = { follow: f }; }, f);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `shots/${name}.png` });
  };
  await set('v-sleigh', [7, 1, 2.5, 0]);
  await set('v-deer', [5, 10, 2.0, 10]);
  await page.evaluate(() => { window.__game.debugCam = null; });
  return { errs, fps: await page.evaluate(() => window.__game.fps) };
}
