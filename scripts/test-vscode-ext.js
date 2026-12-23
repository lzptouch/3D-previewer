/**
 * VSCode 扩展宿主逻辑的 Node 冒烟测试(vscode API 打桩):
 *  - activate 注册 customEditor provider 与命令
 *  - collectCompanions:.gltf 收集 .bin/.obj 收集 .mtl
 *  - _pushModel 产出 base64 + resources 消息
 *  - webview HTML 含 CSP nonce 与 viewer 脚本引用
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');

let failed = 0;
const check = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? ' — ' + info : ''}`);
  if (!cond) failed++;
};

// ---- 打桩 vscode 模块 ----
const registered = { editors: [], commands: [], warnings: [] };
const stub = {
  window: {
    registerCustomEditorProvider: (id, p) => { registered.editors.push({ id, p }); return { dispose() {} }; },
    showWarningMessage: (m) => registered.warnings.push(m),
    activeTextEditor: null,
  },
  commands: {
    registerCommand: (id, fn) => { registered.commands.push({ id, fn }); return { dispose() {} }; },
    executeCommand: async (...a) => { registered.executed = a; },
  },
  Uri: {
    joinPath: (base, ...segs) => ({ fsPath: path.join(base.fsPath, ...segs), scheme: 'file' }),
    file: (fsPath) => ({ fsPath, scheme: 'file' }),
  },
  ViewColumn: { One: 1 },
};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  if (request === 'vscode') return 'vscode-stub';
  return origResolve.call(this, request, ...args);
};
Module._cache['vscode-stub'] = {
  exports: stub, loaded: true, id: 'vscode-stub', filename: 'vscode-stub', path: '.', paths: [],
  children: [], parent: null, require: Module.prototype.require,
};

const ext = require('../vscode-extension/extension.js');

(async () => {
  check('module exports activate/deactivate',
    typeof ext.activate === 'function' && typeof ext.deactivate === 'function');

  // activate
  const subscriptions = [];
  ext.activate({ extensionUri: { fsPath: path.join(__dirname, '..', 'vscode-extension') },
    subscriptions });
  check('注册 customEditor modelviewer3d.preview',
    registered.editors.some((e) => e.id === 'modelviewer3d.preview'));
  check('注册命令 modelviewer3d.open',
    registered.commands.some((c) => c.id === 'modelviewer3d.open'));
  const provider = registered.editors[0] && registered.editors[0].p;

  // resolveCustomEditor 产出 HTML
  const panel = {
    webview: {
      options: null, html: '',
      asWebviewUri: (u) => ({ toString: () => 'https://webview.local/' + path.basename(u.fsPath) }),
      onDidReceiveMessage: (fn) => { panel._msgHandler = fn; },
      postMessage: (m) => { panel._posted = m; },
    },
  };
  await provider.resolveCustomEditor({ uri: { fsPath: '/tmp/x.glb' } }, panel);
  check('webview options 允许脚本',
    panel.webview.options && panel.webview.options.enableScripts === true);
  check('HTML 含 CSP 与 nonce', /Content-Security-Policy[^>]*nonce-/.test(panel.webview.html));
  check('HTML 引用 viewer.global.js', panel.webview.html.includes('viewer.global.js'));
  check('HTML 内联脚本带 nonce', /<script nonce="[^"]+">/.test(panel.webview.html));

  // _pushModel: .gltf + .bin companion
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mv3d-'));
  const gltf = {
    asset: { version: '2.0' },
    buffers: [{ uri: 'scene.bin', byteLength: 4 }],
    images: [{ uri: 'tex.png' }],
  };
  fs.writeFileSync(path.join(tmp, 'a.gltf'), JSON.stringify(gltf));
  fs.writeFileSync(path.join(tmp, 'scene.bin'), Buffer.from([1, 2, 3, 4]));
  fs.writeFileSync(path.join(tmp, 'tex.png'), Buffer.from('fakepng'));
  const webview = { postMessage: (m) => { webview.msg = m; } };
  await provider._pushModel({ fsPath: path.join(tmp, 'a.gltf') }, webview);
  check('gltf: 主文件 base64 传出', webview.msg && webview.msg.type === 'model' && webview.msg.dataBase64.length > 0);
  check('gltf: 收集 scene.bin companion',
    webview.msg.resources && webview.msg.resources['scene.bin'] === Buffer.from([1, 2, 3, 4]).toString('base64'));
  check('gltf: 收集贴图 companion',
    webview.msg.resources && webview.msg.resources['tex.png'] === Buffer.from('fakepng').toString('base64'));

  // _pushModel: .obj + .mtl + 贴图
  const objText = 'mtllib a.mtl\no x\nv 0 0 0\nf 1 1 1\n';
  fs.writeFileSync(path.join(tmp, 'a.obj'), objText);
  fs.writeFileSync(path.join(tmp, 'a.mtl'),
    'newmtl m\nKd 1 0 0\nmap_Kd -s 1 1 1 ./diffuse.png\n');
  fs.writeFileSync(path.join(tmp, 'diffuse.png'), Buffer.from('fakepng2'));
  await provider._pushModel({ fsPath: path.join(tmp, 'a.obj') }, webview);
  check('obj: mtlText 传出', webview.msg.mtlText && webview.msg.mtlText.includes('newmtl'));
  check('obj: mtl 贴图收集为 companion',
    webview.msg.resources && webview.msg.resources['diffuse.png'] === Buffer.from('fakepng2').toString('base64'));

  // 命令:非模型文件给出警告
  await registered.commands[0].fn({ fsPath: '/tmp/readme.txt' });
  check('非模型文件警告', registered.warnings.length === 1);
  await registered.commands[0].fn({ fsPath: path.join(tmp, 'a.obj') });
  check('模型文件触发 openWith',
    registered.executed && registered.executed[0] === 'vscode.openWith' &&
    registered.executed[2] === 'modelviewer3d.preview');

  fs.rmSync(tmp, { recursive: true, force: true });
  Module._resolveFilename = origResolve;
  console.log(`\n${failed ? failed + ' failed' : 'all vscode-ext checks passed'}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('FAIL 执行异常 —', e); process.exit(1); });
