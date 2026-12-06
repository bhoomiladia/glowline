import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {AimInteractor, check, checkLayout, press, waitForApp} from "./GlowlineTestKit"

/** Extra (design note): a big readable menu that toggles on and off and gets out of the way after a choice. */
@component
export class XMenuToggle extends Scenario {
  async run(_config?: ScenarioConfig): Promise<void> {
    const app = await waitForApp()
    const hand = new AimInteractor()
    check(app.menuOpen && app.palette.isEnabledInHierarchy, "menu is open at start")
    checkLayout(app)

    check(!app.dock.isEnabledInHierarchy, "the dock is out of the way while the menu is open")
    await press(app, hand, "MenuClose")
    check(!app.menuOpen && !app.palette.isEnabledInHierarchy, "X closes the menu")
    check(app.dock.isEnabledInHierarchy, "the Menu button shows once the menu is closed")
    await press(app, hand, "MenuToggle")
    check(app.menuOpen && app.palette.isEnabledInHierarchy, "Menu button shows it again")

    await press(app, hand, "Style_Chase")
    await sleep(100)
    check(!app.menuOpen, "menu closes after choosing a style, freeing the wall")
    check(app.hintText.enabled, "a hint says what the next pinch does")
    await press(app, hand, "Mode_Hang")
    check(!app.menuOpen && app.mode === "hang", "menu closes after choosing a mode")
  }
}
