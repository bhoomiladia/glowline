import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {nextFrame, sleep} from "Leaf.lspkg/Utils/common/Utils"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {GlowStyle} from "../Scripts/GlowPieces"
import {distanceToPolyline, maxTurnDegrees} from "../Scripts/GlowGeometry"
import {AimInteractor, checkRenderedAt, check, waitForApp, press, handwritingPath, drawStroke, hangString, offWall, sample} from "./GlowlineTestKit"

/** 2. In Hang mode, pinching two points on the wall creates a string of bulbs that sags naturally between them. */
@component
export class C2HangLights extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    await press(app, hand, "Mode_Hang")
    check(app.mode === "hang", "Hang mode is on")

    const a = app.wallPoint(-110, 55)
    const b = app.wallPoint(100, 45)
    const string = await hangString(app, hand, a, b)
    const aOn = a.add(app.wallNormal)
    const bOn = b.add(app.wallNormal)

    check(string.a.distance(aOn) < 2 && string.b.distance(bOn) < 2, "string hangs from the two pinched points")
    const span = aOn.distance(bOn)
    const mid = vec3.lerp(aOn, bOn, 0.5)
    const curveMid = string.curve[Math.floor(string.curve.length / 2)]
    const sagDepth = curveMid.sub(mid).dot(app.wallDown)
    check(sagDepth > span * 0.06 && sagDepth < span * 0.25, `string sags naturally (${sagDepth.toFixed(1)} cm over ${span.toFixed(0)} cm)`)
    const low = string.lowestPoint.sub(aOn).dot(app.wallDown)
    check(low > 0 && low > b.sub(a).dot(app.wallDown), "lowest point is between the ends, below both")
    check(string.curve.every((p) => offWall(app, p) < 1.6), "string lies on the wall")

    const expected = Math.floor(string.lengthCm / 10) + 1
    check(Math.abs(string.bulbs.length - expected) <= 1, `bulbs every 10 cm (${string.bulbs.length} bulbs on ${string.lengthCm.toFixed(0)} cm)`)
    let gapOk = true
    for (let i = 1; i < string.bulbs.length; i++) {
      const g = string.bulbs[i].getTransform().getWorldPosition().distance(string.bulbs[i - 1].getTransform().getWorldPosition())
      if (g < 8.5 || g > 10.5) gapOk = false
    }
    check(gapOk, "bulb spacing is about 10 cm")
    const bulbPos = string.bulbs.map((bb) => bb.getTransform().getWorldPosition())
    check(bulbPos.every((p) => offWall(app, p) < 3), "bulbs sit on the wall")
    check(bulbPos.every((p) => distanceToPolyline(p, string.curve) < 2), "bulbs hang on the wire")
    const wire = string.root.getChild(1).getComponent("Component.RenderMeshVisual") as RenderMeshVisual
    checkRenderedAt(wire, "wire")
    check(app.hintText.enabled && app.hintText.text.indexOf("Too low") >= 0, "'Too low' hint shows for a string dipping below 1.8 m")
  }
}
