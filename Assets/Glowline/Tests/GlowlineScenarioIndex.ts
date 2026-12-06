import {scenariosIndex, ScenarioIndexEntry} from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import {ScenarioMetadata} from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import {C1DrawNeon} from "./C1DrawNeon"
import {C2HangLights} from "./C2HangLights"
import {C3StyleAnimates} from "./C3StyleAnimates"
import {C4LightsOff} from "./C4LightsOff"
import {C5ShoppingList} from "./C5ShoppingList"
import {XDeleteToTrash} from "./XDeleteToTrash"
import {XMenuToggle} from "./XMenuToggle"
import {XShapesGradients} from "./XShapesGradients"
import {XMovePieces} from "./XMovePieces"
import {XResizeShapes} from "./XResizeShapes"
import {XLevelGuide} from "./XLevelGuide"
import {XNeonText} from "./XNeonText"

type TN = ScenarioMetadata["typename"]

/** Registers one LEAF scenario per Glowline done criterion. */
@component
export class GlowlineScenarioIndex extends BaseScriptComponent {
  @scenariosIndex
  static index: ScenarioIndexEntry[] = [
    {id: "c1_draw_neon", typename: C1DrawNeon.getTypeName() as TN},
    {id: "c2_hang_lights", typename: C2HangLights.getTypeName() as TN},
    {
      id: "c3_style_animates",
      typename: C3StyleAnimates.getTypeName() as TN,
      parameters: {style: {type: "enum", default: "all", options: ["all", "twinkle", "chase", "breathe"]}},
    },
    {id: "c4_lights_off", typename: C4LightsOff.getTypeName() as TN},
    {id: "c5_shopping_list", typename: C5ShoppingList.getTypeName() as TN},
    {id: "x_delete_to_trash", typename: XDeleteToTrash.getTypeName() as TN},
    {id: "x_menu_toggle", typename: XMenuToggle.getTypeName() as TN},
    {id: "x_shapes_gradients", typename: XShapesGradients.getTypeName() as TN},
    {id: "x_move_pieces", typename: XMovePieces.getTypeName() as TN},
    {id: "x_resize_shapes", typename: XResizeShapes.getTypeName() as TN},
    {id: "x_level_guide", typename: XLevelGuide.getTypeName() as TN},
    {id: "x_neon_text", typename: XNeonText.getTypeName() as TN},
  ]
}
