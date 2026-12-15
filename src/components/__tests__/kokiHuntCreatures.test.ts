import { describe, expect, it } from 'vitest'
import { Mesh, BufferGeometry, SkinnedMesh, Vector3 } from 'three'
import { makeMonster, poseMonster } from '../kokiHuntMonster'
import jacket from '../../assets/hunt/look-115.glb?url&inline'
import striped from '../../assets/hunt/look-162.glb?url&inline'
import denim from '../../assets/hunt/look-500.glb?url&inline'
import shirt from '../../assets/hunt/look-339.glb?url&inline'
import cinder from '../../assets/hunt/cinder.glb?url&inline'
import gale from '../../assets/hunt/gale.glb?url&inline'
import { makeHunter, poseHunter } from '../kokiHuntCreatures'
import { act, createBattle, HUNTS, SWEEP_TIME, tickBattle } from '../../lib/kokiHunt'
import { PLAYER_LOOKS } from '../../lib/kokiHuntLooks'

const still = { x: 0, y: 0 }

describe('狩猟中のポーズ', () => {
  const looks: Record<number, string> = { 115: jacket, 162: striped, 339: shirt, 500: denim }
  it.each(PLAYER_LOOKS)('出勤服 #$no の裾と足首は走りに合わせて動き、回避中も全身の頂点が骨格に追従する', async (look) => {
    const player = await makeHunter(look, looks[look.no])
    const battle = createBattle(HUNTS[0])
    poseHunter(player, battle, 0, 0)
    const hem = player.hem.quaternion.clone()
    const foot = player.legs[0].foot.quaternion.clone()
    battle.elapsed = 0.15
    poseHunter(player, battle, 1.3, 1)
    expect(player.hem.quaternion.angleTo(hem)).toBeGreaterThan(0.02)
    expect(player.legs[0].foot.quaternion.angleTo(foot)).toBeGreaterThan(0.12)
    const roll = act(battle, 'dodge', still)
    roll.elapsed += 0.15
    roll.dodgeTimer *= 0.5
    poseHunter(player, roll, 1, 0)
    player.root.updateMatrixWorld(true)
    const point = new Vector3()
    const fabrics = new Set<string>()
    player.root.traverse((node) => {
      if (!(node instanceof SkinnedMesh)) return
      fabrics.add(node.material.name)
      for (let i = 0; i < node.geometry.attributes.position.count; i += 127) {
        node.getVertexPosition(i, point)
        expect(point.length()).toBeLessThan(3)
      }
    })
    expect(fabrics.has(look.no === 115 ? 'leather' : 'denim')).toBe(true)
  })

  it('強撃・回避の入力直後には姿勢が飛ばず、時間を進めると動き始める', async () => {
    const player = await makeHunter(PLAYER_LOOKS[1], shirt)
    for (const action of ['heavy', 'dodge'] as const) {
      const battle = createBattle(HUNTS[0])
      poseHunter(player, battle, 0, 0)
      const previous = player.body.quaternion.clone()
      const start = act(battle, action, still)
      poseHunter(player, start, 0, 0)
      expect(player.body.quaternion.angleTo(previous)).toBeCloseTo(0)
      poseHunter(player, tickBattle(start, still, 0.04), 0, 0)
      expect(player.body.quaternion.angleTo(previous)).toBeGreaterThan(0)
    }
  })

  it.each(HUNTS)('$name は各部が骨格に追従し、攻撃の予兆で顎と翼を開く', async (hunt) => {
    const monster = await makeMonster(hunt.id, hunt.id === 'cinder' ? cinder : gale)
    const battle = createBattle(hunt)
    const galeMode = hunt.id === 'gale'
    expect(monster.legs).toHaveLength(galeMode ? 2 : 4)
    expect(monster.wings).toHaveLength(galeMode ? 2 : 0)
    poseMonster(monster, battle)
    const jaw = monster.jaw.rotation.x
    const elevation = monster.wings[1]?.arm.rotation.z
    battle.phase = 'windup'
    battle.phaseTimer = 0.08
    battle.elapsed = 0.55
    poseMonster(monster, battle)
    expect(monster.jaw.rotation.x).toBeGreaterThan(jaw + 0.25)
    if (galeMode) expect(monster.wings[1].arm.rotation.z).toBeGreaterThan(elevation + 0.25)
    monster.root.updateMatrixWorld(true)
    const point = new Vector3()
    let skinCount = 0
    monster.root.traverse((mesh) => {
      if (!(mesh instanceof SkinnedMesh)) return
      skinCount++
      const positions = mesh.geometry.getAttribute('position')
      for (let i = 0; i < positions.count; i += 97) {
        mesh.getVertexPosition(i, point)
        expect(point.lengthSq()).toBeLessThan(100)
      }
    })
    expect(skinCount).toBeGreaterThan(0)
  })

  it.each(HUNTS)('$name は体を斜めに構えたときも頭をハンターに向け、発見直後に姿勢が飛ばない', async (hunt) => {
    const monster = await makeMonster(hunt.id, hunt.id === 'cinder' ? cinder : gale)
    const battle = createBattle(hunt)
    poseMonster(monster, battle)
    const body = monster.body.quaternion.clone()
    const forward = new Vector3(0, 0, 1)
    const facing = (rotation: typeof body) => forward.angleTo(forward.clone().applyQuaternion(rotation))
    expect(facing(body)).toBeGreaterThan(0.3)
    expect(facing(monster.head.getWorldQuaternion(body.clone()))).toBeLessThan(facing(body))
    battle.engaged = true
    battle.elapsed = 1 / 60
    poseMonster(monster, battle)
    expect(monster.body.quaternion.angleTo(body)).toBeLessThan(0.16)
  })

  it.each(HUNTS)('$name は攻撃開始時に顎を開いたまま動き出す', async (hunt) => {
    const monster = await makeMonster(hunt.id, hunt.id === 'cinder' ? cinder : gale)
    const battle = createBattle(hunt)
    battle.engaged = true
    battle.phase = 'windup'
    battle.phaseTimer = 0.001
    poseMonster(monster, battle)
    const jaw = monster.jaw.rotation.x
    poseMonster(monster, tickBattle(battle, still, 1 / 60))
    expect(monster.jaw.rotation.x).toBeCloseTo(jaw, 2)
  })

  it.each(HUNTS)('$name は回転攻撃で一周し、復帰時に逆回転しない', async (hunt) => {
    const monster = await makeMonster(hunt.id, hunt.id === 'cinder' ? cinder : gale)
    const battle = createBattle(hunt)
    battle.phase = 'strike'
    battle.pattern = 'sweep'
    let angle = 0
    for (let i = 0; i <= 30; i++) {
      const prev = monster.body.quaternion.clone()
      battle.elapsed = i / 60
      battle.phaseTimer = SWEEP_TIME - battle.elapsed
      if (battle.phaseTimer <= 0) {
        battle.phase = 'recover'
        battle.phaseTimer = hunt.recovery - (battle.elapsed - SWEEP_TIME)
      }
      poseMonster(monster, battle)
      const delta = monster.body.quaternion.angleTo(prev)
      expect(delta).toBeLessThan(0.8)
      angle += delta
    }
    expect(angle).toBeGreaterThan(6)
    expect(angle).toBeLessThan(7.2)
    monster.root.traverse((mesh) => {
      if (!(mesh instanceof Mesh && mesh.geometry instanceof BufferGeometry)) return
      for (const name of Object.keys(mesh.geometry.attributes)) {
        expect(mesh.geometry.getAttribute(name).array.every(Number.isFinite)).toBe(true)
      }
    })
  })
})
