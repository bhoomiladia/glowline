import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {nextFrame, sleep} from "Leaf.lspkg/Utils/common/Utils"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {GlowStyle} from "../Scripts/GlowPieces"
import {distanceToPolyline, maxTurnDegrees} from "../Scripts/GlowGeometry"
import {AimInteractor, checkLayout, checkRenderedAt, check, waitForApp, press, handwritingPath, drawStroke, hangString, offWall, sample} from "./GlowlineTestKit"

/** 1. Pinch-dragging on the wall in Draw mode draws a smooth glowing neon line that stays where it was drawn. */
@component
export class C1DrawNeon extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    checkLayout(app)
    await press(app, hand, "Mode_Draw")
    check(app.mode === "draw", "Draw mode is on")

    const path = handwritingPath(app, -70, 50, 25, 1.2) // jittery fast drag
    const stroke = await drawStroke(app, hand, path, 900)

    check(stroke.finished, "stroke finished on release")
    check(stroke.lengthCm > 110, `stroke has real-size length (${stroke.lengthCm.toFixed(1)} cm)`)
    check(stroke.points.every((p) => offWall(app, p) < 1.6), "every point lies on the wall surface")
    const ideal = handwritingPath(app, -70, 50, 25, 0).map((p) => p.add(app.wallNormal))
    const worst = Math.max(...stroke.points.map((p) => distanceToPolyline(p, ideal)))
    check(worst < 3, `line follows the hand path (worst deviation ${worst.toFixed(2)} cm)`)
    check(stroke.points[0].distance(ideal[0]) < 3, "line starts where the pinch started")
    check(stroke.endPoint.distance(ideal[ideal.length - 1]) < 3, "line ends where the pinch ended")
    const turn = maxTurnDegrees(stroke.points)
    check(turn < 20, `line is smooth despite jitter (max turn ${turn.toFixed(1)} deg per cm)`)

    const core = stroke.root.getChild(1) // [0] LengthTag, [1] NeonCore
    const visual = core.getComponent("Component.RenderMeshVisual") as RenderMeshVisual
    check(visual !== null && visual.mesh !== null, "neon tube mesh exists")
    checkRenderedAt(visual, "neon tube")
    check(visual.mainMaterial.mainPass.blendMode === BlendMode.Add, "tube is additive (glows)")
    const c = visual.mainMaterial.mainPass.baseColor
    check(Math.max(c.x, c.y, c.z) > 0.8, "tube is bright")

    const snapshot = stroke.points.map((p) => p)
    await sleep(1000)
    const moved = Math.max(...stroke.points.map((p, i) => p.distance(snapshot[i])))
    check(stroke.points.length === snapshot.length && moved < 0.01, "line stays where it was drawn after 1 s")
    check(stroke.root.isEnabledInHierarchy, "line is still shown")
  }
}
