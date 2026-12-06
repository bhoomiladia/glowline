import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {DefaultLeafInteractor} from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor"
import {DEFAULT_EVENT_TIMEOUT_MS, nextFrame, sleep} from "Leaf.lspkg/Utils/common/Utils"
import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractorTriggerType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {Logger, LogLevel} from "Leaf.lspkg/Utils/common/Logger"
import {GlowlineApp} from "../Scripts/GlowlineApp"
import {GlowStyle, LightString, NeonStroke} from "../Scripts/GlowPieces"
import {distanceToPolyline, maxTurnDegrees} from "../Scripts/GlowGeometry"

// ------------------------------------------------------------------ helpers

/**
 * A LEAF interactor that can aim at any point on an interactable's surface,
 * the way a hand ray would, instead of only at the interactable's centre.
 */
export class AimInteractor extends DefaultLeafInteractor {
  constructor() {
    super("GlowlineAimInteractor")
    this.eventTimeoutMs = DEFAULT_EVENT_TIMEOUT_MS
  }

  protected aim(point: vec3): void {
    this.startPoint = WorldCameraFinderProvider.getInstance().getWorldPosition()
    this.endPoint = point
  }

  protected async frames(n: number): Promise<void> {
    for (let i = 0; i < n; i++) await nextFrame()
  }

  /** Pinch (press and release) at a point. */
  async pinchAt(target: Interactable, point: vec3): Promise<void> {
    await this.enterHover(target)
    await this.frames(2)
    this.aim(point)
    await this.frames(2)
    this.setTriggerType(InteractorTriggerType.Select)
    await this.frames(4)
    this.setTriggerType(InteractorTriggerType.None)
    await this.frames(3)
    await this.exitHover()
    await this.frames(2)
  }

  /** Aim (no pinch) at a point for a few frames, the way a hand ray hovers before pinching. */
  async hoverAt(target: Interactable, point: vec3, frames = 6): Promise<void> {
    await this.enterHover(target)
    await this.frames(2)
    this.aim(point)
    await this.frames(frames)
  }

  /** Stop hovering (after hoverAt). */
  async endHover(): Promise<void> {
    await this.exitHover()
    await this.frames(2)
  }

  /** Pinch at path[0], drag through the path over durationMs, release. */
  async dragAlong(target: Interactable, path: vec3[], durationMs: number, holdFirstMs = 0): Promise<void> {
    await this.enterHover(target)
    await this.frames(2)
    this.aim(path[0])
    await this.frames(2)
    this.setTriggerType(InteractorTriggerType.Select)
    await this.frames(2)
    if (holdFirstMs > 0) {
      const holdEnd = getTime() + holdFirstMs / 1000
      while (getTime() < holdEnd) await nextFrame()
    }
    const t0 = getTime()
    for (;;) {
      const f = Math.min(1, ((getTime() - t0) * 1000) / durationMs)
      const x = f * (path.length - 1)
      const i = Math.min(path.length - 2, Math.floor(x))
      this.aim(vec3.lerp(path[i], path[i + 1], x - i))
      await nextFrame()
      if (f >= 1) break
    }
    await this.frames(2)
    this.setTriggerType(InteractorTriggerType.None)
    await this.frames(3)
    await this.exitHover()
    await this.frames(2)
  }
}

export function check(cond: boolean, message: string): void {
  if (!cond) throw new Error("CHECK FAILED: " + message)
  print("  ok: " + message)
}

export async function waitForApp(): Promise<GlowlineApp> {
  for (let i = 0; i < 300; i++) {
    const app = GlowlineApp.instance
    if (app !== null && app.buttons.size > 0 && app.statusText !== undefined && app.anchored) return app
    await nextFrame()
  }
  throw new Error("GlowlineApp never became ready")
}

export async function press(app: GlowlineApp, hand: AimInteractor, name: string): Promise<void> {
  const button = app.buttons.get(name)
  if (button === undefined) throw new Error(`No button "${name}"`)
  const inMenu = button.getSceneObject().getParent() === app.palette
  if (inMenu && !app.menuOpen && name !== "MenuToggle") {
    await hand.trigger(app.buttons.get("MenuToggle").interactable)
    await sleep(100)
    check(app.menuOpen, "Menu button opens the menu")
  }
  check(button.getSceneObject().isEnabledInHierarchy, `button "${name}" is visible`)
  await hand.trigger(button.interactable)
  await sleep(100)
}

/** A wavy "handwriting" path across the wall, with hand jitter. */
export function handwritingPath(app: GlowlineApp, u0: number, u1: number, v: number, jitter: number): vec3[] {
  const pts: vec3[] = []
  const n = 60
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n
    const wobble = Math.sin(i * 1.7) * jitter
    pts.push(app.wallPoint(u, v + 12 * Math.sin(u / 12) + wobble))
  }
  return pts
}

export async function drawStroke(app: GlowlineApp, hand: AimInteractor, path: vec3[], ms = 1200): Promise<NeonStroke> {
  const before = app.pieces.length
  await hand.dragAlong(app.wallInteractable, path, ms)
  await sleep(100)
  check(app.pieces.length === before + 1, "a new neon piece was created")
  return app.pieces[app.pieces.length - 1] as NeonStroke
}

export async function hangString(app: GlowlineApp, hand: AimInteractor, a: vec3, b: vec3): Promise<LightString> {
  const before = app.pieces.length
  await hand.pinchAt(app.wallInteractable, a)
  check(app.hangStart !== null, "first hang point picked")
  await hand.pinchAt(app.wallInteractable, b)
  await sleep(100)
  check(app.pieces.length === before + 1, "a new light string was created")
  return app.pieces[app.pieces.length - 1] as LightString
}

/** Distance of p from the wall plane. */
export function offWall(app: GlowlineApp, p: vec3): number {
  return Math.abs(p.sub(app.wallCenter).dot(app.wallNormal))
}

export async function sample<T>(secs: number, read: () => T): Promise<T[]> {
  const out: T[] = []
  const end = getTime() + secs
  while (getTime() < end) {
    out.push(read())
    await nextFrame()
  }
  return out
}


/** The stand-in wall is 1.5 m in front of the user and the palette sits beside them, facing them. */
export function checkLayout(app: GlowlineApp): void {
  const cam = WorldCameraFinderProvider.getInstance()
  const eye = cam.getWorldPosition()
  const look = cam.getTransform().forward.uniformScale(-1)
  const lookFlat = new vec3(look.x, 0, look.z).normalize()
  const toWall = app.wallCenter.sub(eye)
  const ahead = toWall.dot(lookFlat)
  check(ahead > 135 && ahead < 165, `wall is ~1.5 m in front of the user (${ahead.toFixed(0)} cm)`)
  check(app.wallNormal.dot(lookFlat) < -0.95, "wall faces the user")
  const pal = app.palette.getTransform()
  const toPal = pal.getWorldPosition().sub(eye)
  check(toPal.length > 40 && toPal.length < 70, `palette is within reach (${toPal.length.toFixed(0)} cm)`)
  check(toPal.dot(lookFlat) > 0 && toPal.y < 0, "palette is in front, a little below eye level")
  const facing = pal.forward.dot(eye.sub(pal.getWorldPosition()).normalize())
  check(facing > 0.85, `palette faces the user (${facing.toFixed(2)})`)
  const across = Math.abs(toPal.dot(lookFlat.cross(vec3.up()).normalize()))
  check(across < 5, `open menu is centred in front of the user (${across.toFixed(1)} cm off centre)`)
  const corners = app.menuCornersOnScreen()
  const inView = corners.every((c) => c.x > 0.01 && c.x < 0.99 && c.y > 0.01 && c.y < 0.99)
  check(inView, `the whole menu fits in the display (${corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(" ")})`)
  const dock = app.dock.getTransform().getWorldPosition().sub(eye)
  const side = dock.dot(lookFlat.cross(vec3.up()).normalize())
  check(side < -2 && dock.y < -5 && dock.length < 70,
    `Menu/Trash dock sits low on the left, within reach (${side.toFixed(1)} cm left, ${dock.y.toFixed(1)} cm down)`)
  // both ends of the dock (Menu on the left, Trash on the right) must be inside the display
  const dm = app.dock.getTransform().getWorldTransform()
  const ends = [new vec3(-11.5, -3, 0), new vec3(11.5, 3, 0)].map((p) => app.viewCamera.worldSpaceToScreenSpace(dm.multiplyPoint(p)))
  check(ends.every((d) => d.x > 0 && d.x < 1 && d.y > 0 && d.y < 1),
    `the whole dock is inside the display (${ends.map((d) => `${d.x.toFixed(2)},${d.y.toFixed(2)}`).join(" ")})`)
  let smallest = 999
  app.buttons.forEach((b) => (smallest = Math.min(smallest, b.size.x, b.size.y)))
  check(smallest >= 4.5, `every target is at least 4 cm (smallest ${smallest.toFixed(1)} cm)`)
}

/**
 * Piece meshes are built from world-space points, so they render where they were placed
 * only if their object has an identity world transform. (Mesh bounds can't be used: the
 * built mesh's bounding box always includes the origin.)
 */
export function checkRenderedAt(visual: RenderMeshVisual, label: string): void {
  const t = visual.getSceneObject().getTransform()
  const pos = t.getWorldPosition().length
  const rot = Math.abs(Math.abs(t.getWorldRotation().w) - 1)
  const scl = t.getWorldScale().sub(vec3.one()).length
  check(pos < 0.01 && rot < 1e-4 && scl < 1e-4, `${label} renders exactly where it was placed`)
}
