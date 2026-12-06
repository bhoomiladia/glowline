import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {nextFrame, sleep} from "Leaf.lspkg/Utils/common/Utils"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {GlowStyle} from "../Scripts/GlowPieces"
import {distanceToPolyline, maxTurnDegrees} from "../Scripts/GlowGeometry"
import {AimInteractor, check, waitForApp, press, handwritingPath, drawStroke, hangString, offWall, sample} from "./GlowlineTestKit"

function parseMetres(text: string, label: string): number {
  const m = new RegExp(label + ":\\s*([0-9.]+) m").exec(text)
  if (m === null) throw new Error(`"${label}" not found in shopping list: ${text}`)
  return parseFloat(m[1])
}

/** 5. The shopping list shows the total metres of fairy lights and of neon, and the totals match the length tags. */
@component
export class C5ShoppingList extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    await press(app, hand, "Mode_Draw")
    await drawStroke(app, hand, handwritingPath(app, -90, 60, 60, 0))
    await drawStroke(app, hand, handwritingPath(app, -40, 20, 10, 0))
    await press(app, hand, "Mode_Hang")
    await hangString(app, hand, app.wallPoint(-120, -20), app.wallPoint(110, -10))
    await hangString(app, hand, app.wallPoint(-60, -70), app.wallPoint(30, -75))

    await sleep(2700) // let the 2-second tags fade
    check(app.pieces.every((p) => !p.tagVisible), "length tags fade after about 2 s")

    await press(app, hand, "ShoppingList")
    await sleep(100)
    check(app.shoppingCard.isEnabledInHierarchy, "shopping list card is shown")
    const text = app.shoppingText.text
    print("  card: " + text.replace("\n", " | "))
    const neon = parseMetres(text, "Neon")
    const lights = parseMetres(text, "Fairy lights")

    check(app.pieces.every((p) => p.tagVisible), "all length tags show while the list is open")
    let tagNeon = 0
    let tagLights = 0
    for (const p of app.pieces) {
      const m = /([0-9.]+) m/.exec(p.tagText)
      check(m !== null, `${p.id} tag reads "${p.tagText}"`)
      const v = parseFloat(m[1])
      check(v >= p.lengthCm / 100 - 1e-6 && v <= p.lengthCm / 100 + 0.1, `${p.id} tag matches its real length (${p.lengthCm.toFixed(1)} cm)`)
      if (p.kind === "neon") tagNeon += v
      else tagLights += v
    }
    check(Math.abs(neon - tagNeon) < 0.001, `neon total ${neon} m = sum of neon tags ${tagNeon.toFixed(1)} m`)
    check(Math.abs(lights - tagLights) < 0.001, `fairy-light total ${lights} m = sum of string tags ${tagLights.toFixed(1)} m`)

    const card = app.shoppingCard.getTransform().getWorldPosition()
    const eye = WorldCameraFinderProvider.getInstance().getWorldPosition()
    const d = card.distance(eye)
    check(d > 80 && d < 120 && card.y < eye.y, `card is about 1 m away, below eye level (${d.toFixed(0)} cm)`)

    await press(app, hand, "CloseShopping")
    await sleep(100)
    check(!app.shoppingCard.isEnabledInHierarchy, "shopping list closes")
  }
}
