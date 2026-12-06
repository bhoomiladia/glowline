import {GlowKit, GlowPiece, makeGlowMaterial, makeText, pinToWorldOrigin} from "./GlowPieces"

/** Second hang point snaps level when the string is within this tilt (degrees). */
export const LEVEL_SNAP_DEG = 2.5
/** A finished neon piece snaps to the wall's centre line when it lands this close (cm). */
export const CENTRE_SNAP_CM = 5
/** Within this offset (cm) a piece reads as centred. */
const CENTRE_OK_CM = 1
const READOUT_SECS = 2.5
const READOUT_FADE = 0.5

const LASER = new vec3(1.0, 0.28, 0.22)
const OK_GREEN = new vec3(0.45, 1.0, 0.55)
const AMBER = new vec3(1.0, 0.78, 0.4)

/** The wall frame the guides work in (supplied by the app; the wall can move in demo mode). */
export interface WallFrame {
  center(): vec3
  right(): vec3
  up(): vec3
  normal(): vec3
  rotation(): quat
  width: number
  height: number
}

/** Result of levelling a hang: where the second point goes and how far off level it was. */
export type LevelResult = {point: vec3; degrees: number; snapped: boolean}

/** Thin dashed line lying flat on the wall from a to b (world space). */
function dashedLine(a: vec3, b: vec3, normal: vec3, halfWidth: number, dash: number, gap: number): RenderMesh {
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  const len = a.distance(b)
  const dir = len > 1e-4 ? b.sub(a).uniformScale(1 / len) : new vec3(1, 0, 0)
  const side = dir.cross(normal).normalize().uniformScale(halfWidth)
  const v: number[] = []
  const idx: number[] = []
  let n = 0
  for (let s = 0; s < len; s += dash + gap) {
    const p0 = a.add(dir.uniformScale(s))
    const p1 = a.add(dir.uniformScale(Math.min(len, s + dash)))
    for (const [p, u, w] of [
      [p0.sub(side), 0, 0],
      [p1.sub(side), 1, 0],
      [p1.add(side), 1, 1],
      [p0.add(side), 0, 1],
    ] as [vec3, number, number][]) {
      v.push(p.x, p.y, p.z, normal.x, normal.y, normal.z, u, w)
    }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3)
    n += 4
  }
  builder.appendVerticesInterleaved(v)
  builder.appendIndices(idx)
  builder.updateMesh()
  return builder.getMesh()
}

/**
 * Laser-level and centre guides: help the user hang things straight and centred.
 * - Hang mode: after the first pinch a level line runs across the wall at that height; the aim
 *   point reads its tilt, turns green at level, and the second pinch snaps level when close.
 * - Draw mode: a centre line shows while drawing; a finished piece reports its offset from
 *   centre and snaps onto it when close.
 */
export class LevelGuide {
  /** Last hang result and centre offset, exposed so tests can check them. */
  lastLevel: LevelResult | null = null
  lastCentreOffset: number | null = null
  /**
   * Where the centre line runs (wall-local u, cm). 0 = the wall's middle; the preview bedroom
   * moves it over the bed, since that is what decorations line up with.
   */
  centreU = 0

  private root: SceneObject
  private levelLine: RenderMeshVisual
  private levelMat: Material
  private aimLine: RenderMeshVisual
  private aimMat: Material
  private centreLine: RenderMeshVisual
  private centreMat: Material
  private readout: Text
  private readoutUntil = -1
  private readoutSticky = false

  constructor(
    private kit: GlowKit,
    private wall: WallFrame,
    parent: SceneObject,
  ) {
    this.root = global.scene.createSceneObject("LevelGuide")
    this.root.setParent(parent)
    this.levelMat = makeGlowMaterial(kit, LASER, 0.9)
    this.aimMat = makeGlowMaterial(kit, AMBER, 0.7)
    this.centreMat = makeGlowMaterial(kit, LASER, 0.6)
    this.levelLine = this.visual("LevelLine", this.levelMat)
    this.aimLine = this.visual("AimLine", this.aimMat)
    this.centreLine = this.visual("CentreLine", this.centreMat)
    this.readout = makeText(this.root, "GuideReadout", "", 100, new vec4(1, 1, 1, 0))
    this.hideAll()
  }

  private visual(name: string, mat: Material): RenderMeshVisual {
    const so = global.scene.createSceneObject(name)
    so.setParent(this.root)
    pinToWorldOrigin(so)
    const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    v.mainMaterial = mat
    return v
  }

  // ---------------------------------------------------------------- wall coordinates

  /** (u, v) of a world point on the wall, cm from the wall centre (u right, v up). */
  uv(p: vec3): vec2 {
    const d = p.sub(this.wall.center())
    return new vec2(d.dot(this.wall.right()), d.dot(this.wall.up()))
  }

  /** World point at wall (u, v), `lift` cm proud of the surface. */
  at(u: number, v: number, lift: number): vec3 {
    return this.wall
      .center()
      .add(this.wall.right().uniformScale(u))
      .add(this.wall.up().uniformScale(v))
      .add(this.wall.normal().uniformScale(lift))
  }

  // ---------------------------------------------------------------- hang: level

  /** Tilt of the line a→b in degrees (+ = b higher), folded into -90..90. */
  tilt(a: vec3, b: vec3): number {
    const pa = this.uv(a)
    const pb = this.uv(b)
    const du = pb.x - pa.x
    const dv = pb.y - pa.y
    if (Math.abs(du) < 1e-3) return dv >= 0 ? 90 : -90
    return (Math.atan(dv / du) * 180) / Math.PI
  }

  /** Where the second hang point should go: snapped to a's height when nearly level. */
  level(a: vec3, b: vec3): LevelResult {
    const deg = this.tilt(a, b)
    if (Math.abs(deg) >= LEVEL_SNAP_DEG) return {point: b, degrees: deg, snapped: false}
    const pa = this.uv(a)
    const pb = this.uv(b)
    const lift = b.sub(this.wall.center()).dot(this.wall.normal())
    return {point: this.at(pb.x, pa.y, lift), degrees: deg, snapped: true}
  }

  /** First hang point picked: the laser line runs across the whole wall at its height. */
  showLevelLine(a: vec3): void {
    const v = this.uv(a).y
    const w = this.wall.width / 2
    const n = this.wall.normal()
    this.levelLine.mesh = dashedLine(this.at(-w, v, 0.6), this.at(w, v, 0.6), n, 0.18, 4, 2.5)
    this.setColor(this.levelMat, LASER, 0.9)
    this.levelLine.getSceneObject().enabled = true
  }

  /** While aiming the second point: a line from a to the aim, its tilt, and whether it's level. */
  aimHang(a: vec3, aim: vec3): void {
    const r = this.level(a, aim)
    const n = this.wall.normal()
    const end = r.point.sub(n.uniformScale(r.point.sub(this.wall.center()).dot(n) - 0.8))
    const start = a.sub(n.uniformScale(a.sub(this.wall.center()).dot(n) - 0.8))
    this.aimLine.mesh = dashedLine(start, end, n, 0.14, 2, 1.5)
    this.aimLine.getSceneObject().enabled = true
    const color = r.snapped ? OK_GREEN : AMBER
    this.setColor(this.aimMat, color, 0.8)
    this.setColor(this.levelMat, r.snapped ? OK_GREEN : LASER, 0.9)
    this.say(r.snapped ? "Level ✓" : this.tiltLabel(r.degrees), color, end, true)
  }

  /** Second point picked (or hang cancelled): put the guide away, briefly confirming the result. */
  endHang(result: LevelResult | null, at: vec3 | null): void {
    this.lastLevel = result
    this.levelLine.getSceneObject().enabled = false
    this.aimLine.getSceneObject().enabled = false
    this.readoutSticky = false
    if (result !== null && at !== null) {
      this.say(result.snapped ? "Level ✓" : this.tiltLabel(result.degrees), result.snapped ? OK_GREEN : AMBER, at, false)
    } else {
      this.readoutUntil = -1
    }
  }

  private tiltLabel(deg: number): string {
    const a = Math.abs(deg)
    return `${a < 10 ? a.toFixed(1) : Math.round(a)}° off level`
  }

  // ---------------------------------------------------------------- draw: centre

  /** While drawing: the wall's centre line, top to bottom. */
  showCentreLine(): void {
    if (this.centreLine.getSceneObject().enabled) return
    const h = this.wall.height / 2
    const c = this.centreU
    this.centreLine.mesh = dashedLine(this.at(c, -h, 0.6), this.at(c, h, 0.6), this.wall.normal(), 0.15, 4, 2.5)
    this.centreLine.getSceneObject().enabled = true
  }

  /**
   * Report a piece's offset from the centre line. With `snap` (after a move) a piece that lands
   * within CENTRE_SNAP_CM is nudged onto the line; a freshly drawn piece stays where it was drawn.
   * Returns the offset (cm, + = right of centre) before any snap.
   */
  centrePiece(piece: GlowPiece, points: vec3[], snap: boolean): number {
    this.centreLine.getSceneObject().enabled = false
    if (points.length === 0) return 0
    let lo = Infinity
    let hi = -Infinity
    let top = -Infinity
    for (const p of points) {
      const q = this.uv(p)
      lo = Math.min(lo, q.x)
      hi = Math.max(hi, q.x)
      top = Math.max(top, q.y)
    }
    const mid = (lo + hi) / 2 - this.centreU
    this.lastCentreOffset = mid
    const label = this.at(this.centreU, top + 8, 1)
    if (Math.abs(mid) <= CENTRE_OK_CM || (snap && Math.abs(mid) <= CENTRE_SNAP_CM)) {
      if (snap && Math.abs(mid) > 0.01) piece.moveBy(this.wall.right().uniformScale(-mid))
      this.say("Centred ✓", OK_GREEN, label, false)
    } else if (Math.abs(mid) <= this.wall.width * 0.35) {
      const side = mid < 0 ? "left of" : "right of"
      this.say(`${Math.round(Math.abs(mid))} cm ${side} centre`, AMBER, this.at(this.centreU + mid, top + 8, 1), false)
    }
    return mid
  }

  /** Whether a piece already sits on the centre line (within CENTRE_OK_CM). */
  isCentred(points: vec3[]): boolean {
    let lo = Infinity
    let hi = -Infinity
    for (const p of points) {
      const u = this.uv(p).x
      lo = Math.min(lo, u)
      hi = Math.max(hi, u)
    }
    return Math.abs((lo + hi) / 2 - this.centreU) <= CENTRE_OK_CM
  }

  // ---------------------------------------------------------------- shared

  get readoutText(): string {
    return this.readout.text
  }

  get readoutVisible(): boolean {
    return this.readout.textFill.color.w > 0.05
  }

  get levelLineVisible(): boolean {
    return this.levelLine.getSceneObject().enabled
  }

  get centreLineVisible(): boolean {
    return this.centreLine.getSceneObject().enabled
  }

  hideAll(): void {
    this.levelLine.getSceneObject().enabled = false
    this.aimLine.getSceneObject().enabled = false
    this.centreLine.getSceneObject().enabled = false
    this.readoutUntil = -1
    this.readoutSticky = false
    this.readout.textFill.color = new vec4(1, 1, 1, 0)
  }

  private say(text: string, color: vec3, at: vec3, sticky: boolean): void {
    this.readout.text = text
    const t = this.readout.getSceneObject().getTransform()
    const k = GlowPiece.tagScale
    t.setWorldPosition(at.add(this.wall.up().uniformScale(7 * k)).add(this.wall.normal().uniformScale(2)))
    t.setWorldRotation(this.wall.rotation())
    t.setWorldScale(new vec3(k, k, k))
    this.readout.textFill.color = new vec4(color.x, color.y, color.z, 1)
    this.readoutSticky = sticky
    this.readoutUntil = getTime() + READOUT_SECS
  }

  private setColor(mat: Material, c: vec3, k: number): void {
    mat.mainPass.baseColor = new vec4(c.x * k, c.y * k, c.z * k, 1)
  }

  update(now: number): void {
    if (this.readoutSticky || this.readoutUntil < 0) return
    const left = this.readoutUntil - now
    const c = this.readout.textFill.color
    const a = left > READOUT_FADE ? 1 : Math.max(0, left / READOUT_FADE)
    this.readout.textFill.color = new vec4(c.x, c.y, c.z, a)
    if (a <= 0) this.readoutUntil = -1
  }
}
