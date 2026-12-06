import {Gradient} from "./GlowColors"
import {distanceToPolyline, polylineLength, pointAtDistance} from "./GlowGeometry"
import {GlowKit, NeonStroke} from "./GlowPieces"

/** Ready-made phrases: button label and the words laid out in neon. */
export const PHRASES: {label: string; text: string}[] = [
  {label: "Birthday", text: "Happy Birthday"},
  {label: "Welcome", text: "Welcome Home"},
  {label: "Love", text: "Love you"},
  {label: "Party", text: "Let's Party"},
]

/** Default cap height of neon lettering, in cm ("Happy Birthday" is then about 1.5 m wide). */
export const TEXT_CAP_CM = 14

// ---------------------------------------------------------------- a single-line neon font
// Glyphs on a grid: baseline y = 0, x-height 5, cap height 8, descender -3. Each glyph is a few
// strokes, the way a neon sign is bent from tube: one continuous line per stroke.

type Glyph = {w: number; s: vec2[][]}
const CAP = 8
const TRACK = 1

function arc(cx: number, cy: number, r: number, a0: number, a1: number): vec2[] {
  const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 12))
  const pts: vec2[] = []
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180
    pts.push(new vec2(cx + Math.cos(a) * r, cy + Math.sin(a) * r))
  }
  return pts
}

const P = (x: number, y: number) => new vec2(x, y)
const line = (...xy: number[]): vec2[] => {
  const pts: vec2[] = []
  for (let i = 0; i < xy.length; i += 2) pts.push(P(xy[i], xy[i + 1]))
  return pts
}
const join = (...parts: vec2[][]): vec2[] => ([] as vec2[]).concat(...parts)
const dot = (x: number, y: number) => arc(x, y, 0.3, 0, 360)
const bowl = (x: number) => arc(x + 2.4, 2.5, 2.4, 0, 360)

const FONT: Record<string, Glyph> = {
  " ": {w: 3, s: []},
  "'": {w: 1.2, s: [line(0, 8, 0, 6.5)]},
  "!": {w: 1.2, s: [line(0, 8, 0, 2.4), dot(0, 0.5)]},
  B: {
    w: 5.6,
    s: [line(0, 0, 0, 8), join(line(0, 8, 2.5, 8), arc(2.5, 6.1, 1.9, 90, -90), line(2.5, 4.2, 0, 4.2)), join(line(0, 4.2, 2.8, 4.2), arc(2.8, 2.1, 2.1, 90, -90), line(2.8, 0, 0, 0))],
  },
  H: {w: 5, s: [line(0, 0, 0, 8), line(4.6, 0, 4.6, 8), line(0, 4, 4.6, 4)]},
  L: {w: 4.2, s: [line(0, 8, 0, 0, 4, 0)]},
  P: {w: 5, s: [line(0, 0, 0, 8), join(line(0, 8, 2.6, 8), arc(2.6, 6, 2, 90, -90), line(2.6, 4, 0, 4))]},
  W: {w: 7, s: [line(0, 8, 1.6, 0, 3.5, 6, 5.4, 0, 7, 8)]},
  a: {w: 5.2, s: [arc(2.3, 2.5, 2.3, 0, 360), join(line(4.6, 5, 4.6, 0.8), arc(5.4, 0.8, 0.8, 180, 270))]},
  b: {w: 4.8, s: [line(0, 8, 0, 0), bowl(0)]},
  c: {w: 4.6, s: [arc(2.5, 2.5, 2.5, 40, 320)]},
  d: {w: 4.8, s: [bowl(0), line(4.8, 8, 4.8, 0)]},
  e: {w: 4.8, s: [join(line(0.1, 2.5, 4.9, 2.5), arc(2.5, 2.5, 2.4, 0, 320))]},
  h: {w: 4.4, s: [line(0, 8, 0, 0), join(arc(2.2, 3, 2.2, 180, 0), line(4.4, 3, 4.4, 0))]},
  i: {w: 0.6, s: [line(0, 5, 0, 0), dot(0, 6.8)]},
  l: {w: 0.6, s: [line(0, 8, 0, 0)]},
  m: {w: 7, s: [line(0, 5, 0, 0), join(arc(1.75, 3.2, 1.75, 180, 0), line(3.5, 3.2, 3.5, 0)), join(arc(5.25, 3.2, 1.75, 180, 0), line(7, 3.2, 7, 0))]},
  o: {w: 5, s: [arc(2.5, 2.5, 2.5, 0, 360)]},
  p: {w: 4.8, s: [line(0, 5, 0, -3), bowl(0)]},
  r: {w: 2.4, s: [line(0, 5, 0, 0), arc(2, 3, 2, 180, 80)]},
  s: {w: 3.6, s: [join(arc(1.8, 3.75, 1.25, 20, 270), arc(1.8, 1.25, 1.25, 90, -160))]},
  t: {w: 2.6, s: [line(1.1, 7, 1.1, 0), line(0, 5, 2.6, 5)]},
  u: {w: 4.4, s: [join(line(0, 5, 0, 2.2), arc(2.2, 2.2, 2.2, 180, 360)), line(4.4, 5, 4.4, 0)]},
  v: {w: 4.4, s: [line(0, 5, 2.2, 0, 4.4, 5)]},
  y: {w: 4.4, s: [line(0, 5, 2.2, 0), line(4.4, 5, 1.1, -3)]},
}

/** Lays a phrase out as strokes (grid units, baseline at y = 0); returns them with the total width. */
export function layoutText(text: string): {strokes: vec2[][]; width: number} {
  const strokes: vec2[][] = []
  let x = 0
  for (const ch of text) {
    const g = FONT[ch] ?? FONT[ch.toLowerCase()] ?? FONT[" "]
    for (const s of g.s) strokes.push(s.map((p) => P(p.x + x, p.y)))
    x += g.w + TRACK
  }
  return {strokes, width: Math.max(0, x - TRACK)}
}

/** Whether every character of `text` has a glyph. */
export function canWrite(text: string): boolean {
  for (const ch of text) if (FONT[ch] === undefined && FONT[ch.toLowerCase()] === undefined) return false
  return true
}

// ---------------------------------------------------------------- meshes for many strokes

function builder(): MeshBuilder {
  const b = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "texture0", components: 2},
  ])
  b.topology = MeshTopology.Triangles
  b.indexType = MeshIndexType.UInt16
  return b
}

/** One mesh of tubes around several polylines; texture0.x = `uOf(point)` (gradient position). */
function buildTubes(strokes: vec3[][], radius: number, sides: number, normal: vec3, uOf: (p: vec3) => number): RenderMesh {
  const b = builder()
  const verts: number[] = []
  const idx: number[] = []
  let base = 0
  for (const s0 of strokes) {
    const pts = s0.length === 1 ? [s0[0], s0[0].add(new vec3(0.01, 0, 0))] : s0
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)]
      const next = pts[Math.min(pts.length - 1, i + 1)]
      let tangent = next.sub(prev)
      if (tangent.length < 1e-5) tangent = new vec3(1, 0, 0)
      tangent = tangent.normalize()
      let side = tangent.cross(normal)
      if (side.length < 1e-5) side = tangent.cross(vec3.up())
      side = side.normalize()
      const up = side.cross(tangent).normalize()
      const u = uOf(pts[i])
      for (let k = 0; k < sides; k++) {
        const ang = (k / sides) * Math.PI * 2
        const n = side.uniformScale(Math.cos(ang)).add(up.uniformScale(Math.sin(ang)))
        const p = pts[i].add(n.uniformScale(radius))
        verts.push(p.x, p.y, p.z, n.x, n.y, n.z, u, k / sides)
      }
    }
    for (let i = 0; i < pts.length - 1; i++) {
      for (let k = 0; k < sides; k++) {
        const a = base + i * sides + k
        const c = base + (i + 1) * sides + k
        const bb = base + i * sides + ((k + 1) % sides)
        const d = base + (i + 1) * sides + ((k + 1) % sides)
        idx.push(a, c, bb, bb, c, d)
      }
    }
    base += pts.length * sides
  }
  b.appendVerticesInterleaved(verts)
  b.appendIndices(idx)
  b.updateMesh()
  return b.getMesh()
}

/** Soft round light splats on the wall along several polylines (see buildWallSplats). */
function buildSplats(strokes: vec3[][], halfSize: number, right: vec3, upDir: vec3, steps: number, tOf: (p: vec3) => number): RenderMesh {
  const b = builder()
  const n = right.cross(upDir).normalize()
  const r = right.normalize().uniformScale(halfSize)
  const u = upDir.normalize().uniformScale(halfSize)
  const spacing = Math.max(0.5, halfSize * 0.3)
  const v: number[] = []
  const idx: number[] = []
  let o = 0
  for (const s of strokes) {
    const total = polylineLength(s)
    const count = Math.max(1, Math.round(total / spacing) + 1)
    for (let i = 0; i < count; i++) {
      const c = s.length > 1 ? pointAtDistance(s, count > 1 ? (i / (count - 1)) * total : 0) : s[0]
      const cell = Math.min(steps - 1, Math.max(0, Math.round(tOf(c) * (steps - 1))))
      const u0 = cell / steps
      const u1 = (cell + 1) / steps
      for (const [p, a, bb] of [
        [c.sub(r).sub(u), u0, 0],
        [c.add(r).sub(u), u1, 0],
        [c.add(r).add(u), u1, 1],
        [c.sub(r).add(u), u0, 1],
      ] as [vec3, number, number][]) {
        v.push(p.x, p.y, p.z, n.x, n.y, n.z, a, bb)
      }
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3)
      o += 4
    }
  }
  b.appendVerticesInterleaved(v)
  b.appendIndices(idx)
  b.updateMesh()
  return b.getMesh()
}

// ---------------------------------------------------------------- the piece

/**
 * Neon lettering: a phrase bent from neon tube, centred on a wall point. It behaves like a drawn
 * neon line (colour, styles, move, delete, length tag, shopping list), with the gradient running
 * left to right across the words. Its length is the tube actually needed.
 */
export class NeonText extends NeonStroke {
  readonly text: string
  center: vec3
  readonly capCm: number
  /** The letter strokes in world space (each one continuous tube). */
  strokes: vec3[][] = []
  private tubeLength = 0
  private widthCm = 0

  constructor(kit: GlowKit, gradient: Gradient, text: string, center: vec3, capCm = TEXT_CAP_CM) {
    super(kit, gradient, "neon")
    this.text = text
    this.center = center
    this.capCm = capCm
    this.finished = true
    this.layout()
  }

  private layout(): void {
    const k = this.kit
    const unit = this.capCm / CAP
    const {strokes, width} = layoutText(this.text)
    this.widthCm = width * unit
    const up = k.wallDown.uniformScale(-1)
    const toWorld = (p: vec2) =>
      this.center.add(k.wallRight.uniformScale(p.x * unit - this.widthCm / 2)).add(up.uniformScale((p.y - CAP / 2) * unit))
    this.strokes = strokes.map((s) => s.map(toWorld))
    this.tubeLength = this.strokes.reduce((sum, s) => sum + polylineLength(s), 0)
    // one path through every stroke in order: the chase spark runs along it, letter by letter
    this.points = ([] as vec3[]).concat(...this.strokes)
    this.rebuild()
  }

  /** Gradient position of a point: 0 at the left edge of the words, 1 at the right. */
  private across(p: vec3): number {
    if (this.widthCm < 1e-3) return 0
    const x = p.sub(this.center).dot(this.kit.wallRight) + this.widthCm / 2
    return Math.max(0, Math.min(1, x / this.widthCm))
  }

  protected rebuild(): void {
    if (this.strokes === undefined || this.strokes.length === 0) return
    const k = this.kit
    this.length = polylineLength(this.points)
    const across = (p: vec3) => this.across(p)
    this.core.mesh = buildTubes(this.strokes, this.coreRadius, 8, k.wallNormal, across)
    this.halo.mesh = buildTubes(this.strokes, this.haloRadius, 8, k.wallNormal, across)
    const drop = k.wallNormal.uniformScale(0.25 - this.wallLift)
    const onWall = this.strokes.map((s) => s.map((p) => p.add(drop)))
    this.spill.mesh = buildSplats(onWall, this.spillHalfWidth, k.wallRight, k.wallDown.uniformScale(-1), 16, across)
  }

  /** Tube needed to bend the words (what you would buy). */
  get lengthCm(): number {
    return this.tubeLength
  }

  get widthOnWall(): number {
    return this.widthCm
  }

  get endPoint(): vec3 {
    return this.center.add(this.kit.wallRight.uniformScale(this.widthCm / 2)).add(this.kit.wallDown.uniformScale(this.capCm * 0.75))
  }

  distanceTo(p: vec3): number {
    let best = Infinity
    for (const s of this.strokes) best = Math.min(best, distanceToPolyline(p, s))
    return best
  }

  protected bakeMove(delta: vec3): void {
    this.center = this.center.add(delta)
    this.layout()
  }

  protected tagLabel(): string {
    return `"${this.text}" · ${super.tagLabel()}`
  }
}
