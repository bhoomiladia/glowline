import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {GlowPiece, ShapePiece} from "../Scripts/GlowPieces"
import {distanceToPolyline} from "../Scripts/GlowGeometry"
import {AimInteractor, check, drawStroke, handwritingPath, hangString, offWall, press, waitForApp} from "./GlowlineTestKit"
import {GlowlineApp} from "../Scripts/GlowlineApp"

/** Pinch-hold `grabAt` for 0.8 s, then drag by (du, dv) cm along the wall and let go. */
async function moveOnWall(app: GlowlineApp, hand: AimInteractor, grabAt: vec3, du: number, dv: number): Promise<vec3> {
  const delta = app.wallPoint(du, dv).sub(app.wallPoint(0, 0))
  const path = [grabAt]
  for (let i = 0; i <= 10; i++) path.push(grabAt.add(delta.uniformScale(i / 10)))
  await hand.dragAlong(app.wallInteractable, path, 700, 800)
  await sleep(150)
  return delta
}

function settled(piece: GlowPiece): boolean {
  return piece.root.getTransform().getLocalPosition().length < 0.01 && piece.dragOffset.length < 0.01
}

/** Extra (design note): pinch-hold any drawing and drag it to move it along the wall. */
@component
export class XMovePieces extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()

    // -- neon
    await press(app, hand, "Mode_Draw")
    const stroke = await drawStroke(app, hand, handwritingPath(app, -50, 30, 20, 0))
    const p0 = stroke.points[0]
    const len0 = stroke.lengthCm
    const count = app.pieces.length
    const grab = stroke.points[Math.floor(stroke.points.length / 2)].sub(app.wallNormal)
    let delta = await moveOnWall(app, hand, grab, 40, -25)
    check(app.pieces.length === count && app.pieces.indexOf(stroke) >= 0, "moving does not delete or duplicate the neon")
    const moved = stroke.points[0].sub(p0)
    check(moved.distance(delta) < 2.5, `neon moved with the pinch (${moved.length.toFixed(1)} cm, wanted ${delta.length.toFixed(1)} cm)`)
    check(Math.abs(stroke.lengthCm - len0) < 0.01, "its shape and length are unchanged")
    check(stroke.points.every((p) => offWall(app, p) < 1.6), "it stays on the wall surface")
    check(settled(stroke), "the drop is baked into the geometry (renders where it is)")
    check(stroke.tagVisible, "its length tag shows after the move")

    // -- fairy lights
    await press(app, hand, "Mode_Hang")
    const s = await hangString(app, hand, app.wallPoint(-120, 90), app.wallPoint(-40, 90))
    const a0 = s.a
    const bulb0 = s.bulbs[0].getTransform().getWorldPosition()
    delta = await moveOnWall(app, hand, s.curve[32], 60, -15)
    check(s.a.sub(a0).distance(delta) < 2.5, "the string's ends moved with the pinch")
    const bulbMoved = s.bulbs[0].getTransform().getWorldPosition().sub(bulb0)
    check(bulbMoved.distance(delta) < 2.5, "its bulbs moved with it")
    check(s.bulbs.every((b) => distanceToPolyline(b.getTransform().getWorldPosition(), s.curve) < 2), "the bulbs still hang on the wire")
    check(settled(s), "the string is baked where it was dropped")

    // -- 3D shape
    await press(app, hand, "Shape_Star")
    await hand.pinchAt(app.wallInteractable, app.wallPoint(70, -60))
    await sleep(100)
    const star = app.pieces[app.pieces.length - 1] as ShapePiece
    check(star.shape === "star", "a star was placed")
    const c0 = star.center
    delta = await moveOnWall(app, hand, c0, -30, 25)
    check(star.center.sub(c0).distance(delta) < 2.5, "the star moved with the pinch")
    check(star.points.every((p) => offWall(app, p) < star.size * 0.2 + 2), "it stays on the wall")
    check(settled(star), "the star is baked where it was dropped")
    check(app.pieces.length === count + 2, "nothing was deleted by moving")
  }
}
