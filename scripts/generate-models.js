/**
 * 生成测试用 3D 模型文件到 test-models/。
 * 用法: node scripts/generate-models.js
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'test-models');
fs.mkdirSync(OUT, { recursive: true });

/* ---------- 1. cube.glb —— glTF 2.0 二进制,带法线与橙色材质 ---------- */
(function makeGlb() {
  // 单位立方体,24 顶点(每面独立法线),36 索引
  const p = [];
  const faces = [
    // [法线, 4 个顶点(逆时针)]
    [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
    [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
    [[1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
    [[-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
    [[0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]],
    [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
  ];
  const positions = [];
  const normals = [];
  const indices = [];
  for (const [n, verts] of faces) {
    const base = positions.length / 3;
    for (const v of verts) { positions.push(...v); normals.push(...n); }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const posF = new Float32Array(positions);
  const nrmF = new Float32Array(normals);
  const idx = new Uint16Array(indices);

  const json = {
    asset: { version: '2.0', generator: 'viewer-core-test' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'Cube' }],
    meshes: [{
      name: 'Cube',
      primitives: [{
        attributes: { POSITION: 0, NORMAL: 1 },
        indices: 2,
        material: 0,
      }],
    }],
    materials: [{
      name: 'Orange',
      pbrMetallicRoughness: {
        baseColorFactor: [0.95, 0.55, 0.15, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.6,
      },
    }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3',
        min: [-1, -1, -1], max: [1, 1, 1] },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posF.byteLength, target: 34962 },
      { buffer: 0, byteOffset: nrmF.byteLength, byteLength: nrmF.byteLength, target: 34962 },
      { buffer: 0, byteOffset: nrmF.byteLength * 2, byteLength: idx.byteLength, target: 34963 },
    ],
    buffers: [{ byteLength: posF.byteLength + nrmF.byteLength * 2 + idx.byteLength }],
  };
  const jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  const bin = Buffer.concat([Buffer.from(posF.buffer), Buffer.from(nrmF.buffer), Buffer.from(idx.buffer)]);
  const binPad = (4 - (bin.length % 4)) % 4;

  const total = 12 + 8 + jsonBuf.length + jsonPad + 8 + bin.length + binPad;
  const glb = Buffer.alloc(total);
  let o = 0;
  glb.writeUInt32LE(0x46546c67, 0); o += 4;          // magic 'glTF'
  glb.writeUInt32LE(2, o); o += 4;                    // version
  glb.writeUInt32LE(total, o); o += 4;                // length
  glb.writeUInt32LE(jsonBuf.length + jsonPad, o); o += 4;
  glb.writeUInt32LE(0x4e4f534a, o); o += 4;           // 'JSON'
  jsonBuf.copy(glb, o); o += jsonBuf.length;
  for (let i = 0; i < jsonPad; i++) glb.writeUInt8(0x20, o++);
  glb.writeUInt32LE(bin.length + binPad, o); o += 4;
  glb.writeUInt32LE(0x004e4942, o); o += 4;           // 'BIN\0'
  bin.copy(glb, o); o += bin.length;
  for (let i = 0; i < binPad; i++) glb.writeUInt8(0, o++);
  fs.writeFileSync(path.join(OUT, 'cube.glb'), glb);

  // 同款外部 buffer 版本(纯 JSON .gltf),验证多文件 companion 加载
  fs.writeFileSync(path.join(OUT, 'multi.bin'), bin);
  const jsonExt = JSON.parse(JSON.stringify(json));
  jsonExt.buffers = [{ uri: 'multi.bin', byteLength: bin.length }];
  jsonExt.asset.generator = 'viewer-core-test-external';
  fs.writeFileSync(path.join(OUT, 'multi.gltf'), JSON.stringify(jsonExt, null, 2));
  console.log('cube.glb / multi.gltf(+multi.bin) written');
})();

/* ---------- 2. torus.obj —— 参数化圆环 ---------- */
(function makeObj() {
  const R = 1, r = 0.4, segU = 24, segV = 12;
  const lines = ['# test torus', 'g torus'];
  const pts = [];
  for (let i = 0; i <= segU; i++) {
    const u = (i / segU) * Math.PI * 2;
    for (let j = 0; j <= segV; j++) {
      const v = (j / segV) * Math.PI * 2;
      const x = (R + r * Math.cos(v)) * Math.cos(u);
      const y = r * Math.sin(v);
      const z = (R + r * Math.cos(v)) * Math.sin(u);
      pts.push([x, y, z]);
      lines.push(`v ${x.toFixed(6)} ${y.toFixed(6)} ${z.toFixed(6)}`);
    }
  }
  const ring = segV + 1;
  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const a = i * ring + j, b = (i + 1) * ring + j;
      lines.push(`f ${a + 1} ${b + 1} ${b + 2} ${a + 2}`);
    }
  }
  fs.writeFileSync(path.join(OUT, 'torus.obj'), lines.join('\n') + '\n');
  console.log('torus.obj written');
})();

/* ---------- 3. pyramid.stl —— 二进制 STL(底面为正方形) ---------- */
(function makeStl() {
  const v = [
    [-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], [0, 1.6, 0],
  ];
  const tris = [
    [0, 2, 1], [0, 3, 2],            // 底(朝下)
    [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4],
  ];
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.write('viewer-core-test pyramid', 0, 'ascii');
  buf.writeUInt32LE(tris.length, 80);
  let o = 84;
  for (const [a, b, c] of tris) {
    // 法线 = (b-a)×(c-a) 归一化
    const u = [v[b][0] - v[a][0], v[b][1] - v[a][1], v[b][2] - v[a][2]];
    const w = [v[c][0] - v[a][0], v[c][1] - v[a][1], v[c][2] - v[a][2]];
    const n = [
      u[1] * w[2] - u[2] * w[1],
      u[2] * w[0] - u[0] * w[2],
      u[0] * w[1] - u[1] * w[0],
    ];
    const len = Math.hypot(...n) || 1;
    for (const f of [n[0] / len, n[1] / len, n[2] / len]) { buf.writeFloatLE(f, o); o += 4; }
    for (const idx of [a, b, c]) for (const f of v[idx]) { buf.writeFloatLE(f, o); o += 4; }
    buf.writeUInt16LE(0, o); o += 2;
  }
  fs.writeFileSync(path.join(OUT, 'pyramid.stl'), buf);
  console.log('pyramid.stl written');
})();

/* ---------- 4. sphere.ply —— ASCII PLY,带顶点颜色 ---------- */
(function makePly() {
  const segU = 16, segV = 10, R = 1;
  const verts = [];
  const faces = [];
  for (let i = 0; i <= segV; i++) {
    const phi = (i / segV) * Math.PI;
    for (let j = 0; j < segU; j++) {
      const theta = (j / segU) * Math.PI * 2;
      const x = R * Math.sin(phi) * Math.cos(theta);
      const y = R * Math.cos(phi);
      const z = R * Math.sin(phi) * Math.sin(theta);
      // 颜色按经纬渐变
      const cr = Math.round(127 + 127 * Math.sin(theta));
      const cg = Math.round(127 + 127 * Math.cos(phi));
      const cb = Math.round(127 + 127 * Math.cos(theta));
      verts.push([x, y, z, cr, cg, cb]);
    }
  }
  const ring = segU;
  for (let i = 0; i < segV; i++) {
    for (let j = 0; j < segU; j++) {
      const a = i * ring + j, b = i * ring + (j + 1) % ring;
      const c = (i + 1) * ring + j, d = (i + 1) * ring + (j + 1) % ring;
      if (i === 0) faces.push([a, d, c]);
      else if (i === segV - 1) faces.push([a, b, d]);
      else faces.push([a, b, d], [a, d, c]);
    }
  }
  const lines = [
    'ply', 'format ascii 1.0', 'comment viewer-core-test sphere',
    `element vertex ${verts.length}`, 'property float x', 'property float y', 'property float z',
    'property uchar red', 'property uchar green', 'property uchar blue',
    `element face ${faces.length}`, 'property list uchar int vertex_indices', 'end_header',
  ];
  for (const vv of verts) lines.push(vv.slice(0, 3).map((f) => f.toFixed(6)).join(' ') + ' ' + vv.slice(3).join(' '));
  for (const f of faces) lines.push('3 ' + f.join(' '));
  fs.writeFileSync(path.join(OUT, 'sphere.ply'), lines.join('\n') + '\n');
  console.log('sphere.ply written');
})();

/* ---------- 5. cube.dae —— Collada 1.4.1,单位立方体 ---------- */
(function makeDae() {
  const dae = `<?xml version="1.0" encoding="UTF-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <contributor><author>viewer-core-test</author></contributor>
    <created>2026-12-23T00:00:00Z</created>
    <unit name="meter" meter="1"/>
    <up_axis>Y_UP</up_axis>
  </asset>
  <library_materials>
    <material id="Mat-teal" name="Mat-teal">
      <instance_effect url="#Effect-teal"/>
    </material>
  </library_materials>
  <library_effects>
    <effect id="Effect-teal" name="Effect-teal">
      <profile_COMMON>
        <technique sid="common">
          <phong>
            <diffuse><color>0.2 0.7 0.75 1</color></diffuse>
            <specular><color>0.5 0.5 0.5 1</color></specular>
            <shininess><float>16</float></shininess>
          </phong>
        </technique>
      </profile_COMMON>
    </effect>
  </library_effects>
  <library_geometries>
    <geometry id="Geom-cube" name="cube">
      <mesh>
        <source id="Pos-cube">
          <float_array id="Pos-cube-array" count="24">
            -1 -1 -1  1 -1 -1  1 1 -1  -1 1 -1
            -1 -1 1   1 -1 1   1 1 1   -1 1 1
          </float_array>
          <technique_common>
            <accessor source="#Pos-cube-array" count="8" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="Vert-cube">
          <input semantic="POSITION" source="#Pos-cube"/>
        </vertices>
        <triangles material="Mat-teal" count="12">
          <input semantic="VERTEX" source="#Vert-cube" offset="0"/>
          <p>
            0 2 1 0 3 2 4 5 6 4 6 7
            0 1 5 0 5 4 2 3 7 2 7 6
            1 2 6 1 6 5 0 4 7 0 7 3
          </p>
        </triangles>
      </mesh>
    </geometry>
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene-root" name="root">
      <node id="Node-cube" name="cube">
        <instance_geometry url="#Geom-cube">
          <bind_material><technique_common>
            <instance_material symbol="Mat-teal" target="#Mat-teal"/>
          </technique_common></bind_material>
        </instance_geometry>
      </node>
    </visual_scene>
  </library_visual_scenes>
  <scene><instance_visual_scene url="#Scene-root"/></scene>
</COLLADA>
`;
  fs.writeFileSync(path.join(OUT, 'cube.dae'), dae);
  console.log('cube.dae written');
})();

console.log('All test models generated in', OUT);
