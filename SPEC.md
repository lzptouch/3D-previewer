# 交付规格(SPEC)

> 由 doublecheck 纪律会话记录转写,实现前经用户确认(2026-12-23)。

## Goal
在当前项目中交付一个双端 3D 模型预览插件:VSCode 扩展与 DeepSeek Harness bundle 共用同一 viewer-core,支持 glb/gltf/obj/stl/ply/fbx/dae 预览,具备旋转/平移/缩放与网格标尺,并用生成的测试模型验证功能。

## Scope
项目目录内:packages/viewer-core(共享核心,构建为 IIFE)、vscode-extension(VSCode 插件:自定义只读编辑器 + 命令)、dsh-plugin(DSH bundle:composer.dock 入口按钮 + 全屏 overlay 预览面板)、scripts/(构建与测试模型生成)、test-models/、test/(浏览器验证页)。允许安装 dsh-plugin 到当前 profile 并验证;不修改 DSH 本体、不改 preset。

## Acceptance criteria
1. 构建产物存在:packages/viewer-core/dist/viewer.global.js(IIFE)、vscode-extension/(含 media/viewer.global.js)、dsh-plugin/(含构建后 client.js)。
2. test-models/ 下生成 cube.glb、torus.obj、pyramid.stl、sphere.ply、cube.dae 五个测试文件。
3. 浏览器测试页逐个加载 5 个模型,截图可见:模型被渲染、网格与坐标轴可见、状态栏显示尺寸/网格间距/三角数;通过 viewer API 模拟相机操作后画面变化。
4. 不支持的扩展名与损坏文件给出状态栏错误提示,不崩溃。
5. DSH bundle 经 plugin_manager 安装后 application:applied,在 GUI 中点击入口按钮出现预览面板并能加载模型(截图取证)。

## Failure modes
1. 不支持的扩展名:状态栏提示支持列表,不渲染、不抛未捕获异常。
2. 文件损坏/解析失败:状态栏显示解析错误,场景回到空网格状态,可继续加载下一个文件。
3. .gltf 引用外部资源但资源缺失:LoadingManager 回退,缺资源的网格按无贴图渲染并提示,不白屏。
4. WebGL 不可用(极少数环境):构造时抛错,宿主捕获并显示提示。
5. 超大文件:不做承诺,仅状态栏显示解析中。

## Priorities
正确渲染与交互 > 格式覆盖 > 双端打包完整性 > UI 美观。冲突时砍掉 UI 打磨与动画,保格式解析与网格标尺。fbx 因无法生成测试文件,以加载器代码审查 + 构建通过为准。

## Non-goals
模型编辑/保存;DRACO/KTX2 压缩模型解码;超大模型(>100MB)性能承诺;模型格式转换导出。

## 用户裁决记录
- 格式范围:glb/gltf + obj + stl + ply + fbx + dae 全支持
- DSH 安装:需要,装到当前 profile 并在 GUI 中验证
- 多文件 .gltf:尽量支持(VSCode 自动读同目录资源;DSH 多选 companion 文件)
- 非目标:不做模型编辑、不做 DRACO/KTX2;动画播放保留为加分项
