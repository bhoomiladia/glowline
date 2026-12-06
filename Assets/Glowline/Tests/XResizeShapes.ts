import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {ShapePiece} from "../Scripts/GlowPieces"
import {AimInteractor, check, press, waitForApp} from "./GlowlineTestKit"

const HANDLE_K = 0.8 * Math.SQRT2

/** Extra (design note): tap a shape to select it, then drag its corner dot to resize it. */
@component
export class XResizeShapes extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    const diag = app.wallPoint(1, -1).sub(app.wallPoint(0, 0)).normalize()

    // -- a new shape is selected straight away
    await press(app, hand, "Shape_Heart")
    const before = app.pieces.length
    await hand.pinchAt(app.wallInteractable, app.wallPoint(-5, -30))
    await sleep(100)
    check(app.pieces.length === before + 1, "a heart was placed")
    const heart = app.pieces[app.pieces.length - 1] as ShapePiece
    check(app.selectedShape === heart && app.handleVisible, "the new heart is selected and shows its resize dot")
    const c0 = heart.center
    const size0 = heart.size

    // -- drag the dot outward: grows
    let h = app.handleWallPoint(heart)
    check(Math.abs(h.distance(c0) - HANDLE_K * size0) < 0.1, "the dot sits at the heart's lower-right corner")
    await hand.dragAlong(app.wallInteractable, [h, h.add(diag.uniformScale(15))], 600)
    await sleep(100)
    const grown = size0 + 15 / HANDLE_K
    check(Math.abs(heart.size - grown) < 1.5, `dragging the dot out grows the heart (${size0.toFixed(1)} -> ${heart.size.toFixed(1)} cm, wanted ~${grown.toFixed(1)})`)
    check(heart.center.distance(c0) < 0.01, "the heart stays centred while it grows")
    check(app.pieces.length === before + 1, "resizing does not add or remove pieces")
    check(heart.tagText.indexOf(`${Math.round(heart.size * 2)}`) >= 0, `the size tag follows the new size (${heart.tagText})`)
    h = app.handleWallPoint(heart)
    check(Math.abs(h.distance(c0) - HANDLE_K * heart.size) < 0.1, "the dot moves out with the new corner")

    // -- drag the dot inward: shrinks to the minimum
    await hand.dragAlong(app.wallInteractable, [h, c0.add(diag.uniformScale(2))], 600)
    await sleep(100)
    check(Math.abs(heart.size - 6) < 0.01, `dragging the dot in shrinks the heart down to the 12 cm minimum (${heart.size.toFixed(1)})`)

    // -- a tap elsewhere clears the selection; a tap on the shape selects it again
    await press(app, hand, "Mode_Draw")
    await hand.pinchAt(app.wallInteractable, app.wallPoint(110, -30))
    await sleep(100)
    check(app.selectedShape === null && !app.handleVisible, "tapping empty wall hides the dot")
    const count = app.pieces.length
    await hand.pinchAt(app.wallInteractable, heart.center)
    await sleep(100)
    check(app.selectedShape === heart && app.handleVisible, "tapping the heart selects it again")
    check(app.pieces.length === count, "selecting draws nothing")

    // -- resizing after the shape has been moved
    const delta = app.wallPoint(25, 15).sub(app.wallPoint(0, 0))
    const grab = heart.center
    const path = [grab]
    for (let i = 1; i <= 10; i++) path.push(grab.add(delta.uniformScale(i / 10)))
    await hand.dragAlong(app.wallInteractable, path, 700, 800)
    await sleep(150)
    check(heart.center.sub(c0).distance(delta) < 2.5, "the heart was moved")
    check(app.selectedShape === heart && app.handleVisible, "it stays selected while it moves")
    h = app.handleWallPoint(heart)
    check(Math.abs(h.distance(heart.center) - HANDLE_K * heart.size) < 0.1, "the dot follows the moved heart")
    await hand.dragAlong(app.wallInteractable, [h, h.add(diag.uniformScale(20))], 600)
    await sleep(100)
    check(Math.abs(heart.size - (6 + 20 / HANDLE_K)) < 1.5, `and it still resizes there (${heart.size.toFixed(1)} cm)`)

    // -- lights off clears the selection
    app.setLightsOff(true)
    await sleep(100)
    check(!app.handleVisible && app.selectedShape === null, "lights off hides the dot")
    app.setLightsOff(false)
    await sleep(100)
  }
}
