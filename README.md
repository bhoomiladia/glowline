# Glowline

**Glowline is a Snap Spectacles Lens for planning party decorations at real size.** You write neon words on your wall, draw freehand neon, hang fairy lights and add glowing shapes. Then you switch the lights off to see the result, and Glowline gives you a shopping list with the exact metres of neon and lights to buy.

---

## Why glasses?
On a phone you see your room through a small window. On Spectacles you see the design at full size, exactly where it would hang, and you can walk around it: from the bed, from the door, from anywhere. The display is additive, so light is the one thing that looks truly real on it. Glowline is built entirely around light.

## What you can do

| | |
|---|---|
| ![Menu](docs/menu.jpg) | **Write.** Pick a colour, then tap a phrase (*Happy Birthday*, *Welcome Home*, *Love you*, *Let's Party*). It's written in neon across the wall at real size. |
| ![Draw](docs/draw.jpg) | **Draw.** Pinch and drag to draw freehand neon. Strokes are smoothed and drawn as a 1.5 cm tube. |
| ![Lights](docs/lights.jpg) | **Hang.** Pick two points and a string of fairy lights hangs between them with a natural sag, one bulb every 10 cm. A **level guide** helps you hang it straight, and Glowline **warns you** if the string dips below 1.8 m. |
| ![Shapes](docs/shapes.jpg) | **Shapes and styles.** Add hearts, stars, rings and orbs, and drag a shape's dot to resize it. Recolour any piece from 6 gradients, and animate pieces with **Twinkle**, **Chase** or **Breathe**. |
| ![Lights off](docs/lights-off.jpg) | **Lights off.** The room dims and the menu hides, so only your design glows. |
| ![Shopping list](docs/shopping.jpg) | **Shopping list.** Totals of neon (metres and pieces) and fairy lights (metres, strings and bulbs). The totals match each piece's length tag. |

You can also **move** any piece, **delete** a piece by dragging it to the trash, and **pin** the menu to the wall or let it follow you.

## How to run it
1. Install **Lens Studio 5.25** or later, and **[Git LFS](https://git-lfs.com)**. The project's assets and packages are stored in LFS.
2. Clone the repo, then open `Base Template.esproj` in Lens Studio.
3. In the **Preview** panel, choose **Interactive Preview**:
   - Click to pinch.
   - Move with **WASD**; go down and up with **Q** and **E**.
   - Look around by right-dragging, or by holding Shift.
4. To run on a device, use **Preview Lens** on a paired pair of Spectacles.

> The preview uses a stand-in wall: a 3 m × 2.5 m wall in a furnished bedroom, 1.5 m in front of you. Pieces attach to this wall. On a device, the same pieces would attach to the walls the Spectacles detect.

## Tests (LEAF)
Each done-criterion has a [LEAF](https://developers.snap.com/spectacles) scenario that drives the Lens in preview through the Interaction Kit. Open the **LEAF** panel in Lens Studio to run them.

| Scenario | Checks |
|---|---|
| `c1_draw_neon` | Pinch-dragging draws a smooth neon line that stays where it was drawn. |
| `c2_hang_lights` | Two pinches hang a sagging string of bulbs. |
| `c3_style_animates` | Twinkle, Chase and Breathe animate the chosen piece. |
| `c4_lights_off` | Lights off dims the room and hides the menu, and Lights on restores both. |
| `c5_shopping_list` | The shopping-list totals match the length tags. |
| `x_neon_text`, `x_shapes_gradients`, `x_resize_shapes`, `x_move_pieces`, `x_delete_to_trash`, `x_level_guide`, `x_menu_toggle` | The extra features. |

## Project layout
```
Assets/Glowline/
  Scripts/    GlowlineApp (menu, modes, input), GlowPieces (neon strokes, lights, shapes),
              GlowText (neon phrases), GlowLevel (level guide), GlowGeometry, GlowColors,
              GlowDemoRoom (the stand-in bedroom)
  Tests/      LEAF scenarios
  Materials/  additive glow and gradient materials
Packages/     Spectacles Interaction Kit, UI Kit, LEAF (and Icons and Motion, which UI Kit needs)
```

## Built with
Lens Studio 5.25 · TypeScript · Spectacles Interaction Kit · Spectacles UI Kit · LEAF
