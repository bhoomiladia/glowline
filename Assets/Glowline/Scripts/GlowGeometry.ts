/**
 * Pure geometry helpers for Glowline: stroke smoothing, tube meshes, sagging strings.
 * All units are centimeters.
 */

/** Intersects a ray with a plane. Returns null when parallel or behind the ray start. */
export function rayPlane(origin: vec3, dir: vec3, planePoint: vec3, planeNormal: vec3): vec3 | null {
  const denom = dir.dot(planeNormal)
  if (Math.abs(denom) < 1e-5) return null
  const t = planePoint.sub(origin).dot(planeNormal) / denom
  if (t < 0) return null
  return origin.add(dir.uniformScale(t))
}

/** Total length of a polyline. */
export function polylineLength(points: vec3[]): number {
  let len = 0
  for (let i = 1; i < points.length; i++) len += points[i].distance(points[i - 1])
  return len
}

/** Shortest distance from p to segment ab. */
export function distanceToSegment(p: vec3, a: vec3, b: vec3): number {
  const ab = b.sub(a)
  const lenSq = ab.dot(ab)
  if (lenSq < 1e-8) return p.distance(a)
  const t = Math.max(0, Math.min(1, p.sub(a).dot(ab) / lenSq))
  return p.distance(a.add(ab.uniformScale(t)))
}

/** Shortest distance from p to a polyline. */
export function distanceToPolyline(p: vec3, points: vec3[]): number {
  if (points.length === 0) return Number.MAX_VALUE
  if (points.length === 1) return p.distance(points[0])
  let best = Number.MAX_VALUE
  for (let i = 1; i < points.length; i++) {
    best = Math.min(best, distanceToSegment(p, points[i - 1], points[i]))
  }
  return best
}

/** Chaikin corner cutting, keeping the end points. Smooths jitter from fast drags. */
export function chaikin(points: vec3[], iterations: number): vec3[] {
  let pts = points
  for (let it = 0; it < iterations; it++) {
    if (pts.length < 3) return pts
    const out: vec3[] = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      out.push(vec3.lerp(a, b, 0.25))
      out.push(vec3.lerp(a, b, 0.75))
    }
    out.push(pts[pts.length - 1])
    pts = out
  }
  return pts
}

/** Resamples a polyline to evenly spaced points (spacing in cm). */
export function resample(points: vec3[], spacing: number): vec3[] {
  if (points.length < 2) return points.slice()
  const out: vec3[] = [points[0]]
  let carry = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const seg = a.distance(b)
    let d = spacing - carry
    while (d <= seg) {
      out.push(vec3.lerp(a, b, d / seg))
      d += spacing
    }
    carry = seg - (d - spacing)
  }
  const last = points[points.length - 1]
  if (out[out.length - 1].distance(last) > spacing * 0.25) out.push(last)
  else out[out.length - 1] = last
  return out
}

/**
 * Point on a hanging string between a and b. Uses a parabola, which is visually
 * indistinguishable from a catenary at these sags. `down` is the wall's down direction.
 */
export function sagPoint(a: vec3, b: vec3, sag: number, down: vec3, t: number): vec3 {
  return vec3.lerp(a, b, t).add(down.uniformScale(sag * 4 * t * (1 - t)))
}

/** Natural sag depth for a string spanning `span` cm. */
export function naturalSag(span: number): number {
  return Math.max(3, span * 0.12)
}

/** Dense polyline of a hanging string. */
export function sagCurve(a: vec3, b: vec3, sag: number, down: vec3, segments: number): vec3[] {
  const pts: vec3[] = []
  for (let i = 0; i <= segments; i++) pts.push(sagPoint(a, b, sag, down, i / segments))
  return pts
}

/** Rounds a length in cm up to the next 0.1 m, the way you would buy it. */
export function metresForTag(lengthCm: number): number {
  return Math.ceil(lengthCm / 10 - 1e-6) / 10
}

export function formatMetres(m: number): string {
  return m.toFixed(1) + " m"
}

/**
 * Builds a tube mesh around a polyline.
 * `normalHint` is the wall normal: tubes are built in a frame that keeps them flat to the wall.
 * texture0.x carries the normalized arc length so effects can use it.
 */
export function buildTubeMesh(points: vec3[], radius: number, sides: number, normalHint: vec3): RenderMesh {
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16

  const pts = points.length === 1 ? [points[0], points[0].add(new vec3(0.01, 0, 0))] : points
  const total = Math.max(polylineLength(pts), 1e-4)
  let run = 0
  const verts: number[] = []
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) run += pts[i].distance(pts[i - 1])
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let tangent = next.sub(prev)
    if (tangent.length < 1e-5) tangent = new vec3(1, 0, 0)
    tangent = tangent.normalize()
    let side = tangent.cross(normalHint)
    if (side.length < 1e-5) side = tangent.cross(vec3.up())
    side = side.normalize()
    const up = side.cross(tangent).normalize()
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2
      const n = side.uniformScale(Math.cos(ang)).add(up.uniformScale(Math.sin(ang)))
      const p = pts[i].add(n.uniformScale(radius))
      verts.push(p.x, p.y, p.z, n.x, n.y, n.z, run / total, s / sides)
    }
  }
  builder.appendVerticesInterleaved(verts)

  const idx: number[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const a = i * sides + s
      const b = i * sides + ((s + 1) % sides)
      const c = (i + 1) * sides + s
      const d = (i + 1) * sides + ((s + 1) % sides)
      idx.push(a, c, b, b, c, d)
    }
  }
  builder.appendIndices(idx)
  builder.updateMesh()
  return builder.getMesh()
}

/** Point at a given distance along a polyline. */
export function pointAtDistance(points: vec3[], dist: number): vec3 {
  if (points.length === 0) return vec3.zero()
  let remaining = dist
  for (let i = 1; i < points.length; i++) {
    const seg = points[i].distance(points[i - 1])
    if (remaining <= seg) return vec3.lerp(points[i - 1], points[i], seg > 0 ? remaining / seg : 0)
    remaining -= seg
  }
  return points[points.length - 1]
}

/** Largest turning angle (degrees) between consecutive segments; a smoothness measure. */
export function maxTurnDegrees(points: vec3[]): number {
  let worst = 0
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i].sub(points[i - 1])
    const b = points[i + 1].sub(points[i])
    if (a.length < 1e-4 || b.length < 1e-4) continue
    const cos = Math.max(-1, Math.min(1, a.normalize().dot(b.normalize())))
    worst = Math.max(worst, (Math.acos(cos) * 180) / Math.PI)
  }
  return worst
}

// ------------------------------------------------------------ solid 3D meshes

function newBuilder(): MeshBuilder {
  const builder = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3, normalized: true},
    {name: "texture0", components: 2},
  ])
  builder.topology = MeshTopology.Triangles
  builder.indexType = MeshIndexType.UInt16
  return builder
}

/** Baked light term for the unlit glow shader: 0 = shadow side, 1 = facing the light. */
export function lightTerm(n: vec3, lightDir: vec3): number {
  return Math.max(0, Math.min(1, 0.5 + 0.5 * n.dot(lightDir)))
}

/**
 * UV sphere. texture0.x runs top (0) to bottom (1) so a gradient sweeps down the sphere;
 * texture0.y is the baked light term.
 */
export function buildSphereMesh(center: vec3, radius: number, lightDir: vec3, up: vec3, right: vec3, rings = 16, segs = 24): RenderMesh {
  const builder = newBuilder()
  const fwd = right.cross(up).normalize()
  const verts: number[] = []
  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * Math.PI
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * Math.PI * 2
      const n = up
        .uniformScale(Math.cos(phi))
        .add(right.uniformScale(Math.sin(phi) * Math.cos(th)))
        .add(fwd.uniformScale(Math.sin(phi) * Math.sin(th)))
      const p = center.add(n.uniformScale(radius))
      verts.push(p.x, p.y, p.z, n.x, n.y, n.z, r / rings, lightTerm(n, lightDir))
    }
  }
  builder.appendVerticesInterleaved(verts)
  const idx: number[] = []
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * (segs + 1) + s
      const b = a + segs + 1
      idx.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  builder.appendIndices(idx)
  builder.updateMesh()
  return builder.getMesh()
}

/** Unit quad in the XY plane facing +Z, centred, size x size; uv 0..1. */
export function buildQuadMesh(size: number): RenderMesh {
  const builder = newBuilder()
  const h = size / 2
  builder.appendVerticesInterleaved([
    -h, -h, 0, 0, 0, 1, 0, 0,
    h, -h, 0, 0, 0, 1, 1, 0,
    h, h, 0, 0, 0, 1, 1, 1,
    -h, h, 0, 0, 0, 1, 0, 1,
  ])
  builder.appendIndices([0, 1, 2, 0, 2, 3])
  builder.updateMesh()
  return builder.getMesh()
}

/** Axis-aligned box centred at `c` (local space); texture0 = (x across, baked light). */
export function buildBoxMesh(c: vec3, size: vec3, lightDir: vec3): RenderMesh {
  const builder = newBuilder()
  const h = size.uniformScale(0.5)
  const faces: [vec3, vec3, vec3][] = [
    [new vec3(0, 0, 1), new vec3(1, 0, 0), new vec3(0, 1, 0)],
    [new vec3(0, 0, -1), new vec3(-1, 0, 0), new vec3(0, 1, 0)],
    [new vec3(1, 0, 0), new vec3(0, 0, -1), new vec3(0, 1, 0)],
    [new vec3(-1, 0, 0), new vec3(0, 0, 1), new vec3(0, 1, 0)],
    [new vec3(0, 1, 0), new vec3(1, 0, 0), new vec3(0, 0, -1)],
    [new vec3(0, -1, 0), new vec3(1, 0, 0), new vec3(0, 0, 1)],
  ]
  const verts: number[] = []
  const idx: number[] = []
  faces.forEach(([n, u, v], f) => {
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]
    for (const [a, b] of corners) {
      const p = c
        .add(new vec3(n.x * h.x, n.y * h.y, n.z * h.z))
        .add(new vec3(u.x * h.x * a, u.y * h.y * a, u.z * h.z * a))
        .add(new vec3(v.x * h.x * b, v.y * h.y * b, v.z * h.z * b))
      verts.push(p.x, p.y, p.z, n.x, n.y, n.z, (a + 1) / 2, lightTerm(n, lightDir))
    }
    const o = f * 4
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3)
  })
  builder.appendVerticesInterleaved(verts)
  builder.appendIndices(idx)
  builder.updateMesh()
  return builder.getMesh()
}

/**
 * Extrudes a closed 2D outline (star-shaped around its centre) into a solid slab.
 * `outline` and `center` are world points on the back plane; `normal` points out of the wall.
 * texture0.x = diagonal gradient position, texture0.y = baked light.
 */
export function buildExtrudedMesh(
  center: vec3,
  outline: vec3[],
  normal: vec3,
  depth: number,
  lightDir: vec3,
  gradientAxis: vec3,
  halfSpan: number,
): RenderMesh {
  const builder = newBuilder()
  const verts: number[] = []
  const idx: number[] = []
  const gu = (p: vec3) => 0.5 + p.sub(center).dot(gradientAxis) / (2 * halfSpan)
  const push = (p: vec3, n: vec3) => {
    verts.push(p.x, p.y, p.z, n.x, n.y, n.z, gu(p), lightTerm(n, lightDir))
    return verts.length / 8 - 1
  }
  const front = normal.uniformScale(depth)
  const n = outline.length
  // front face: fan from the centre
  const cf = push(center.add(front), normal)
  const frontRing = outline.map((p) => push(p.add(front), normal))
  for (let i = 0; i < n; i++) idx.push(cf, frontRing[i], frontRing[(i + 1) % n])
  // side walls
  for (let i = 0; i < n; i++) {
    const a = outline[i]
    const b = outline[(i + 1) % n]
    let sn = b.sub(a).cross(normal)
    if (sn.length < 1e-6) continue
    sn = sn.normalize()
    if (sn.dot(a.sub(center)) < 0) sn = sn.uniformScale(-1)
    const i0 = push(a, sn)
    const i1 = push(b, sn)
    const i2 = push(b.add(front), sn)
    const i3 = push(a.add(front), sn)
    idx.push(i0, i1, i2, i0, i2, i3)
  }
  builder.appendVerticesInterleaved(verts)
  builder.appendIndices(idx)
  builder.updateMesh()
  return builder.getMesh()
}

export type ShapeKind = "heart" | "star" | "ring" | "orb"

/** Closed 2D outline (x right, y up) of a shape whose half-size is `r`. Last point != first. */
export function shapeOutline2D(kind: ShapeKind, r: number): vec2[] {
  const pts: vec2[] = []
  if (kind === "heart") {
    const n = 72
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2
      const x = 16 * Math.pow(Math.sin(t), 3)
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)
      pts.push(new vec2((x / 17) * r, ((y + 2.5) / 17) * r))
    }
  } else if (kind === "star") {
    const tips = 5
    for (let i = 0; i < tips * 2; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / tips
      const rr = i % 2 === 0 ? r : r * 0.45
      pts.push(new vec2(Math.cos(a) * rr, Math.sin(a) * rr))
    }
    // subdivide the edges so the chase spark and smoothing have points to work with
    const dense: vec2[] = []
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      for (let k = 0; k < 6; k++) dense.push(new vec2(a.x + ((b.x - a.x) * k) / 6, a.y + ((b.y - a.y) * k) / 6))
    }
    return dense
  } else {
    const n = 64
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      pts.push(new vec2(Math.cos(a) * r, Math.sin(a) * r))
    }
  }
  return pts
}

/** Rounded rectangle outline (local XY), closed by repeating the first point. */
export function roundedRect(w: number, h: number, radius: number, z: number, cy = 0): vec3[] {
  const pts: vec3[] = []
  const hx = w / 2 - radius
  const hy = h / 2 - radius
  const corners = [
    [hx, hy, 0],
    [-hx, hy, 90],
    [-hx, -hy, 180],
    [hx, -hy, 270],
  ]
  for (const [cx, cyy, start] of corners) {
    for (let k = 0; k <= 6; k++) {
      const a = ((start + (k * 90) / 6) * Math.PI) / 180
      pts.push(new vec3(cx + Math.cos(a) * radius, cy + cyy + Math.sin(a) * radius, z))
    }
  }
  pts.push(pts[0])
  return pts
}

// ------------------------------------------------------------ light on the wall

/**
 * Soft round light splats lying in the wall plane along a polyline: the light a neon tube throws
 * on the wall. Splats sit every 0.3 x halfSize; each is a square 2 x halfSize across whose uv picks
 * one cell of a `steps`-wide atlas (see spillAtlas), so the colour follows the gradient.
 */
export function buildWallSplats(points: vec3[], halfSize: number, right: vec3, up: vec3, steps: number): RenderMesh {
  const builder = newBuilder()
  const n = right.cross(up).normalize()
  const r = right.normalize().uniformScale(halfSize)
  const u = up.normalize().uniformScale(halfSize)
  const total = polylineLength(points)
  const spacing = Math.max(0.5, halfSize * 0.3)
  const count = Math.max(1, Math.round(total / spacing) + 1)
  const v: number[] = []
  const idx: number[] = []
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0
    const c = points.length > 1 ? pointAtDistance(points, t * total) : points[0]
    const cell = Math.min(steps - 1, Math.round(t * (steps - 1)))
    const u0 = cell / steps
    const u1 = (cell + 1) / steps
    const corners: [vec3, number, number][] = [
      [c.sub(r).sub(u), u0, 0],
      [c.add(r).sub(u), u1, 0],
      [c.add(r).add(u), u1, 1],
      [c.sub(r).add(u), u0, 1],
    ]
    for (const [p, a, b] of corners) v.push(p.x, p.y, p.z, n.x, n.y, n.z, a, b)
    const o = i * 4
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3)
  }
  builder.appendVerticesInterleaved(v)
  builder.appendIndices(idx)
  builder.updateMesh()
  return builder.getMesh()
}

/** Square lying in the wall plane, centred at `c`, 2·halfSize across; uv 0..1. */
export function buildWallQuad(c: vec3, right: vec3, up: vec3, halfSize: number): RenderMesh {
  const builder = newBuilder()
  const n = right.cross(up).normalize()
  const r = right.uniformScale(halfSize)
  const u = up.uniformScale(halfSize)
  const corners: [vec3, number, number][] = [
    [c.sub(r).sub(u), 0, 0],
    [c.add(r).sub(u), 1, 0],
    [c.add(r).add(u), 1, 1],
    [c.sub(r).add(u), 0, 1],
  ]
  const v: number[] = []
  for (const [p, a, b] of corners) v.push(p.x, p.y, p.z, n.x, n.y, n.z, a, b)
  builder.appendVerticesInterleaved(v)
  builder.appendIndices([0, 1, 2, 0, 2, 3])
  builder.updateMesh()
  return builder.getMesh()
}
