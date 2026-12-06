import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {nextFrame, sleep} from "Leaf.lspkg/Utils/common/Utils"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {GlowStyle} from "../Scripts/GlowPieces"
import {distanceToPolyline, maxTurnDegrees} from "../Scripts/GlowGeometry"
import {AimInteractor, check, waitForApp, press, handwritingPath, drawStroke, hangString, offWall, sample} from "./GlowlineTestKit"

/** 4. Pinching "Lights off" dims the virtual room and hides the palette so only the lights glow; "Lights on" restores it. */
@component
export class C4LightsOff extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    await press(app, hand, "Mode_Draw")
    const stroke = await drawStroke(app, hand, handwritingPath(app, -60, 40, 40, 0))
    await press(app, hand, "Mode_Hang")
    const string = await hangString(app, hand, app.wallPoint(-100, 0), app.wallPoint(100, 0))
    check(app.roomBrightness > 0.99, "room starts fully lit")

    await press(app, hand, "LightsOff")
    await sleep(1200)
    check(app.lightsOff, "Lights off is on")
    check(app.roomBrightness < 0.15, `room is dimmed (${(app.roomBrightness * 100).toFixed(0)}%)`)
    check(!app.palette.isEnabledInHierarchy && !app.dock.isEnabledInHierarchy, "palette and Menu dock are hidden")
    check(app.lightsOnButton.isEnabledInHierarchy, "small 'Lights on' button stays visible")
    check(stroke.root.isEnabledInHierarchy && string.root.isEnabledInHierarchy, "the lights are still shown")
    const glow = await sample(1.0, () => stroke.intensity + string.intensity)
    check(Math.min(...glow) > 0.4, "the lights keep glowing")
    const sparks = await sample(1.0, () => stroke.sparkPosition)
    const travel = Math.max(...sparks.map((p) => p.distance(sparks[0])))
    check(travel > 30, `a spark chases along the neon in the dark (${travel.toFixed(0)} cm)`)
    const bulb0 = await sample(1.5, () => string.bulbIntensities[3])
    check(Math.max(...bulb0) - Math.min(...bulb0) > 0.3, "the bulbs twinkle in the dark")

    await press(app, hand, "LightsOn")
    await sleep(1200)
    check(!app.lightsOff, "Lights off is off")
    check(app.roomBrightness > 0.98, "room brightness restored")
    check(app.palette.isEnabledInHierarchy, "palette is back")
    check(app.dock.isEnabledInHierarchy === !app.menuOpen, "Menu dock is back whenever the menu is closed")
    check(!app.lightsOnButton.isEnabledInHierarchy, "'Lights on' button hides again")
  }
}
