import * as THREE from 'three'

export type Grain = 'canvas' | 'steel'

// Small periodic tiles keep the surface relief stable as the camera moves.
// The same linear grayscale sample modulates diffuse color and bump height.
export function makeGrain(kind: Grain) {
  const size = 128
  const pixels = new Uint8Array(size * size * 4)
  const tau = Math.PI * 2
  let seed = 19
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size
      const cloud = Math.sin(tau * (u * 2 + v) + 1.5 * Math.cos(tau * v * 4)) * Math.cos(tau * (u - v * 3))
      const noise = 0.13 * random() + 0.09 * cloud + 0.048 * Math.sin(tau * (u * 13 + v * 7) + 2 * cloud)
      let light: number
      if (kind === 'steel') {
        light = 0.81 + 0.09 * Math.sin(44 * tau * u + 2 * cloud) + noise * 0.77
      } else {
        const weft = Math.cos(tau * 16 * v),
          warp = Math.sin(tau * 16 * u)
        light = 0.8 + noise * 0.58 + 0.095 * weft * warp + 0.04 * (weft + warp)
      }
      const k = (y * size + x) * 4
      pixels.fill(Math.round(Math.min(1, light) * 255), k, k + 3)
      pixels[k + 3] = 255
    }
  const texture = new THREE.DataTexture(pixels, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.setScalar(kind === 'canvas' ? 4 : 1)
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}
