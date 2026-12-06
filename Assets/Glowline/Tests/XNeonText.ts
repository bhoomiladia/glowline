import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {NeonText, canWrite, PHRASES} from "../Scripts/GlowText"
import {AimInteractor, check, checkLayout, checkRenderedAt, offWall, press, waitForApp} from "./GlowlineTestKit"

/**
 * Extra (neon text): pick a phrase, pinch the wall, and the words appear in neon, centred over
 * the bed when placed close, counted as neon tube in the shopping list.
 */
@component
export class XNeonText extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    check(PHRASES.every((p) => canWrite(p.text)), "every ready-made phrase can be written in the neon font")

    await press(app, hand, "Swatch_BloodyMary")
    await press(app, hand, "Mode_Text")
    check(app.buttons.get("Phrase_Birthday").getSceneObject().enabled, "Text mode shows the phrases")
    await press(app, hand, "Phrase_Birthday")
    check(app.mode === "text", "a phrase picks Text mode")
    check(PHRASES[app.currentPhrase].text === "Happy Birthday", "Birthday picks Happy Birthday")
    if (!app.menuOpen) await hand.trigger(app.buttons.get("MenuToggle").interactable)
    await sleep(100)
    checkLayout(app)
    check(app.buttons.get("Shape_Heart").getSceneObject().enabled === false, "the phrases replace the shapes row in Text mode")
    app.setMenuOpen(false)

    const before = app.pieces.length
    const cu = app.level.centreU
    await hand.pinchAt(app.wallInteractable, app.wallPoint(cu + 3, 40))
    await sleep(100)
    check(app.pieces.length === before + 1, "a pinch places the words")
    const t = app.pieces[app.pieces.length - 1] as NeonText
    check(t instanceof NeonText && t.text === "Happy Birthday" && t.kind === "neon", "it is neon text reading Happy Birthday")
    check(t.gradient.name === "Bloody Mary", "it uses the picked gradient")
    checkRenderedAt((t.root.getChild(1).getComponent("Component.RenderMeshVisual") as RenderMeshVisual), "neon lettering")
    check(t.widthOnWall > 100 && t.widthOnWall < 200, `it is wall-sized (${t.widthOnWall.toFixed(0)} cm wide)`)
    check(t.strokes.every((s) => s.every((p) => offWall(app, p) < 1.6)), "every letter lies on the wall")
    check(app.level.isCentred(t.points), "placed 3 cm off, it clicks onto the centre line")
    check(t.lengthCm > t.widthOnWall * 1.5, `its length is the tube in the letters (${t.lengthCm.toFixed(0)} cm)`)
    check(t.tagText.indexOf("Happy Birthday") >= 0, `tag reads "${t.tagText}"`)

    // it is neon you would buy
    app.setShoppingOpen(true)
    await sleep(100)
    check(Math.abs(app.neonTotalMetres - t.tagMetres) < 0.051, `shopping list counts the words (${app.neonTotalMetres} m)`)
    app.setShoppingOpen(false)

    // with the lights off it chases like any neon
    app.setLightsOff(true)
    await sleep(400)
    check(t.effectiveStyle(true) === "chase", "the words chase with the lights off")
    app.setLightsOff(false)
  }
}
