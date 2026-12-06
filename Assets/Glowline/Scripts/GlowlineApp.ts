import {BED_CENTRE, buildBedroom, buildDemoRoom} from "./GlowDemoRoom"
import {LevelGuide} from "./GlowLevel"
import {NeonText, PHRASES} from "./GlowText"
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import {addContentToElement} from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory"
import {ShapeKind, buildBoxMesh, buildQuadMesh, buildSphereMesh, buildTubeMesh, formatMetres, naturalSag, rayPlane, roundedRect} from "./GlowGeometry"
import {DEFAULT_LIGHTS, DEFAULT_NEON, GRADIENTS, Gradient, glowTexture, gradientTexture, ringTexture, shadedGradientTexture} from "./GlowColors"
import {
  GlowKit,
  GlowPiece,
  GlowStyle,
  LightString,
  NeonStroke,
  ShapePiece,
  WARM_WHITE,
  makeGlowMaterial,
  makeSolidMaterial,
  makeText,
  makeTexturedGlow,
} from "./GlowPieces"

export type Mode = "draw" | "hang" | "shape" | "text"
export type PinMode = "follow" | "pinned" | "wall"

/** Button-name-safe swatch id, e.g. "Swatch_BloodyMary". */
export function swatchName(g: Gradient): string {
  return "Swatch_" + g.name.replace(/ /g, "")
}

export const SHAPES: ShapeKind[] = ["heart", "star", "ring", "orb"]

const WALL_WIDTH = 300
const WALL_HEIGHT = 250
const TOO_LOW_CM = 180
const APPLY_RADIUS = 6
const GRAB_RADIUS = 4
const GRAB_HOLD_SECS = 0.5
const MOVE_TOLERANCE = 2
const LABEL_SIZE = 56
const SWATCH_ORB = 1.9
const MENU_DISTANCE = 55
const MENU_DROP = 3
/** Share of the display's field of view the menu may fill at zoom 1. */
const MENU_FOV_FILL = 0.86
const MENU_W = 37
const MENU_H = 49
const MENU_CY = 0
const SHAPE_DEFAULT = 15
const SHAPE_MIN = 6
const SHAPE_MAX = 60
/** The resize handle sits at (0.8, 0.8)·size from a shape's centre, so its distance is HANDLE_K·size. */
const HANDLE_K = 0.8 * Math.SQRT2
const HANDLE_GRAB_CM = 5
const ZOOM_STEP = 1.2
const ZOOM_MIN = 0.5
const ZOOM_MAX = 1.0
const ZOOM_DEFAULT = 0.8
const DOCK_DISTANCE = 48
/** Demo recordings: the wall stands this far away so the whole room is in view. */
const DEMO_WALL_DISTANCE = 440
const DEMO_PITCH_DEG = 6.5
/** Dock (Menu + Trash) half extents at scale 1, and its scale so it fits a 32 degree display. */
const DOCK_HALF_W = 11.5
const DOCK_HALF_H = 3
const DOCK_SCALE = 0.72
const PIN_LABELS: Record<PinMode, string> = {follow: "Follow", pinned: "Pinned", wall: "On wall"}

function findText(so: SceneObject): Text | null {
  const t = so.getComponent("Component.Text") as Text
  if (t !== null) return t
  for (let i = 0; i < so.getChildrenCount(); i++) {
    const found = findText(so.getChild(i))
    if (found !== null) return found
  }
  return null
}

type PendingApply = {gradient?: Gradient; style?: GlowStyle} | null

/**
 * Glowline: draw neon and hang fairy lights on a wall at real size.
 * The wall here is a stand-in for the user's real wall.
 */
@component
export class GlowlineApp extends BaseScriptComponent {
  static instance: GlowlineApp | null = null

  @input
  @hint("Root of all Glowline content; re-anchored to the user's start pose")
  root: SceneObject

  @input
  @hint("Stand-in wall (3 m x 2.5 m). Its +Z faces the user.")
  wall: SceneObject

  @input
  @hint("Visuals dimmed by Lights off (wall and window frame)")
  roomVisuals: RenderMeshVisual[]

  @input
  palette: SceneObject

  @input
  shoppingCard: SceneObject

  @input
  glowMaterial: Material

  @input
  @hint("Additive glow with Base Texture enabled (gradients, glow sprites)")
  gradientMaterial: Material

  @input
  bulbMesh: RenderMesh

  // ---- state (read by LEAF tests) ----
  mode: Mode = "draw"
  lightsOff = false
  shoppingOpen = false
  /** Gradient picked on the palette; null until the user picks one (pieces use their defaults). */
  currentGradient: Gradient | null = null
  currentShape: ShapeKind = "heart"
  /** Phrase placed in Text mode (index into PHRASES). */
  currentPhrase = 0
  /** Menu zoom (Zoom -/+): 1 = the menu fills MENU_FOV_FILL of the display. */
  menuScale = ZOOM_DEFAULT
  /** Menu scale at which it exactly fills MENU_FOV_FILL of the display at MENU_DISTANCE. */
  menuFitScale = 0.5
  /** Display field of view (radians). */
  vfov = 0.5
  hfov = 0.6
  pinMode: PinMode = "follow"
  pending: PendingApply = null
  pieces: GlowPiece[] = []
  hangStart: vec3 | null = null
  tooLowShown = false
  roomBrightness = 1
  buttons: Map<string, Button> = new Map()
  lightsOnButton: SceneObject
  statusText: Text
  shoppingText: Text
  hintText: Text

  private kit: GlowKit
  private decorations: SceneObject
  /** Laser-level and centre guides (read by tests). */
  level: LevelGuide
  /** Preview-only bedroom around the stand-in wall (null on Specs and in demo recordings). */
  private bedroom: SceneObject | null = null
  private roomColors: vec4[] = []
  private roomMats: Material[] = []
  private hangMarker: SceneObject
  private swatchOrbs: SceneObject[] = []
  private shapeButtons: SceneObject[] = []
  private phraseButtons: SceneObject[] = []
  private menuRimMats: Material[] = []
  private hintUntil = -1
  dock: SceneObject
  menuOpen = true
  private menuOpenBeforeDark = true
  private markers: Map<string, SceneObject> = new Map()
  private anchorLook: vec3 | null = null
  private anchorEye: vec3 = vec3.zero()
  private anchorPitch = 0

  // in-progress gesture
  private activeStroke: NeonStroke | null = null
  private activeShape: ShapePiece | null = null
  private gestureStart: vec3 | null = null
  private gestureStartTime = 0
  private gestureMoved = false
  private gestureConsumed = false
  private grabbed: GlowPiece | null = null
  private grabCandidate: GlowPiece | null = null
  private lastHit: vec3 | null = null
  // shape selection / resize
  selectedShape: ShapePiece | null = null
  /** Demo recording mode (Lens Studio preview only): a furnished room and a visible cursor. */
  demoMode = false
  /** The story film (preview only): shows the pinch cursor in the normal bedroom setup. */
  storyMode = false
  private demoCursorObj: SceneObject | null = null
  private demoCursorMat: Material | null = null
  private resizeHandle: SceneObject
  private resizing = false

  onAwake(): void {
    GlowlineApp.instance = this
    this.createEvent("OnStartEvent").bind(() => this.start())
    this.createEvent("UpdateEvent").bind(() => this.update())
  }

  // ------------------------------------------------------------ setup

  private start(): void {
    this.anchorToUser()

    const mesh = this.bulbMesh
    const diameter = Math.max(mesh.aabbMax.x - mesh.aabbMin.x, 1e-3)

    this.decorations = global.scene.createSceneObject("Decorations")
    this.decorations.setParent(this.root)

    this.kit = {
      glowMaterial: this.glowMaterial,
      gradientMaterial: this.gradientMaterial,
      bulbMesh: this.bulbMesh,
      bulbMeshDiameter: diameter,
      wallNormal: this.wallNormal,
      wallDown: this.wallDown,
      wallRight: this.wall.getTransform().right,
      wallRotation: this.wall.getTransform().getWorldRotation(),
      parent: this.decorations,
    }
    const wt = () => this.wall.getTransform()
    this.level = new LevelGuide(
      this.kit,
      {
        center: () => this.wallCenter,
        right: () => wt().right,
        up: () => wt().up,
        normal: () => this.wallNormal,
        rotation: () => wt().getWorldRotation(),
        width: WALL_WIDTH,
        height: WALL_HEIGHT,
      },
      this.root,
    )
    if (global.deviceInfoSystem.isEditor()) {
      // the preview stands in for the user's room: a light bedroom around the stand-in wall
      this.bedroom = buildBedroom(this.wall, this.gradientMaterial, glowTexture(), (m) => {
        this.roomMats.push(m)
        this.roomColors.push(m.mainPass.baseColor)
      })
      this.level.centreU = BED_CENTRE
      // the bedroom paints its own wall and has no window: hide the stand-in wall and frame
      // (dark on the additive display, they vanish and leave stray grey bars)
      for (let i = 0; i < this.wall.getChildrenCount(); i++) {
        const c = this.wall.getChild(i)
        if (c.name.indexOf("WindowFrame") === 0 || c.name.indexOf("WallSurface") === 0) c.enabled = false
      }
    }

    for (const v of this.roomVisuals) {
      const mat = v.mainMaterial.clone()
      mat.mainPass.blendMode = BlendMode.Normal
      mat.mainPass.depthWrite = false
      v.mainMaterial = mat
      // the stand-in room draws first, so glow sprites in front of it never cut holes in it
      v.setRenderOrder(-100)
      this.roomMats.push(mat)
      this.roomColors.push(mat.mainPass.baseColor)
    }

    this.setupWallInput()
    this.buildPalette()
    this.buildShoppingCard()

    this.hangMarker = global.scene.createSceneObject("HangStartMarker")
    this.hangMarker.setParent(this.decorations)
    const mv = this.hangMarker.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    mv.mesh = this.bulbMesh
    mv.mainMaterial = makeGlowMaterial(this.kit, WARM_WHITE, 1)
    const s = 2.5 / diameter
    this.hangMarker.getTransform().setLocalScale(new vec3(s, s, s))
    this.hangMarker.enabled = false

    this.resizeHandle = global.scene.createSceneObject("ResizeHandle")
    this.resizeHandle.setParent(this.decorations)
    const hv = this.resizeHandle.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    hv.mesh = this.bulbMesh
    hv.mainMaterial = makeGlowMaterial(this.kit, new vec3(1, 1, 1), 1.4)
    const hs = 3 / diameter
    this.resizeHandle.getTransform().setLocalScale(new vec3(hs, hs, hs))
    this.resizeHandle.enabled = false

    this.hintText = makeText(this.root, "Hint", "", 90, new vec4(1, 0.9, 0.6, 1))
    this.hintText.enabled = false

    this.refreshStatus()
    print("[Glowline] ready")
  }

  /** Places the content relative to where the user starts, keeping it level. */
  private anchorToUser(): void {
    const cam = this.findCamera()
    if (cam === null) return
    const t = cam.getTransform()
    // A camera looks along -forward. Rotate the root so its -Z points the same way, level.
    const fwd = t.forward
    const yaw = Math.atan2(fwd.x, fwd.z)
    const rootT = this.root.getTransform()
    rootT.setWorldPosition(t.getWorldPosition())
    rootT.setWorldRotation(quat.fromEulerAngles(0, yaw, 0))
  }

  private cameraObj: SceneObject | null = null

  /** The user's camera. Cached, so it is still found if it is later parented under a rig. */
  private findCamera(): SceneObject | null {
    if (this.cameraObj !== null && !isNull(this.cameraObj)) return this.cameraObj
    const count = global.scene.getRootObjectsCount()
    for (let i = 0; i < count; i++) {
      const so = global.scene.getRootObject(i)
      if (so.getComponent("Component.Camera") !== null) {
        this.cameraObj = so
        return so
      }
    }
    return null
  }

  get wallNormal(): vec3 {
    return this.wall.getTransform().forward
  }

  get wallDown(): vec3 {
    return this.wall.getTransform().up.uniformScale(-1)
  }

  get wallCenter(): vec3 {
    return this.wall.getTransform().getWorldPosition()
  }

  /** World point on the wall surface, (u, v) cm from the wall centre (u right, v up). */
  wallPoint(u: number, v: number): vec3 {
    const t = this.wall.getTransform()
    return this.wallCenter.add(t.right.uniformScale(u)).add(t.up.uniformScale(v))
  }

  /** Height above the stand-in floor (bottom edge of the wall), in cm. */
  heightAboveFloor(p: vec3): number {
    return p.sub(this.wallCenter).dot(this.wallDown.uniformScale(-1)) + WALL_HEIGHT / 2
  }

  get wallInteractable(): Interactable {
    return this.wall.getComponent(Interactable.getTypeName())
  }

  // ------------------------------------------------------------ wall input

  private setupWallInput(): void {
    const collider = this.wall.createComponent("Physics.ColliderComponent") as ColliderComponent
    const shape = Shape.createBoxShape()
    shape.size = new vec3(WALL_WIDTH, WALL_HEIGHT, 2)
    collider.shape = shape
    collider.fitVisual = false

    const interactable = this.wall.createComponent(Interactable.getTypeName()) as Interactable
    interactable.enableInstantDrag = true
    interactable.onTriggerStart.add((e) => this.onPinchStart(e))
    interactable.onTriggerUpdate.add((e) => this.onPinchUpdate(e))
    interactable.onTriggerEnd.add((e) => this.onPinchEnd(e))
    interactable.onTriggerEndOutside.add((e) => this.onPinchEnd(e))
    interactable.onTriggerCanceled.add(() => this.cancelGesture())
    interactable.onHoverUpdate.add((e) => this.onWallHover(e))
  }

  /** Aiming at the wall: in Hang mode, after the first point, the level guide follows the aim. */
  private onWallHover(e: InteractorEvent): void {
    if (this.mode !== "hang" || this.hangStart === null || this.lightsOff || this.gestureStart !== null) return
    const p = this.hitPoint(e)
    if (p !== null) this.level.aimHang(this.hangStart, p)
  }

  /** Where the interactor's ray meets the wall surface. */
  private hitPoint(e: InteractorEvent): vec3 | null {
    const start = e.interactor.startPoint
    const dir = e.interactor.direction
    if (start === null || dir === null) return null
    const p = rayPlane(start, dir, this.wallCenter, this.wallNormal)
    if (p === null) return null
    // keep pieces on the wall, 1 cm proud of the surface
    const local = p.sub(this.wallCenter)
    const t = this.wall.getTransform()
    const u = Math.max(-WALL_WIDTH / 2, Math.min(WALL_WIDTH / 2, local.dot(t.right)))
    const v = Math.max(-WALL_HEIGHT / 2, Math.min(WALL_HEIGHT / 2, local.dot(t.up)))
    return this.wallPoint(u, v).add(this.wallNormal.uniformScale(1))
  }

  private nearestPiece(p: vec3, radius: number): GlowPiece | null {
    let best: GlowPiece | null = null
    let bestD = radius
    for (const piece of this.pieces) {
      const d = piece.distanceTo(p)
      if (d <= bestD) {
        best = piece
        bestD = d
      }
    }
    return best
  }

  private onPinchStart(e: InteractorEvent): void {
    if (this.lightsOff) return
    const p = this.hitPoint(e)
    if (p === null) return
    this.gestureStart = p
    this.lastHit = p
    this.gestureStartTime = getTime()
    this.gestureMoved = false
    this.gestureConsumed = false
    this.grabbed = null

    if (this.pending !== null) {
      const target = this.nearestPiece(p, APPLY_RADIUS)
      if (target !== null) {
        this.applyPending(target)
        this.gestureConsumed = true
        return
      }
    }
    const sel = this.selectedShape
    if (sel !== null && p.distance(this.handleWallPoint(sel)) < HANDLE_GRAB_CM) {
      this.resizing = true
      return
    }
    this.grabCandidate = this.nearestPiece(p, GRAB_RADIUS)
  }

  private onPinchUpdate(e: InteractorEvent): void {
    if (this.gestureStart === null || this.gestureConsumed) return
    const p = this.hitPoint(e)
    if (p === null) return
    this.lastHit = p

    if (this.resizing && this.selectedShape !== null) {
      const shape = this.selectedShape
      const size = Math.max(SHAPE_MIN, Math.min(SHAPE_MAX, p.distance(shape.center) / HANDLE_K))
      if (Math.abs(size - shape.size) > 0.05) shape.setSize(size)
      shape.showTag(getTime())
      return
    }
    if (this.grabbed !== null) {
      this.updateGrab(e, p)
      return
    }
    if (!this.gestureMoved && p.distance(this.gestureStart) > MOVE_TOLERANCE) {
      this.gestureMoved = true
    }
    if (!this.gestureMoved && this.grabCandidate !== null && getTime() - this.gestureStartTime > GRAB_HOLD_SECS) {
      this.grabbed = this.grabCandidate
      this.showHint("Drag to move · drop on Trash to delete", 3)
      return
    }
    if (this.mode === "draw" && this.gestureMoved) {
      if (this.activeStroke === null) {
        this.activeStroke = new NeonStroke(this.kit, this.neonGradient)
        this.activeStroke.addPoint(this.gestureStart)
        this.level.showCentreLine()
      }
      this.activeStroke.addPoint(p)
    }
    if (this.mode === "shape" && this.gestureMoved) {
      const size = this.shapeSizeFor(p)
      if (this.activeShape === null) {
        this.activeShape = new ShapePiece(this.kit, this.neonGradient, this.currentShape, this.gestureStart, size)
      } else {
        this.activeShape.setSize(size)
      }
    }
  }

  /** Drag distance from the pinch start sets the shape's half-size. */
  private shapeSizeFor(p: vec3): number {
    return Math.max(SHAPE_MIN, Math.min(SHAPE_MAX, p.distance(this.gestureStart)))
  }

  get neonGradient(): Gradient {
    return this.currentGradient ?? DEFAULT_NEON
  }

  get lightsGradient(): Gradient {
    return this.currentGradient ?? DEFAULT_LIGHTS
  }

  private onPinchEnd(e: InteractorEvent): void {
    if (this.gestureStart === null) return
    const p = this.hitPoint(e) ?? this.lastHit
    if (this.gestureConsumed) {
      this.resetGesture()
      return
    }
    if (this.resizing) {
      this.resetGesture()
      return
    }
    if (this.grabbed !== null) {
      this.finishGrab(e)
      this.resetGesture()
      return
    }
    if (!this.gestureMoved) {
      const tapped = this.nearestPiece(this.gestureStart, GRAB_RADIUS)
      if (tapped instanceof ShapePiece) {
        this.selectShape(tapped)
        this.showHint("Drag the dot to resize", 2.5)
        this.resetGesture()
        return
      }
    }
    this.selectShape(null)
    if (this.mode === "draw") {
      if (this.activeStroke !== null) {
        this.activeStroke.finish(p)
        if (this.activeStroke.lengthCm < 3) {
          this.activeStroke.destroy()
          this.level.hideAll()
        } else {
          this.pieces.push(this.activeStroke)
          this.activeStroke.showTag(getTime())
          this.level.centrePiece(this.activeStroke, this.activeStroke.points, false)
        }
      }
    } else if (this.mode === "shape") {
      let shape = this.activeShape
      if (shape === null && !this.gestureMoved && this.gestureStart !== null) {
        shape = new ShapePiece(this.kit, this.neonGradient, this.currentShape, this.gestureStart, SHAPE_DEFAULT)
      } else if (shape !== null && p !== null) {
        shape.setSize(this.shapeSizeFor(p))
      }
      if (shape !== null) {
        this.pieces.push(shape)
        shape.showTag(getTime())
        this.selectShape(shape)
      }
    } else if (this.mode === "text") {
      const at = this.gestureMoved ? p : this.gestureStart
      if (at !== null) this.placeText(at)
    } else if (!this.gestureMoved && p !== null) {
      this.pickHangPoint(p)
    }
    this.resetGesture()
  }

  private cancelGesture(): void {
    if (this.grabbed !== null) this.grabbed.dragTo(vec3.zero())
    if (this.activeStroke !== null) {
      this.activeStroke.destroy()
      if (this.level) this.level.hideAll()
    }
    if (this.activeShape !== null) this.activeShape.destroy()
    this.resetGesture()
  }

  private resetGesture(): void {
    this.activeStroke = null
    this.activeShape = null
    this.gestureStart = null
    this.grabbed = null
    this.grabCandidate = null
    this.gestureConsumed = false
    this.resizing = false
  }

  /**
   * Demo recordings: furnish the room around the wall, move the wall back so the whole
   * room is in view, and show a pinch cursor. Call before anything is placed.
   */
  enterDemo(): void {
    if (this.demoMode) return
    this.demoMode = true
    if (this.bedroom !== null) {
      // demo recordings furnish their own room
      this.bedroom.destroy()
      this.bedroom = null
      this.level.centreU = 0
    }
    const wt = this.wall.getTransform()
    const lp = wt.getLocalPosition()
    wt.setLocalPosition(new vec3(lp.x, lp.y, -DEMO_WALL_DISTANCE))
    // tilt the room up about the eye: the same picture as looking slightly down at it
    const rt = this.root.getTransform()
    rt.setWorldRotation(rt.getWorldRotation().multiply(quat.angleAxis((DEMO_PITCH_DEG * Math.PI) / 180, vec3.right())))
    // the demo room draws its own wall and window
    for (let i = 0; i < this.wall.getChildrenCount(); i++) {
      const c = this.wall.getChild(i)
      if (c.name.indexOf("WallSurface") === 0 || c.name.indexOf("WindowFrame") === 0) c.enabled = false
    }
    buildDemoRoom(this.wall, this.gradientMaterial, this.gradientMaterial, glowTexture(), (m) => {
      this.roomMats.push(m)
      this.roomColors.push(m.mainPass.baseColor)
    })
    GlowPiece.tagScale = 2.6
    // the shopping card comes up close on a dark backing so it reads on video
    const back = global.scene.createSceneObject("CardBacking")
    back.setParent(this.shoppingCard)
    const bv = back.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    bv.mesh = buildQuadMesh(1)
    bv.mainMaterial = makeSolidMaterial(this.kit, new vec4(0.07, 0.055, 0.1, 0.9))
    bv.setRenderOrder(-5)
    back.getTransform().setLocalPosition(new vec3(0, 0, -0.5))
    back.getTransform().setLocalScale(new vec3(40, 29, 1))
    this.refreshKitFrame()
    this.placeFloating(true)
  }

  /** Demo cursor: a soft ring where the hand points; it tightens and brightens on pinch. */
  setDemoCursor(p: vec3 | null, pinching: boolean): void {
    if (!this.demoMode && !this.storyMode) return
    if (this.demoCursorObj === null) {
      const so = global.scene.createSceneObject("DemoCursor")
      const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      v.mesh = buildQuadMesh(1)
      this.demoCursorMat = makeTexturedGlow(this.kit, ringTexture(), new vec3(0.85, 0.95, 1), 1)
      this.demoCursorMat.mainPass.depthTest = false
      v.mainMaterial = this.demoCursorMat
      v.setRenderOrder(200)
      this.demoCursorObj = so
    }
    const so = this.demoCursorObj
    so.enabled = p !== null
    if (p === null) return
    const cam = this.findCamera()
    if (cam === null) return
    const eye = cam.getTransform().getWorldPosition()
    const toEye = eye.sub(p)
    const d = toEye.length
    const t = so.getTransform()
    t.setWorldPosition(p.add(toEye.normalize().uniformScale(Math.min(2, d * 0.05))))
    t.setWorldRotation(quat.lookAt(toEye.normalize(), vec3.up()))
    const s = d * (pinching ? 0.016 : 0.024)
    t.setWorldScale(new vec3(s, s, s))
    const k = pinching ? 1.6 : 0.9
    this.demoCursorMat!.mainPass.baseColor = new vec4(0.85 * k, 0.95 * k, 1 * k, 1)
  }

  /** Selects a shape for resizing (shows its corner handle); null clears the selection. */
  selectShape(shape: ShapePiece | null): void {
    this.selectedShape = shape
    this.placeHandle()
  }

  /** Where the selected shape's resize handle meets the wall (follows a drag in progress). */
  handleWallPoint(shape: ShapePiece): vec3 {
    const k = shape.size * 0.8
    return shape.center
      .add(this.kit.wallRight.add(this.kit.wallDown).uniformScale(k))
      .add(shape.dragOffset)
  }

  get handleVisible(): boolean {
    return this.resizeHandle.enabled
  }

  private placeHandle(): void {
    const shape = this.selectedShape
    const show = shape !== null && !this.lightsOff && this.pieces.indexOf(shape) >= 0
    this.resizeHandle.enabled = show
    if (!show || shape === null) return
    const pulse = 1 + 0.15 * Math.sin(getTime() * 5)
    const s = (3 / this.kit.bulbMeshDiameter) * pulse
    this.resizeHandle.getTransform().setWorldPosition(this.handleWallPoint(shape).add(this.kit.wallNormal.uniformScale(2)))
    this.resizeHandle.getTransform().setLocalScale(new vec3(s, s, s))
  }

  private pickHangPoint(p: vec3): void {
    if (this.hangStart === null) {
      this.hangStart = p
      this.hangMarker.getTransform().setWorldPosition(p)
      this.hangMarker.enabled = true
      this.level.showLevelLine(p)
      this.refreshStatus()
      return
    }
    const a = this.hangStart
    this.hangStart = null
    this.hangMarker.enabled = false
    if (a.distance(p) < 10) {
      this.level.endHang(null, null)
      this.refreshStatus()
      return
    }
    // the laser level: nearly-level strings snap exactly level
    const levelled = this.level.level(a, p)
    p = levelled.point
    this.level.endHang(levelled, p)
    const string = new LightString(this.kit, a, p, naturalSag(a.distance(p)), this.lightsGradient)
    this.pieces.push(string)
    string.showTag(getTime())
    if (!this.tooLowShown && this.heightAboveFloor(string.lowestPoint) < TOO_LOW_CM) {
      this.tooLowShown = true
      this.showHint("Too low: this string dips below 1.8 m", 3, string.lowestPoint)
    }
    this.refreshStatus()
  }

  // ------------------------------------------------------------ apply / delete

  private applyPending(target: GlowPiece): void {
    const pending = this.pending
    if (pending === null) return
    if (pending.gradient !== undefined) target.setGradient(pending.gradient)
    if (pending.style !== undefined) target.setStyle(pending.style)
    this.pending = null
    this.refreshStatus()
    this.refreshMarkers()
  }

  /** Index into pieces; exposed for tests. */
  deletePiece(piece: GlowPiece): void {
    const i = this.pieces.indexOf(piece)
    if (i >= 0) this.pieces.splice(i, 1)
    if (piece === this.selectedShape) this.selectShape(null)
    piece.destroy()
  }

  private trashPosition(): vec3 {
    return this.buttons.get("Trash").getSceneObject().getTransform().getWorldPosition()
  }

  private rayNearTrash(e: InteractorEvent): boolean {
    if (!this.dock.isEnabledInHierarchy) return false
    const start = e.interactor.startPoint
    const dir = e.interactor.direction
    if (start === null || dir === null) return false
    const toTrash = this.trashPosition().sub(start)
    const along = toTrash.dot(dir)
    if (along < 0) return false
    return toTrash.sub(dir.uniformScale(along)).length < 6
  }

  /** A held piece follows the pinch along the wall. */
  private updateGrab(e: InteractorEvent, p: vec3): void {
    if (this.grabbed === null || this.gestureStart === null) return
    this.grabbed.dragTo(p.sub(this.gestureStart))
    this.grabbed.intensity = this.rayNearTrash(e) ? 0.3 : 1
    this.level.showCentreLine()
  }

  /** The points that outline a piece on the wall (for the centre guide). */
  private piecePoints(piece: GlowPiece): vec3[] {
    if (piece instanceof LightString) return piece.curve
    if (piece instanceof NeonStroke) return piece.points
    return []
  }

  /** Released over the Trash: delete. Anywhere else: the piece stays where it was dropped. */
  private finishGrab(e: InteractorEvent): void {
    const piece = this.grabbed
    if (piece === null) return
    if (this.rayNearTrash(e)) {
      this.level.hideAll()
      this.deletePiece(piece)
      this.showHint("Deleted", 1.5)
      return
    }
    piece.endDrag()
    // the centre guide: a piece dropped close to the wall's centre line clicks onto it
    this.level.centrePiece(piece, this.piecePoints(piece), true)
    if (piece instanceof LightString && this.heightAboveFloor(piece.lowestPoint) < TOO_LOW_CM) {
      this.showHint("Too low: this string dips below 1.8 m", 3, piece.lowestPoint)
    }
  }

  // ------------------------------------------------------------ palette

  private makeButton(
    parent: SceneObject,
    name: string,
    label: string,
    pos: vec2,
    size: vec2,
    onPress: () => void,
    textSize = LABEL_SIZE,
  ): Button {
    const so = global.scene.createSceneObject(name)
    so.setParent(parent)
    so.getTransform().setLocalPosition(new vec3(pos.x, pos.y, 0))
    const button = so.createComponent(Button.getTypeName()) as Button
    ;(button as any)._size = new vec3(size.x, size.y, 1)
    if (label.length > 0) addContentToElement(so, {text: label, textSize})
    button.initialize()
    button.onTriggerUp.add(() => onPress())
    this.buttons.set(name, button)
    return button
  }

  /** A glowing bar under a button, lit when that option is active. */
  private addMarker(button: Button, width: number, height: number): SceneObject {
    const bar = global.scene.createSceneObject("ActiveMarker")
    bar.setParent(button.getSceneObject())
    const v = bar.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    v.mesh = this.bulbMesh
    v.mainMaterial = makeGlowMaterial(this.kit, new vec3(1, 0.85, 0.5), 1)
    const d = this.kit.bulbMeshDiameter
    bar.getTransform().setLocalScale(new vec3((width * 0.7) / d, 0.5 / d, 0.3 / d))
    bar.getTransform().setLocalPosition(new vec3(0, -height / 2 + 0.6, 0.8))
    bar.enabled = false
    return bar
  }

  private buildPalette(): void {
    const p = this.palette
    const light = new vec3(-0.35, 0.6, 0.72).normalize()

    // 3D slab behind the controls, with a gradient neon rim around its edge.
    const slab = global.scene.createSceneObject("MenuSlab")
    slab.setParent(p)
    const sv = slab.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    sv.mesh = buildBoxMesh(new vec3(0, MENU_CY, -1.4), new vec3(MENU_W, MENU_H, 1.6), light)
    sv.mainMaterial = makeSolidMaterial(this.kit, new vec4(0.045, 0.035, 0.075, 0.9))
    sv.setRenderOrder(-10)
    const rimPts = roundedRect(MENU_W + 0.6, MENU_H + 0.6, 3, -0.5, MENU_CY)
    const rimTex = gradientTexture(this.neonGradient)
    for (const [name, radius, strength] of [
      ["MenuRim", 0.32, 1.0],
      ["MenuRimHalo", 0.9, 0.25],
    ] as [string, number, number][]) {
      const rim = global.scene.createSceneObject(name)
      rim.setParent(p)
      const rv = rim.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      rv.mesh = buildTubeMesh(rimPts, radius, 8, new vec3(0, 0, 1))
      const mat = makeTexturedGlow(this.kit, rimTex, new vec3(1, 1, 1), strength)
      rv.mainMaterial = mat
      this.menuRimMats.push(mat)
    }

    // Top bar: zoom out / zoom in, title, pin mode.
    this.makeButton(p, "Zoom_Out", "-", new vec2(-14.5, 20.5), new vec2(5, 5), () => this.zoomMenu(1 / ZOOM_STEP), 90)
    this.makeButton(p, "Zoom_In", "+", new vec2(-9, 20.5), new vec2(5, 5), () => this.zoomMenu(ZOOM_STEP), 90)
    const title = makeText(p, "MenuTitle", "Glowline", 70, new vec4(1, 0.88, 0.7, 1))
    title.setRenderOrder(20)
    title.getSceneObject().getTransform().setLocalPosition(new vec3(-1.5, 20.5, 0.5))
    this.makeButton(p, "MenuPin", PIN_LABELS[this.pinMode], new vec2(7.75, 20.5), new vec2(8.5, 5), () => this.cyclePin(), 44)
    this.makeButton(p, "MenuClose", "X", new vec2(15, 20.5), new vec2(5, 5), () => this.setMenuOpen(false), 70)

    // Gradient swatches: 3D glowing orbs.
    GRADIENTS.forEach((gr, i) => {
      const b = this.makeButton(p, swatchName(gr), "", new vec2(-13.75 + i * 5.5, 13.5), new vec2(5, 5), () =>
        this.chooseGradient(i),
      )
      const orb = global.scene.createSceneObject("Orb")
      orb.setParent(b.getSceneObject())
      const ov = orb.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      ov.mesh = buildSphereMesh(vec3.zero(), 1, light, vec3.up(), vec3.right())
      ov.mainMaterial = makeTexturedGlow(this.kit, shadedGradientTexture(gr), new vec3(1, 1, 1), 0.7)
      orb.getTransform().setLocalScale(new vec3(SWATCH_ORB, SWATCH_ORB, SWATCH_ORB))
      orb.getTransform().setLocalPosition(new vec3(0, 0, 1.5))
      this.swatchOrbs.push(orb)
    })
    // Styles
    const styles: GlowStyle[] = ["twinkle", "chase", "breathe"]
    const labels = ["Twinkle", "Chase", "Breathe"]
    styles.forEach((st, i) => {
      const b = this.makeButton(p, `Style_${labels[i]}`, labels[i], new vec2(-11 + i * 11, 6.5), new vec2(10.5, 6.5), () =>
        this.chooseStyle(st),
      )
      this.markers.set(`Style_${labels[i]}`, this.addMarker(b, 10.5, 6.5))
    })
    // Modes: Draw / Hang / Shapes / Text
    const modes: [Mode, string][] = [
      ["draw", "Draw"],
      ["hang", "Hang"],
      ["shape", "Shapes"],
      ["text", "Text"],
    ]
    modes.forEach(([m, label], i) => {
      const b = this.makeButton(p, `Mode_${label}`, label, new vec2(-12.75 + i * 8.5, -0.5), new vec2(8, 6.5), () =>
        this.setMode(m),
      )
      this.markers.set(`Mode_${label}`, this.addMarker(b, 8, 6.5))
    })
    // Shapes: Heart / Star / Ring / Orb
    SHAPES.forEach((sh, i) => {
      const name = `Shape_${ShapePiece.displayName(sh)}`
      const b = this.makeButton(p, name, ShapePiece.displayName(sh), new vec2(-12.75 + i * 8.5, -7.5), new vec2(8, 6), () =>
        this.chooseShape(sh),
      )
      this.markers.set(name, this.addMarker(b, 8, 6))
      this.shapeButtons.push(b.getSceneObject())
    })
    // Text mode: ready-made phrases take the shapes row's place
    PHRASES.forEach((ph, i) => {
      const name = `Phrase_${ph.label}`
      const b = this.makeButton(p, name, ph.label, new vec2(-12.75 + i * 8.5, -7.5), new vec2(8, 6), () =>
        this.choosePhrase(i),
      )
      this.markers.set(name, this.addMarker(b, 8, 6))
      this.phraseButtons.push(b.getSceneObject())
    })
    this.refreshContextRow()
    // Lights off / Shopping list
    this.makeButton(p, "LightsOff", "Lights off", new vec2(-8.25, -14.5), new vec2(16, 6), () => this.setLightsOff(true))
    this.makeButton(p, "ShoppingList", "Shopping list", new vec2(8.25, -14.5), new vec2(16, 6), () =>
      this.setShoppingOpen(true),
    )

    this.statusText = makeText(p, "Status", "", 70, new vec4(0.95, 0.95, 0.95, 1))
    this.statusText.setRenderOrder(20)
    this.statusText.getSceneObject().getTransform().setLocalPosition(new vec3(0, -20.5, 0.5))

    // Dock: always-visible Menu toggle + Trash spot, low beside the non-drawing hand.
    const dock = global.scene.createSceneObject("MenuDock")
    dock.setParent(this.root)
    this.dock = dock
    this.makeButton(dock, "MenuToggle", "Menu", new vec2(-6, 0), new vec2(11, 6), () => this.setMenuOpen(!this.menuOpen))
    this.makeButton(dock, "Trash", "Trash", new vec2(6, 0), new vec2(11, 6), () =>
      this.showHint("Pinch-hold a piece, then drag it here", 2.5),
    )
    // Small "Lights on" button: replaces the dock in Lights off mode.
    const lo = global.scene.createSceneObject("LightsOnHolder")
    lo.setParent(this.root)
    this.makeButton(lo, "LightsOn", "Lights on", new vec2(0, 0), new vec2(14, 6), () => this.setLightsOff(false))
    this.lightsOnButton = lo
    lo.enabled = false

    this.dock.enabled = !this.menuOpen
    this.dock.getTransform().setWorldScale(new vec3(DOCK_SCALE, DOCK_SCALE, DOCK_SCALE))
    this.lightsOnButton.getTransform().setWorldScale(new vec3(DOCK_SCALE, DOCK_SCALE, DOCK_SCALE))
    this.refreshMarkers()
    this.measureView()
    this.applyMenuScale()
    this.placeFloating(true)
  }

  /** Camera component of the user's view. */
  get viewCamera(): Camera | null {
    const so = this.findCamera()
    return so === null ? null : (so.getComponent("Component.Camera") as Camera)
  }

  /** Reads the display's field of view and sizes the menu so it is never cut off. */
  private measureView(): void {
    const cam = this.viewCamera
    if (cam === null) return
    this.vfov = cam.fov
    this.hfov = 2 * Math.atan(Math.tan(cam.fov / 2) * cam.aspect)
    const visH = 2 * MENU_DISTANCE * Math.tan(this.vfov / 2) * MENU_FOV_FILL
    const visW = 2 * MENU_DISTANCE * Math.tan(this.hfov / 2) * MENU_FOV_FILL
    this.menuFitScale = Math.min(visH / MENU_H, visW / MENU_W)
    print(
      `[Glowline] view ${((this.hfov * 180) / Math.PI).toFixed(1)} x ${((this.vfov * 180) / Math.PI).toFixed(1)} deg, menu scale ${this.menuFitScale.toFixed(2)}`,
    )
  }

  /** Screen positions (0..1) of the menu's four corners; tests use this to check nothing is cut. */
  menuCornersOnScreen(): vec2[] {
    const cam = this.viewCamera
    const m = this.palette.getTransform().getWorldTransform()
    const out: vec2[] = []
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const p = m.multiplyPoint(new vec3((x * MENU_W) / 2, MENU_CY + (y * MENU_H) / 2, 0))
      out.push(cam.worldSpaceToScreenSpace(p))
    }
    return out
  }

  // ------------------------------------------------------------ floating UI placement

  /** Eye position, flat look direction and flat right vector of the user. */
  private headFrame(): {eye: vec3; look: vec3; right: vec3; pitch: number} | null {
    const cam = this.findCamera()
    if (cam === null) return null
    const t = cam.getTransform()
    const f = t.forward.uniformScale(-1)
    const look = new vec3(f.x, 0, f.z).normalize()
    const right = look.cross(vec3.up()).normalize()
    // gaze angle below the horizon, limited so the menu never ends up on the floor or ceiling
    const pitch = Math.max(-0.45, Math.min(0.6, Math.asin(Math.max(-1, Math.min(1, -f.y)))))
    return {eye: t.getWorldPosition(), look, right, pitch}
  }

  /** A point d cm along the (lazily followed) gaze, offset x right and y up in the view. */
  private gazePoint(eye: vec3, look: vec3, pitch: number, d: number, x: number, y: number): vec3 {
    const right = look.cross(vec3.up()).normalize()
    const fwd = look.uniformScale(Math.cos(pitch)).add(new vec3(0, -Math.sin(pitch), 0))
    const up = vec3.up().uniformScale(Math.cos(pitch)).add(look.uniformScale(Math.sin(pitch)))
    return eye.add(fwd.uniformScale(d)).add(right.uniformScale(x)).add(up.uniformScale(y))
  }

  private faceEye(t: Transform, eye: vec3): void {
    const toEye = eye.sub(t.getWorldPosition())
    t.setWorldRotation(quat.lookAt(toEye.normalize(), vec3.up()))
  }

  /** Where the menu goes when pinned to the wall: the right edge (the window is on the left). */
  get wallMenuPoint(): vec3 {
    return this.wallPoint(WALL_WIDTH / 2 - 30, 5).add(this.wallNormal.uniformScale(3))
  }

  /**
   * Menu: 55 cm ahead, a little below eye level (unless pinned). Dock and Lights on: lower
   * left, beside the non-drawing hand. They follow lazily: only when the user turns away by
   * more than 25 degrees.
   */
  private placeFloating(snap: boolean): void {
    const head = this.headFrame()
    if (head === null) return
    if (
      snap ||
      this.anchorLook === null ||
      head.look.dot(this.anchorLook) < Math.cos((25 * Math.PI) / 180) ||
      Math.abs(head.pitch - this.anchorPitch) > (20 * Math.PI) / 180
    ) {
      this.anchorLook = head.look
      this.anchorEye = head.eye
      this.anchorPitch = head.pitch
    }
    const look = this.anchorLook
    const right = look.cross(vec3.up()).normalize()
    const eye = head.eye
    // Dock: lower left, fully inside the display so it can always be seen.
    const halfW = DOCK_DISTANCE * Math.tan(this.hfov / 2)
    const halfH = DOCK_DISTANCE * Math.tan(this.vfov / 2)
    const side = Math.max(0, halfW - DOCK_HALF_W * DOCK_SCALE - 1.5)
    const down = halfH - DOCK_HALF_H * DOCK_SCALE - 2
    const dockAt = this.gazePoint(eye, look, this.anchorPitch, DOCK_DISTANCE, -side, -down)
    const targets: [SceneObject, vec3][] = [
      [this.dock, dockAt],
      [this.lightsOnButton, dockAt],
    ]
    if (this.pinMode === "follow") {
      targets.push([this.palette, this.gazePoint(eye, look, this.anchorPitch, MENU_DISTANCE, 0, -MENU_DROP)])
    } else if (this.pinMode === "wall" && snap) {
      const t = this.palette.getTransform()
      t.setWorldPosition(this.wallMenuPoint)
      t.setWorldRotation(this.wall.getTransform().getWorldRotation())
    }
    const k = snap ? 1 : Math.min(1, getDeltaTime() * 5)
    for (const [so, target] of targets) {
      const t = so.getTransform()
      t.setWorldPosition(vec3.lerp(t.getWorldPosition(), target, k))
      this.faceEye(t, head.eye)
    }
  }

  setMenuOpen(open: boolean): void {
    this.menuOpen = open
    this.palette.enabled = open && !this.lightsOff
    // The open menu has its own close button; the dock only shows while the menu is away.
    this.dock.enabled = !open && !this.lightsOff
    const toggle = this.buttons.get("MenuToggle")
    const text = toggle === undefined ? null : findText(toggle.getSceneObject())
    if (text !== null) text.text = open ? "Hide menu" : "Menu"
    if (open) this.placeFloating(true)
  }

  /**
   * Effective world scale of the menu: fit-to-view x zoom. On the wall it is further away,
   * so it is scaled up by the extra distance and looks the same size.
   */
  get menuWorldScale(): number {
    let s = this.menuFitScale * this.menuScale
    if (this.pinMode === "wall") {
      const head = this.headFrame()
      const d = head === null ? 150 : head.eye.distance(this.wallMenuPoint)
      s *= d / MENU_DISTANCE
    }
    return s
  }

  private applyMenuScale(): void {
    const s = this.menuWorldScale
    this.palette.getTransform().setWorldScale(new vec3(s, s, s))
  }

  /** Zoom - / + : scales the whole menu. */
  zoomMenu(factor: number): void {
    this.menuScale = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.menuScale * factor))
    this.applyMenuScale()
  }

  /** Pin button: Follow -> Pinned (stays where it is) -> On wall -> Follow. */
  cyclePin(): void {
    const order: PinMode[] = ["follow", "pinned", "wall"]
    this.setPinMode(order[(order.indexOf(this.pinMode) + 1) % order.length])
  }

  setPinMode(mode: PinMode): void {
    this.pinMode = mode
    const pin = this.buttons.get("MenuPin")
    const text = pin === undefined ? null : findText(pin.getSceneObject())
    if (text !== null) text.text = PIN_LABELS[mode]
    this.applyMenuScale()
    this.placeFloating(true)
    const msg: Record<PinMode, string> = {
      follow: "Menu follows you",
      pinned: "Menu pinned here",
      wall: "Menu pinned to the wall",
    }
    this.showHint(msg[mode], 2)
  }

  private refreshMarkers(): void {
    this.markers.forEach((bar, name) => {
      let on = false
      if (name === "Mode_Draw") on = this.mode === "draw"
      else if (name === "Mode_Hang") on = this.mode === "hang"
      else if (name === "Mode_Shapes") on = this.mode === "shape"
      else if (name === "Mode_Text") on = this.mode === "text"
      else if (name.startsWith("Phrase_")) on = this.mode === "text" && name === `Phrase_${PHRASES[this.currentPhrase].label}`
      else if (name.startsWith("Shape_")) on = this.mode === "shape" && name === `Shape_${ShapePiece.displayName(this.currentShape)}`
      else if (name.startsWith("Style_")) on = this.pending?.style === name.substring(6).toLowerCase()
      bar.enabled = on
    })
  }

  chooseGradient(index: number): void {
    const gr = GRADIENTS[index]
    this.currentGradient = gr
    this.pending = {gradient: gr}
    this.swatchOrbs.forEach((o, i) => {
      const s = i === index ? SWATCH_ORB * 1.3 : SWATCH_ORB
      o.getTransform().setLocalScale(new vec3(s, s, s))
    })
    const tex = gradientTexture(gr)
    for (const m of this.menuRimMats) m.mainPass.baseTex = tex
    this.refreshStatus()
    this.closeMenuAfterChoice()
  }

  chooseStyle(style: GlowStyle): void {
    this.pending = {style}
    this.refreshStatus()
    this.closeMenuAfterChoice()
  }

  chooseShape(shape: ShapeKind): void {
    this.currentShape = shape
    this.setMode("shape")
  }

  choosePhrase(index: number): void {
    this.currentPhrase = index
    this.setMode("text")
  }

  /** The row under the modes: phrases in Text mode, shapes otherwise. */
  private refreshContextRow(): void {
    const text = this.mode === "text"
    for (const b of this.shapeButtons) b.enabled = !text
    for (const b of this.phraseButtons) b.enabled = text
  }

  /** Places the current phrase in neon, centred on `p`; it clicks onto the centre line when close. */
  placeText(p: vec3): NeonText {
    const t = new NeonText(this.kit, this.neonGradient, PHRASES[this.currentPhrase].text, p)
    this.pieces.push(t)
    t.showTag(getTime())
    this.level.centrePiece(t, t.points, true)
    return t
  }

  setMode(mode: Mode): void {
    this.mode = mode
    this.hangStart = null
    if (this.hangMarker) this.hangMarker.enabled = false
    if (this.level) this.level.hideAll()
    this.refreshContextRow()
    this.refreshStatus()
    this.closeMenuAfterChoice()
  }

  /** After a choice, get a following menu out of the way so the wall is free to pinch. */
  private closeMenuAfterChoice(): void {
    if (!this.statusText) return
    this.refreshMarkers()
    // (the demo film keeps it open for a few choices, then closes it with X)
    if (this.pinMode === "follow" && !this.storyMode) this.setMenuOpen(false)
    // Echo the choice on the wall (the menu just closed). Not in the demo film: it reads as clutter.
    if (!this.storyMode) this.showHint(this.statusText.text, 2.5)
  }

  setLightsOff(off: boolean): void {
    if (off === this.lightsOff) return
    this.lightsOff = off
    this.dock.enabled = !off && !this.menuOpen
    this.lightsOnButton.enabled = off
    if (off) {
      this.menuOpenBeforeDark = this.menuOpen
      this.palette.enabled = false
      this.setShoppingOpen(false)
    } else {
      this.setMenuOpen(this.menuOpenBeforeDark)
    }
    this.placeFloating(true)
    this.cancelGesture()
    if (off) {
      this.selectShape(null)
      this.hangStart = null
      this.hangMarker.enabled = false
      this.level.hideAll()
    }
  }

  get currentGradientName(): string {
    return this.currentGradient?.label ?? "Default colours"
  }

  private refreshStatus(): void {
    if (!this.statusText) return
    const modeName =
      this.mode === "draw"
        ? "Draw"
        : this.mode === "hang"
          ? "Hang"
          : this.mode === "text"
            ? "Text"
            : ShapePiece.displayName(this.currentShape)
    let line = `${modeName} · ${this.currentGradientName}`
    if (this.pending?.style) line = `Pinch a piece to ${this.pending.style}`
    else if (this.pending?.gradient) line = `${modeName} · ${this.currentGradientName} (pinch a piece to recolour)`
    if (this.mode === "hang" && this.hangStart !== null) line = "Pinch the second point"
    if (this.mode === "shape" && !this.pending) line = `${modeName}: pinch to place, drag to size`
    if (this.mode === "text" && !this.pending) line = `"${PHRASES[this.currentPhrase].text}": pinch the wall to place`
    this.statusText.text = line
  }

  private showHint(message: string, secs: number, at?: vec3): void {
    this.hintText.text = message
    const pos = at ?? this.wallPoint(0, 60)
    this.hintText
      .getSceneObject()
      .getTransform()
      .setWorldPosition(pos.add(this.wallNormal.uniformScale(4)).add(this.wallDown.uniformScale(at ? 8 : 0)))
    this.hintText.getSceneObject().getTransform().setWorldRotation(this.wall.getTransform().getWorldRotation())
    // the demo film is shot from ~4 m: wall hints scale up with the guide readouts
    const k = this.storyMode ? GlowPiece.tagScale : 1
    this.hintText.getSceneObject().getTransform().setWorldScale(new vec3(k, k, k))
    this.hintText.enabled = true
    this.hintUntil = getTime() + secs
  }

  // ------------------------------------------------------------ shopping list

  private buildShoppingCard(): void {
    const c = this.shoppingCard
    const title = makeText(c, "Title", "Shopping list", 48, new vec4(1, 0.9, 0.7, 1))
    title.getSceneObject().getTransform().setLocalPosition(new vec3(0, 9, 0))
    this.shoppingText = makeText(c, "Totals", "", 34, new vec4(0.95, 0.95, 0.95, 1))
    this.shoppingText.getSceneObject().getTransform().setLocalPosition(new vec3(0, 0, 0))
    this.makeButton(c, "CloseShopping", "Close", new vec2(0, -10), new vec2(12, 5), () => this.setShoppingOpen(false))
    c.enabled = false
    const head = this.headFrame()
    if (head !== null) this.faceEye(c.getTransform(), head.eye)
  }

  get neonTotalMetres(): number {
    return this.sumTags("neon")
  }

  get lightsTotalMetres(): number {
    return this.sumTags("lights")
  }

  private sumTags(kind: "neon" | "lights"): number {
    let total = 0
    for (const p of this.pieces) if (p.kind === kind) total += Math.round(p.tagMetres * 10)
    return total / 10
  }

  private shapesLine(): string {
    const shapes = this.pieces.filter((p) => p.kind === "shape") as ShapePiece[]
    if (shapes.length === 0) return ""
    const counts = new Map<string, number>()
    for (const sh of shapes) counts.set(sh.shape, (counts.get(sh.shape) ?? 0) + 1)
    const parts: string[] = []
    counts.forEach((n, k) => parts.push(`${n} ${k}${n === 1 ? "" : "s"}`))
    return `\n3D shapes: ${shapes.length}  (${parts.join(", ")})`
  }

  setShoppingOpen(open: boolean): void {
    this.shoppingOpen = open
    this.shoppingCard.enabled = open
    if (open && this.menuOpen) this.setMenuOpen(false)
    const close = this.buttons.get("CloseShopping")
    if (close !== undefined) close.getSceneObject().enabled = !this.storyMode
    if (open && this.storyMode) {
      // the film: on the wall, in the dark band between the pieces and the bed (on the
      // additive display, text over the bright bed washes out); title at v=4, totals at v=-28
      const k = 3.6
      const t = this.shoppingCard.getTransform()
      t.setWorldPosition(this.wallPoint(this.level.centreU, -14 - 4 * k).add(this.wallNormal.uniformScale(3)))
      t.setWorldRotation(this.wall.getTransform().getWorldRotation())
      t.setWorldScale(new vec3(k, k, k))
      // larger type for video, the totals a little closer under the title
      this.shoppingText.size = 62
      for (let i = 0; i < this.shoppingCard.getChildrenCount(); i++) {
        const c = this.shoppingCard.getChild(i)
        if (c.name === "Title") {
          ;(c.getComponent("Component.Text") as Text).size = 80
          c.getTransform().setLocalPosition(new vec3(0, 7, 0))
        }
      }
      this.shoppingText.getSceneObject().getTransform().setLocalPosition(new vec3(0, 1.5, 0))
    } else if (open && this.demoMode) {
      const head = this.headFrame()
      if (head !== null) {
        const t = this.shoppingCard.getTransform()
        t.setWorldPosition(this.gazePoint(head.eye, head.look, head.pitch, 62, 0, 2))
        this.faceEye(t, head.eye)
      }
    }
    if (open) {
      const neon = this.pieces.filter((p) => p.kind === "neon")
      const lights = this.pieces.filter((p) => p.kind === "lights") as LightString[]
      const bulbs = lights.reduce((n, s) => n + s.bulbs.length, 0)
      this.shoppingText.text =
        `Neon: ${formatMetres(this.neonTotalMetres)}  (${neon.length} piece${neon.length === 1 ? "" : "s"})\n` +
        `Fairy lights: ${formatMetres(this.lightsTotalMetres)}  (${lights.length} string${lights.length === 1 ? "" : "s"}, ${bulbs} bulbs)` +
        this.shapesLine() +
        `\nNow you know exactly what to buy.`
    }
  }

  // ------------------------------------------------------------ per frame

  /** True once the content has settled onto the user's starting pose. */
  anchored = false
  private settleFrames = 0
  private lastAnchorYaw = Number.NaN

  /**
   * The head pose can arrive a few frames after start (e.g. a preview's saved pose), so keep
   * re-anchoring until the pose has been steady for a few frames and nothing has been placed.
   */
  private settleAnchor(): void {
    if (this.anchored) return
    const cam = this.findCamera()
    if (cam === null) return
    const fwd = cam.getTransform().forward
    const yaw = Math.atan2(fwd.x, fwd.z)
    const steady = Math.abs(yaw - this.lastAnchorYaw) < 1e-3
    this.lastAnchorYaw = yaw
    if (this.pieces.length > 0 || this.hangStart !== null) {
      this.anchored = true
      return
    }
    this.anchorToUser()
    this.refreshKitFrame()
    this.placeFloating(true)
    this.settleFrames = steady ? this.settleFrames + 1 : 0
    if (this.settleFrames >= 5) this.anchored = true
  }

  /** The kit caches the wall frame; refresh it after the root moves. */
  private refreshKitFrame(): void {
    const t = this.wall.getTransform()
    this.kit.wallNormal = this.wallNormal
    this.kit.wallDown = this.wallDown
    this.kit.wallRight = t.right
    this.kit.wallRotation = t.getWorldRotation()
  }

  private update(): void {
    if (!this.kit) return
    this.settleAnchor()
    const now = getTime()
    const target = this.lightsOff ? 0.12 : 1
    this.roomBrightness += (target - this.roomBrightness) * Math.min(1, getDeltaTime() * 6)
    if (Math.abs(this.roomBrightness - target) < 0.005) this.roomBrightness = target
    for (let i = 0; i < this.roomMats.length; i++) {
      const c = this.roomColors[i]
      const k = this.roomBrightness
      this.roomMats[i].mainPass.baseColor = new vec4(c.x * k, c.y * k, c.z * k, c.w * k)
    }
    for (const p of this.pieces) p.update(now, this.lightsOff, this.shoppingOpen)
    this.level.update(now)
    if (this.activeStroke !== null) this.activeStroke.update(now, false, false)
    if (this.activeShape !== null) this.activeShape.update(now, false, false)
    this.placeHandle()
    if (this.hintText.enabled && now > this.hintUntil) this.hintText.enabled = false
    this.placeFloating(false)
  }
}
