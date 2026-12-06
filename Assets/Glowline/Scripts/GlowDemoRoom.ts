import {makeTexture} from "./GlowColors"
import {buildBoxMesh, buildSphereMesh, lightTerm} from "./GlowGeometry"

/**
 * A cosy evening living room, built around the stand-in wall for demo recordings in the
 * Lens Studio preview. Nothing here runs on Specs: there the real room is the backdrop.
 *
 * Everything is built in the wall's local frame: x = right, y = up, z = out of the wall
 * (toward the user), in cm, with the wall centre at the origin and the floor at y = FLOOR.
 */
export const FLOOR = -125

/** Where the floor lamp's paper shade sits (wall-local); it lights the wall and the floor. */
const LAMP = new vec3(101, 30, 34)
const LAMP_UV = new vec2(LAMP.x, LAMP.y)
/** Window: centre and size (the demo room draws its own window and frame). */
const WIN_C = new vec2(-60, 24)
const WIN_SIZE = 108

const KEY = new vec3(0.55, 0.62, 0.56).normalize()

type RoomBuild = {
  parent: SceneObject
  base: Material
  glowBase: Material
  /** Called with every material that Lights off should dim. */
  register: (m: Material) => void
}

// ------------------------------------------------------------ small helpers

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}

function smooth(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

function rgb(hex: string): vec3 {
  const n = parseInt(hex.replace("#", ""), 16)
  return new vec3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

function mix(a: vec3, b: vec3, t: number): vec3 {
  return vec3.lerp(a, b, Math.max(0, Math.min(1, t)))
}

function newBuilder(): MeshBuilder {
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "texture0", components: 2},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  return b
}

/** Quad from four corners (bottom-left, bottom-right, top-right, top-left); uv 0..1. */
function quadMesh(bl: vec3, br: vec3, tr: vec3, tl: vec3): RenderMesh {
  const n = br.sub(bl).cross(tl.sub(bl)).normalize()
  const b = newBuilder()
  const v: number[] = []
  const corners: [vec3, number, number][] = [
    [bl, 0, 0],
    [br, 1, 0],
    [tr, 1, 1],
    [tl, 0, 1],
  ]
  for (const [p, u, w] of corners) v.push(p.x, p.y, p.z, n.x, n.y, n.z, u, w)
  b.appendVerticesInterleaved(v)
  b.appendIndices([0, 1, 2, 0, 2, 3])
  b.updateMesh()
  return b.getMesh()
}

/** Upright (optionally tapered) cylinder with a top cap; texture0 = (around, baked light). */
function cylinderMesh(base: vec3, rBottom: number, rTop: number, height: number, segs = 24): RenderMesh {
  const b = newBuilder()
  const v: number[] = []
  const idx: number[] = []
  const slope = (rBottom - rTop) / height
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI * 2
    const n = new vec3(Math.cos(a), slope, Math.sin(a)).normalize()
    const l = lightTerm(n, KEY)
    const pb = base.add(new vec3(Math.cos(a) * rBottom, 0, Math.sin(a) * rBottom))
    const pt = base.add(new vec3(Math.cos(a) * rTop, height, Math.sin(a) * rTop))
    v.push(pb.x, pb.y, pb.z, n.x, n.y, n.z, s / segs, l)
    v.push(pt.x, pt.y, pt.z, n.x, n.y, n.z, s / segs, l)
  }
  for (let s = 0; s < segs; s++) {
    const o = s * 2
    idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3)
  }
  // cap
  const c0 = v.length / 8
  const top = base.add(new vec3(0, height, 0))
  const lt = lightTerm(new vec3(0, 1, 0), KEY)
  v.push(top.x, top.y, top.z, 0, 1, 0, 0.5, lt)
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI * 2
    const p = top.add(new vec3(Math.cos(a) * rTop, 0, Math.sin(a) * rTop))
    v.push(p.x, p.y, p.z, 0, 1, 0, s / segs, lt)
  }
  for (let s = 0; s < segs; s++) idx.push(c0, c0 + 1 + s + 1, c0 + 1 + s)
  b.appendVerticesInterleaved(v)
  b.appendIndices(idx)
  b.updateMesh()
  return b.getMesh()
}

/** Shading ramp for a solid colour: v = baked light, 0 = shadow side. */
function rampTexture(color: vec3, emissive = false): Texture {
  const h = 32
  return makeTexture(2, h, (_x, y) => {
    const l = y / (h - 1)
    if (emissive) {
      const k = 0.82 + 0.18 * l
      return new vec4(color.x * k, color.y * k, color.z * k, 1)
    }
    const k = 0.26 + 0.74 * Math.pow(l, 1.25)
    const warm = Math.pow(l, 5) * 0.07
    return new vec4(color.x * k + warm, color.y * k + warm * 0.7, color.z * k + warm * 0.4, 1)
  })
}

// ------------------------------------------------------------ textures

/** The painted wall: deep plum, warm pool from the lamp, soft corners, plaster grain. */
function wallTexture(x0: number, x1: number, y0: number, y1: number): Texture {
  const w = 256
  const h = 192
  const low = rgb("#43303f")
  const high = rgb("#1d1724")
  const warm = new vec3(1.0, 0.6, 0.3)
  return makeTexture(w, h, (px, py) => {
    const u = x0 + ((px + 0.5) / w) * (x1 - x0)
    const v = y0 + ((py + 0.5) / h) * (y1 - y0)
    let c = mix(low, high, smooth((v - FLOOR) / 330))
    const d = new vec2(u, v).distance(LAMP_UV)
    const pool = Math.exp(-Math.pow(d / 105, 2)) * 0.5 + Math.exp(-Math.pow(d / 38, 2)) * 0.35
    c = c.add(warm.uniformScale(pool * 0.32))
    // cool spill from the night window
    const dx = Math.max(0, Math.abs(u - WIN_C.x) - WIN_SIZE / 2)
    const dy = Math.max(0, Math.abs(v - WIN_C.y) - WIN_SIZE / 2)
    const spill = Math.exp(-Math.sqrt(dx * dx + dy * dy) / 22)
    c = c.add(new vec3(0.25, 0.3, 0.65).uniformScale(spill * 0.06))
    // corners, floor contact, grain
    let k = 1 - 0.4 * Math.pow(Math.abs(u) / Math.max(-x0, x1), 2)
    k *= 1 - 0.35 * Math.exp(-(v - FLOOR) / 16)
    k *= 0.985 + 0.03 * hash(px, py)
    return new vec4(c.x * k, c.y * k, c.z * k, 1)
  })
}

/** Walnut boards running away from the wall, lit by the lamp. */
function floorTexture(x0: number, x1: number, z0: number, z1: number): Texture {
  const w = 256
  const h = 256
  const dark = rgb("#24170f")
  const lightWood = rgb("#5a3b26")
  const warm = new vec3(1.0, 0.62, 0.32)
  return makeTexture(w, h, (px, py) => {
    const u = x0 + ((px + 0.5) / w) * (x1 - x0)
    const z = z0 + ((py + 0.5) / h) * (z1 - z0)
    const plank = Math.floor((u - x0) / 17)
    const offset = hash(plank, 7) * 160
    const row = Math.floor((z + offset) / 170)
    const tone = hash(plank, row)
    let c = mix(dark, lightWood, 0.35 + 0.4 * tone)
    const grain = 0.9 + 0.1 * Math.sin(u * 1.7 + Math.sin(z * 0.08 + plank) * 2.5)
    c = c.uniformScale(grain)
    // seams
    const su = ((u - x0) % 17) / 17
    const sz = ((((z + offset) % 170) + 170) % 170) / 170
    if (su < 0.06 || sz < 0.012) c = c.uniformScale(0.55)
    const d = new vec2(u - LAMP.x, z - LAMP.z).length
    const pool = Math.exp(-Math.pow(d / 120, 2))
    c = c.add(warm.uniformScale(pool * 0.16))
    let k = 1 - 0.35 * Math.exp(-(z - z0) / 14)
    k *= 1 - 0.3 * Math.pow(Math.abs(u) / Math.max(-x0, x1), 2)
    return new vec4(c.x * k, c.y * k, c.z * k, 1)
  })
}

/** A soft wool rug: cream field, terracotta border, a quiet diamond pattern. */
function rugTexture(): Texture {
  const w = 128
  const h = 96
  const field = rgb("#8c7b68")
  const border = rgb("#7a3f2f")
  const motif = rgb("#6d5f50")
  return makeTexture(w, h, (px, py) => {
    const u = px / (w - 1)
    const v = py / (h - 1)
    const e = Math.min(u, 1 - u, v * 0.75, (1 - v) * 0.75)
    let c = field
    if (e < 0.06) c = border
    else if (e < 0.075) c = field.uniformScale(1.1)
    else {
      const du = Math.abs(((u * 6) % 1) - 0.5)
      const dv = Math.abs(((v * 4.5) % 1) - 0.5)
      if (Math.abs(du + dv - 0.32) < 0.05) c = motif
    }
    const k = 0.92 + 0.08 * hash(px, py)
    return new vec4(c.x * k, c.y * k, c.z * k, 1)
  })
}

/** Night sky through the window: deep blue to violet, stars, a low moon, a city skyline. */
function skyTexture(): Texture {
  const n = 160
  const top = rgb("#070b24")
  const mid = rgb("#1c1640")
  const bottom = rgb("#4a2a55")
  const moon = rgb("#f6ecd0")
  const city = rgb("#090812")
  const lit = rgb("#f2b45c")
  return makeTexture(n, n, (px, py) => {
    const u = px / (n - 1)
    const v = py / (n - 1)
    let c = v > 0.5 ? mix(mid, top, (v - 0.5) * 2) : mix(bottom, mid, v * 2)
    if (hash(px, py) > 0.992 && v > 0.35) c = c.add(new vec3(0.8, 0.8, 0.9).uniformScale(0.4 + 0.6 * hash(py, px)))
    const md = new vec2(u - 0.7, v - 0.72).length
    if (md < 0.07) c = moon
    else c = c.add(moon.uniformScale(Math.exp(-(md - 0.07) * 22) * 0.25))
    // skyline
    const col = Math.floor(u * 11)
    const bh = 0.1 + hash(col, 3) * 0.24
    if (v < bh) {
      c = city
      const wx = Math.floor(u * 70)
      const wy = Math.floor(v * 70)
      if ((wx + wy) % 2 === 0 && hash(wx, wy) > 0.72) c = lit.uniformScale(0.55 + 0.4 * hash(wy, wx))
    }
    return new vec4(c.x, c.y, c.z, 1)
  })
}

// ------------------------------------------------------------ build

function addMesh(r: RoomBuild, name: string, mesh: RenderMesh, mat: Material, order = -100): RenderMeshVisual {
  const so = global.scene.createSceneObject(name)
  so.setParent(r.parent)
  const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
  v.mesh = mesh
  v.mainMaterial = mat
  v.setRenderOrder(order)
  return v
}

function opaque(r: RoomBuild, tex: Texture): Material {
  const m = r.base.clone()
  m.mainPass.blendMode = BlendMode.Disabled
  m.mainPass.depthWrite = true
  m.mainPass.depthTest = true
  m.mainPass.twoSided = true
  m.mainPass.baseTex = tex
  m.mainPass.baseColor = new vec4(1, 1, 1, 1)
  r.register(m)
  return m
}

function solid(r: RoomBuild, hex: string): Material {
  return opaque(r, rampTexture(rgb(hex)))
}

function box(r: RoomBuild, name: string, c: vec3, size: vec3, mat: Material): void {
  addMesh(r, name, buildBoxMesh(c, size, KEY), mat)
}

/**
 * Builds the room under `parent` (the wall). `glowTex` is the soft glow sprite used for the
 * lamp's halo. Every material is passed to `register` so Lights off dims the whole room.
 */
export function buildDemoRoom(
  parent: SceneObject,
  base: Material,
  glowBase: Material,
  glowTex: Texture,
  register: (m: Material) => void,
): SceneObject {
  const root = global.scene.createSceneObject("DemoRoom")
  root.setParent(parent)
  root.getTransform().setLocalPosition(vec3.zero())
  root.getTransform().setLocalRotation(quat.quatIdentity())
  root.getTransform().setLocalScale(vec3.one())
  const r: RoomBuild = {parent: root, base, glowBase, register}

  // walls: back wall plus short returns so the corners never show the void
  const X0 = -340
  const X1 = 340
  const TOP = 320
  addMesh(
    r,
    "BackWall",
    quadMesh(new vec3(X0, FLOOR, -1.5), new vec3(X1, FLOOR, -1.5), new vec3(X1, TOP, -1.5), new vec3(X0, TOP, -1.5)),
    opaque(r, wallTexture(X0, X1, FLOOR, TOP)),
  )
  const sideTex = opaque(r, makeTexture(2, 32, (_x, y) => {
    const k = 0.11 + 0.06 * (1 - y / 31)
    return new vec4(k * 1.2, k * 0.95, k * 1.25, 1)
  }))
  for (const x of [X0, X1]) {
    addMesh(r, "SideWall", quadMesh(new vec3(x, FLOOR, -1.5), new vec3(x, FLOOR, 700), new vec3(x, TOP, 700), new vec3(x, TOP, -1.5)), sideTex)
  }
  addMesh(
    r,
    "Floor",
    quadMesh(new vec3(X0, FLOOR, -1.5), new vec3(X1, FLOOR, -1.5), new vec3(X1, FLOOR, 700), new vec3(X0, FLOOR, 700)),
    opaque(r, floorTexture(X0, X1, 0, 700)),
  )
  box(r, "Baseboard", new vec3(0, FLOOR + 5, 0), new vec3(X1 - X0, 10, 2), solid(r, "#2b2131"))

  // window: night sky, mullions, sill
  const hw = WIN_SIZE / 2
  addMesh(
    r,
    "NightSky",
    quadMesh(
      new vec3(WIN_C.x - hw, WIN_C.y - hw, -1.2),
      new vec3(WIN_C.x + hw, WIN_C.y - hw, -1.2),
      new vec3(WIN_C.x + hw, WIN_C.y + hw, -1.2),
      new vec3(WIN_C.x - hw, WIN_C.y + hw, -1.2),
    ),
    opaque(r, skyTexture()),
  )
  const frame = solid(r, "#b9aea2")
  box(r, "MullionV", new vec3(WIN_C.x, WIN_C.y, 0.5), new vec3(3, WIN_SIZE, 2.5), frame)
  box(r, "MullionH", new vec3(WIN_C.x, WIN_C.y, 0.5), new vec3(WIN_SIZE, 3, 2.5), frame)
  const ft = 4.5
  box(r, "FrameTop", new vec3(WIN_C.x, WIN_C.y + hw + ft / 2, 1), new vec3(WIN_SIZE + ft * 2, ft, 3.5), frame)
  box(r, "FrameBottom", new vec3(WIN_C.x, WIN_C.y - hw - ft / 2, 1), new vec3(WIN_SIZE + ft * 2, ft, 3.5), frame)
  box(r, "FrameLeft", new vec3(WIN_C.x - hw - ft / 2, WIN_C.y, 1), new vec3(ft, WIN_SIZE, 3.5), frame)
  box(r, "FrameRight", new vec3(WIN_C.x + hw + ft / 2, WIN_C.y, 1), new vec3(ft, WIN_SIZE, 3.5), frame)
  box(r, "Sill", new vec3(WIN_C.x, WIN_C.y - hw - ft - 1.5, 5), new vec3(WIN_SIZE + 16, 3, 12), frame)

  // rug
  addMesh(
    r,
    "Rug",
    quadMesh(new vec3(-115, FLOOR + 0.4, 70), new vec3(125, FLOOR + 0.4, 70), new vec3(125, FLOOR + 0.4, 250), new vec3(-115, FLOOR + 0.4, 250)),
    opaque(r, rugTexture()),
  )

  // sofa: deep teal, low, against the wall
  const fabric = solid(r, "#2d5658")
  const cushion = solid(r, "#3a6a69")
  const W = 160
  box(r, "SofaBase", new vec3(0, FLOOR + 24, 46), new vec3(W, 30, 84), fabric)
  box(r, "SofaBack", new vec3(0, FLOOR + 42, 13), new vec3(W, 66, 22), fabric)
  for (const s of [-1, 1]) {
    box(r, "SofaArm", new vec3(s * (W / 2 - 8), FLOOR + 31, 48), new vec3(16, 46, 88), fabric)
    box(r, "SeatCushion", new vec3(s * 36, FLOOR + 44, 52), new vec3(70, 11, 74), cushion)
    box(r, "BackCushion", new vec3(s * 36, FLOOR + 62, 29), new vec3(68, 34, 13), cushion)
    box(r, "SofaLeg", new vec3(s * (W / 2 - 10), FLOOR + 4.5, 80), new vec3(4, 9, 4), solid(r, "#1a120c"))
  }
  box(r, "PillowGold", new vec3(-50, FLOOR + 62, 38), new vec3(30, 28, 9), solid(r, "#c08a3e"))
  box(r, "PillowRose", new vec3(48, FLOOR + 61, 38), new vec3(30, 27, 9), solid(r, "#a8646a"))
  box(r, "Throw", new vec3(30, FLOOR + 50, 66), new vec3(46, 2.5, 44), solid(r, "#8a8174"))

  // floor lamp with a paper lantern shade
  const brass = solid(r, "#8a6a3c")
  addMesh(r, "LampBase", cylinderMesh(new vec3(LAMP.x, FLOOR, LAMP.z), 13, 12, 2.5), brass)
  addMesh(r, "LampPole", cylinderMesh(new vec3(LAMP.x, FLOOR, LAMP.z), 1.2, 1.2, LAMP.y - FLOOR - 18), brass)
  const shadeMat = opaque(r, rampTexture(rgb("#ffe2b0"), true))
  addMesh(r, "LampShade", buildSphereMesh(LAMP, 19, KEY, new vec3(0, 1, 0), new vec3(1, 0, 0), 14, 24), shadeMat)
  const halo = glowBase.clone()
  halo.mainPass.blendMode = BlendMode.Add
  halo.mainPass.depthWrite = false
  halo.mainPass.twoSided = true
  halo.mainPass.baseTex = glowTex
  halo.mainPass.baseColor = new vec4(0.55, 0.36, 0.18, 1)
  register(halo)
  const hs = 95
  addMesh(
    r,
    "LampHalo",
    quadMesh(
      new vec3(LAMP.x - hs, LAMP.y - hs, LAMP.z + 20),
      new vec3(LAMP.x + hs, LAMP.y - hs, LAMP.z + 20),
      new vec3(LAMP.x + hs, LAMP.y + hs, LAMP.z + 20),
      new vec3(LAMP.x - hs, LAMP.y + hs, LAMP.z + 20),
    ),
    halo,
    -90,
  )

  // plant in a terracotta pot, left of the sofa
  const P = new vec3(-106, FLOOR, 30)
  addMesh(r, "Pot", cylinderMesh(P, 12, 16, 32), solid(r, "#8d4f33"))
  const leaves = [solid(r, "#2c4a30"), solid(r, "#3b5e38"), solid(r, "#24402a")]
  const blobs: [number, number, number, number][] = [
    [0, 44, 0, 15],
    [-12, 58, 4, 13],
    [11, 62, -2, 14],
    [-4, 76, 6, 12],
    [9, 84, 2, 10],
    [-14, 88, -3, 9],
    [2, 98, 3, 9],
    [15, 48, 6, 10],
    [-16, 42, 7, 10],
  ]
  blobs.forEach(([x, y, z, rad], i) => {
    addMesh(r, "Leaves", buildSphereMesh(P.add(new vec3(x, y, z)), rad, KEY, new vec3(0, 1, 0), new vec3(1, 0, 0), 8, 12), leaves[i % 3])
  })

  return root
}

// ================================================================ the bedroom (default preview room)

/** Centre of the daybed along the wall (wall-local x, cm); decorations centre above it. */
export const BED_CENTRE = 50
const BED_LEN = 200
const BED_DEPTH = 96
const STAND_X = BED_CENTRE - BED_LEN / 2 - 26
const BED_LAMP = new vec3(STAND_X, FLOOR + 80, 20)

/** Pale oak boards running away from the wall. Light, so it reads on an additive display. */
function oakFloorTexture(x0: number, x1: number, z0: number, z1: number): Texture {
  const w = 256
  const h = 256
  const a = rgb("#b8936c")
  const b = rgb("#d9bb93")
  const warm = new vec3(1.0, 0.7, 0.4)
  return makeTexture(w, h, (px, py) => {
    const u = x0 + ((px + 0.5) / w) * (x1 - x0)
    const z = z0 + ((py + 0.5) / h) * (z1 - z0)
    const plank = Math.floor((u - x0) / 16)
    const offset = hash(plank, 3) * 150
    const row = Math.floor((z + offset) / 150)
    let c = mix(a, b, 0.3 + 0.55 * hash(plank, row))
    c = c.uniformScale(0.93 + 0.07 * Math.sin(u * 1.9 + Math.sin(z * 0.07 + plank) * 2.2))
    const su = ((u - x0) % 16) / 16
    const sz = ((((z + offset) % 150) + 150) % 150) / 150
    if (su < 0.05 || sz < 0.01) c = c.uniformScale(0.78)
    const d = new vec2(u - BED_LAMP.x, z - BED_LAMP.z).length
    c = c.add(warm.uniformScale(Math.exp(-Math.pow(d / 110, 2)) * 0.1))
    // soft contact shade where the floor meets the wall and under the bed
    let k = 1 - 0.25 * Math.exp(-(z - z0) / 12)
    const underBed = Math.abs(u - BED_CENTRE) < BED_LEN / 2 + 4 && z < BED_DEPTH + 6
    if (underBed) k *= 0.82
    return new vec4(c.x * k, c.y * k, c.z * k, 1)
  })
}

/** A light flat-weave rug: cream field, dusty-rose border, faint diamonds. */
function lightRugTexture(): Texture {
  const w = 128
  const h = 96
  const field = rgb("#ece1d2")
  const border = rgb("#d6a093")
  const motif = rgb("#d8cab8")
  return makeTexture(w, h, (px, py) => {
    const u = px / (w - 1)
    const v = py / (h - 1)
    const e = Math.min(u, 1 - u, v * 0.75, (1 - v) * 0.75)
    let c = field
    if (e < 0.06) c = border
    else if (e < 0.075) c = field
    else if (e < 0.09) c = border
    else {
      const du = Math.abs(((u * 6) % 1) - 0.5)
      const dv = Math.abs(((v * 4.5) % 1) - 0.5)
      if (Math.abs(du + dv - 0.32) < 0.035) c = motif
    }
    const k = 0.96 + 0.04 * hash(px, py)
    return new vec4(c.x * k, c.y * k, c.z * k, 1)
  })
}

/**
 * The default preview room: a light, minimal bedroom around the stand-in wall, so the purpose
 * reads at a glance (decorating the wall above a bed). Built in the wall's local frame, without
 * touching the stand-in wall or its window. Preview only: on Specs the real room is the backdrop.
 * Every material is passed to `register` so Lights off dims the room.
 */
export function buildBedroom(parent: SceneObject, base: Material, glowTex: Texture, register: (m: Material) => void): SceneObject {
  const root = global.scene.createSceneObject("Bedroom (preview set dressing)")
  root.setParent(parent)
  root.getTransform().setLocalPosition(vec3.zero())
  root.getTransform().setLocalRotation(quat.quatIdentity())
  root.getTransform().setLocalScale(vec3.one())
  const r: RoomBuild = {parent: root, base, glowBase: base, register}

  // floor and skirting board
  const FX0 = -190
  const FX1 = 190
  const FZ1 = 330
  addMesh(
    r,
    "Floor",
    quadMesh(new vec3(FX0, FLOOR, 0), new vec3(FX1, FLOOR, 0), new vec3(FX1, FLOOR, FZ1), new vec3(FX0, FLOOR, FZ1)),
    opaque(r, oakFloorTexture(FX0, FX1, 0, FZ1)),
  )
  box(r, "Skirting", new vec3(0, FLOOR + 5, 0.8), new vec3(FX1 - FX0, 10, 1.6), solid(r, "#f3eee6"))
  // painted back wall (warm mid-tone: reads as a wall, and the neon still stands out on it)
  const WTOP = FLOOR + 290
  addMesh(
    r,
    "PaintedWall",
    quadMesh(new vec3(FX0, FLOOR, -0.4), new vec3(FX1, FLOOR, -0.4), new vec3(FX1, WTOP, -0.4), new vec3(FX0, WTOP, -0.4)),
    solid(r, "#b9aaa0"),
  )

  // daybed, long side against the wall
  const X = BED_CENTRE
  const Z = BED_DEPTH / 2 + 1
  const oak = solid(r, "#cfae86")
  box(r, "BedBase", new vec3(X, FLOOR + 19, Z), new vec3(BED_LEN, 26, BED_DEPTH), oak)
  for (const s of [-1, 1]) {
    box(r, "BedEnd", new vec3(X + s * (BED_LEN / 2 + 3), FLOOR + 33, Z), new vec3(6, 54, BED_DEPTH + 2), oak)
  }
  box(r, "Mattress", new vec3(X, FLOOR + 38, Z), new vec3(BED_LEN - 4, 14, BED_DEPTH - 4), solid(r, "#f6f1e8"))
  box(r, "Duvet", new vec3(X, FLOOR + 46.5, Z + 4), new vec3(BED_LEN - 2, 4, BED_DEPTH - 10), solid(r, "#f1d7c9"))
  box(r, "Throw", new vec3(X + 62, FLOOR + 49, Z + 4), new vec3(48, 2.5, BED_DEPTH - 6), solid(r, "#c7d8bf"))
  const pillow = solid(r, "#fbf8f2")
  for (const dx of [-62, 0, 62]) box(r, "BackCushion", new vec3(X + dx, FLOOR + 64, 13), new vec3(58, 34, 14), pillow)

  // nightstand with a lamp and a small framed print leaning on the wall
  const stand = solid(r, "#d8bc95")
  box(r, "Nightstand", new vec3(STAND_X, FLOOR + 27.5, 21), new vec3(42, 55, 40), stand)
  box(r, "DrawerLine", new vec3(STAND_X, FLOOR + 37, 41.3), new vec3(36, 0.8, 0.6), solid(r, "#b8966d"))
  box(r, "Knob", new vec3(STAND_X, FLOOR + 45, 41.8), new vec3(3, 3, 1.6), solid(r, "#e9dcc4"))
  addMesh(r, "LampBase", cylinderMesh(new vec3(STAND_X, FLOOR + 55, 20), 6.5, 5, 16), solid(r, "#efe7da"))
  addMesh(r, "LampNeck", cylinderMesh(new vec3(STAND_X, FLOOR + 71, 20), 1, 1, 6), solid(r, "#c9a77a"))
  addMesh(r, "LampShade", cylinderMesh(new vec3(STAND_X, FLOOR + 74, 20), 14, 10, 18), opaque(r, rampTexture(rgb("#ffe7c2"), true)))
  const halo = base.clone()
  halo.mainPass.blendMode = BlendMode.Add
  halo.mainPass.depthWrite = false
  halo.mainPass.twoSided = true
  halo.mainPass.baseTex = glowTex
  halo.mainPass.baseColor = new vec4(0.5, 0.34, 0.17, 1)
  register(halo)
  const hs = 60
  const L = BED_LAMP
  addMesh(
    r,
    "LampHalo",
    quadMesh(
      new vec3(L.x - hs, L.y - hs, L.z + 16),
      new vec3(L.x + hs, L.y - hs, L.z + 16),
      new vec3(L.x + hs, L.y + hs, L.z + 16),
      new vec3(L.x - hs, L.y + hs, L.z + 16),
    ),
    halo,
    -90,
  )
  box(r, "PrintFrame", new vec3(STAND_X + 11, FLOOR + 68, 4), new vec3(16, 22, 1.8), solid(r, "#c49a6c"))
  addMesh(
    r,
    "Print",
    quadMesh(
      new vec3(STAND_X + 5, FLOOR + 59, 5),
      new vec3(STAND_X + 17, FLOOR + 59, 5),
      new vec3(STAND_X + 17, FLOOR + 77, 5),
      new vec3(STAND_X + 5, FLOOR + 77, 5),
    ),
    solid(r, "#9cc3c9"),
  )

  // plant in the corner under the window
  const P = new vec3(-128, FLOOR, 32)
  addMesh(r, "Pot", cylinderMesh(P, 11, 14, 30), solid(r, "#e0a07a"))
  const leaves = [solid(r, "#7fb06a"), solid(r, "#94c47e"), solid(r, "#6c9c5a")]
  const blobs: [number, number, number, number][] = [
    [0, 42, 0, 14],
    [-11, 55, 4, 12],
    [10, 59, -2, 13],
    [-3, 72, 5, 11],
    [8, 80, 2, 9],
    [-12, 84, -3, 8],
    [14, 46, 6, 9],
  ]
  blobs.forEach(([x, y, z, rad], i) => {
    addMesh(r, "Leaves", buildSphereMesh(P.add(new vec3(x, y, z)), rad, KEY, new vec3(0, 1, 0), new vec3(1, 0, 0), 8, 12), leaves[i % 3])
  })

  // rug where the user stands
  addMesh(
    r,
    "Rug",
    quadMesh(
      new vec3(X - 85, FLOOR + 0.4, BED_DEPTH + 12),
      new vec3(X + 85, FLOOR + 0.4, BED_DEPTH + 12),
      new vec3(X + 85, FLOOR + 0.4, BED_DEPTH + 132),
      new vec3(X - 85, FLOOR + 0.4, BED_DEPTH + 132),
    ),
    opaque(r, lightRugTexture()),
  )
  return root
}
