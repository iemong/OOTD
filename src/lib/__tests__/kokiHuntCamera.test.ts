import { describe, expect, it } from 'vitest'
import { huntCamera } from '../kokiHuntCamera'
import { cameraRelativeMove } from '../kokiHunt'

describe('狩猟カメラ', () => {
  it('一周以上見回しても自由視点を保ち、画面の奥へ進める', () => {
    const camera = huntCamera(0)
    camera.orbit(2.5 * Math.PI, 0)
    for (let i = 0; i < 60; i++) camera.update(Math.PI, 10, 1 / 60)
    expect(camera.locked).toBe(false)
    expect(camera.yaw).toBeCloseTo(-2.5 * Math.PI)
    const move = cameraRelativeMove({ x: 0, y: -1 }, camera.yaw)
    expect(move.x).toBeCloseTo(-1)
    expect(move.y).toBeCloseTo(0)
  })

  it('ロックオンで境界をまたぐときは近い側から追従し、すれ違い中は反転しない', () => {
    const camera = huntCamera(Math.PI - 0.1)
    camera.orbit(0, 0.18)
    camera.toggle()
    camera.update(-Math.PI + 0.1, 0.2, 1)
    expect(camera.yaw).toBeCloseTo(Math.PI - 0.1)
    camera.update(-Math.PI + 0.1, 5, 1)
    expect(camera.yaw).toBeCloseTo(Math.PI + 0.1)
  })

  it('上下回転とズームは入力直後に飛ばず、同じ時間で同じ位置まで進む', () => {
    const simulate = (fps: number) => {
      const camera = huntCamera(0)
      camera.orbit(0, 0.4)
      camera.dolly(1)
      expect(camera.pitch).toBeCloseTo(0.21)
      expect(camera.zoom).toBe(0)
      for (let i = 0; i < fps / 10; i++) camera.update(0, 8, 1 / fps)
      expect(camera.pitch).toBeGreaterThan(0.21)
      expect(camera.zoom).toBeGreaterThan(0)
      expect(camera.zoom).toBeLessThan(1)
      return camera
    }
    const low = simulate(30),
      high = simulate(120)
    expect(low.pitch).toBeCloseTo(high.pitch, 6)
    expect(low.zoom).toBeCloseTo(high.zoom, 6)
  })

  it('極端な入力でもカメラが地面を向きすぎず、ズームしすぎない', () => {
    const camera = huntCamera(0)
    camera.orbit(0, 500)
    camera.dolly(-500)
    expect(camera.pitch).toBeLessThan(Math.PI / 2)
    expect(camera.zoom).toBeGreaterThan(-2)
    camera.orbit(0, -500)
    camera.dolly(500)
    expect(camera.pitch).toBeGreaterThan(-0.2)
    expect(camera.zoom).toBeLessThan(3)
  })
})
