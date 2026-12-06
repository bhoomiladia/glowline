import {
  ShapeKind,
  buildExtrudedMesh,
  buildQuadMesh,
  buildSphereMesh,
  buildTubeMesh,
  buildWallQuad,
  buildWallSplats,
  chaikin,
  distanceToPolyline,
  formatMetres,
  metresForTag,
  pointAtDistance,
  polylineLength,
  resample,
  sagCurve,
  shapeOutline2D,
} from "./GlowGeometry"
import {Gradient, SPILL_STEPS, glowTexture, gradientAt, gradientTexture, shadedGradientTexture, spillAtlas} from "./GlowColors"

export type GlowStyle = "steady" | "twinkle" | "chase" | "breathe"
export type PieceKind = "neon" | "lights" | "shape"

/** Shared rendering resources handed to every piece. */
export interface GlowKit {
  /** Additive, untextured glow. */
  glowMaterial: Material
  /** Additive glow whose base texture is multiplied by baseColor (gradients, glow sprites). */
  gradientMaterial: Material
  bulbMesh: RenderMesh
  /** Diameter of bulbMesh at scale 1, in cm. */
  bulbMeshDiameter: number
  /** Wall surface normal (points toward the user). */
  wallNormal: vec3
  /** Wall "down" direction. */
  wallDown: vec3
  /** Wall "right" direction (as seen by the user). */
  wallRight: vec3
  /** Wall world rotation (text faces the user with it). */
  wallRotation: quat
  parent: SceneObject
}

const NEON_RADIUS = 0.75 // tube 1.5 cm thick
const HALO_RADIUS = 2.0
const BULB_SPACING = 10
export const BULB_SIZE = 2
const TAG_SHOW_SECS = 2
const TAG_FADE_SECS = 0.5
export const WARM_WHITE = new vec3(1.0, 0.78, 0.45)
/** Light thrown on the wall: half-width of a neon tube's spill, in cm. */
const SPILL_HALF_WIDTH = 13
/** Spill brightness with the room lit; it doubles as the room goes dark. */
const SPILL_STRENGTH = 0.22
/** Spill stays this far proud of the wall surface so it never z-fights it (cm). */
const SPILL_LIFT = 0.25

let pieceCounter = 0
let glowQuad: RenderMesh | null = null

export function makeGlowMaterial(kit: GlowKit, color: vec3, strength: number): Material {
  const mat = kit.glowMaterial.clone()
  mat.mainPass.blendMode = BlendMode.Add
  mat.mainPass.depthWrite = false
  mat.mainPass.twoSided = true
  mat.mainPass.baseColor = new vec4(color.x * strength, color.y * strength, color.z * strength, 1)
  return mat
}

/** Additive material showing `tex`, tinted by `tint` x strength. */
export function makeTexturedGlow(kit: GlowKit, tex: Texture, tint: vec3, strength: number): Material {
  const mat = kit.gradientMaterial.clone()
  mat.mainPass.blendMode = BlendMode.Add
  mat.mainPass.depthWrite = false
  mat.mainPass.twoSided = true
  mat.mainPass.baseTex = tex
  mat.mainPass.baseColor = new vec4(tint.x * strength, tint.y * strength, tint.z * strength, 1)
  return mat
}

/** Opaque (normal-blended) solid colour: wires, sockets, the menu slab. */
export function makeSolidMaterial(kit: GlowKit, color: vec4): Material {
  const mat = kit.glowMaterial.clone()
  mat.mainPass.blendMode = color.w < 0.999 ? BlendMode.Normal : BlendMode.Disabled
  mat.mainPass.depthWrite = true
  mat.mainPass.twoSided = false
  mat.mainPass.baseColor = color
  return mat
}

function setGlow(mat: Material, color: vec3, strength: number): void {
  mat.mainPass.baseColor = new vec4(color.x * strength, color.y * strength, color.z * strength, 1)
}

const WHITE = new vec3(1, 1, 1)

/** Meshes here are built in world coordinates, so their objects must sit at the world origin. */
export function pinToWorldOrigin(so: SceneObject): void {
  const t = so.getTransform()
  t.setWorldPosition(vec3.zero())
  t.setWorldRotation(quat.quatIdentity())
  t.setWorldScale(vec3.one())
}

export function makeText(
  parent: SceneObject,
  name: string,
  value: string,
  size: number,
  color: vec4,
): Text {
  const so = global.scene.createSceneObject(name)
  so.setParent(parent)
  const text = so.createComponent("Component.Text") as Text
  text.text = value
  text.size = size
  text.horizontalAlignment = HorizontalAlignment.Center
  text.verticalAlignment = VerticalAlignment.Center
  text.horizontalOverflow = HorizontalOverflow.Overflow
  text.verticalOverflow = VerticalOverflow.Overflow
  text.textFill.color = color
  text.depthTest = false
  return text
}

/** Light used to bake shading into the unlit 3D meshes: from the upper left, in front of the wall. */
export function keyLight(kit: GlowKit): vec3 {
  return kit.wallDown
    .uniformScale(-0.6)
    .add(kit.wallRight.uniformScale(-0.35))
    .add(kit.wallNormal.uniformScale(0.72))
    .normalize()
}

/** Common behaviour of neon strokes, light strings and 3D shapes. */
export abstract class GlowPiece {
  /** Length-tag scale; demo recordings view the wall from further away. */
  static tagScale = 1
  /** Demo film: no length tags (the shopping card carries the totals). */
  static tagsHidden = false
  readonly id: string
  readonly root: SceneObject
  gradient: Gradient
  style: GlowStyle = "steady"
  /** Average brightness this frame (0..1+), exposed so tests can watch animation. */
  intensity = 1
  protected tag: Text
  private tagShownAt = -100
  private phase = Math.random() * 10
  /** Whether the room lights are off this frame; the light on the wall is stronger then. */
  protected lightsOff = false

  protected constructor(
    readonly kind: PieceKind,
    protected kit: GlowKit,
    gradient: Gradient,
  ) {
    this.id = `${kind}_${++pieceCounter}`
    this.gradient = gradient
    this.root = global.scene.createSceneObject(this.id)
    this.root.setParent(kit.parent)
    this.tag = makeText(this.root, "LengthTag", "", 36, new vec4(1, 1, 1, 0))
  }

  abstract get lengthCm(): number
  abstract get endPoint(): vec3
  abstract distanceTo(p: vec3): number
  protected abstract applyLook(time: number, style: GlowStyle): void
  protected abstract applyGradient(): void
  /** Moves the piece's own data and meshes by `delta` (world cm). */
  protected abstract bakeMove(delta: vec3): void

  /** Offset shown while the piece is being dragged; committed by `endDrag`. */
  dragOffset: vec3 = vec3.zero()

  /** While dragging, the whole piece slides with its root (cheap: no mesh rebuild). */
  dragTo(offset: vec3): void {
    this.dragOffset = offset
    const parent = this.root.getParent()
    const base = parent === null ? vec3.zero() : parent.getTransform().getWorldPosition()
    this.root.getTransform().setWorldPosition(base.add(offset))
  }

  /** Drops the piece where it was dragged: bakes the offset into its geometry. */
  endDrag(): void {
    const d = this.dragOffset
    this.root.getTransform().setLocalPosition(vec3.zero())
    this.dragOffset = vec3.zero()
    if (d.length > 1e-4) this.moveBy(d)
  }

  /** Moves the piece by `delta` (world cm) along the wall. */
  moveBy(delta: vec3): void {
    this.bakeMove(delta)
    this.showTag(getTime())
  }

  /** Length shown on the tag, rounded up to 0.1 m. */
  get tagMetres(): number {
    return metresForTag(this.lengthCm)
  }

  protected tagLabel(): string {
    return formatMetres(this.tagMetres)
  }

  get tagText(): string {
    return this.tag.text
  }

  get tagVisible(): boolean {
    return this.tag.textFill.color.w > 0.05
  }

  /** Style actually playing: unstyled pieces animate by default when the lights are off. */
  effectiveStyle(lightsOff: boolean): GlowStyle {
    if (this.style !== "steady") return this.style
    if (!lightsOff) return "steady"
    if (this.kind === "neon") return "chase"
    if (this.kind === "shape") return "breathe"
    return "twinkle"
  }

  setGradient(gradient: Gradient): void {
    this.gradient = gradient
    this.applyGradient()
  }

  setStyle(style: GlowStyle): void {
    this.style = style
  }

  /** Shows the length tag for about 2 seconds. */
  showTag(time: number): void {
    const end = this.endPoint
    this.tag.text = this.tagLabel()
    this.tag
      .getSceneObject()
      .getTransform()
      .setWorldPosition(end.add(this.kit.wallNormal.uniformScale(2)).add(this.kit.wallDown.uniformScale(-4 * GlowPiece.tagScale)))
    this.tag.getSceneObject().getTransform().setWorldRotation(this.kit.wallRotation)
    const k = GlowPiece.tagScale
    this.tag.getSceneObject().getTransform().setWorldScale(new vec3(k, k, k))
    this.tagShownAt = time
  }

  /** Brightness factor for light thrown on the wall: lit room vs. dark room. */
  protected get spillGain(): number {
    return SPILL_STRENGTH * (this.lightsOff ? 2.2 : 1)
  }

  update(time: number, lightsOff: boolean, forceTag: boolean): void {
    this.lightsOff = lightsOff
    this.applyLook(time, this.effectiveStyle(lightsOff))
    const age = time - this.tagShownAt
    let alpha = 0
    if (forceTag) alpha = 1
    else if (age < TAG_SHOW_SECS) alpha = 1
    else if (age < TAG_SHOW_SECS + TAG_FADE_SECS) alpha = 1 - (age - TAG_SHOW_SECS) / TAG_FADE_SECS
    if (forceTag && this.tag.text === "") this.showTag(-100)
    if (GlowPiece.tagsHidden) alpha = 0
    this.tag.textFill.color = new vec4(1, 0.97, 0.9, alpha)
  }

  /** Brightness for a style at time t; `offset` de-synchronises bulbs. */
  protected styleIntensity(style: GlowStyle, t: number, offset: number): number {
    const p = this.phase + offset
    switch (style) {
      case "twinkle": {
        // candle-like: two slow waves plus a quick shimmer, never fully dark
        const slow = Math.sin(t * 2.3 + p * 3.7) * Math.sin(t * 1.1 + p * 1.9)
        const fast = Math.sin(t * 17.0 + p * 5.1) * 0.15
        return Math.max(0.25, Math.min(1.15, 0.65 + 0.5 * slow + fast))
      }
      case "breathe":
        return 0.6 + 0.4 * Math.sin((t * Math.PI * 2) / 3 + p * 0.1)
      default:
        return 1
    }
  }

  destroy(): void {
    this.root.destroy()
  }
}

/** A glowing neon tube drawn freehand on the wall. The gradient runs along its length. */
export class NeonStroke extends GlowPiece {
  points: vec3[] = []
  private raw: vec3[] = []
  private smoothed: vec3 | null = null
  protected core: RenderMeshVisual
  protected halo: RenderMeshVisual
  protected coreMat: Material
  protected haloMat: Material
  /** Light the tube throws on the wall behind it. */
  protected spill: RenderMeshVisual
  protected spillMat: Material
  protected spillHalfWidth = SPILL_HALF_WIDTH
  /** How far the tube's centreline stands off the wall (cm); the spill lies on the wall itself. */
  protected wallLift = 1
  private spark: SceneObject
  private sparkMat: Material
  protected length = 0
  protected coreRadius = NEON_RADIUS
  protected haloRadius = HALO_RADIUS
  finished = false
  /** World position of the chase spark (tests read it to see the chase moving). */
  sparkPosition: vec3 = vec3.zero()

  constructor(kit: GlowKit, gradient: Gradient, kind: PieceKind = "neon") {
    super(kind, kit, gradient)
    const tex = gradientTexture(gradient)
    this.coreMat = makeTexturedGlow(kit, tex, WHITE, 1)
    this.haloMat = makeTexturedGlow(kit, tex, WHITE, 0.3)
    this.core = this.makeVisual("NeonCore", this.coreMat)
    this.halo = this.makeVisual("NeonHalo", this.haloMat)
    this.spillMat = makeTexturedGlow(kit, spillAtlas(gradient), WHITE, SPILL_STRENGTH)
    this.spill = this.makeVisual("WallSpill", this.spillMat)
    this.spark = global.scene.createSceneObject("ChaseSpark")
    this.spark.setParent(this.root)
    const sv = this.spark.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    sv.mesh = kit.bulbMesh
    this.sparkMat = makeGlowMaterial(kit, WHITE, 1)
    sv.mainMaterial = this.sparkMat
    const s = 3 / kit.bulbMeshDiameter
    this.spark.getTransform().setLocalScale(new vec3(s, s, s))
    this.spark.enabled = false
  }

  protected makeVisual(name: string, mat: Material): RenderMeshVisual {
    const so = global.scene.createSceneObject(name)
    so.setParent(this.root)
    pinToWorldOrigin(so)
    const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    v.mainMaterial = mat
    return v
  }

  get lengthCm(): number {
    return this.length
  }

  get endPoint(): vec3 {
    return this.points[this.points.length - 1]
  }

  /** Adds a raw input sample. Applies light smoothing so fast, jittery drags stay clean. */
  addPoint(p: vec3): void {
    this.smoothed = this.smoothed === null ? p : vec3.lerp(this.smoothed, p, 0.5)
    const last = this.raw[this.raw.length - 1]
    if (last !== undefined && last.distance(this.smoothed) < 0.8) return
    this.raw.push(this.smoothed)
    this.points = chaikin(this.raw, 1)
    this.rebuild()
  }

  finish(lastPoint: vec3 | null): void {
    if (lastPoint !== null) {
      const last = this.raw[this.raw.length - 1]
      if (last === undefined || last.distance(lastPoint) > 0.3) this.raw.push(lastPoint)
    }
    this.points = resample(chaikin(this.raw, 3), 1.0)
    this.finished = true
    this.rebuild()
  }

  get rawPointCount(): number {
    return this.raw.length
  }

  protected rebuild(): void {
    if (this.points.length < 2) return
    this.length = polylineLength(this.points)
    this.core.mesh = buildTubeMesh(this.points, this.coreRadius, 8, this.kit.wallNormal)
    this.halo.mesh = buildTubeMesh(this.points, this.haloRadius, 8, this.kit.wallNormal)
    const n = this.kit.wallNormal
    const drop = n.uniformScale(SPILL_LIFT - this.wallLift)
    const up = this.kit.wallDown.uniformScale(-1)
    this.spill.mesh = buildWallSplats(this.points.map((p) => p.add(drop)), this.spillHalfWidth, this.kit.wallRight, up, SPILL_STEPS)
  }

  distanceTo(p: vec3): number {
    return distanceToPolyline(p, this.points)
  }

  protected bakeMove(delta: vec3): void {
    this.points = this.points.map((p) => p.add(delta))
    this.raw = this.raw.map((p) => p.add(delta))
    this.rebuild()
  }

  protected applyGradient(): void {
    const tex = gradientTexture(this.gradient)
    this.coreMat.mainPass.baseTex = tex
    this.haloMat.mainPass.baseTex = tex
    this.spillMat.mainPass.baseTex = spillAtlas(this.gradient)
  }

  protected applyLook(time: number, style: GlowStyle): void {
    let k = this.styleIntensity(style, time, 0)
    if (style === "chase" && this.length > 0) {
      k = 0.45
      const d = (time * 70) % this.length
      this.sparkPosition = pointAtDistance(this.points, d).add(this.kit.wallNormal.uniformScale(0.5))
      this.spark.getTransform().setWorldPosition(this.sparkPosition.add(this.dragOffset))
      this.spark.enabled = true
      setGlow(this.sparkMat, vec3.lerp(gradientAt(this.gradient, d / this.length), WHITE, 0.6), 1)
    } else {
      this.spark.enabled = false
    }
    this.intensity = k
    setGlow(this.coreMat, WHITE, k)
    setGlow(this.haloMat, WHITE, 0.3 * k)
    // the chase spark adds light, so the wall dims less than the tube does
    setGlow(this.spillMat, WHITE, this.spillGain * (style === "chase" ? 0.7 : k))
  }
}

/**
 * A glowing 3D shape on the wall: a frosted extruded heart or star with a neon rim,
 * a thick neon ring, or a glowing globe circled by neon. Chase runs along the rim.
 */
export class ShapePiece extends NeonStroke {
  readonly shape: ShapeKind
  center: vec3
  /** Half-size (radius) in cm. */
  size = 0
  fill: RenderMeshVisual | null = null
  private fillMat: Material | null = null
  /** Wide pool of light the glowing body throws on the wall around it. */
  private pool: RenderMeshVisual
  private poolMat: Material

  constructor(kit: GlowKit, gradient: Gradient, shape: ShapeKind, center: vec3, size: number) {
    super(kit, gradient, "shape")
    this.shape = shape
    this.center = center
    if (shape === "ring") {
      this.coreRadius = 1.4
      this.haloRadius = 3.2
    } else {
      this.coreRadius = 0.6
      this.haloRadius = 1.6
    }
    this.poolMat = makeTexturedGlow(kit, glowTexture(), gradientAt(gradient, 0.5), SPILL_STRENGTH)
    this.pool = this.makeVisual("WallPool", this.poolMat)
    if (shape !== "ring") {
      this.fillMat = makeTexturedGlow(kit, shadedGradientTexture(gradient), WHITE, 0.5)
      this.fill = this.makeVisual("ShapeFill", this.fillMat)
    }
    this.finished = true
    this.setSize(size)
  }

  static displayName(shape: ShapeKind): string {
    return shape.charAt(0).toUpperCase() + shape.substring(1)
  }

  /** Rebuilds the shape at a new half-size (cm). */
  setSize(size: number): void {
    this.size = size
    const k = this.kit
    const light = keyLight(k)
    const up = k.wallDown.uniformScale(-1)
    const depth = this.shape === "orb" ? 0 : Math.max(1.5, size * 0.12)
    const rimR = this.shape === "orb" ? size * 0.78 : size
    const outline2 = shapeOutline2D(this.shape === "orb" ? "ring" : this.shape, rimR)
    const zRim = this.shape === "orb" ? size * 0.72 + 0.5 : depth + 0.5
    const toWorld = (p: vec2, z: number) =>
      this.center.add(k.wallRight.uniformScale(p.x)).add(up.uniformScale(p.y)).add(k.wallNormal.uniformScale(z))
    const rim = outline2.map((p) => toWorld(p, zRim))
    rim.push(rim[0])
    this.points = rim
    this.wallLift = zRim
    this.spillHalfWidth = this.shape === "ring" ? Math.min(14, 4 + size * 0.5) : Math.min(10, 3 + size * 0.35)
    this.rebuild()
    this.pool.mesh = buildWallQuad(this.center.add(k.wallNormal.uniformScale(SPILL_LIFT)), k.wallRight, up, size * 2.3)

    if (this.fill !== null) {
      if (this.shape === "orb") {
        const r = size * 0.72
        this.fill.mesh = buildSphereMesh(this.center.add(k.wallNormal.uniformScale(r + 0.5)), r, light, up, k.wallRight)
      } else {
        const back = outline2.map((p) => toWorld(p, 0.5))
        const diag = k.wallRight.add(up).normalize()
        this.fill.mesh = buildExtrudedMesh(this.center.add(k.wallNormal.uniformScale(0.5)), back, k.wallNormal, depth, light, diag, size)
      }
    }
  }

  get endPoint(): vec3 {
    return this.center.add(this.kit.wallDown.uniformScale(-this.size))
  }

  protected bakeMove(delta: vec3): void {
    this.center = this.center.add(delta)
    this.setSize(this.size)
  }

  protected tagLabel(): string {
    return `${ShapePiece.displayName(this.shape)} · ${Math.round(this.size * 2)} cm`
  }

  distanceTo(p: vec3): number {
    const rim = super.distanceTo(p)
    if (this.shape === "ring") return rim
    const flat = p.sub(this.center)
    const inPlane = flat.sub(this.kit.wallNormal.uniformScale(flat.dot(this.kit.wallNormal))).length
    return inPlane < this.size * 0.6 ? 0 : rim
  }

  protected applyGradient(): void {
    super.applyGradient()
    if (this.fillMat !== null) this.fillMat.mainPass.baseTex = shadedGradientTexture(this.gradient)
  }

  private get poolTint(): vec3 {
    return gradientAt(this.gradient, 0.5)
  }

  protected applyLook(time: number, style: GlowStyle): void {
    super.applyLook(time, style)
    if (this.fillMat !== null) {
      const k = style === "chase" ? 0.8 : this.intensity
      setGlow(this.fillMat, WHITE, (this.shape === "orb" ? 0.6 : 0.45) * k)
    }
    const body = this.shape === "ring" ? 0.45 : this.shape === "orb" ? 1.1 : 0.85
    setGlow(this.poolMat, this.poolTint, this.spillGain * body * (style === "chase" ? 0.8 : this.intensity))
  }
}

/**
 * A string of fairy lights hanging between two wall points with a natural sag.
 * Each bulb: dark socket, a teardrop glass envelope, a hot filament core and a soft bloom sprite.
 * Bulb colours step through the gradient along the string.
 */
export class LightString extends GlowPiece {
  a: vec3
  b: vec3
  readonly sag: number
  curve: vec3[]
  readonly bulbs: SceneObject[] = []
  private wireVisual: RenderMeshVisual
  private glassMats: Material[] = []
  private filamentMats: Material[] = []
  private glowMats: Material[] = []
  private spillMats: Material[] = []
  private length: number
  /** Per-bulb brightness this frame. */
  bulbIntensities: number[] = []
  /** Per-bulb base colour (from the gradient). */
  bulbColors: vec3[] = []

  constructor(kit: GlowKit, a: vec3, b: vec3, sag: number, gradient: Gradient) {
    super("lights", kit, gradient)
    this.a = a
    this.b = b
    this.sag = sag
    this.curve = sagCurve(a, b, sag, kit.wallDown, 64)
    this.length = polylineLength(this.curve)

    const cable = makeSolidMaterial(kit, new vec4(0.07, 0.09, 0.06, 1))
    const wire = global.scene.createSceneObject("Wire")
    wire.setParent(this.root)
    pinToWorldOrigin(wire)
    const wv = wire.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    wv.mesh = buildTubeMesh(this.curve, 0.12, 5, kit.wallNormal)
    wv.mainMaterial = cable
    this.wireVisual = wv

    if (glowQuad === null) glowQuad = buildQuadMesh(1)
    const d = kit.bulbMeshDiameter
    const count = Math.max(2, Math.floor(this.length / BULB_SPACING) + 1)
    const start = (this.length - (count - 1) * BULB_SPACING) / 2
    for (let i = 0; i < count; i++) {
      const pos = pointAtDistance(this.curve, start + i * BULB_SPACING).add(kit.wallDown.uniformScale(1.2))
      const bulb = global.scene.createSceneObject(`Bulb_${i}`)
      bulb.setParent(this.root)
      bulb.getTransform().setWorldPosition(pos)
      bulb.getTransform().setWorldRotation(kit.wallRotation)

      // socket: a small dark cap between the wire and the glass
      const socket = this.part(bulb, "Socket", kit.bulbMesh, cable)
      socket.getTransform().setLocalScale(new vec3(0.75 / d, 0.8 / d, 0.75 / d))
      socket.getTransform().setLocalPosition(new vec3(0, 0.95, 0))

      // glass envelope: a 2 cm teardrop, faintly tinted
      const glassMat = makeGlowMaterial(kit, WARM_WHITE, 0.3)
      const glass = this.part(bulb, "Glass", kit.bulbMesh, glassMat)
      glass.getTransform().setLocalScale(new vec3((BULB_SIZE * 0.68) / d, BULB_SIZE / d, (BULB_SIZE * 0.68) / d))

      // filament: the small white-hot core you actually see in a real bulb
      const filamentMat = makeGlowMaterial(kit, WHITE, 1)
      const filament = this.part(bulb, "Filament", kit.bulbMesh, filamentMat)
      filament.getTransform().setLocalScale(new vec3(0.45 / d, 0.7 / d, 0.45 / d))
      filament.getTransform().setLocalPosition(new vec3(0, -0.1, 0.1))

      // bloom: a soft camera-facing sprite, much wider than the glass
      const glowMat = makeTexturedGlow(kit, glowTexture(), WARM_WHITE, 0.6)
      const glow = this.part(bulb, "Glow", glowQuad, glowMat)
      glow.getTransform().setLocalScale(new vec3(7, 7, 1))
      glow.getTransform().setLocalPosition(new vec3(0, -0.1, 0.6))

      // light on the wall: a wide, faint pool on the wall surface behind the bulb
      const spillMat = makeTexturedGlow(kit, glowTexture(), WARM_WHITE, SPILL_STRENGTH)
      const spill = this.part(bulb, "WallSpill", glowQuad, spillMat)
      spill.getTransform().setLocalScale(new vec3(22, 22, 1))
      spill.getTransform().setLocalPosition(new vec3(0, -1.5, SPILL_LIFT - 1))
      this.spillMats.push(spillMat)

      this.bulbs.push(bulb)
      this.glassMats.push(glassMat)
      this.filamentMats.push(filamentMat)
      this.glowMats.push(glowMat)
      this.bulbIntensities.push(1)
      this.bulbColors.push(WARM_WHITE)
    }
    this.applyGradient()
  }

  private part(parent: SceneObject, name: string, mesh: RenderMesh, mat: Material): SceneObject {
    const so = global.scene.createSceneObject(name)
    so.setParent(parent)
    const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    v.mesh = mesh
    v.mainMaterial = mat
    return so
  }

  get lengthCm(): number {
    return this.length
  }

  get endPoint(): vec3 {
    return this.b
  }

  /** Lowest point of the curve (largest distance along wallDown). */
  get lowestPoint(): vec3 {
    let best = this.curve[0]
    for (const p of this.curve) if (p.dot(this.kit.wallDown) > best.dot(this.kit.wallDown)) best = p
    return best
  }

  distanceTo(p: vec3): number {
    return distanceToPolyline(p, this.curve)
  }

  protected bakeMove(delta: vec3): void {
    this.a = this.a.add(delta)
    this.b = this.b.add(delta)
    this.curve = this.curve.map((p) => p.add(delta))
    this.wireVisual.mesh = buildTubeMesh(this.curve, 0.12, 5, this.kit.wallNormal)
    for (const bulb of this.bulbs) {
      const t = bulb.getTransform()
      t.setWorldPosition(t.getWorldPosition().add(delta))
    }
  }

  protected applyGradient(): void {
    const n = this.bulbs.length
    for (let i = 0; i < n; i++) this.bulbColors[i] = gradientAt(this.gradient, n > 1 ? i / (n - 1) : 0)
  }

  protected applyLook(time: number, style: GlowStyle): void {
    let sum = 0
    const n = this.bulbs.length
    for (let i = 0; i < n; i++) {
      let k: number
      if (style === "chase") {
        const wave = Math.cos(Math.PI * 2 * (i / 6 - time * 1.2))
        k = 0.2 + 0.8 * Math.pow(Math.max(0, wave), 3)
      } else {
        k = this.styleIntensity(style, time, style === "twinkle" ? i * 2.17 : 0)
      }
      this.bulbIntensities[i] = k
      sum += k
      const c = this.bulbColors[i]
      setGlow(this.glassMats[i], c, 0.28 * k)
      setGlow(this.filamentMats[i], vec3.lerp(c, WHITE, 0.55), 1.3 * k)
      setGlow(this.glowMats[i], c, 0.55 * k)
      setGlow(this.spillMats[i], c, this.spillGain * 0.8 * k)
    }
    this.intensity = n > 0 ? sum / n : 0
  }
}
