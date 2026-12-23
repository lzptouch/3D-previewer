<div align="center">

# ⬡ ModelViewer 3D

**一套 three.js 核心 · 两种宿主形态 —— VSCode 扩展 与 DeepSeek Harness 插件**

`glb · gltf · obj · stl · ply · fbx · dae`

</div>

---

## ✨ 特性一览

| 维度 | 能力 |
|---|---|
| 🗂️ **格式** | `.glb` `.gltf` `.obj`(+.mtl) `.stl` `.ply` `.fbx` `.dae`(Collada);meshopt 压缩 glTF 开箱即解 |
| 🖱️ **交互** | 左键旋转 · 右键平移 · 滚轮缩放(带阻尼的轨道相机)、一键重置视角 |
| 📏 **标尺** | 自适应 GridHelper + RGB 坐标轴;网格间距自动取 **1 / 2 / 5 × 10ⁿ** 整齐值;状态栏实时显示模型原始尺寸、网格间距、顶点/三角形数 |
| 🎛️ **工具栏** | 打开(可多选 companion 文件)、网格/坐标轴开关、线框模式、自动旋转 |
| 📦 **多文件模型** | `.gltf` 的 `.bin`/贴图、`.obj` 的 `.mtl`/贴图自动关联(VSCode 端自动读同目录,DSH 端多选即可) |
| 🎞️ **动画** | glTF / FBX / Collada 动画自动播放第一条剪辑 |
| 🎯 **容错** | 不支持格式、损坏文件、WebGL 缺失均有可读提示,错误后可继续加载 |

> **架构**:同一套 `viewer-core` 源码经 esbuild 产出两份产物 —— VSCode webview 用的全局 IIFE 脚本,和 DSH client 模块(`__ModuleLoader__` 格式)。**功能修一处,双端同时生效。**

## 🎮 交互方式

| 操作 | 效果 |
|---|---|
| 左键拖动 | 环绕旋转 |
| 右键拖动 | 平移 |
| 滚轮 / 中键 | 缩放 |
| 拖放文件到面板 | 加载模型(可多选 companion) |

## 📁 目录结构

```
├── packages/viewer-core/    共享核心(ModelViewer)
├── vscode-extension/        VSCode 扩展(extension.js + media/)
│   └── modelviewer3d-1.0.0.vsix   ← 已打包
├── dsh-plugin/              DSH bundle(已安装于当前 profile)
├── scripts/                 build / generate-models / 三套测试
├── test/                    浏览器测试页 · 截图证据
└── test-models/             程序生成的测试模型(6 种格式)
```

## 🚀 快速开始

```bash
# 1. 安装依赖(three + esbuild + playwright-core)
npm install --cache ./.npm-cache

# 2. 生成测试模型(GLB / GLTF+BIN / OBJ / STL / PLY / DAE)
node scripts/generate-models.js

# 3. 构建双端产物
node scripts/build.js
```

### 安装到 VSCode

```bash
cd vscode-extension && npx @vscode/vsce package     # 产出 .vsix
```

VSCode 中 **Extensions: Install from VSIX…** 选择该文件;之后双击模型文件即可在编辑器标签页中预览,或右键 **3D Preview: Open Model**。

### 安装到 DeepSeek Harness

**插件 → 添加插件 → 本地目录** 选择 `dsh-plugin/`(或有 `plugin_manager` 权限的会话对其执行 `install_bundle`)。安装后,会话输入框下方出现 **⬡ 3D 预览** 按钮,点击打开全屏面板。

## ✅ 测试与质量

| 套件 | 规模 | 覆盖 |
|---|---|---|
| `scripts/run-browser-tests.mjs` | **37 项断言** | 6 种格式加载、状态栏数据、网格/坐标轴可见性、相机操作、显示开关、错误路径与恢复 |
| `scripts/test-dsh-client.mjs` | **12 项断言** | 模块格式、插槽注册、overlay 开/关/销毁、WebGL 缺失降级 |
| `scripts/test-vscode-ext.js` | **14 项断言** | customEditor 注册、CSP、companion 资源收集、命令行为 |

> 开发遵循**红/绿纪律**:每个实现变更先写失败测试,修复后再回归;交付前经对抗性评审(发现并已修复 DSH 端 WebGL 失败未捕获的缺陷)。测试模型全部程序生成,截图证据见 `test/screenshots/`。

```bash
node scripts/run-browser-tests.mjs   # 需系统 Chrome
node scripts/test-dsh-client.mjs
node scripts/test-vscode-ext.js
```

## 📄 文档

- [SPEC.md](SPEC.md) —— 交付规格(六维需求契约)
- [DOUBLECHECK-REPORT.md](DOUBLECHECK-REPORT.md) —— 验证报告(测试时间线 + 评审记录)

---

<div align="center">

**MIT License** · 基于 [three.js](https://threejs.org) r188

</div>
