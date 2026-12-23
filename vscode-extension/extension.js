/**
 * ModelViewer 3D —— VSCode 扩展宿主。
 *
 * - CustomReadonlyEditorProvider:用 *.glb/gltf/obj/stl/ply/fbx/dae 打开时
 *   在自定义编辑器标签页中渲染 three.js 预览。
 * - 主文件字节经 postMessage(base64)传入 webview;.gltf 引用的 .bin/贴图、
 *   .obj 引用的 .mtl/贴图会从同目录尽力读取并一并传入(companion 资源)。
 */
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const MODEL_EXTS = new Set(['.glb', '.gltf', '.obj', '.stl', '.ply', '.fbx', '.dae']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.ktx2']);

function toBase64(buf) {
  return Buffer.from(buf).toString('base64');
}

async function readIfExists(filePath) {
  try {
    return await fs.promises.readFile(filePath);
  } catch {
    return null;
  }
}

/**
 * 尽力收集 companion 资源:
 *  - .gltf: JSON 中 buffers[].uri / images[].uri(跳过 data: 内联)
 *  - .obj:  mtllib 引用的 .mtl(单独返回 mtlText),以及 mtl 中 map_* 贴图
 */
async function collectCompanions(mainFile, mainExt, mainText) {
  const dir = path.dirname(mainFile);
  const base = path.basename(mainFile).replace(/\.[^.]+$/, '');
  const resources = {};
  let mtlText = null;

  const grab = async (rel) => {
    if (!rel || /^(data:|https?:|file:)/i.test(rel)) return;
    const clean = decodeURIComponent(rel).replace(/^\.\//, '');
    if (path.isAbsolute(clean) || clean.includes('..')) return; // 只支持同目录树内
    const buf = await readIfExists(path.join(dir, clean));
    if (buf) resources[clean] = toBase64(buf);
  };

  if (mainExt === '.gltf') {
    try {
      const json = JSON.parse(mainText);
      for (const b of json.buffers || []) await grab(b.uri);
      for (const im of json.images || []) await grab(im.uri);
    } catch { /* 主文件不是合法 JSON 时交给 viewer 报错 */ }
  } else if (mainExt === '.obj') {
    const mtlRef = (mainText.match(/^mtllib\s+(.+)$/m) || [])[1];
    const mtlName = mtlRef ? mtlRef.trim().split(/\s+/)[0] : base + '.mtl';
    const mtlBuf = await readIfExists(path.join(dir, mtlName));
    if (mtlBuf) {
      mtlText = mtlBuf.toString('utf8');
      const refs = new Set();
      for (const m of mtlText.matchAll(/^\s*map_[A-Za-z]+\s+(.+)$/gm)) {
        const parts = m[1].trim().split(/\s+/);
        const tex = parts[parts.length - 1];
        if (tex && !/^(data:|https?:)/i.test(tex)) refs.add(tex.replace(/^\.\//, ''));
      }
      for (const r of refs) await grab(r);
    }
  }
  return { resources, mtlText };
}

function getWebviewHtml(webview, extensionUri, nonce) {
  const scriptUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'media', 'viewer.global.js'));
  const csp =
    `default-src 'none'; img-src ${webview.cspSource} data: blob:; ` +
    `style-src 'unsafe-inline'; script-src 'nonce-${nonce}';`;
  return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>3D Preview</title>
<style>
  html, body, #stage { margin: 0; padding: 0; height: 100%; overflow: hidden; background: #1b1d21; }
  #stage { position: fixed; inset: 0; }
  #err { position: fixed; left: 12px; top: 12px; color: #ff7a7a; font: 13px monospace; white-space: pre-wrap; z-index: 9; }
</style>
</head>
<body>
<div id="stage"></div>
<div id="err"></div>
<script nonce="${nonce}" src="${scriptUri}"></script>
<script nonce="${nonce}">
(function () {
  const err = (m) => { document.getElementById('err').textContent += m + '\\n'; };
  let viewer = null;
  try {
    viewer = new ModelViewer3D.ModelViewer(document.getElementById('stage'));
    window.__viewer = viewer;
  } catch (e) {
    err('WebGL 初始化失败: ' + (e && e.message || e));
    return;
  }
  window.addEventListener('message', async (ev) => {
    const msg = ev.data;
    if (!msg || msg.type !== 'model') return;
    try {
      const buf = Uint8Array.from(atob(msg.dataBase64), (c) => c.charCodeAt(0)).buffer;
      const resources = {};
      for (const rel of Object.keys(msg.resources || {})) {
        resources[rel] = Uint8Array.from(atob(msg.resources[rel]), (c) => c.charCodeAt(0));
      }
      await viewer.loadBuffer(buf, msg.name, { resources, mtlText: msg.mtlText || null });
    } catch (e) {
      err('加载失败: ' + (e && e.message || e));
    }
  });
  // webview 就绪后通知宿主(acquireVsCodeApi 必须在 webview 内联脚本中调用)
  const vscodeApi = acquireVsCodeApi();
  vscodeApi.postMessage({ type: 'ready' });
})();
</script>
</body>
</html>`;
}

class PreviewProvider {
  constructor(extensionUri) {
    this.extensionUri = extensionUri;
  }

  openCustomDocument(uri) {
    // 只读预览,无需 document 数据模型
    return { uri, dispose: () => {} };
  }

  async resolveCustomEditor(document, webviewPanel) {
    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')],
    };
    const nonce = String(Date.now()) + String(Math.random()).slice(2);
    webviewPanel.webview.html = getWebviewHtml(webviewPanel.webview, this.extensionUri, nonce);

    webviewPanel.webview.onDidReceiveMessage(async (msg) => {
      if (msg && msg.type === 'ready') {
        await this._pushModel(document.uri, webviewPanel.webview);
      }
    });
  }

  async _pushModel(uri, webview) {
    const ext = path.extname(uri.fsPath).toLowerCase();
    let buf = await fs.promises.readFile(uri.fsPath);
    let text = null;
    if (ext === '.gltf' || ext === '.obj' || ext === '.dae') {
      text = buf.toString('utf8');
    }
    const { resources, mtlText } = await collectCompanions(uri.fsPath, ext, text || '');
    webview.postMessage({
      type: 'model',
      name: path.basename(uri.fsPath),
      dataBase64: toBase64(buf),
      resources,
      mtlText,
    });
  }
}

function activate(context) {
  const provider = new PreviewProvider(context.extensionUri);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider('modelviewer3d.preview', provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('modelviewer3d.open', async (uri) => {
      const target = uri || (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri);
      if (!target || !MODEL_EXTS.has(path.extname(target.fsPath || '').toLowerCase())) {
        vscode.window.showWarningMessage('请先选择一个 3D 模型文件 (glb/gltf/obj/stl/ply/fbx/dae)');
        return;
      }
      await vscode.commands.executeCommand('vscode.openWith', target, 'modelviewer3d.preview');
    }),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
