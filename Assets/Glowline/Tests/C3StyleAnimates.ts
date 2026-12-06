import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {nextFrame, sleep} from "Leaf.lspkg/Utils/common/Utils"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {GlowStyle} from "../Scripts/GlowPieces"
import {distanceToPolyline, maxTurnDegrees} from "../Scripts/GlowGeometry"
import {AimInteractor, check, waitForApp, press, handwritingPath, drawStroke, hangString, offWall, sample} from "./GlowlineTestKit"

/** 3. Choosing Twinkle, Chase or Breathe and then pinching a stroke animates that stroke in that style. */
@component
export class C3StyleAnimates extends Scenario {
  async run(config?: ScenarioConfig): Promise<void> {
    const which = config?.get("style") ?? "all"
    const styles: GlowStyle[] = which === "all" ? ["twinkle", "chase", "breathe"] : [which as GlowStyle]
    const app = await waitForApp()
    const hand = new AimInteractor()
    await press(app, hand, "Mode_Draw")

    let row = 60
    for (const style of styles) {
      print(`-- style ${style}`)
      const control = await drawStroke(app, hand, handwritingPath(app, -90, -20, row, 0))
      const target = await drawStroke(app, hand, handwritingPath(app, 10, 80, row, 0))
      row -= 45

      const label = style.charAt(0).toUpperCase() + style.slice(1)
      await press(app, hand, `Style_${label}`)
      check(app.pending !== null && app.pending.style === style, `${label} is chosen`)
      const onStroke = target.points[Math.floor(target.points.length / 2)].sub(app.wallNormal)
      await hand.pinchAt(app.wallInteractable, onStroke)
      check(target.style === style, `pinched stroke now has style ${style}`)
      check(control.style === "steady", "the other stroke is unchanged")
      check(app.pending === null, "choice is used up by the pinch")

      const k = await sample(2.0, () => target.intensity)
      const ctl = await sample(0.3, () => control.intensity)
      const min = Math.min(...k)
      const max = Math.max(...k)
      check(Math.max(...ctl) - Math.min(...ctl) < 0.01, "unstyled stroke stays steady")

      if (style === "breathe") {
        check(max - min > 0.3, `breathes: brightness range ${min.toFixed(2)}..${max.toFixed(2)}`)
        let jump = 0
        for (let i = 1; i < k.length; i++) jump = Math.max(jump, Math.abs(k[i] - k[i - 1]))
        check(jump < 0.08, `breathing is smooth (max step ${jump.toFixed(3)})`)
      } else if (style === "twinkle") {
        check(max - min > 0.3, `twinkles: brightness range ${min.toFixed(2)}..${max.toFixed(2)}`)
        let flips = 0
        for (let i = 2; i < k.length; i++) if ((k[i] - k[i - 1]) * (k[i - 1] - k[i - 2]) < 0) flips++
        check(flips >= 6, `twinkle flickers (${flips} direction changes in 2 s)`)
      } else {
        const sparks = await sample(1.0, () => target.sparkPosition)
        let travel = 0
        for (let i = 1; i < sparks.length; i++) travel = Math.max(travel, sparks[i].distance(sparks[0]))
        check(travel > 30, `a spark chases along the stroke (${travel.toFixed(0)} cm)`)
        const offPath = Math.max(...sparks.map((s) => distanceToPolyline(s, target.points)))
        check(offPath < 2, "spark stays on the stroke")
      }
    }
  }
}
