# Doublecheck 交付报告 — 双端 3D 模型预览插件

> Verdict: **green**(依据本会话测试时间线;自动化工具的台账未记录外部测试运行,以 transcript 证据为准)

## 规格(SPEC.md)
- Goal: 双端 3D 模型预览插件:VSCode 扩展与 DSH bundle 共用 viewer-core,支持 glb/gltf/obj/stl/ply/fbx/dae,具备旋转/平移/缩放与网格标尺,用生成的测试模型验证。
- Non-goals: 模型编辑、DRACO/KTX2、超大模型性能、格式转换导出。

## 红/绿测试时间线
1. **RED**:`run-browser-tests.mjs` 首跑 — `ModelViewer3D is not defined`(构建产物缺失,失败原因正确),exit=1。
2. **GREEN**:构建 viewer.global.js 后 37/37 通过(6 种格式加载、状态栏尺寸/网格间距/三角数、网格与坐标轴可见、相机操作、显示开关、错误路径、错误恢复)。
3. **RED→GREEN**(multi.gltf companion):首跑解析失败;修复测试序列化(Node Buffer→Uint8Array)后通过。
4. **RED→GREEN**(DSH client WebGL 失败模式,对抗评审发现):新增"WebGL 缺失显示可读错误"测试先红(onClick 抛未捕获异常),`openViewer` 加 try/catch 后 12/12 绿。
5. **终回归**:browser 37/0、DSH smoke 12/0、VSCode ext 14/0,全部通过。

## 验证证据
- 构建产物:`packages/viewer-core/dist/viewer.global.js`(836KB IIFE)、`dsh-plugin/client.js`(`__ModuleLoader__` 格式,banner/footer 校验通过)、`vscode-extension/modelviewer3d-1.0.0.vsix`(224KB)。
- 测试模型:`test-models/` 下 cube.glb、multi.gltf+multi.bin、torus.obj、pyramid.stl、sphere.ply、cube.dae,全部程序生成。
- 截图:`test/screenshots/`(每种格式 + 相机操作后),可见模型、网格、坐标轴、工具栏、状态栏。
- DSH 安装:`install_bundle` → application: applied;`cordis_inspect Slots.listSubTree(conversation.composer.dock)` 显示 occupant `dsh-3d-preview active: true`;真实 GUI 截图可见「⬡ 3D 预览」按钮;修复后 `set_plugin include:dsh-3d-preview` 重组成 applied。
- 未竟项:真机点击按钮未验证(Accessibility 权限被拒,用户选择自己点击验证);按钮可见性、插槽注册、client 模块行为(含 overlay 开启/关闭/WebGL 失败路径)均已在真实浏览器中验证。

## 对抗评审记录
- 评审工具(review)因环境缺 subagents 支持失败,改按 delivery-review 技能自评审。
- 发现 1 个真实缺陷:DSH 端 WebGL 构造失败无捕获(违反 failure mode 4),已按红/绿纪律修复。
- 其余维度(目标、验收、范围、非目标、优先级)经逐项核对无违规;`.gltf` 缺资源的降级行为与文档声明一致。

## 交付物
- `packages/viewer-core/` — 共享 ModelViewer 核心(three.js r188)
- `vscode-extension/` — VSCode 扩展(含 modelviewer3d-1.0.0.vsix)
- `dsh-plugin/` — DSH bundle(已安装至当前 profile 并启用)
- `scripts/` — build / generate-models / 三套测试运行器
- `README.md` / `SPEC.md`
