import * as THREE from 'three'
import type { Field, HuntId } from '../lib/kokiHunt'

export const GROUND_SCALE = 0.046
const TAU = Math.PI * 2

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function groundHeight(x: number, z: number) {
  return 0.19 * Math.sin(x * 0.28) * Math.cos(z * 0.38) + 0.07 * Math.sin(z * 0.82 + x * 0.37)
}

export function groundPosition(point: { x: number; y: number }, field: Field) {
  return { x: (point.x - field.width / 2) * GROUND_SCALE, z: (point.y - field.height / 2) * GROUND_SCALE }
}

export async function loadLandscape(id: HuntId) {
  const place = id === 'cinder' ? 'lilienstein' : 'alps_field'
  const [sky, light, earth, soilNormal, stone, rockNormal] = await Promise.all(
    [place, place + '_light', 'forest_floor_diff', 'forest_floor_nor_gl', 'mossy_rock_diff', 'mossy_rock_nor_gl'].map(async (name) => {
      const image = new Image()
      image.src = import.meta.env.BASE_URL + 'game/hunt/' + name + '.webp'
      await image.decode()
      return image
    }),
  )
  return { sky, light, earth, soilNormal, stone, rockNormal }
}

export type Landscape = Awaited<ReturnType<typeof loadLandscape>>

function texture(image: HTMLImageElement, repeat = 1, normal = false) {
  const map = new THREE.Texture(image)
  if (!normal) map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.setScalar(repeat)
  map.anisotropy = repeat > 1 ? 4 : 1
  map.needsUpdate = true
  return map
}

function makeSky(scene: THREE.Scene, landscape: Landscape, warm: boolean) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(330, 64, 40),
    new THREE.MeshBasicMaterial({
      map: texture(landscape.sky),
      side: THREE.BackSide,
      depthWrite: false,
      color: warm ? 0xffe4c4 : 0xf5fcff,
      fog: false,
      toneMapped: false,
    }),
  )
  sky.rotation.y = warm ? 0.06 : 0.61
  sky.scale.y = warm ? 0.72 : 0.52
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(114, 114),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { tint: { value: new THREE.Color(warm ? 0xffb360 : 0xd5ecff) } },
      vertexShader: `
        varying vec2 offset;
        void main(){
          offset=uv-.5;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        uniform vec3 tint;
        varying vec2 offset;
        void main(){
          float r=length(offset);
          float falloff=.26*exp(-11.*r)+.43*exp(-59.*r)+1.-smoothstep(.012,.028,r);
          gl_FragColor=vec4(tint,falloff*(1.-smoothstep(.35,.5,r)));
        }`,
    }),
  )
  halo.position.set(0.81, warm ? 0.39 : 0.91, -0.58).setLength(99)
  halo.lookAt(0, 0, 0)
  sky.add(halo)
  scene.add(sky)
  // 背景用の大きな画像をそのまま環境光に使うと、反射用の中間バッファも肥大化する。
  scene.environment = texture(landscape.light)
  scene.environment.mapping = THREE.EquirectangularReflectionMapping
  scene.environmentRotation.y = sky.rotation.y
  scene.environmentIntensity = warm ? 0.62 : 0.78
  return sky
}

function rockGeometry(detail: number) {
  const geometry = new THREE.SphereGeometry(1, detail, Math.round(detail * 0.68))
  const v = geometry.getAttribute('position')
  const colors = []
  for (let i = 0; i < v.count; i++) {
    const x = v.getX(i),
      y = v.getY(i),
      z = v.getZ(i)
    const noise = Math.sin(8 * x + 3 * y + z) * Math.cos(5 * z - 4 * y) + 0.45 * Math.sin(13 * x - 17 * z + 19 * y)
    const stratum = 0.08 * Math.sin(y * 15 + x * 3 + z)
    const radius = 1 + noise * 0.135 + stratum
    const ry = Math.tanh(y * 1.5) * 0.96 + 0.12 * x - 0.1 * z + 0.06 * noise
    v.setXYZ(i, x * radius, ry, z * radius)
    const shade = 0.62 + 0.38 * ry + 0.1 * noise
    colors.push(shade, shade, shade)
  }
  geometry.computeVertexNormals()
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  return geometry
}

type Instance = [x: number, y: number, z: number, w: number, h: number, d: number, color: number, rotation?: number]

function scatter(scene: THREE.Scene, geometry: THREE.BufferGeometry, items: Instance[], shadows = false) {
  const material = new THREE.MeshStandardMaterial({
    flatShading: false,
    roughness: 0.95,
    side: THREE.DoubleSide,
    vertexColors: !!geometry.getAttribute('color'),
  })
  const mesh = new THREE.InstancedMesh(geometry, material, items.length)
  const transform = new THREE.Object3D()
  items.forEach(([x, y, z, w, h, d, color, angle], i) => {
    transform.position.set(x, y, z)
    transform.scale.set(w, h, d)
    transform.rotation.y = angle ?? i * 2.4
    transform.updateMatrix()
    mesh.setMatrixAt(i, transform.matrix)
    mesh.setColorAt(i, new THREE.Color(color))
  })
  mesh.receiveShadow = true
  mesh.castShadow = shadows
  scene.add(mesh)
  return material
}

function blades() {
  const p = [],
    c = [],
    ix = []
  for (let i = 0; i < 4; i++) {
    const a = i * 2.4,
      x = Math.cos(a),
      z = Math.sin(a),
      h = 0.45 + 0.42 * Math.sin(i * 58) ** 2
    const start = p.length / 3
    for (let j = 0; j <= 2; j++) {
      const f = j * 0.5,
        bend = 0.06 + 0.27 * f * f,
        w = 0.022 * (1 - f * 0.95)
      p.push(x * bend - z * w, h * f, z * bend + x * w, x * bend + z * w, h * f, z * bend - x * w)
      c.push(0.24 + f, 0.22 + f, 0.14 + f * 0.81, 0.24 + f, 0.22 + f, 0.14 + f * 0.81)
      const k = start + 2 * j
      if (j) ix.push(k - 2, k - 1, k, k, k - 1, k + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(c, 3))
  geometry.setIndex(ix)
  geometry.computeVertexNormals()
  return geometry
}

function wildflowers() {
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  function triangle(a: number[], b: number[], c: number[], light: number) {
    const i = vertices.length / 3
    vertices.push(...a, ...b, ...c)
    indices.push(i, i + 1, i + 2)
    colors.push(0.48, 0.32, 0.1, light, light, light, light, light, light)
  }
  for (let i = 0; i < 7; i++) {
    const a = (TAU * i) / 7,
      x = Math.sin(a),
      z = Math.cos(a),
      y = 0.37 + Math.cos(a) * 0.4
    const center = [0, -0.13, 0],
      tip = [x, y, z]
    const l = [x * 0.61 - z * 0.32, y * 0.72, z * 0.61 + x * 0.32],
      r = [x * 0.61 + z * 0.32, y * 0.72, z * 0.61 - x * 0.32]
    triangle(center, l, tip, 1.28)
    triangle(center, tip, r, 1.02)
  }
  triangle([0, -5, 0], [-0.05, 0, 0], [0.05, 0, 0], 0.26)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

// 枝単位で葉の輪郭を焼き込み、林全体が何百万枚もの独立した葉にならないようにする。
function boughTexture(random: () => number, pine: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  function sprig(x: number, y: number, a: number, length: number, depth: number) {
    const cos = Math.cos(a),
      sin = Math.sin(a)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + length * cos, y + length * sin)
    ctx.lineWidth = depth * 2 + 0.7
    ctx.strokeStyle = '#594c38'
    ctx.stroke()
    const n = depth > 0 ? 8 : 13
    for (let i = 0; i < n; i++) {
      const f = 0.02 + (0.96 * (i + random())) / n
      const u = x + cos * length * f,
        v = y + sin * length * f
      for (const side of [-1, 1]) {
        if (random() < 0.16) continue
        const angle = a + side * (0.38 + random() * 0.98)
        if (depth) {
          sprig(u, v, angle, length * (0.15 + 0.34 * (1 - f)) * (0.45 + random() * 0.95), depth - 1)
        } else {
          const light = 44 + random() * 46
          ctx.fillStyle = 'hsl(54 18% ' + light + '%)'
          ctx.beginPath()
          ctx.ellipse(
            u + random() * 6,
            v + random() * 5,
            pine ? 6 + random() * 6 : 3 + random() * 6,
            pine ? 1.2 : 2 + random() * 3,
            angle,
            0,
            TAU,
          )
          ctx.fill()
        }
      }
    }
  }
  sprig(252, 508, -Math.PI / 2, 445, 2)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

function canopy(scene: THREE.Scene, items: Instance[], pine: boolean, random: () => number, clock: { value: number }) {
  if (!items.length) return
  const p = [],
    uv = [],
    ix = [],
    normals = []
  const count = pine ? 56 : 60
  for (let i = 0; i < count; i++) {
    const t = i / count,
      a = i * 2.4 + random() * 0.6
    const x = Math.sin(a),
      z = Math.cos(a)
    const reach = (pine ? 0.34 * (1 - t) ** 0.72 + 0.038 : 0.21 + 0.12 * Math.sin(t * Math.PI)) * (0.64 + random() * 0.58)
    const base = pine ? 0.09 + t * 0.88 : 0.33 + t * 0.41
    const tip = base + (pine ? -0.04 + 0.16 * t + 0.11 * random() : 0.08 + 0.12 * t + 0.24 * random())
    const w = reach * (pine ? 0.6 : 0.77)
    const k = p.length / 3
    for (const side of [-1, 1]) {
      p.push(
        -side * w * 0.34 * z,
        base,
        side * w * 0.34 * x,
        x * reach - side * w * z,
        tip + side * w * (random() - 0.5),
        z * reach + side * w * x,
      )
      uv.push(side < 0 ? 0 : 1, 0, side < 0 ? 0 : 1, 1)
      normals.push(x, 0.35, z, x, 0.88, z)
    }
    ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(ix)
  const leaves = scatter(scene, geometry, items)
  leaves.map = boughTexture(random, pine)
  leaves.alphaTest = 0.46
  leaves.alphaToCoverage = false
  leaves.onBeforeCompile = (shader) => {
    shader.uniforms.clock = clock
    shader.vertexShader =
      'uniform float clock;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      transformed.x+=.008*uv.y*sin(clock*1.4+instanceMatrix[3].x+position.y*4.);
    `,
      )
  }
}

// 布の根元は支柱に固定し、裾と風下だけを揺らす。
function standards(scene: THREE.Scene, warm: boolean, clock: { value: number }, X: number, Z: number) {
  const poles: Instance[] = [],
    caps: Instance[] = [],
    flags: Instance[] = []
  const positions: [number, number][] = []
  for (const horizontal of [true, false]) {
    const half = horizontal ? X : Z
    const count = Math.ceil(half / 10)
    for (let i = 0; i < count; i++) {
      const along = half * ((2 * i + 1) / count - 1)
      positions.push(horizontal ? [along, Z + 0.8] : [X + 0.8, along])
    }
  }
  for (const side of [-1, 1]) {
    for (const [x, z] of positions) {
      const h = groundHeight(x * side, z * side)
      poles.push([x * side, h + 2.42, z * side, 0.07, 5.38, 0.07, 0x59341b])
      caps.push([x * side, h + 5.18, z * side, 0.12, 0.24, 0.12, 0xeab658])
      flags.push([x * side, h + 4.96, z * side, 1, 1, 1, warm ? 0x882e16 : 0x20455c, 0.35])
    }
  }
  scatter(scene, new THREE.CylinderGeometry(0.7, 1, 1, 8), poles, true)
  scatter(scene, new THREE.OctahedronGeometry(1), caps)
  const fabric = new THREE.PlaneGeometry(2.45, 1.26, 18, 10)
  fabric.translate(1.22, -0.63, 0)
  const v = fabric.getAttribute('position')
  const colors = []
  for (let i = 0; i < v.count; i++) {
    const u = v.getX(i) / 2.45,
      y = Math.abs(v.getY(i) + 0.63)
    v.setX(i, v.getX(i) - (0.62 - y) * u ** 4)
    colors.push(...(y > 0.49 || Math.abs(Math.abs(u - 0.35) * 2.2 + y - 0.39) < 0.075 ? (warm ? [1.9, 12, 19] : [22, 4, 1.65]) : [1, 1, 1]))
  }
  fabric.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const material = scatter(scene, fabric, flags)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.clock = clock
    shader.vertexShader =
      'uniform float clock;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      float wave=clock*4.1-position.x*3.9+instanceMatrix[3].z+position.y*.45;
      transformed.z+=position.x*.185*sin(wave);
      transformed.y+=position.x*(.085*cos(wave)-.09);
    `,
      )
  }
}

export function makeWorld(scene: THREE.Scene, id: HuntId, mobile: boolean, landscape: Landscape, field: Field) {
  const X = (field.width * GROUND_SCALE) / 2
  const Z = (field.height * GROUND_SCALE) / 2
  const warm = id === 'cinder'
  const random = seeded(warm ? 118512 : 78115)
  const pick = (colors: number[]) => colors[Math.floor(random() * colors.length)]
  const sky = makeSky(scene, landscape, warm)
  const clock = { value: 0 }
  scene.fog = new THREE.Fog(warm ? 0x8d7860 : 0x9ab4c2, Math.min(X / 2, 30), 2 * Math.hypot(X, Z) + 50)
  scene.add(new THREE.HemisphereLight(0xe1edff, warm ? 0x936663 : 0x658381, 1.04))
  const sun = new THREE.DirectionalLight(warm ? 0xffc385 : 0xffedcd, 3.5)
  const sunOffset = new THREE.Vector3(25, warm ? 16 : 31, -34)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
  Object.assign(sun.shadow.camera, { left: -33, right: 33, top: 27, bottom: -27, near: 1, far: 98 })
  sun.shadow.normalBias = 0.035
  sun.shadow.bias = -0.00025
  sun.shadow.radius = 2
  const rim = new THREE.DirectionalLight(0xffedd5, 1.62)
  rim.position.set(-4, 6, 15)
  scene.add(sun, sun.target, rim)

  const earth = new THREE.Color(warm ? 0xfff3dd : 0xe7eff0)
  const moss = new THREE.Color(warm ? 0x999754 : 0x6f995a)
  const grassiness = (x: number, z: number) =>
    0.45 + 0.29 * Math.sin(x * 0.64 + z * 0.37) + 0.23 * Math.cos(x * 0.34 - z * 0.76) + 0.11 * Math.sin(x * 1.9 + z * 2)
  const edge = (x: number, z: number) => Math.max(Math.abs(x) - X, Math.abs(z) - Z)
  function terrain(x: number, z: number) {
    const d = Math.max(0, edge(x, z) - 1)
    const noise =
      0.65 * Math.sin(x * 0.21 + z * 0.1) +
      0.47 * Math.cos(x * 0.23 - z * 0.31) +
      0.19 * Math.sin(x * 0.72 + z * 0.45) +
      0.09 * Math.cos(x * 2.1 - z * 1.33)
    return groundHeight(x, z) + Math.min(d * 0.15, 2.2) * (1 + noise * 0.46)
  }
  const width = 2 * X + 64
  const depth = 2 * Z + 64
  const spacing = mobile ? 1 : 0.75
  const ground = new THREE.PlaneGeometry(width, depth, Math.ceil(width / spacing), Math.ceil(depth / spacing))
  ground.rotateX(-Math.PI / 2)
  const vertices = ground.getAttribute('position')
  const colors = new Float32Array(vertices.count * 3)
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i),
      z = vertices.getZ(i)
    const outside = Math.max(0, edge(x, z) - 1)
    vertices.setY(i, terrain(x, z))
    earth
      .clone()
      .lerp(moss, THREE.MathUtils.smoothstep(grassiness(x, z) + 0.14 * random() + outside, 0.24, 0.93))
      .multiplyScalar(0.8 + 0.32 * random())
      .toArray(colors, i * 3)
  }
  ground.computeVertexNormals()
  ground.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  const map = texture(landscape.earth, width / 4.33)
  const normalMap = texture(landscape.soilNormal, width / 4.33, true)
  normalMap.repeat.y = map.repeat.y = depth / 4.33
  const floor = new THREE.Mesh(
    ground,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map,
      normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
    }),
  )
  floor.receiveShadow = true
  scene.add(floor)

  const rocks: Instance[] = [],
    cliffs: Instance[] = [],
    trunks: Instance[] = [],
    leaves: Instance[] = [],
    pines: Instance[] = []
  const grass: Instance[] = [],
    flowers: Instance[] = []
  const stone = warm ? [0xeec4a5, 0xffdbb7, 0xcbb4a9, 0xe6b38c] : [0xbac1cc, 0xc7d4df, 0xcad2c8]
  for (let i = 0; i < (width * depth) / 24; i++) {
    const x = (random() - 0.5) * (width - 8),
      z = (random() - 0.5) * (depth - 8),
      d = edge(x, z)
    if (d < 14) continue
    const base = terrain(x, z)
    if (i % 4 === 0) {
      const r = 1.6 + random() * 3.8
      const h = 1.1 + random() ** 2 * (warm ? 6 : 3)
      cliffs.push([x, base - 0.8, z, r, h, r * 0.9, pick(stone)])
    } else {
      if (warm && i % 5 !== 1) continue
      if (!warm && Math.sin(x * 0.29 + z * 0.18) < 0.63) continue
      const h = 1.8 + random() ** 1.4 * (warm ? 5 : 6)
      const r = 0.011 * h
      trunks.push([x, base + h * 0.39 - 1, z, r, h * 0.85 + 2, r, 0x473832])
      if (warm && i % 3 === 1) leaves.push([x, base - 0.4, z, h, h, h, pick([0x855730, 0x967239, 0xa4a15f, 0x8f7332])])
      else pines.push([x, base - 0.25, z, h, h, h, pick([0x314735, 0x455539, 0x345344, 0x496452])])
    }
  }
  const scale = (X + Z) / 40
  for (let i = 0; i < 1350 * scale; i++) {
    const x = (random() - 0.5) * (2 * X + 15),
      z = (random() - 0.5) * (2 * Z + 15)
    const d = edge(x, z)
    const r = d > 1 ? 0.2 + random() ** 2 * 0.94 : 0.025 + random() ** 4 * 0.24
    const group = r > 0.48 ? cliffs : rocks
    group.push([x, terrain(x, z) - r * 0.19, z, r, r * (d > 1 ? 0.94 : 0.43), r * 0.74, pick(stone)])
  }
  for (const [items, detail, repeat] of [
    [cliffs, 17, 2],
    [rocks, 6, 1],
  ] as const) {
    const mat = scatter(scene, rockGeometry(detail), items, true)
    mat.map = texture(landscape.stone, repeat)
    mat.normalMap = texture(landscape.rockNormal, repeat, true)
  }
  scatter(scene, new THREE.CylinderGeometry(0.38, 1, 1, 9), trunks, true)
  canopy(scene, leaves, false, random, clock)
  canopy(scene, pines, true, random, clock)

  for (let i = 0; i < (mobile ? 7800 : 13000) * scale; i++) {
    const x = (random() - 0.5) * (2 * X + 11),
      z = (random() - 0.5) * (2 * Z + 11)
    const fringe = edge(x, z) > -0.8
    const patch = grassiness(x, z)
    if (!fringe && patch < random() * 0.92) continue
    const size = (0.18 + random() * 0.51) * (fringe ? 1.65 : patch)
    const y = terrain(x, z) - 0.022
    const tint = warm ? pick([0x998348, 0xe0c28b, 0x74743d, 0x857348]) : pick([0x699043, 0xb9b864, 0x798d44, 0x668c40])
    grass.push([x, y, z, size, size, size, tint])
    if (i % 10 === 0 && patch > 0.68) {
      const r = 0.029 + random() * 0.046
      flowers.push([x, y + size * 0.58, z, r, size * 0.12, r, warm ? pick([0xff6221, 0xffec9a]) : pick([0xe2dbff, 0x8882ff, 0xffd951])])
    }
  }
  scatter(scene, wildflowers(), flowers)
  const turf = scatter(scene, blades(), grass)
  standards(scene, warm, clock, X, Z)
  turf.onBeforeCompile = (shader) => {
    shader.uniforms.clock = clock
    shader.vertexShader =
      'uniform float clock;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      transformed.x+=position.y*position.y*.25*sin(clock*2.4+instanceMatrix[3].x+instanceMatrix[3].z*.65);
    `,
      )
  }
  const dust = new THREE.BufferGeometry()
  const flecks = new Float32Array(Math.ceil((X + 4) * (Z + 4) * 0.8) * 3)
  for (let i = 0; i < flecks.length; i += 3) {
    flecks[i] = (random() - 0.5) * (2 * X + 8)
    flecks[i + 1] = 0.23 + random() ** 2 * 8
    flecks[i + 2] = (random() - 0.5) * (2 * Z + 8)
  }
  dust.setAttribute('position', new THREE.BufferAttribute(flecks, 3))
  const haze = new THREE.Points(
    dust,
    new THREE.PointsMaterial({
      color: warm ? 0xffcb63 : 0xc8fffc,
      size: 0.034,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  haze.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      diffuseColor.a*=1.-smoothstep(.16,.5,length(gl_PointCoord-.5));
      diffuseColor.a*=1.-smoothstep(22.,50.,vFogDepth);
    `,
    )
  }
  scene.add(haze)
  for (const mesh of scene.children) {
    if (!(mesh instanceof THREE.InstancedMesh) || mesh.material === turf) continue
    const mat = mesh.material as THREE.MeshStandardMaterial
    const before = mat.onBeforeCompile
    const key = mat.customProgramCacheKey()
    mat.customProgramCacheKey = () => key + '/fade'
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `
        #include <clipping_planes_fragment>
        if (vViewPosition.z<3.4 && fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))>smoothstep(1.7,3.4,vViewPosition.z)) discard;
      `,
      )
    }
  }
  return (time: number, camera: THREE.Camera, player: THREE.Vector3) => {
    sun.target.position.set(player.x, 0, player.z)
    sun.position.copy(sunOffset).add(sun.target.position)
    sky.position.copy(camera.position)
    clock.value = time
    haze.position.set(Math.sin(time * 0.44) * 2, 0.2 * Math.cos(time * 1.25), Math.cos(time * 0.52) * 1.5)
  }
}
