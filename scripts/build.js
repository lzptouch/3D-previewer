/**
 * 构建脚本:
 *  1. viewer-core → packages/viewer-core/dist/viewer.global.js (IIFE, window.ModelViewer3D)
 *     并复制到 vscode-extension/media/viewer.global.js
 *  2. dsh-plugin/client.src.js → dsh-plugin/client.js (IIFE 包进 __ModuleLoader__,
 *     external: react)
 *
 * 用法: node scripts/build.js
 */
const path = require('path');
const fs = require('fs');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');

async function main() {
  // 1. viewer-core 全局构建
  const viewerEntry = path.join(ROOT, 'packages/viewer-core/src/index.js');
  const viewerOut = path.join(ROOT, 'packages/viewer-core/dist/viewer.global.js');
  await esbuild.build({
    entryPoints: [viewerEntry],
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'ModelViewer3D',
    outfile: viewerOut,
    logLevel: 'info',
  });
  for (const dest of [
    path.join(ROOT, 'vscode-extension/media/viewer.global.js'),
  ]) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(viewerOut, dest);
  }
  console.log('viewer.global.js ->', viewerOut, '+ vscode-extension/media/');

  // 2. DSH client 模块(入口存在才构建)
  const clientEntry = path.join(ROOT, 'dsh-plugin/client.src.js');
  const clientOut = path.join(ROOT, 'dsh-plugin/client.js');
  if (fs.existsSync(clientEntry)) {
    const banner = 'window.__ModuleLoader__.load({\n  id: \'@local/dsh-3d-preview\',\n  factory(require, exports, module) {\n';
    const footer = '\nreturn { inject: [\'slots\'], apply: DSH3DPreviewClient.apply };\n  },\n});\n';
    await esbuild.build({
      entryPoints: [clientEntry],
      bundle: true,
      minify: true,
      format: 'iife',
      globalName: 'DSH3DPreviewClient',
      external: ['react'],
      banner: { js: banner },
      footer: { js: footer },
      outfile: clientOut,
      logLevel: 'info',
    });
    console.log('client.js ->', clientOut);
  } else {
    console.log('dsh-plugin/client.src.js 不存在,跳过 client 构建');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
