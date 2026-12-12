// Renders each top-level scene object alone into a 4x MSAA half-float target
// (like the composer) and reports objects that write NaN/Inf or values > 16.
async (page) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('http://127.0.0.1:8765/index.html?v=' + Date.now());
  await page.waitForFunction(() => window.__game && window.__game.forest, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  const views = [
    { pos: [0, 60, 200], look: [350, 310, -590] },
    { pos: [0, 95, 260], look: [0, 10, 0] },
    { pos: [120, 30, 120], look: [0, 10, 0] },
  ];
  const out = [];
  for (const v of views) {
    await page.evaluate((v) => { window.__game.debugCam = v; }, v);
    await page.waitForTimeout(500);
    out.push(await page.evaluate(() => {
      const G = window.__game; const r = G.renderer; const sc = G.scene;
      G.camera.updateMatrixWorld();
      const W = 960, H = 540;
      const RT = G.composer.renderTarget1.constructor;
      const rt = new RT(W, H, { type: 1016, samples: 4 });
      const buf = new Uint16Array(W * H * 4);
      const vis = sc.children.map(o => o.visible);
      const bad = [];
      const scan = () => { let b = 0, hot = 0, max = 0; for (let i = 0; i < W * H; i++) for (let k = 0; k < 3; k++) { const h = buf[i * 4 + k]; const e = (h >> 10) & 31; if (e === 31) b++; else { const v = (h & 0x8000) ? 0 : Math.pow(2, e - 15) * (1 + (h & 1023) / 1024); if (v > 16) hot++; if (v > max) max = v; } } return { b, hot, max: +max.toFixed(2) }; };
      const renderOnly = (idx) => { sc.children.forEach((o, i) => { o.visible = idx.includes(i) || o.isLight; }); r.setRenderTarget(rt); r.setClearColor(0, 1); r.clear(); r.render(sc, G.camera); r.readRenderTargetPixels(rt, 0, 0, W, H, buf); };
      sc.children.forEach((o, i) => { if (!vis[i] || o.isLight) return; renderOnly([i]); const s = scan(); if (s.b || s.hot) bad.push([i, o.type, o.name, s]); });
      sc.children.forEach((o, i) => { o.visible = vis[i]; });
      r.setRenderTarget(rt); r.clear(); r.render(sc, G.camera); r.readRenderTargetPixels(rt, 0, 0, W, H, buf); const all = scan();
      r.setRenderTarget(null); rt.dispose();
      return { bad, all };
    }));
  }
  return out;
}
