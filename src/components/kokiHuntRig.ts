import * as THREE from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export type Tile = { origin: string; density: string; gain: string; bump: number }

// ワールド座標で投影すると歩くたびに模様が滑るため、変形前の表面で投影する。
export function textureSurface(
  mat: THREE.MeshStandardMaterial,
  atlas: THREE.Texture,
  { origin, density, gain, bump }: Tile,
  fabric = false,
) {
  mat.bumpMap = atlas
  mat.bumpScale = bump
  mat.customProgramCacheKey = () => [mat.name, origin, density, gain, fabric].join('/')
  mat.onBeforeCompile = (shader) => {
    const vars = 'varying vec3 restPoint; varying vec3 restNormal;\n'
    shader.vertexShader =
      vars +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      restPoint=position;
      restNormal=normal;
    `,
      )
    shader.fragmentShader =
      vars +
      shader.fragmentShader
        .replace(
          '#include <bumpmap_pars_fragment>',
          `
      #include <bumpmap_pars_fragment>
      vec3 skinTile(vec2 uv) {
        vec2 mirrorUv=1.-abs(mod(uv,2.)-1.);
        vec2 coord=vec2(${origin})+.008+.484*mirrorUv;
        return textureGrad(bumpMap,coord,.484*dFdx(uv),.484*dFdy(uv)).rgb;
      }
    `,
        )
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      vec3 weights = pow(abs(restNormal),vec3(5.0));
      weights /= max(.001,dot(weights,vec3(1.)));
      vec3 p=restPoint*${density}+.041*sin(restPoint.zxy*3.4+restPoint*2.1);
      vec3 texel=skinTile(p.zy)*weights.x+skinTile(p.xz)*weights.y+skinTile(p.xy)*weights.z;
      float relief=dot(texel,vec3(.27,.61,.12));
      ${fabric ? `diffuseColor.rgb*=pow(clamp(relief*${gain},.43,1.6),1.24);` : `diffuseColor.rgb*=pow(max(vec3(.18),mix(vec3(relief),texel,.55)*${gain}),vec3(1.52));`}
    `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor+${fabric ? `(.98-relief*${gain})*.19` : '.073-.48*relief'},.35,.94);
    `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
      normal=perturbNormalArb(-vViewPosition,normal,bumpScale*vec2(dFdx(relief),dFdy(relief)),faceDirection);
    `,
        )
  }
}

// 一覧と戦闘で同じ骨格を共有するとポーズや破棄のタイミングが干渉するため、ファイルだけを再利用する。
const files = new Map<string, Promise<ArrayBuffer>>()
function loadFile(url: string) {
  const cached = files.get(url)
  if (cached) return cached
  const pending = fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error('Hunt model ' + response.status)
      return response.arrayBuffer()
    })
    .catch((error) => {
      files.delete(url)
      throw error
    })
  files.set(url, pending)
  return pending
}

export async function loadRig(
  url: string,
  texture: string,
  prepare: (mat: THREE.MeshStandardMaterial, atlas: THREE.Texture | null) => void,
) {
  const [{ scene: root }, atlas] = await Promise.all([
    loadFile(url).then((data) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '')),
    typeof Image === 'undefined' ? null : new THREE.TextureLoader().loadAsync(texture),
  ])
  const joints: THREE.Bone[] = []
  root.traverse((node) => {
    if (node instanceof THREE.Bone) joints.push(node)
    if (!(node instanceof THREE.SkinnedMesh)) return
    node.castShadow = node.receiveShadow = true
    node.frustumCulled = false
    node.normalizeSkinWeights()
    const mat: THREE.MeshStandardMaterial = node.material
    prepare(mat, atlas)
  })
  const joint = (name: string) => {
    const bone = joints.find((j) => j.name === name)
    if (!bone) throw new Error('Missing joint ' + name)
    return bone
  }
  return { root, joints, joint }
}

// 回転角を直接補間すると、回避で一周した後に逆回転してしまう。
export function poseBlend(joints: THREE.Object3D[]) {
  const previous = joints.map((joint) => ({ joint, position: joint.position.clone(), orientation: joint.quaternion.clone() }))
  let last: number | undefined
  return (time: number, rate: number) => {
    const dt = last === undefined || time < last ? Infinity : time - last
    last = time
    const t = 1 - Math.exp(-rate * dt)
    for (const { joint, position, orientation } of previous) {
      joint.position.copy(position.lerp(joint.position, t))
      joint.quaternion.copy(orientation.slerp(joint.quaternion, t))
    }
  }
}

export function clearScene(scene: THREE.Object3D) {
  const materials = new Set<THREE.Material>()
  const geometries = new Set<THREE.BufferGeometry>()
  scene.traverse((node) => {
    if (node instanceof THREE.Mesh || node instanceof THREE.Points) {
      geometries.add(node.geometry)
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material)
    }
    if (node instanceof THREE.DirectionalLight) node.shadow.dispose()
    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose()
    if (node instanceof THREE.InstancedMesh) node.dispose()
  })
  geometries.forEach((geometry) => geometry.dispose())
  const textures = new Set<THREE.Texture>()
  materials.forEach((material) => {
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value)
    material.dispose()
  })
  if (scene instanceof THREE.Scene) scene.environment?.dispose()
  textures.forEach((texture) => texture.dispose())
}
