// Playwright helper: load the game, hide the title UI, shoot fixed debug views.
async (page) => {
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://127.0.0.1:8765/index.html?v=' + Date.now());
  await page.waitForFunction(() => window.__game && window.__game.forest, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.addStyleTag({ content: '#title{display:none!important}' });
  const views = await page.evaluate(() => {
    const G = window.__game;
    const pl = G.forest.placements;
    let p = pl[0], bd = 1e9;
    for (const q of pl) { const d = Math.abs(Math.hypot(q.x, q.z) - 240); if (d < bd) { bd = d; p = q; } }
    const h = G.village.houses[20];
    const fx = Math.sin(h.rotY), fz = Math.cos(h.rotY);
    return {
      tree: { pos: [p.x + 14, p.y + 6, p.z + 14], look: [p.x, p.y + 6, p.z] },
      treeFar: { pos: [p.x + 60, p.y + 25, p.z + 60], look: [p.x, p.y + 4, p.z] },
      house: { pos: [h.x + fx * 16 + fz * 6, h.baseY + 5, h.z + fz * 16 - fx * 6], look: [h.x, h.baseY + 4, h.z] },
      aerial: { pos: [0, 95, 260], look: [0, 10, 0] },
      mountains: { pos: [150, 60, 300], look: [900, 140, -500] },
    };
  });
  const out = {};
  for (const [k, v] of Object.entries(views)) {
    await page.evaluate((x) => { window.__game.debugCam = x; }, v);
    await page.waitForTimeout(1500);
    out[k] = await page.evaluate(() => window.__game.fps);
    await page.screenshot({ path: `shots/v-${k}.png` });
  }
  return { errs, fps: out };
}
