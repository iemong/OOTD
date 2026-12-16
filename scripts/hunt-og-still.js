// Fashion Monster Hunter の OGP に敷く静止画（1200x630）を、ゲーム本体の3Dモデルと狩場から撮る。
// WebGL が要るのでブラウザで動かす。`pnpm dev` を開いたページのコンソールで
//   (await import('/scripts/hunt-og-still.js')).shoot()
// を実行すると hunt-og-still.webp が落ちてくるので、scripts/assets/ に置いて `pnpm og:games hunt` で仕上げる。
import * as THREE from 'three'
import { createBattle, HUNTS } from '/src/lib/kokiHunt.ts'
import { PLAYER_LOOKS } from '/src/lib/kokiHuntLooks.ts'
import { makeHunter, poseHunter } from '/src/components/kokiHuntCreatures.ts'
import { makeMonster, poseMonster } from '/src/components/kokiHuntMonster.ts'
import { groundHeight, loadLandscape, makeWorld } from '/src/components/kokiHuntWorld3d.ts'

const W = 1200
const H = 630

// 薄明翼の牙の前で、イエローシャツの koki が刀を構える。左側はロゴのために空けておく。
export async function render() {
  const hunt = HUNTS.find((h) => h.id === 'gale')
  const look = PLAYER_LOOKS.find((l) => l.no === 339)
  const [landscape, hunter, monster] = await Promise.all([loadLandscape(hunt.id), makeHunter(look), makeMonster(hunt.id)])

  const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(2)
  renderer.setSize(W, H, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.95
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  const battle = { ...createBattle(hunt), elapsed: 1.85, engaged: true, phase: 'windup', phaseTimer: 0.12 }
  const updateWorld = makeWorld(scene, hunt.id, false, landscape, battle.field)
  scene.add(hunter.root, monster.root)
  // 翼の暗がりに刀と横顔が沈まないよう、手前から当てる
  const key = new THREE.SpotLight(0xffd9a0, 150, 14, 0.5, 0.7)
  key.position.set(-5.6, 3.4, 13.2)
  key.target.position.set(-3, 1.7, 8)
  scene.add(key, key.target)
  hunter.blade.traverse((node) => {
    if (node.isMesh && node.material.metalness > 0.6) node.material.emissive.setHex(0xa39c8c)
  })
  const place = (actor, x, z, yaw) => {
    actor.root.position.set(x, groundHeight(x, z), z)
    actor.root.rotation.y = yaw
  }
  place(monster, 5.2, -14.2, -0.45)
  place(hunter, -3.4, 8.2, 2.2)

  poseMonster(monster, battle)
  poseHunter(hunter, { ...battle, attack: 'slash', combo: 2, playerTimer: 0.2 }, 0, 0)

  const camera = new THREE.PerspectiveCamera(46, W / H, 0.08, 350)
  camera.position.set(-3.6, 0.75, 13.6)
  camera.lookAt(-4.3, 4, 0)
  camera.updateMatrixWorld()
  updateWorld(battle.elapsed, camera, hunter.root.position)
  renderer.render(scene, camera)

  const still = document.createElement('canvas')
  still.width = W
  still.height = H
  const ctx = still.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(renderer.domElement, 0, 0, W, H)
  renderer.dispose()
  renderer.forceContextLoss()
  return still.toDataURL('image/webp', 0.95)
}

export async function shoot() {
  const link = document.createElement('a')
  link.href = await render()
  link.download = 'hunt-og-still.webp'
  link.click()
}
