// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// A small 3-D model for the specs, written by hand from the glTF 2.0 specification: a blue cube
// a metre on a side whose one animation turns it half way about the vertical in two seconds.

/** The GLB container (glTF 2.0, 4.4): its magic, version and the kinds of its two chunks. */
const MAGIC = 0x46546c67;
const VERSION = 2;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
/** `FLOAT` and `UNSIGNED_SHORT` (glTF 2.0, 3.6.2.2). */
const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;

export const ANIMATION = { name: "Turn", seconds: 2 };

/** Each face by its outward normal and the two directions along it. */
const FACES = [
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
] as const;

const padded = (bytes: Buffer, fill: number) =>
  Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, fill)]);

const floats = (values: number[]) => Buffer.from(new Float32Array(values).buffer);

export function cube(): Buffer {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  FACES.forEach(([n, u, v], face) => {
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      positions.push(...n.map((c, i) => (c + a * u[i]! + b * v[i]!) / 2));
      normals.push(...n);
    }
    const first = face * 4;
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  });
  // Quaternions (x, y, z, w) about y: at rest, a quarter and a half turn.
  const half = Math.SQRT1_2;
  const views = [
    floats(positions),
    floats(normals),
    Buffer.from(new Uint16Array(indices).buffer),
    floats([0, ANIMATION.seconds / 2, ANIMATION.seconds]),
    floats([0, 0, 0, 1, 0, half, 0, half, 0, 1, 0, 0]),
  ].map((v) => padded(v, 0));
  let offset = 0;
  const bufferViews = views.map((v) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: v.length };
    offset += v.length;
    return view;
  });
  const vertices = positions.length / 3;
  const asset = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.1, 0.3, 0.9, 1] } }],
    animations: [
      {
        name: ANIMATION.name,
        samplers: [{ input: 3, output: 4 }],
        channels: [{ sampler: 0, target: { node: 0, path: "rotation" } }],
      },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: FLOAT,
        count: vertices,
        type: "VEC3",
        min: [-0.5, -0.5, -0.5],
        max: [0.5, 0.5, 0.5],
      },
      { bufferView: 1, componentType: FLOAT, count: vertices, type: "VEC3" },
      { bufferView: 2, componentType: UNSIGNED_SHORT, count: indices.length, type: "SCALAR" },
      {
        bufferView: 3,
        componentType: FLOAT,
        count: 3,
        type: "SCALAR",
        min: [0],
        max: [ANIMATION.seconds],
      },
      { bufferView: 4, componentType: FLOAT, count: 3, type: "VEC4" },
    ],
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  const chunk = (kind: number, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(data.length, 0);
    head.writeUInt32LE(kind, 4);
    return Buffer.concat([head, data]);
  };
  const chunks = Buffer.concat([
    chunk(JSON_CHUNK, padded(Buffer.from(JSON.stringify(asset)), 0x20)),
    chunk(BIN_CHUNK, Buffer.concat(views)),
  ]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(MAGIC, 0);
  header.writeUInt32LE(VERSION, 4);
  header.writeUInt32LE(header.length + chunks.length, 8);
  return Buffer.concat([header, chunks]);
}
