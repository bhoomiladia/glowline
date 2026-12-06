import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {LightString} from "../Scripts/GlowPieces"
import {LEVEL_SNAP_DEG} from "../Scripts/GlowLevel"
import {AimInteractor, check, drawStroke, hangString, press, waitForApp} from "./GlowlineTestKit"

/** A straight stroke across the wall at height v, from u0 to u1. */
function straight(app: {wallPoint(u: number, v: number): vec3}, u0: number, u1: number, v: number): vec3[] {
  const pts: vec3[] = []
  for (let i = 0; i <= 30; i++) pts.push(app.wallPoint(u0 + ((u1 - u0) * i) / 30, v))
  return pts
}

/**
 * Extra (level guide): strings snap level when nearly level, the aim reads its tilt, and
 * neon pieces report their offset from the wall's centre line and snap onto it when close.
 */
@component
export class XLevelGuide extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    const g = app.level

    // -- hang: the laser line appears after the first point; the aim reads tilt then "Level"
    await press(app, hand, "Mode_Hang")
    const a = app.wallPoint(-110, 60)
    await hand.pinchAt(app.wallInteractable, a)
    check(app.hangStart !== null, "first hang point picked")
    check(g.levelLineVisible, "a level line runs across the wall after the first point")
    await hand.hoverAt(app.wallInteractable, app.wallPoint(100, 90))
    check(g.readoutVisible && g.readoutText.indexOf("off level") > 0, `aiming high reads the tilt ("${g.readoutText}")`)
    await hand.endHover()
    await hand.hoverAt(app.wallInteractable, app.wallPoint(100, 63))
    check(g.readoutText.indexOf("Level") === 0, `aiming nearly level reads "Level" ("${g.readoutText}")`)
    await hand.endHover()

    // -- the second pinch, 3 cm high over 2.1 m (0.8 deg), snaps exactly level
    const before = app.pieces.length
    await hand.pinchAt(app.wallInteractable, app.wallPoint(100, 63))
    await sleep(100)
    check(app.pieces.length === before + 1, "a string was hung")
    const s = app.pieces[app.pieces.length - 1] as LightString
    const r = g.lastLevel
    check(r !== null && r.snapped, "a nearly level string snaps level")
    check(Math.abs(g.tilt(s.a, s.b)) < 0.05, `the hung string is level (${g.tilt(s.a, s.b).toFixed(2)} deg)`)
    check(!g.levelLineVisible, "the level line goes away once the string is hung")

    // -- a clearly sloped string is left as drawn
    const sloped = await hangString(app, hand, app.wallPoint(-110, 0), app.wallPoint(100, 30))
    const deg = g.tilt(sloped.a, sloped.b)
    check(Math.abs(deg) > LEVEL_SNAP_DEG && !g.lastLevel.snapped, `a sloped string stays sloped (${deg.toFixed(1)} deg)`)

    // -- draw: a piece drawn 3 cm right of centre stays where it was drawn and says so
    await press(app, hand, "Mode_Draw")
    const cu = g.centreU // the centre line: the wall's middle, or over the bed in the preview room
    const near = await drawStroke(app, hand, straight(app, cu - 37, cu + 43, -40))
    check(g.lastCentreOffset !== null && Math.abs(g.lastCentreOffset - 3) < 1.5, `offset read as ~3 cm (${g.lastCentreOffset?.toFixed(1)})`)
    check(!g.isCentred(near.points), "a freshly drawn piece is not moved")
    check(g.readoutText.indexOf("right of centre") > 0, `it reads its offset ("${g.readoutText}")`)

    // -- moving it close to the centre line clicks it onto the line
    const grab = app.wallPoint(cu + 3, -40)
    const drop: vec3[] = []
    for (let i = 0; i <= 6; i++) drop.push(app.wallPoint(cu + 3 - i * 0.3, -40 - i * 2))
    await hand.dragAlong(app.wallInteractable, [grab, ...drop], 600, 800)
    await sleep(100)
    check(g.isCentred(near.points), "a piece moved near the centre snaps onto it")
    check(g.readoutText.indexOf("Centred") === 0, `it reads "Centred" ("${g.readoutText}")`)

    // -- a piece well off centre is left where it was drawn, and says how far off it is
    const off = await drawStroke(app, hand, straight(app, cu - 100, cu - 40, -80))
    check(!g.isCentred(off.points), "an off-centre piece is not moved")
    check(g.readoutText.indexOf("left of centre") > 0, `it reads how far off it is ("${g.readoutText}")`)
    check(!g.centreLineVisible, "the centre line only shows while drawing")
  }
}
