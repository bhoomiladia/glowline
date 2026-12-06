/**
 * Colour gradients (from gradient.page/ui-gradients) and the procedural textures that carry them.
 * Neon tubes map texture0.x to arc length, so a gradient texture sweeps colour along the tube.
 */

export interface Gradient {
  /** Source name (ui-gradients); also the swatch button id. */
  name: string
  /** Plain colour word shown to the user. */
  label: string
  stops: vec3[]
}

function hex(s: string): vec3 {
  const h = s.replace("#", "")
  const full = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h
  const n = parseInt(full, 16)
  return new vec3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

function g(name: string, label: string, ...stops: string[]): Gradient {
  return {name, label, stops: stops.map(hex)}
}

/** The 6 palette swatches. Warm Glow is the classic fairy-light white; the rest are cool neons. */
export const GRADIENTS: Gradient[] = [
  g("Warm Glow", "Warm white", "#FFE7B0", "#FFB347"),
  g("Bloody Mary", "Pink", "#FF512F", "#DD2476"),
  g("Intuitive Purple", "Purple", "#DA22FF", "#9733EE"),
  g("Lunada", "Blue", "#5433FF", "#20BDFF", "#A5FECB"),
  g("Ibtesam", "Aqua", "#00F5A0", "#00D9F5"),
  g("Rose Water", "Rose", "#E55D87", "#5FC3E4"),
]

export const DEFAULT_NEON = GRADIENTS[1]
export const DEFAULT_LIGHTS = GRADIENTS[0]

/** Colour at t (0..1) along a gradient. */
export function gradientAt(gr: Gradient, t: number): vec3 {
  const s = gr.stops
  if (s.length === 1) return s[0]
  const x = Math.max(0, Math.min(1, t)) * (s.length - 1)
  const i = Math.min(s.length - 2, Math.floor(x))
  return vec3.lerp(s[i], s[i + 1], x - i)
}

export function makeTexture(w: number, h: number, pixel: (x: number, y: number) => vec4): Texture {
  const tex = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm)
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = pixel(x, y)
      const o = (y * w + x) * 4
      data[o] = Math.round(Math.max(0, Math.min(1, c.x)) * 255)
      data[o + 1] = Math.round(Math.max(0, Math.min(1, c.y)) * 255)
      data[o + 2] = Math.round(Math.max(0, Math.min(1, c.z)) * 255)
      data[o + 3] = Math.round(Math.max(0, Math.min(1, c.w)) * 255)
    }
  }
  ;(tex.control as ProceduralTextureProvider).setPixels(0, 0, w, h, data)
  return tex
}

const flatCache = new Map<string, Texture>()
const shadedCache = new Map<string, Texture>()
let glowTex: Texture | null = null

/** 1-row texture: u = position along the gradient. Used by neon tubes and rims. */
export function gradientTexture(gr: Gradient): Texture {
  let t = flatCache.get(gr.name)
  if (t === undefined) {
    const w = 128
    t = makeTexture(w, 1, (x) => {
      const c = gradientAt(gr, x / (w - 1))
      return new vec4(c.x, c.y, c.z, 1)
    })
    flatCache.set(gr.name, t)
  }
  return t
}

/**
 * 2D texture for solid 3D shapes: u = gradient position, v = baked light (0 = shadow, 1 = lit).
 * The glow shader is unlit, so meshes put their own light term into texture0.y.
 */
export function shadedGradientTexture(gr: Gradient): Texture {
  let t = shadedCache.get(gr.name)
  if (t === undefined) {
    const w = 64
    const h = 16
    t = makeTexture(w, h, (x, y) => {
      const c = gradientAt(gr, x / (w - 1))
      const light = y / (h - 1)
      const k = 0.15 + 0.85 * light
      // a touch of white on the brightest side, like a highlight on frosted acrylic
      const spec = Math.pow(light, 8) * 0.3
      return new vec4(c.x * k + spec, c.y * k + spec, c.z * k + spec, 1)
    })
    shadedCache.set(gr.name, t)
  }
  return t
}

/** Soft radial falloff for bulb glow sprites: a bright core and a long soft bloom. */
export function glowTexture(): Texture {
  if (glowTex === null) {
    const n = 64
    glowTex = makeTexture(n, n, (x, y) => {
      const dx = (x + 0.5) / n - 0.5
      const dy = (y + 0.5) / n - 0.5
      const d = Math.sqrt(dx * dx + dy * dy) * 2
      const edge = Math.max(0, 1 - d)
      const v = 0.75 * Math.exp(-d * d * 14) + 0.35 * edge * edge
      // alpha follows the glow, so the sprite's corners are fully transparent
      return new vec4(v, v, v, Math.min(1, v * 1.5))
    })
  }
  return glowTex
}

let ringTex: Texture | null = null

/** Soft ring with a faint centre: the demo pinch cursor. */
export function ringTexture(): Texture {
  if (ringTex === null) {
    const n = 64
    ringTex = makeTexture(n, n, (x, y) => {
      const dx = (x + 0.5) / n - 0.5
      const dy = (y + 0.5) / n - 0.5
      const d = Math.sqrt(dx * dx + dy * dy) * 2
      const ring = Math.exp(-Math.pow((d - 0.72) / 0.09, 2))
      const dot = 0.35 * Math.exp(-Math.pow(d / 0.22, 2))
      const v = Math.min(1, ring + dot)
      return new vec4(v, v, v, v)
    })
  }
  return ringTex
}

const spillCache = new Map<string, Texture>()

/** Gradient steps in a spill atlas (one round glow per step, side by side). */
export const SPILL_STEPS = 16
/**
 * Splats overlap along a line, so each is scaled down until the overlapping sum is about 1.
 * Matches buildWallSplats' spacing of 0.3 x the splat's half-size.
 */
const SPLAT_NORM = 0.33

/**
 * Light a neon tube throws onto the wall: SPILL_STEPS soft round glows in a row, each tinted with
 * one step of the gradient. buildWallSplats lays them along the tube; overlapping round splats
 * give an even band with soft round ends and corners (a flat ribbon folds at sharp corners).
 */
export function spillAtlas(gr: Gradient): Texture {
  let t = spillCache.get(gr.name)
  if (t === undefined) {
    const cell = 32
    t = makeTexture(cell * SPILL_STEPS, cell, (x, y) => {
      const step = Math.floor(x / cell)
      const dx = (((x % cell) + 0.5) / cell) * 2 - 1
      const dy = ((y + 0.5) / cell) * 2 - 1
      const d2 = dx * dx + dy * dy
      const k = d2 >= 1 ? 0 : Math.exp(-d2 * 3.2) * Math.pow(1 - d2, 2) * SPLAT_NORM
      const c = gradientAt(gr, step / (SPILL_STEPS - 1))
      return new vec4(c.x * k, c.y * k, c.z * k, Math.min(1, k * 4))
    })
    spillCache.set(gr.name, t)
  }
  return t
}
