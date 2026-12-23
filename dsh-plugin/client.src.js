/**
 * DSH client 半:在 composer.dock 注册「3D 预览」按钮,
 * 点击弹出全屏 overlay(portal 到 document.body),内嵌共享的 ModelViewer。
 *
 * 构建:node scripts/build.js → client.js(__ModuleLoader__ 模块格式)。
 */
import React from 'react';
import { ModelViewer } from '../packages/viewer-core/src/index.js';

const h = React.createElement;

let overlay = null; // { root, body, viewer }

function ensureOverlay() {
  if (overlay) return overlay;
  const root = document.createElement('div');
  root.setAttribute('data-dsh-3d-preview', 'overlay');
  root.style.cssText =
    'position:fixed;inset:0;z-index:2147483000;display:none;' +
    'background:rgba(8,9,12,0.78);backdrop-filter:blur(2px);';

  const panel = document.createElement('div');
  panel.style.cssText =
    'position:absolute;inset:3% 6%;display:flex;flex-direction:column;overflow:hidden;' +
    'background:#1b1d21;border:1px solid #3a3e45;border-radius:10px;' +
    'box-shadow:0 12px 48px rgba(0,0,0,.55);color:#d7dae0;' +
    "font:13px/1.5 -apple-system,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;";

  const header = document.createElement('div');
  header.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;' +
    'padding:8px 12px;border-bottom:1px solid #33363c;flex:none;';
  const title = document.createElement('span');
  title.textContent = '⬡ 3D 模型预览 — glb / gltf / obj / stl / ply / fbx / dae';
  title.style.cssText = 'font-weight:600;color:#e8eaee;';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭 ✕';
  close.style.cssText =
    'cursor:pointer;border:1px solid #4a4e55;background:transparent;color:#d7dae0;' +
    'border-radius:4px;padding:3px 10px;font-size:12px;';
  header.appendChild(title);
  header.appendChild(close);

  const body = document.createElement('div');
  body.style.cssText = 'position:relative;flex:1;min-height:0;';

  const errBox = document.createElement('div');
  errBox.style.cssText =
    'position:absolute;inset:0;display:none;align-items:center;justify-content:center;' +
    'color:#ff8a8a;font-size:13px;text-align:center;padding:0 24px;white-space:pre-wrap;';
  body.appendChild(errBox);

  panel.appendChild(header);
  panel.appendChild(body);
  root.appendChild(panel);
  document.body.appendChild(root);

  overlay = { root, body, viewer: null, errBox };
  close.addEventListener('click', closeViewer);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeViewer(); });
  return overlay;
}

function openViewer() {
  const ov = ensureOverlay();
  if (!ov.viewer) {
    try {
      ov.viewer = new ModelViewer(ov.body, { theme: 'dark' });
      ov.errBox.style.display = 'none';
    } catch (e) {
      // WebGL 不可用等环境错误:给出可读提示,不抛出未捕获异常
      if (ov.viewer) { try { ov.viewer.dispose(); } catch { /* 忽略清理失败 */ } ov.viewer = null; }
      ov.body.querySelectorAll('canvas').forEach((c) => c.remove());
      ov.errBox.textContent = '3D 预览初始化失败(WebGL 不可用?):' + (e && e.message || e);
      ov.errBox.style.display = 'flex';
    }
  }
  ov.root.style.display = 'block';
}

function closeViewer() {
  if (!overlay) return;
  // 直接销毁,下次打开重建,避免长期占用 WebGL 上下文
  if (overlay.viewer) { overlay.viewer.dispose(); overlay.viewer = null; }
  overlay.root.style.display = 'none';
}

function destroyOverlay() {
  if (!overlay) return;
  if (overlay.viewer) overlay.viewer.dispose();
  overlay.root.remove();
  overlay = null;
}

function DockButton() {
  return h('button', {
    type: 'button',
    title: '打开 3D 模型预览(支持 glb/gltf/obj/stl/ply/fbx/dae)',
    onClick: openViewer,
    style: {
      cursor: 'pointer',
      border: '1px solid rgba(128,140,160,.4)',
      background: 'transparent',
      color: 'inherit',
      borderRadius: 6,
      padding: '3px 10px',
      fontSize: 12,
      opacity: 0.85,
    },
  }, '⬡ 3D 预览');
}

export function apply(ctx) {
  ctx.slots.inject('conversation.composer.dock', () =>
    ctx.slots.register({
      name: 'conversation.composer.dock',
      id: 'dsh-3d-preview',
      order: 5,
    }, DockButton));
  return destroyOverlay;
}

export default { apply };
