/**
 * 浏览器端验收测试驱动:
 *   1. 静态伺服项目根目录
 *   2. 用系统 Chrome(headless)打开 test/viewer-test.html
 *   3. 逐个加载 test-models/ 模型,断言状态栏/场景状态,并截图取证
 *   4. 错误路径断言(不支持的格式、损坏文件)
 *
 * 退出码 0 = 全部通过;1 = 有失败。
 * 用法: node scripts/run-browser-tests.mjs
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'test', 'screenshots');
mkdirSync(SHOTS, { recursive: true });

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.obj': 'text/plain', '.stl': 'application/octet-stream', '.ply': 'text/plain',
  '.dae': 'application/xml', '.png': 'image/png', '.json': 'application/json',
};

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, urlPath === '/' ? 'test/viewer-test.html' : urlPath);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const results = [];
let failed = 0;
function check(name, cond, info = '') {
  results.push({ name, pass: !!cond, info });
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--use-angle=metal', '--enable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

  await page.goto(`http://127.0.0.1:${port}/test/viewer-test.html`);
  await page.waitForFunction(() => window.__TEST && (window.__TEST.ready || window.__TEST.readyError), { timeout: 15000 });

  const readyError = await page.evaluate(() => window.__TEST.readyError);
  check('viewer 初始化(含 WebGL)', !readyError, readyError || 'ok');
  if (readyError) throw new Error('init failed');

  const models = [
    ['cube.glb', 'GLB'],
    ['multi.gltf', 'GLTF(外部 .bin companion)', { resources: { 'multi.bin': new Uint8Array(await readFile(path.join(ROOT, 'test-models', 'multi.bin'))) } }],
    ['torus.obj', 'OBJ'],
    ['pyramid.stl', 'STL'],
    ['sphere.ply', 'PLY'],
    ['cube.dae', 'DAE'],
  ];

  for (const [file, tag, extras] of models) {
    const ok = await page.evaluate(
      async ([f, ex]) => {
        try { await window.__loadModel('/test-models/' + f, f, ex || {}); return null; }
        catch (e) { return String(e && e.message || e); }
      }, [file, extras]);
    check(`${tag}: 加载成功`, ok === null, ok || '');
    if (ok !== null) continue;
    const status = await page.evaluate(() => window.__getStatus());
    const helpers = await page.evaluate(() => window.__helpers());
    check(`${tag}: 状态栏含 [${tag.split('(')[0].trim()}]`, status.includes('[' + tag.split('(')[0].trim() + ']'), status.slice(0, 90));
    check(`${tag}: 状态栏显示尺寸/网格间距/三角形`,
      /尺寸 .+ × .+ × /.test(status) && status.includes('网格间距') && status.includes('三角形'), status.slice(0, 120));
    check(`${tag}: 网格与坐标轴可见`, helpers.gridVisible && helpers.axesVisible, JSON.stringify(helpers));
    check(`${tag}: 场景已挂载模型`, helpers.hasModel && helpers.meshCount >= 1, `meshCount=${helpers.meshCount}`);
    await page.waitForTimeout(400); // 等几帧渲染
    const shotName = file.replace(/\.(\w+)$/, (_m, ext) => (file === 'cube.dae' ? '-dae.' + ext : '.' + ext));
    await page.screenshot({ path: path.join(SHOTS, shotName.replace(/\.(\w+)$/, '.png')) });
  }

  // 相机操作:旋转/平移/缩放 + 显示开关
  const cam0 = await page.evaluate(() => window.__viewer.camera.position.toArray());
  await page.evaluate(() => {
    const v = window.__viewer;
    v.camera.position.set(5, 3, 6); v.controls.update();          // 模拟旋转/缩放
    v.controls.target.set(0.5, 0.5, 0); v.controls.update();      // 模拟平移
    v.toggleWireframe(); v.toggleGrid(); v.toggleAxes(); v.toggleAutoRotate();
  });
  await page.waitForTimeout(300);
  const cam1 = await page.evaluate(() => window.__viewer.camera.position.toArray());
  check('相机移动生效', JSON.stringify(cam0) !== JSON.stringify(cam1), `${cam0} -> ${cam1}`);
  const toggles = await page.evaluate(() => window.__helpers());
  check('显示开关生效(网格/坐标轴隐藏)', !toggles.gridVisible && !toggles.axesVisible, JSON.stringify(toggles));
  await page.evaluate(() => { const v = window.__viewer; v.toggleWireframe(); v.toggleGrid(); v.toggleAxes(); v.toggleAutoRotate(); });
  await page.screenshot({ path: path.join(SHOTS, 'camera-moved.png') });

  // 错误路径
  const err1 = await page.evaluate(async () => {
    try { await window.__viewer.loadBuffer(new ArrayBuffer(4), 'model.xyz'); return null; }
    catch (e) { return window.__getStatus(); }
  });
  check('不支持的扩展名提示', err1 && err1.includes('不支持的格式'), String(err1).slice(0, 80));

  const err2 = await page.evaluate(async () => {
    const junk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    try { await window.__viewer.loadBuffer(junk.buffer.slice(0), 'bad.glb'); return null; }
    catch (e) { return window.__getStatus(); }
  });
  check('损坏文件提示且可恢复', err2 && err2.includes('解析失败'), String(err2).slice(0, 80));
  const recover = await page.evaluate(async () => {
    try { await window.__loadModel('/test-models/torus.obj', 'torus.obj', {}); return window.__getStatus(); }
    catch (e) { return 'RELOAD-FAIL: ' + e.message; }
  });
  check('错误后可继续加载模型', recover.includes('[OBJ]'), String(recover).slice(0, 80));

  const fatal = consoleErrors.filter((e) => !/favicon/.test(e));
  check('无未捕获控制台错误', fatal.length === 0, fatal.join(' | ').slice(0, 200));
} catch (e) {
  failed++;
  console.log('FAIL  测试执行异常 —', e.message);
} finally {
  await browser?.close().catch(() => {});
  server.close();
}

console.log(`\n${results.length} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
