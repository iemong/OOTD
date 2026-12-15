import { describe, expect, it } from 'vitest'
import { act, cameraRelativeMove, createBattle, direction, HUNTS, joystickVector, tickBattle, type Battle } from '../kokiHunt'
import { decodeHash, encodeHash } from '../router'

const STILL = { x: 0, y: 0 }

function advance(battle: Battle, seconds: number) {
  for (let i = 0; i < Math.ceil(seconds * 60); i += 1) battle = tickBattle(battle, STILL, 1 / 60)
  return battle
}

describe('退勤ハント', () => {
  it('ゲームの直接リンクを復元できる', () => {
    expect(encodeHash(decodeHash('#/koki-hunt'))).toBe('/koki-hunt')
  })

  it('間合いの外では斬撃が届かず、攻撃にはスタミナを使う', () => {
    const battle = createBattle(HUNTS[0])
    const swing = act(battle, 'slash', STILL)
    expect(swing.stamina).toBeLessThan(battle.stamina)
    expect(advance(swing, 0.3).monsterHp).toBe(battle.monsterHp)
    expect(act({ ...battle, stamina: 0 }, 'heavy', STILL).attack).toBeNull()
  })

  it('煤角獣が突進の予兆に入ると、kokiが動いても向きを固定する', () => {
    const battle = createBattle(HUNTS[0])
    const near = { ...battle, player: { x: 380, y: 200 } }
    const warning = advance(near, 0.7)
    expect(warning.phase).toBe('windup')
    const sidestep = tickBattle(warning, { x: 0, y: 1 }, 0.04)
    expect(sidestep.aim).toEqual(warning.aim)
    expect(sidestep.player.y).toBeGreaterThan(warning.player.y)
  })

  it.each(HUNTS)('$nameは攻撃が一度だけ当たり、回避中のkokiはダメージを受けない', (hunt) => {
    const battle = createBattle(hunt)
    const threat: Battle = {
      ...battle,
      monster: { x: 250, y: 210 },
      player: { x: 280, y: 210 },
      aim: { x: 1, y: 0 },
      phase: 'strike',
      phaseTimer: 0.22,
    }
    expect(advance(threat, 0.25).hp).toBe(100 - hunt.damage)
    expect(advance(act(threat, 'dodge', { x: 0, y: 1 }), 0.25).hp).toBe(100)
  })

  it.each(HUNTS)('$nameの回復中は強撃の威力が上がり、HPが尽きるとクエストが終了する', (hunt) => {
    const battle = createBattle(hunt)
    const close: Battle = { ...battle, player: { x: 530, y: 280 }, phase: 'recover', phaseTimer: 1.3, monsterHp: 35 }
    expect(advance(act(close, 'heavy', STILL), 0.6).result).toBe('won')
    const danger: Battle = { ...close, monster: { ...close.player }, hp: 10, phase: 'strike', phaseTimer: 0.2 }
    expect(advance(danger, 0.25).result).toBe('lost')
  })

  it('モンスターから離れる方向を求める', () => {
    expect(direction({ x: 1, y: 1 }, { x: 4, y: 5 })).toEqual({ x: 0.6, y: 0.8 })
  })

  it('スティックは中心の遊びを無視し、斜めに倒しても最大速度を超えない', () => {
    expect(joystickVector({ x: 2, y: 1 }, 30)).toEqual(STILL)
    const diagonal = joystickVector({ x: 120, y: -160 }, 30)
    expect(diagonal).toEqual({ x: 0.6, y: -0.8 })
    const partial = joystickVector({ x: 16, y: 0 }, 30)
    const start = createBattle(HUNTS[0])
    const moving = tickBattle(start, partial, 0.1)
    expect(moving.player.x - start.player.x).toBeCloseTo(208 * partial.x * 0.1)
  })

  it('カメラが回ってもスティックの上と右が画面上の進行方向に対応する', () => {
    expect(cameraRelativeMove({ x: 0, y: -1 }, 0).y).toBeCloseTo(1)
    const turned = cameraRelativeMove({ x: 0.5, y: 0 }, Math.PI / 2)
    expect(turned.x).toBeCloseTo(0)
    expect(turned.y).toBeCloseTo(0.5)
  })

  it('命中後に斬撃をつなぐと三段目のダメージが増える', () => {
    const start = createBattle(HUNTS[0])
    const close: Battle = { ...start, player: { x: 530, y: 280 }, phase: 'recover', phaseTimer: 2 }
    const first = advance(act(close, 'slash', STILL), 0.3)
    const second = advance(act(first, 'slash', STILL), 0.3)
    const third = advance(act(second, 'slash', STILL), 0.3)
    expect(third.combo).toBe(3)
    expect(second.monsterHp - third.monsterHp).toBeGreaterThan(first.monsterHp - second.monsterHp)
  })

  it('接近するまでは狩場を見渡せ、一度発見されると距離を取っても追われる', () => {
    const start = createBattle(HUNTS[0])
    const idle = advance(start, 8)
    expect(idle.monster).toEqual(start.monster)
    const seen = advance({ ...idle, player: { x: 275, y: 200 } }, 0.04)
    expect(seen.engaged).toBe(true)
    const chased = advance({ ...seen, player: start.player }, 0.1)
    expect(chased.monster.x).toBeLessThan(seen.monster.x)
  })

  it('背後からの強撃は正面より大きなダメージを与える', () => {
    const exposed: Battle = { ...createBattle(HUNTS[0]), phase: 'recover', phaseTimer: 2, aim: { x: 1, y: 0 } }
    const from = (x: number) => advance(act({ ...exposed, player: { x, y: 200 } }, 'heavy', STILL), 0.6)
    expect(from(450).damage).toBeGreaterThan(from(620).damage)
  })

  it('突進を受けてもハンターが獣と一緒に端まで運ばれない', () => {
    const start: Battle = { ...createBattle(HUNTS[0]), player: { x: 620, y: 200 }, phase: 'strike', phaseTimer: 0.43, aim: { x: 1, y: 0 } }
    const after = advance(start, 0.5)
    expect(after.hp).toBe(77)
    expect(after.player).toEqual(start.player)
    expect(after.monster.x).toBeGreaterThan(after.player.x)
  })
})
