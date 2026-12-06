import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {ShapePiece} from "../Scripts/GlowPieces"
import {
  AimInteractor,
  check,
  checkLayout,
  checkRenderedAt,
  drawStroke,
  handwritingPath,
  hangString,
  offWall,
  press,
  sample,
  waitForApp,
} from "./GlowlineTestKit"

function hasChild(so: SceneObject, name: string): boolean {
  for (let i = 0; i < so.getChildrenCount(); i++) if (so.getChild(i).name === name) return true
  return false
}

/**
 * Extras (design notes): gradient colours, realistic bulbs, 3D shapes, menu zoom and pin.
 */
@component
export class XShapesGradients extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()

    // -- gradients
    await press(app, hand, "Swatch_Lunada")
    check(app.currentGradient !== null && app.currentGradient.name === "Lunada", "Lunada gradient is picked")
    await press(app, hand, "Mode_Draw")
    const stroke = await drawStroke(app, hand, handwritingPath(app, -130, -50, 75, 0.5))
    check(stroke.gradient.name === "Lunada", "new neon uses the picked gradient")

    // -- realistic bulbs, coloured along the gradient
    await press(app, hand, "Mode_Hang")
    const s = await hangString(app, hand, app.wallPoint(10, 95), app.wallPoint(130, 95))
    check(s.gradient.name === "Lunada", "new string uses the picked gradient")
    const c0 = s.bulbColors[0]
    const c1 = s.bulbColors[s.bulbColors.length - 1]
    check(c0.distance(c1) > 0.3, "bulb colours step through the gradient along the string")
    const parts = ["Socket", "Glass", "Filament", "Glow"]
    check(s.bulbs.every((b) => parts.every((n) => hasChild(b, n))), "every bulb has a socket, glass, filament and glow")

    // -- 3D shapes: drag sets the size
    await press(app, hand, "Shape_Heart")
    check(app.mode === "shape" && app.currentShape === "heart", "Heart picks Shapes mode")
    const c = app.wallPoint(-70, -45)
    const right = app.wallPoint(1, 0).sub(app.wallPoint(0, 0))
    const path: vec3[] = []
    for (let i = 0; i <= 10; i++) path.push(c.add(right.uniformScale(2 * i)))
    let before = app.pieces.length
    await hand.dragAlong(app.wallInteractable, path, 600)
    await sleep(100)
    check(app.pieces.length === before + 1, "pinch-drag places a shape")
    const heart = app.pieces[app.pieces.length - 1] as ShapePiece
    check(heart.kind === "shape" && heart.shape === "heart", "it is a heart")
    check(Math.abs(heart.size - 20) < 3, `dragging 20 cm makes it 40 cm wide (half-size ${heart.size.toFixed(1)} cm)`)
    check(heart.fill !== null, "the heart has a solid 3D body")
    checkRenderedAt(heart.fill, "heart body")
    check(heart.points.every((p) => offWall(app, p) < heart.size * 0.2 + 2), "heart sits on the wall")
    check(heart.tagText.indexOf("Heart") === 0, `tag reads "${heart.tagText}"`)

    await press(app, hand, "Shape_Orb")
    before = app.pieces.length
    await hand.pinchAt(app.wallInteractable, app.wallPoint(70, -45))
    await sleep(100)
    check(app.pieces.length === before + 1, "a single pinch places an orb")
    const orb = app.pieces[app.pieces.length - 1] as ShapePiece
    check(orb.shape === "orb" && Math.abs(orb.size - 15) < 0.01, "a tap gives the default 30 cm orb")

    // -- styles work on shapes
    await press(app, hand, "Style_Breathe")
    await hand.pinchAt(app.wallInteractable, heart.center)
    check(heart.style === "breathe", "pinching the heart applies Breathe")
    const k = await sample(3.2, () => heart.intensity)
    check(Math.max(...k) - Math.min(...k) > 0.3, "the heart breathes")

    // -- menu zoom
    const s0 = app.palette.getTransform().getWorldScale().x
    await press(app, hand, "Zoom_In")
    const s1 = app.palette.getTransform().getWorldScale().x
    check(Math.abs(s1 / s0 - 1.2) < 0.01, `Zoom + makes the menu bigger (${s0.toFixed(2)} -> ${s1.toFixed(2)})`)
    await press(app, hand, "Zoom_Out")
    await press(app, hand, "Zoom_Out")
    const s2 = app.palette.getTransform().getWorldScale().x
    check(s2 < s0 - 0.05, `Zoom - makes it smaller (${s2.toFixed(2)})`)
    await press(app, hand, "Zoom_In")

    // -- pin: Follow -> Pinned -> On wall -> Follow
    check(app.pinMode === "follow", "menu follows by default")
    await press(app, hand, "MenuPin")
    check(app.pinMode === "pinned", "Pin pins the menu where it is")
    const pinnedAt = app.palette.getTransform().getWorldPosition()
    await sleep(500)
    check(app.palette.getTransform().getWorldPosition().distance(pinnedAt) < 0.01, "a pinned menu stays put")
    await press(app, hand, "MenuPin")
    check(app.pinMode === "wall", "Pin again puts the menu on the wall")
    const pal = app.palette.getTransform()
    check(offWall(app, pal.getWorldPosition()) < 6, "the menu hangs on the wall")
    check(pal.forward.dot(app.wallNormal) > 0.95, "and faces out of the wall")
    check(pal.getWorldScale().x > s0 * 1.5, "and is scaled up to read from 1.5 m")
    await press(app, hand, "Style_Twinkle")
    check(app.menuOpen, "a wall menu stays open after a choice")
    app.pending = null
    await press(app, hand, "MenuPin")
    check(app.pinMode === "follow", "Pin a third time: the menu follows again")
    checkLayout(app)

    // -- shopping list counts shapes
    await press(app, hand, "ShoppingList")
    check(app.shoppingText.text.indexOf("3D shapes: 2") >= 0, "shopping list counts the 3D shapes")
  }
}
