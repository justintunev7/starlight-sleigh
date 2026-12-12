// Retina-size gameplay test (1728x1000 @2x). Reports per-second FPS, governor scale and frame-time percentiles.
async (page) => {
  const browser = page.context().browser();
  const ctx = await browser.newContext({ viewport: { width: 1728, height: 1000 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await p.goto('http://127.0.0.1:8765/index.html?v=' + Date.now());
  await p.waitForFunction(() => window.__game && window.__game.forest, null, { timeout: 60000 });
  await p.evaluate(() => window.__game.startGame());
  await p.waitForTimeout(4000);
  const samples = [];
  for (let i = 0; i < 12; i++) {
    await p.keyboard.down(i % 4 < 2 ? 'ArrowLeft' : 'ArrowRight');
    if (i % 3 === 0) await p.keyboard.down('Shift');
    await p.waitForTimeout(1000);
    await p.keyboard.up('Shift');
    await p.keyboard.up(i % 4 < 2 ? 'ArrowLeft' : 'ArrowRight');
    samples.push(await p.evaluate(() => [window.__game.fps, +window.__game.gov.scale.toFixed(2)]));
  }
  const ft = await p.evaluate(() => {
    const a = [...window.__game.gov.frameMs].sort((x, y) => x - y);
    const q = (x) => +a[Math.floor(a.length * x)].toFixed(1);
    return { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: +a[a.length - 1].toFixed(1) };
  });
  await p.screenshot({ path: 'shots/perf-retina.png' });
  await ctx.close();
  return { errs, samples, ft };
}
