import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {nextFrame, sleep} from "Leaf.lspkg/Utils/common/Utils"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {GlowStyle} from "../Scripts/GlowPieces"
import {distanceToPolyline, maxTurnDegrees} from "../Scripts/GlowGeometry"
import {AimInteractor, check, waitForApp, press, handwritingPath, drawStroke, hangString, offWall, sample} from "./GlowlineTestKit"

/** Extra (not a done criterion): pinch-hold a stroke and drag it to the trash spot to delete it. */
@component
export class XDeleteToTrash extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    await press(app, hand, "Mode_Draw")
    const stroke = await drawStroke(app, hand, handwritingPath(app, -50, 30, 20, 0))
    const on = stroke.points[Math.floor(stroke.points.length / 2)].sub(app.wallNormal)
    const trash = app.buttons.get("Trash").getSceneObject().getTransform().getWorldPosition()
    await hand.dragAlong(app.wallInteractable, [on, on, trash], 700, 800)
    await sleep(100)
    check(app.pieces.indexOf(stroke) < 0, "stroke dragged to the trash is deleted")
  }
}
