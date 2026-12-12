// Plays for ~12 s with steering input and reports FPS, frame-time percentiles and governor scale.
async (page) => {
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://127.0.0.1:8765/index.html?v=' + Date.now());
  await page.waitForFunction(() => window.__game && window.__game.forest, null, { timeout: 60000 });
  await page.evaluate(() => window.__game.startGame());
  await page.waitForTimeout(4000);
  const samples = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.down(i % 4 < 2 ? 'ArrowLeft' : 'ArrowRight');
    await page.waitForTimeout(1000);
    await page.keyboard.up(i % 4 < 2 ? 'ArrowLeft' : 'ArrowRight');
    samples.push(await page.evaluate(() => [window.__game.fps, +window.__game.gov.scale.toFixed(2)]));
  }
  const ft = await page.evaluate(() => {
    const a = [...window.__game.gov.frameMs].sort((x, y) => x - y);
    const q = (p) => +a[Math.floor(a.length * p)].toFixed(1);
    return { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: +a[a.length - 1].toFixed(1) };
  });
  return { errs, samples, ft, state: await page.evaluate(() => window.__game.g.state) };
}
