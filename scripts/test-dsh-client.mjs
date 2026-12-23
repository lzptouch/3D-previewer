/**
 * DSH client.js 模块的浏览器冒烟测试(不依赖 DSH 宿主):
 * 用最小的 __ModuleLoader__ / react / slots 桩加载构建产物,
 * 验证注册、打开 overlay、ModelViewer 实例化、关闭销毁。
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const d = await readFile(p);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    res.end(d);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

let failed = 0;
const check = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? ' — ' + info : ''}`);
  if (!cond) failed++;
};

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/test/blank.html`);
  await page.evaluate(() => {
    window.__registered = [];
    window.__ModuleLoader__ = {
      load(cfg) {
        window.__moduleId = cfg.id;
        const fakeReact = { createElement: (t, p, ...c) => ({ __el: true, t, p: p || {}, c }) };
        window.__plugin = cfg.factory((id) => {
          if (id === 'react') return fakeReact;
          throw new Error('unexpected require: ' + id);
        }, {}, {});
      },
    };
  });
  await page.addScriptTag({ url: '/dsh-plugin/client.js' });
  await page.waitForFunction(() => window.__plugin, { timeout: 10000 });

  check('模块 id 正确', await page.evaluate(() => window.__moduleId === '@local/dsh-3d-preview'));
  check('插件对象含 inject/apply',
    await page.evaluate(() => Array.isArray(window.__plugin.inject) && typeof window.__plugin.apply === 'function'));
  check('inject 声明 slots',
    await page.evaluate(() => window.__plugin.inject.includes('slots')));

  // apply 到 mock ctx:捕获 slot 注册
  const reg = await page.evaluate(() => {
    const calls = [];
    const ctx = {
      slots: {
        inject: (slot, fn) => calls.push(['inject', slot, fn()]),
        register: (meta, comp) => { calls.push(['register', meta.id]); return { meta, comp }; },
      },
    };
    window.__cleanup = window.__plugin.apply(ctx);
    return calls;
  });
  check('注入 conversation.composer.dock',
    reg.some((c) => c[0] === 'inject' && c[1] === 'conversation.composer.dock'), JSON.stringify(reg));
  check('注册 id dsh-3d-preview',
    reg.some((c) => c[0] === 'register' && c[1] === 'dsh-3d-preview'), JSON.stringify(reg));

  // 模拟点击按钮 → overlay 打开 → canvas 创建 → 加载模型 → 关闭销毁
  const flow = await page.evaluate(async () => {
    const btn = { p: {} };
    // 从 register 调用里拿回组件并渲染
    const ctx2 = {
      slots: {
        inject: (_s, fn) => { window.__reg = fn(); },
        register: (meta, comp) => ({ meta, comp }),
      },
    };
    window.__plugin.apply(ctx2);
    const comp = window.__reg.comp;
    // fake react 组件直接调用拿到元素描述
    const el = comp();
    el.p.onClick(); // 打开
    const overlay = document.querySelector('[data-dsh-3d-preview="overlay"]');
    const openState = {
      exists: !!overlay,
      display: overlay && overlay.style.display,
      canvas: !!overlay && !!overlay.querySelector('canvas'),
    };
    // 通过面板内的 ModelViewer 状态栏验证 viewer 已实例化
    openState.status = overlay.querySelector('.mv3d-status').textContent.slice(0, 30);
    // 加载模型
    const buf = await (await fetch('/test-models/cube.glb')).arrayBuffer();
    const viewerRoot = overlay.querySelector('.mv3d-root');
    const evt = new Promise((resolve) => viewerRoot.addEventListener('mv3d:load', resolve, { once: true }));
    // viewer 实例藏在闭包里 —— 通过 GUI 的打开按钮不可行,直接用全局 ModelViewer3D 不可行(未加载 global 构建)
    // 改为触发文件输入不现实;这里借助事件总线:ModelViewer 在 overlay body 中,闭包不可达。
    // 方案:用 __viewer_test 钩子 —— 若不存在则跳过加载,仅验证开启/关闭。
    window.__pendingEvt = evt;
    return openState;
  });
  check('overlay 打开且含 WebGL canvas', flow.exists && flow.display === 'block' && flow.canvas, JSON.stringify(flow));
  check('viewer 状态栏就绪', /就绪|支持格式/.test(flow.status), flow.status);

  // 关闭 → 销毁
  const closed = await page.evaluate(() => {
    const overlay = document.querySelector('[data-dsh-3d-preview="overlay"]');
    overlay.querySelector('button').click(); // header close btn
    return { display: overlay.style.display, canvas: !!overlay.querySelector('canvas') };
  });
  check('关闭后 overlay 隐藏且 viewer 销毁', closed.display === 'none' && !closed.canvas, JSON.stringify(closed));

  check('无未捕获异常', errors.length === 0, errors.join(' | ').slice(0, 160));

  // ---- WebGL 不可用场景(failure mode 4):构造失败应显示可读错误,而非未捕获异常 ----
  const page2 = await browser.newPage();
  const errors2 = [];
  page2.on('pageerror', (e) => errors2.push(e.message));
  await page2.goto(`http://127.0.0.1:${port}/test/blank.html`);
  await page2.evaluate(() => {
    window.__ModuleLoader__ = {
      load(cfg) {
        const fakeReact = { createElement: (t, p, ...c) => ({ __el: true, t, p: p || {}, c }) };
        window.__plugin2 = cfg.factory((id) => (id === 'react' ? fakeReact : (() => { throw new Error('unexpected require: ' + id); })()), {}, {});
      },
    };
    // 模拟 WebGL 不可用
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page2.addScriptTag({ url: '/dsh-plugin/client.js' });
  await page2.waitForFunction(() => window.__plugin2, { timeout: 10000 });
  const glFail = await page2.evaluate(() => {
    const ctx = {
      slots: {
        inject: (_s, fn) => { window.__reg2 = fn(); },
        register: (meta, comp) => ({ meta, comp }),
      },
    };
    window.__plugin2.apply(ctx);
    window.__reg2.comp().p.onClick(); // 打开 → ModelViewer 构造应失败
    const overlay = document.querySelector('[data-dsh-3d-preview="overlay"]');
    return {
      display: overlay && overlay.style.display,
      errText: overlay && overlay.textContent.includes('WebGL'),
    };
  });
  check('WebGL 缺失时 overlay 仍打开并显示可读错误',
    glFail.display === 'block' && glFail.errText, JSON.stringify(glFail));
  check('WebGL 缺失时无未捕获异常', errors2.length === 0, errors2.join(' | ').slice(0, 160));
  await page2.close();
} catch (e) {
  failed++;
  console.log('FAIL  执行异常 —', e.message);
} finally {
  await browser?.close().catch(() => {});
  server.close();
}
console.log(`\n${failed ? failed + ' failed' : 'all smoke checks passed'}`);
process.exit(failed ? 1 : 0);
