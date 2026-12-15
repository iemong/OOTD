export function turnToward(yaw: number, target: number, amount: number) {
  const delta = target - yaw
  return yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * amount
}

export function huntCamera(initialYaw: number) {
  let yaw = initialYaw,
    pitch = 0.21,
    zoom = 0,
    locked = true
  let goal = yaw,
    targetPitch = pitch,
    targetZoom = zoom
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
  return {
    get yaw() {
      return yaw
    },
    get pitch() {
      return pitch
    },
    get zoom() {
      return zoom
    },
    get locked() {
      return locked
    },
    orbit(horizontal: number, vertical: number) {
      locked = false
      goal -= horizontal
      targetPitch = clamp(targetPitch + vertical, -0.08, 1.03)
    },
    dolly(amount: number) {
      targetZoom = clamp(targetZoom + amount, -1, 2.4)
    },
    toggle() {
      locked = !locked
      if (locked) targetPitch = 0.21
      else goal = yaw
    },
    update(bearing: number, distance: number, dt: number) {
      pitch += (targetPitch - pitch) * (1 - Math.exp(-dt * 22))
      zoom += (targetZoom - zoom) * (1 - Math.exp(-dt * 14))
      if (locked) {
        if (distance > 1.25) yaw = turnToward(yaw, bearing, 1 - Math.exp(-dt * 7))
        goal = yaw
      } else yaw += (goal - yaw) * (1 - Math.exp(-dt * 25))
    },
  }
}
