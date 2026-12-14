import * as THREE from 'three'
import cinderUrl from '../assets/hunt/cinder.glb?url'
import galeUrl from '../assets/hunt/gale.glb?url'
import { CHARGE_TIME, SWEEP_TIME, type Battle, type HuntId } from '../lib/kokiHunt'
import hideUrl from '../assets/hunt/creature-hide.webp'
import { loadRig, poseBlend, textureSurface } from './kokiHuntRig'

function textureSkin(mat: THREE.MeshStandardMaterial, atlas: THREE.Texture, gale: boolean) {
  const horn = mat.name === 'bone'
  const membrane = mat.name === 'wing' || mat.name === 'mouth'
  const armor = mat.name === 'armor'
  const origin = horn ? '0.,0.' : membrane ? '.5,0.' : gale ? '.5,.5' : '0.,.5'
  const density = mat.name === 'mouth' ? '1.65' : horn ? '1.12' : membrane ? '.36' : armor ? '1.03' : '.62'
  const gain = horn ? '2.65' : membrane ? '3.16' : gale ? '3.89' : '4.18'
  textureSurface(mat, atlas, { origin, density, gain, bump: membrane ? 1.12 : horn ? 1.36 : 2.45 })
}

// 顎が動いても吐息の起点がずれないように頭骨のローカル座標で描画する。
function makeBreath(gale: boolean) {
  const geometry = new THREE.BufferGeometry()
  const seeds = Float32Array.from({ length: 3 * 86 }, (_, i) => ((Math.sin(i * 17.12) * 478.57) % 1) * 0.5 + 0.5)
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
  const clock = { value: 0 }
  const force = { value: 0 }
  const material = new THREE.ShaderMaterial({
    uniforms: { clock, force, frost: { value: gale } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float clock, force;
      uniform bool frost;
      varying float opacity;
      varying vec3 tint;
      void main(){
        float seed=position.x*389.;
        float t=fract(clock*(.97+.26*sin(seed))+position.z);
        float spark=float(!frost && position.x<.65);
        vec3 offset=vec3(sin(seed+t),cos(seed*2.+t),.65+.33*sin(3.*seed));
        vec3 p=vec3(0.,frost?-.62:-.38,frost?1.95:1.53);
        p.xy+=offset.xy*(.08+t*(.23+force*.38));
        p.y+=t*(t*.43-.27);
        p.z+=offset.z*t*(1.18+force*1.27);
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp(mix(91.+t*164.,9.+14.*position.y,spark)/max(.1,-view.z),1.,110.);
        opacity=sin(t*3.14159)*mix(.094,.97,spark)*force;
        tint=frost?vec3(.59,.83,1.):mix(vec3(1.,.33,.094),vec3(1.,.44,.054),spark);
      }`,
    fragmentShader: `
      varying float opacity;
      varying vec3 tint;
      void main(){
        vec2 uv=gl_PointCoord*2.-1.;
        gl_FragColor=vec4(tint,opacity*pow(max(0.,1.-dot(uv,uv)),2.));
      }`,
  })
  const cloud = new THREE.Points(geometry, material)
  cloud.frustumCulled = false
  return { cloud, clock, force }
}

export async function makeMonster(id: HuntId, url = id === 'gale' ? galeUrl : cinderUrl) {
  const gale = id === 'gale'
  const luminous: THREE.MeshStandardMaterial[] = []
  const { root, joints, joint } = await loadRig(url, hideUrl, (mat, atlas) => {
    if (atlas && ['hide', 'armor', 'bone', 'wing', 'mouth'].includes(mat.name)) textureSkin(mat, atlas, gale)
    if (mat.name === 'eye' || mat.name === 'fissures') luminous.push(mat)
  })
  const wings = gale ? ['wingL', 'wingR'].map((name) => ({ arm: joint(name), hand: joint(name + 'Hand') })) : []
  const legs = (gale ? ['rearL', 'rearR'] : ['foreL', 'rearL', 'foreR', 'rearR']).map((name) => {
    const hip = joint(name)
    const foot = joint(name + 'Foot')
    return {
      hip,
      knee: joint(name + 'Knee'),
      ankle: joint(name + 'Ankle'),
      foot,
      rest: hip.position.y,
      front: name.startsWith('fore'),
      height: foot.getWorldPosition(new THREE.Vector3()).y,
    }
  })
  const body = joint('body')
  root.scale.setScalar(gale ? 1.69 : 1.79)
  const breathFX = makeBreath(gale)
  joint('head').add(breathFX.cloud)
  return {
    root,
    luminous,
    breathFX,
    body,
    height: body.position.y,
    neck: joint('neck'),
    head: joint('head'),
    jaw: joint('jaw'),
    tail: joint('tail'),
    tip: joint('tip'),
    whip: joint('whip'),
    legs,
    wings,
    blend: poseBlend(joints),
  }
}
export type Monster = Awaited<ReturnType<typeof makeMonster>>

const ease = THREE.MathUtils.smoothstep
export function poseMonster(model: Monster, battle: Battle, gait = 0, motion = 0, preview = false) {
  const { body, neck, head, jaw, legs, tail, tip, whip, wings } = model
  const gale = wings.length > 0
  const time = battle.elapsed
  const sweep = battle.pattern === 'sweep'
  const duration = sweep ? SWEEP_TIME : CHARGE_TIME
  const progress = battle.phase === 'strike' ? 1 - battle.phaseTimer / duration : 0
  const strike = battle.phase === 'strike' ? ease(progress, 0, 0.25) : 0
  const charge = battle.hunt.windup * (battle.monsterHp <= battle.hunt.hp * 0.35 ? 0.8 : 1)
  const windup = battle.phase === 'windup' ? ease(1 - battle.phaseTimer / charge, 0, 0.7) : battle.phase === 'strike' ? 1 - strike : 0
  const recovery = battle.phase === 'recover' ? ease(battle.phaseTimer, 0, battle.hunt.recovery) : 0
  const stagger = battle.impactedMonster ? battle.impact : 0
  const breath = Math.sin(time * (gale ? 2.74 : 2.21))
  const step = Math.sin(gait)
  const spin = 2 * Math.PI * (progress * 0.53 + ease(progress, 0, 1) * 0.47)
  const stalking = !battle.engaged && battle.phase === 'prowl' ? 1 : 0
  const stance = preview ? (gale ? -0.11 : -0.42) : gale ? 0.424 : 0.94
  const watch = stalking * (stance + 0.048 * Math.sin(0.83 * time))
  const coil = (gale ? 0.075 : 0.365) * windup
  const growl = Math.pow(0.5 + 0.5 * Math.sin(time * 1.64 - 1.42), 4) * stalking
  const shift = stalking * Math.sin(time * 1.11)
  const tension = Math.max(windup, strike, growl)
  model.breathFX.clock.value = time
  model.breathFX.force.value = battle.result ? 0 : 0.18 + 0.14 * breath + 0.78 * tension
  for (const mat of model.luminous) mat.emissiveIntensity = (mat.name === 'eye' ? 1.1 : 0.85) + breath * 0.14 + 1.35 * tension
  const lift = gale ? 0.48 * Math.sin(progress * Math.PI) : 0
  body.position.x = 0.075 * shift + 0.052 * step * motion
  body.position.z = -0.18 * windup + 0.16 * strike + 0.043 * breath
  body.position.y = model.height + breath * 0.046 - 0.064 * Math.cos(2 * gait) * motion - 0.149 * windup + lift
  body.rotation.set(
    (gale ? -0.084 : 0.062) * windup + 0.047 * stalking + 0.053 * recovery + 0.052 * strike - stagger * 0.32,
    watch + coil + (sweep ? spin - 0.29 * windup : 0.061 * motion * step),
    -0.037 * shift + 0.055 * step * motion + (gale ? 0.184 * Math.sin(2 * Math.PI * progress) : 0),
  )
  neck.rotation.set(
    0.045 * breath + (gale ? -0.084 : 0.068) * windup - 0.095 * growl + 0.067 * recovery - 0.076 * strike,
    -0.35 * watch - 0.27 * coil + 0.027 * shift - 0.053 * motion * step,
    -0.048 * watch + 0.032 * Math.sin(time * 2.06),
  )
  head.rotation.set(
    (gale ? 0.139 : -0.025) +
      0.038 * Math.cos(time * 2.08) -
      (gale ? 0.088 : 0.162) * windup -
      0.081 * growl -
      0.062 * strike -
      stagger * 0.65,
    -0.34 * watch - 0.44 * coil + 0.048 * stalking * Math.sin(time * 1.07 + 0.611) - 0.031 * motion * step,
    0.058 * Math.cos(time * 1.49) + 0.087 * growl,
  )
  jaw.rotation.x =
    (gale ? 0.183 : 0.148) +
    0.263 * growl +
    0.054 * Math.sin(time * 3.47) +
    0.039 * motion +
    windup * (gale ? 0.487 : 0.422) +
    strike * 0.214 +
    stagger
  tail.rotation.y = watch * 0.34 + Math.sin(time * 1.52) * 0.171 - 0.22 * motion * step - 0.36 * windup
  tip.rotation.y = Math.sin(time * 1.52 - 0.72) * 0.324 - 0.28 * motion * Math.sin(gait - 0.71)
  tip.rotation.x = 0.145 * Math.sin(time * 1.72 - 0.53) + windup * 0.235
  whip.rotation.y = 0.409 * Math.sin(time * 1.52 - 1.48)
  whip.rotation.x = 0.154 * Math.cos(time * 1.72 - 1.25)
  legs.forEach(({ hip, knee, ankle, foot, rest, front }, i) => {
    const sign = gale ? 1 - 2 * i : i === 0 || i === 3 ? 1 : -1
    const brace = sign * stalking * (front ? 0.253 : 0.19)
    const stride = sign * step * motion
    const fold = motion * Math.max(0, sign * Math.cos(gait)) ** 2
    const crouch = windup * (front ? 1 : -1)
    hip.position.y = rest + 0.117 * fold
    hip.rotation.x = brace - body.rotation.x - 0.389 * stride - 0.09 * crouch - 0.36 * lift
    knee.rotation.x = (front ? -0.54 : 0.71) * fold + 0.19 * crouch + 0.65 * lift
    ankle.rotation.x = (front ? 0.72 : -0.68) * fold - 0.13 * crouch
    foot.rotation.x = -brace + 0.256 * stride + 0.132 * fold
  })
  wings.forEach(({ arm, hand }, i) => {
    const side = i === 0 ? -1 : 1
    const flap = progress * 2 * Math.PI
    arm.rotation.set(
      0.082 * breath + 0.181 * windup - 0.16 * strike,
      side * (-0.098 + 0.21 * recovery + 0.062 * breath) - 0.18 * watch,
      -0.094 * watch + side * (0.154 + 0.091 * Math.sin(time * 2.17 + i * 0.48) + windup * 0.41 + strike * Math.cos(flap) * 0.5),
    )
    hand.rotation.set(
      0.061 * Math.cos(time * 2.17),
      side * (0.015 + 0.126 * breath - 0.21 * windup - 0.25 * strike),
      side * (-0.182 + 0.096 * Math.sin(time * 2.17 - 0.78 + i * 0.48) + 0.18 * windup + strike * Math.cos(flap - 0.81) * 0.46),
    )
  })
  model.blend(time, battle.phase === 'strike' ? 46 : battle.phase === 'prowl' ? 8 : 15)
}
