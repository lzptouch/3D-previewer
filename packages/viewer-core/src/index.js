/**
 * ModelViewer3D —— 通用 3D 模型预览核心。
 *
 * 供 VSCode 扩展(webview)与 DeepSeek Harness 插件(client)共用。
 * 支持格式:glb / gltf / obj(+mtl) / stl / ply / fbx / dae(collada)。
 * 交互:左键旋转、右键平移、滚轮缩放(OrbitControls)。
 * 标尺:自适应 GridHelper + AxesHelper,状态栏显示网格间距与模型尺寸。
 *
 * 构建产物为 IIFE,挂载 window.ModelViewer3D = { ModelViewer, SUPPORTED_EXTENSIONS }。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const SUPPORTED_EXTENSIONS = ['glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', 'dae'];

function makeFallbackMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x8ab4f8,
    metalness: 0.15,
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
}

/** 取 1/2/5×10^n 中不小于 v 的最接近值,用作网格间距等整齐尺度。 */
function niceScale(v) {
  if (!(v > 0) || !isFinite(v)) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  for (const m of [1, 2, 5, 10]) {
    if (m * base >= v) return m * base;
  }
  return 10 * base;
}

function fmt(n) {
  if (!isFinite(n)) return '-';
  if (Math.abs(n) >= 10000 || (Math.abs(n) < 0.001 && n !== 0)) return n.toExponential(2);
  return String(Math.round(n * 1000) / 1000);
}

export class ModelViewer {
  /**
   * @param {HTMLElement} container 容器元素(建议 position 非 static)
   * @param {object} [options]
   * @param {boolean} [options.toolbar=true] 是否渲染内置工具栏
   * @param {string}  [options.theme='dark'] 'dark' | 'light'
   */
  constructor(container, options = {}) {
    if (!container) throw new Error('ModelViewer: container is required');
    this.container = container;
    this.options = { toolbar: true, theme: 'dark', ...options };
    this.model = null;
    this.modelBounds = null;
    this.gridSpacing = 1;
    this.mixer = null;
    this.actions = [];
    this.animations = [];
    this._wireframe = false;
    this._autoRotate = false;
    this._blobUrls = [];

    this._setupDom();
    this._setupScene();
    this._setupControls();
    this._resizeObserver = new ResizeObserver(() => this._onResize());
    this._resizeObserver.observe(this.viewport);
    this._onResize();
    this._clock = new THREE.Clock();
    this._renderer.setAnimationLoop(() => this._tick());
  }

  /* ---------------- DOM ---------------- */

  _setupDom() {
    const dark = this.options.theme !== 'light';
    const root = document.createElement('div');
    root.className = 'mv3d-root';
    root.style.cssText =
      'position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;' +
      'background:' + (dark ? '#1b1d21' : '#f5f5f5') + ';' +
      'color:' + (dark ? '#d7dae0' : '#222') + ';' +
      "font:12px/1.5 -apple-system,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;";

    const viewport = document.createElement('div');
    viewport.className = 'mv3d-viewport';
    viewport.style.cssText = 'position:relative;flex:1;min-height:0;overflow:hidden;';
    root.appendChild(viewport);
    this.viewport = viewport;

    const dropHint = document.createElement('div');
    dropHint.className = 'mv3d-drop-hint';
    dropHint.textContent = '将模型文件拖到这里,或点击工具栏「打开」';
    dropHint.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;' +
      'pointer-events:none;color:inherit;opacity:0.45;font-size:13px;text-align:center;padding:0 24px;';
    viewport.appendChild(dropHint);
    this.dropHint = dropHint;

    const status = document.createElement('div');
    status.className = 'mv3d-status';
    status.style.cssText =
      'display:flex;flex-wrap:wrap;gap:4px 16px;padding:5px 10px;align-items:center;' +
      'border-top:1px solid ' + (dark ? '#33363c' : '#ddd') + ';' +
      'white-space:nowrap;overflow:hidden;';
    root.appendChild(status);
    this.status = status;
    this._setStatus('就绪。支持格式:' + SUPPORTED_EXTENSIONS.map((e) => '.' + e).join(' '));

    this.container.appendChild(root);
    this.root = root;

    if (this.options.toolbar) this._buildToolbar();

    const onDragOver = (e) => { e.preventDefault(); root.style.outline = '2px dashed #4d9fff'; };
    const onDragLeave = () => { root.style.outline = ''; };
    const onDrop = (e) => {
      e.preventDefault();
      root.style.outline = '';
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length) this.loadFiles(Array.from(files));
    };
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('dragleave', onDragLeave);
    root.addEventListener('drop', onDrop);
    this._cleanupDom = () => {
      root.removeEventListener('dragover', onDragOver);
      root.removeEventListener('dragleave', onDragLeave);
      root.removeEventListener('drop', onDrop);
      this._resizeObserver && this._resizeObserver.disconnect();
      this._revokeResources();
      root.remove();
    };
  }

  _buildToolbar() {
    const dark = this.options.theme !== 'light';
    const bar = document.createElement('div');
    bar.className = 'mv3d-toolbar';
    bar.style.cssText =
      'display:flex;flex-wrap:wrap;gap:4px;padding:5px 8px;align-items:center;' +
      'border-bottom:1px solid ' + (dark ? '#33363c' : '#ddd') + ';';
    const btnStyle =
      'cursor:pointer;border:1px solid ' + (dark ? '#4a4e55' : '#bbb') +
      ';background:transparent;color:inherit;border-radius:4px;padding:3px 10px;font-size:12px;';
    const mkBtn = (label, title, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.style.cssText = btnStyle;
      b.addEventListener('click', onClick);
      bar.appendChild(b);
      return b;
    };

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.' + SUPPORTED_EXTENSIONS.join(',.');
    this.fileInput.multiple = true;
    this.fileInput.style.display = 'none';
    this.fileInput.addEventListener('change', () => {
      if (this.fileInput.files && this.fileInput.files.length) {
        this.loadFiles(Array.from(this.fileInput.files));
      }
      this.fileInput.value = '';
    });
    bar.appendChild(this.fileInput);

    mkBtn('打开', '打开本地模型文件 (glb/gltf/obj/stl/ply/fbx/dae),可多选 companion 文件', () => this.fileInput.click());
    mkBtn('重置视角', '回到初始观察位置', () => this.resetCamera());
    this.btnGrid = mkBtn('网格 ✓', '显示/隐藏参考网格', () => this.toggleGrid());
    this.btnAxes = mkBtn('坐标轴 ✓', '显示/隐藏坐标轴', () => this.toggleAxes());
    this.btnWire = mkBtn('线框', '线框/实体渲染切换', () => this.toggleWireframe());
    this.btnSpin = mkBtn('自动旋转', '自动旋转开关', () => this.toggleAutoRotate());
    this.root.insertBefore(bar, this.viewport);
  }

  _setStatus(text) {
    this.status.textContent = text;
  }

  /* ---------------- 场景 ---------------- */

  _setupScene() {
    const dark = this.options.theme !== 'light';
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.viewport.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    this._renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(dark ? 0x1b1d21 : 0xf5f5f5);
    this.scene = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).scene;

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 5000);
    this.camera.position.set(3, 2, 4);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.6));
    const dir = new THREE.DirectionalLight(0xffffff, 1.6);
    dir.position.set(5, 10, 7);
    scene.add(dir);

    this.gridColor = dark ? { c: 0x888888, s: 0x3c4047 } : { c: 0x999999, s: 0xcfcfcf };
    this.grid = new THREE.GridHelper(10, 10, this.gridColor.c, this.gridColor.s);
    this.axes = new THREE.AxesHelper(1.5);
    scene.add(this.grid, this.axes);
  }

  _setupControls() {
    const controls = new OrbitControls(this.camera, this._renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;
    controls.minDistance = 0.01;
    controls.maxDistance = 4000;
    // 左键旋转、中键缩放、右键平移、滚轮缩放
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls = controls;
  }

  /* ---------------- 资源(多文件模型的 companion 资源) ---------------- */

  _revokeResources() {
    for (const u of this._blobUrls) URL.revokeObjectURL(u);
    this._blobUrls = [];
  }

  /**
   * 把 { 相对路径: ArrayBuffer|Uint8Array|Blob } 转成 blob URL 映射,
   * 通过 LoadingManager.setURLModifier 提供给 loader。
   */
  _makeResourceUrlMap(resources) {
    const urlMap = {};
    for (const rel of Object.keys(resources || {})) {
      const data = resources[rel];
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob);
      this._blobUrls.push(url);
      const clean = rel.replace(/^\.\//, '');
      urlMap[clean] = url;
      urlMap['./' + clean] = url;
    }
    return urlMap;
  }

  _makeManager(urlMap) {
    const manager = new THREE.LoadingManager();
    if (urlMap) {
      manager.setURLModifier((url) => {
        // url 可能是 'scene.bin'、'./scene.bin' 或带路径的形式,逐一尝试
        const stripped = url.replace(/^\.\//, '');
        for (const key of [url, stripped, './' + stripped]) {
          if (urlMap[key]) return urlMap[key];
        }
        // 也允许 companion 里带目录前缀的资源按尾部路径匹配
        for (const key of Object.keys(urlMap)) {
          if (stripped.endsWith(key.replace(/^\.\//, ''))) return urlMap[key];
        }
        return url;
      });
    }
    return manager;
  }

  /* ---------------- 加载 ---------------- */

  /**
   * 从 File 列表加载。第一个可识别的模型文件作为主文件,
   * 其余文件作为 companion 资源(如 .gltf 的 .bin/贴图、.obj 的 .mtl)。
   */
  async loadFiles(files) {
    const modelFile = files.find((f) =>
      SUPPORTED_EXTENSIONS.includes((f.name.split('.').pop() || '').toLowerCase()));
    if (!modelFile) {
      this._setStatus('未找到可识别的模型文件(支持 ' + SUPPORTED_EXTENSIONS.join('/') + ')');
      return;
    }
    const companions = files.filter((f) => f !== modelFile);
    const resources = {};
    let mtlText = null;
    for (const f of companions) {
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (ext === 'mtl' && modelFile.name.replace(/\.obj$/i, '') === f.name.replace(/\.mtl$/i, '')) {
        mtlText = await f.text();
      } else {
        resources[f.name] = await f.arrayBuffer();
      }
    }
    const buf = await modelFile.arrayBuffer();
    return this.loadBuffer(buf, modelFile.name, { resources, mtlText });
  }

  /**
   * 从内存加载模型。
   * @param {ArrayBuffer|Uint8Array|string} data 二进制或文本(OBJ/DAE 可为字符串)
   * @param {string} filename 用于判断格式(扩展名)
   * @param {object} [extras] { resources?: {相对路径: ArrayBuffer|Uint8Array|Blob}, mtlText?: string }
   */
  async loadBuffer(data, filename, extras = {}) {
    const ext = (filename.split('.').pop() || '').toLowerCase();
    if (!SUPPORTED_EXTENSIONS.includes(ext)) {
      const msg = '不支持的格式: .' + ext + '(支持 ' + SUPPORTED_EXTENSIONS.join('/') + ')';
      this._setStatus(msg);
      throw new Error(msg);
    }
    this._setStatus('正在解析 ' + filename + ' …');
    this._clearModel();
    let object;
    try {
      object = await this._parse(data, ext, filename, extras);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      this._setStatus('解析失败: ' + filename + ' — ' + msg);
      throw err instanceof Error ? err : new Error(msg);
    }
    this._attachModel(object, filename, ext);
    return object;
  }

  async _parse(data, ext, filename, extras) {
    const asText = () =>
      typeof data === 'string' ? data : new TextDecoder().decode(data instanceof Uint8Array ? data : new Uint8Array(data));
    const asArrayBuffer = () =>
      data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);

    const urlMap = this._makeResourceUrlMap(extras.resources);

    switch (ext) {
      case 'glb':
      case 'gltf': {
        const manager = this._makeManager(urlMap);
        const loader = new GLTFLoader(manager);
        loader.setMeshoptDecoder(MeshoptDecoder);
        const buffer = asArrayBuffer();
        const gltf = await new Promise((resolve, reject) =>
          loader.parse(buffer, '', resolve, (e) =>
            reject(new Error('glTF 解析失败(若是 .gltf,请同时提供其引用的 .bin/贴图文件): ' +
              (e && (e.message || (e.error && e.error.message)) || e)))));
        this.animations = gltf.animations || [];
        return gltf.scene;
      }
      case 'obj': {
        const text = asText();
        if (extras.mtlText) {
          const mtl = new MTLLoader(this._makeManager(urlMap)).parse(extras.mtlText, '');
          mtl.preload();
          return new OBJLoader().setMaterials(mtl).parse(text);
        }
        return new OBJLoader().parse(text);
      }
      case 'stl': {
        const geometry = new STLLoader().parse(asArrayBuffer());
        const mat = makeFallbackMaterial();
        if (geometry.attributes.color !== undefined) mat.vertexColors = true;
        return new THREE.Mesh(geometry, mat);
      }
      case 'ply': {
        const geometry = new PLYLoader().parse(asArrayBuffer());
        // PLYLoader 可能产出 Float64 属性,WebGL 无法上传,需转 Float32
        for (const name of Object.keys(geometry.attributes)) {
          const attr = geometry.attributes[name];
          if (attr.array instanceof Float64Array) {
            geometry.setAttribute(name, new THREE.Float32BufferAttribute(Array.from(attr.array), attr.itemSize));
          }
        }
        const hasColor = geometry.attributes.color !== undefined;
        const mat = makeFallbackMaterial();
        if (hasColor) { mat.vertexColors = true; mat.color.set(0xffffff); }
        return new THREE.Mesh(geometry, mat);
      }
      case 'fbx': {
        const obj = new FBXLoader(this._makeManager(urlMap)).parse(asArrayBuffer(), '');
        this.animations = obj.animations || [];
        return obj;
      }
      case 'dae': {
        const collada = new ColladaLoader(this._makeManager(urlMap)).parse(asText(), '');
        this.animations = (collada && collada.animations) || [];
        return collada.scene;
      }
      default:
        throw new Error('未实现的格式: ' + ext);
    }
  }

  /* ---------------- 模型装配 ---------------- */

  _clearModel() {
    this._revokeResources();
    if (!this.model) return;
    this.scene.remove(this.model);
    this.model.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          for (const k of Object.keys(m)) {
            if (m[k] && m[k].isTexture) m[k].dispose();
          }
          m.dispose();
        }
      }
    });
    this.model = null;
    this.mixer = null;
    this.actions = [];
    this.animations = [];
  }

  _rebuildHelpers() {
    // 网格:间距 = 归一化最大边(2)的 1/4 取整齐值,尺寸 = 间距 × 10
    this.gridSpacing = niceScale(2 / 4);
    const gridSize = this.gridSpacing * 10;
    const newGrid = new THREE.GridHelper(gridSize, 10, this.gridColor.c, this.gridColor.s);
    this.scene.remove(this.grid);
    this.grid.geometry.dispose();
    this.grid.material.dispose();
    this.grid = newGrid;
    this.scene.add(this.grid);

    const newAxes = new THREE.AxesHelper(this.gridSpacing * 1.5);
    this.scene.remove(this.axes);
    this.axes.geometry.dispose();
    this.axes.material.dispose();
    this.axes = newAxes;
    this.scene.add(this.axes);

    if (this.btnGrid) this.btnGrid.textContent = '网格 ' + (this.grid.visible ? '✓' : '✗');
    if (this.btnAxes) this.btnAxes.textContent = '坐标轴 ' + (this.axes.visible ? '✓' : '✗');
  }

  _attachModel(object, filename, ext) {
    object.traverse((o) => {
      if (o.isMesh && !o.material) o.material = makeFallbackMaterial();
      if (o.isMesh) o.userData.mv3dOriginalMaterial = o.material;
    });
    this.model = object;
    this.scene.add(object);

    // 归一化:最大边缩放到 2 个单位,底面落在网格(y=0),水平中心对齐原点
    const rawBox = new THREE.Box3().setFromObject(object);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z) || 1;
    const scale = 2 / maxDim;
    object.scale.multiplyScalar(scale);
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    object.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
    this.modelBounds = { size: rawSize.clone(), displaySize: rawSize.clone().multiplyScalar(scale) };

    this._rebuildHelpers();
    this.resetCamera();
    this._applyWireframe();

    if (this.animations && this.animations.length) {
      this.mixer = new THREE.AnimationMixer(object);
      const action = this.mixer.clipAction(this.animations[0]);
      action.play();
      this.actions = [action];
    }

    let verts = 0, tris = 0, meshes = 0;
    object.traverse((o) => {
      if (o.isMesh) {
        meshes++;
        const p = o.geometry && o.geometry.attributes.position;
        if (p) verts += p.count;
        if (o.geometry && o.geometry.index) tris += o.geometry.index.count / 3;
        else if (p) tris += p.count / 3;
      }
    });
    const s = this.modelBounds.size;
    this._setStatus(
      `${filename}  [${ext.toUpperCase()}]  ` +
      `尺寸 ${fmt(s.x)} × ${fmt(s.y)} × ${fmt(s.z)}(原始单位)  ` +
      `网格间距 ${fmt(this.gridSpacing)}  ` +
      `${meshes} 网格 / ${Math.round(verts)} 顶点 / ${Math.round(tris)} 三角形` +
      (this.animations.length ? `  ▶ 动画 ×${this.animations.length}` : '') +
      '  —  左键旋转 · 右键平移 · 滚轮缩放'
    );
    this.dropHint.style.display = 'none';
    this.root.dispatchEvent(new CustomEvent('mv3d:load', { detail: { filename, ext }, bubbles: true }));
  }

  /* ---------------- 交互/显示开关 ---------------- */

  resetCamera() {
    const d = this.gridSpacing * 6 || 6;
    this.camera.position.set(d * 0.9, d * 0.7, d * 1.1);
    this.controls.target.set(0, this.gridSpacing * 0.8, 0);
    this.controls.update();
  }

  toggleGrid() {
    this.grid.visible = !this.grid.visible;
    if (this.btnGrid) this.btnGrid.textContent = '网格 ' + (this.grid.visible ? '✓' : '✗');
  }

  toggleAxes() {
    this.axes.visible = !this.axes.visible;
    if (this.btnAxes) this.btnAxes.textContent = '坐标轴 ' + (this.axes.visible ? '✓' : '✗');
  }

  toggleWireframe() {
    this._wireframe = !this._wireframe;
    this._applyWireframe();
    if (this.btnWire) this.btnWire.textContent = this._wireframe ? '实体' : '线框';
  }

  _applyWireframe() {
    if (!this.model) return;
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      if (this._wireframe && !o.userData.mv3dWireMaterial) {
        o.userData.mv3dWireMaterial = new THREE.MeshBasicMaterial({ color: 0x7fd4ff, wireframe: true });
      }
      o.material = this._wireframe ? o.userData.mv3dWireMaterial : o.userData.mv3dOriginalMaterial;
    });
  }

  toggleAutoRotate() {
    this._autoRotate = !this._autoRotate;
    this.controls.autoRotate = this._autoRotate;
    this.controls.autoRotateSpeed = 1.5;
    if (this.btnSpin) this.btnSpin.textContent = this._autoRotate ? '停止旋转' : '自动旋转';
  }

  /* ---------------- 内部循环 ---------------- */

  _tick() {
    const dt = this._clock.getDelta();
    if (this.mixer) this.mixer.update(dt);
    this.controls.update();
    this._renderer.render(this.scene, this.camera);
  }

  _onResize() {
    const w = this.viewport.clientWidth || 1;
    const h = this.viewport.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._renderer.setSize(w, h, false);
  }

  /** 释放全部资源。 */
  dispose() {
    this._renderer.setAnimationLoop(null);
    this._clearModel();
    this.controls.dispose();
    this._renderer.dispose();
    this._cleanupDom && this._cleanupDom();
  }
}

export default ModelViewer;
