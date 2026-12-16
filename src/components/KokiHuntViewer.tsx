import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { HUNTS, type HuntId } from '../lib/kokiHunt'
import { useI18n } from '../lib/i18n'
import cinderSheet from '../../docs/koki-hunt/cinder.webp'
import galeSheet from '../../docs/koki-hunt/gale.webp'
import { foldWing, makeMonster, type Monster } from './kokiHuntMonster'
import { clearScene } from './kokiHuntRig'
import './kokiHuntViewer.css'

const views = ['正面', '側面', '背面'] as const
type Angle = (typeof views)[number]

const studies = {
  cinder: {
    url: cinderSheet,
    width: 1672,
    height: 941,
    正面: '210 0 530 430',
    側面: '24 429 1648 507',
    背面: '984 0 525 430',
  },
  gale: {
    url: galeSheet,
    width: 1536,
    height: 1024,
    正面: '0 0 1536 334',
    側面: '172 334 1260 344',
    背面: '0 678 1536 346',
  },
}

function studio(canvas: HTMLCanvasElement, monster: Monster, manual: () => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 130)
  const controls = new OrbitControls(camera, canvas)
  controls.minZoom = 0.35
  controls.maxZoom = 12
  controls.zoomToCursor = true
  controls.autoRotateSpeed = 1.3
  controls.addEventListener('start', manual)

  const scene = new THREE.Scene()
  const key = new THREE.DirectionalLight(0xffecd9, 3.1)
  key.position.set(14, 30, 17)
  key.castShadow = true
  Object.assign(key.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 78 })
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.normalBias = 0.018
  key.shadow.radius = 5
  const rim = new THREE.DirectionalLight(0xfff4df, 3.6)
  rim.position.set(-4, 5, -5)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(85, 85), new THREE.ShadowMaterial({ opacity: 0.24 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  const { root, wings } = monster
  const gale = wings.length > 0
  root.scale.setScalar(1)
  monster.jaw.rotation.x = gale ? 0.34 : 0.38
  scene.add(root, key, rim, floor, new THREE.HemisphereLight(0xf2f8ff, 0xcbb8aa, 1.84))

  let side = true
  let frame = 0
  const draw = () => renderer.render(scene, camera)
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const width = side ? (gale ? 20 : 13.75) : gale ? 24.9 : 4.82
    const height = Math.max((width * h) / w, gale ? 5.61 : 4.23) * 0.55
    Object.assign(camera, { left: (-height * w) / h, right: (height * w) / h, top: height, bottom: -height })
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  controls.addEventListener('change', draw)
  function preset(view: Angle) {
    side = view === '側面'
    wings.forEach((wing, i) => {
      wing.arm.rotation.set(0, 0, 0)
      wing.hand.rotation.set(0, 0, 0, 'YXZ')
      if (side) foldWing(wing, i ? 1 : -1, 1)
    })
    controls.autoRotate = false
    controls.target.set(0, gale ? 2.63 : 2.02, side ? (gale ? -7.15 : -2.79) : 0)
    camera.position.copy(controls.target)
    if (side) camera.position.x += 48
    else camera.position.z += view === '正面' ? 48 : -48
    camera.position.y += 0.65
    camera.zoom = 1
    controls.update()
    resize()
  }
  let last = 0
  function rotate(now: number) {
    controls.update(Math.min(0.05, (now - last) / 1000))
    last = now
    frame = requestAnimationFrame(rotate)
  }
  return {
    preset,
    spin(on: boolean) {
      controls.autoRotate = on
      cancelAnimationFrame(frame)
      if (on) frame = requestAnimationFrame(rotate)
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      clearScene(scene)
      renderer.dispose()
    },
  }
}

const paths = {
  cube: 'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  compare: 'M3 4h18v16H3z M12 2v20M6 8h3M6 12h3M6 16h3',
  reset: 'M4 9a8.5 8.5 0 1 1 1.4 9M4 3v6h6',
  spin: 'M16 8c3 .7 6 2.3 6 4.5 0 3-4.6 5.5-10 5.5S2 15.5 2 12.5C2 10 5.8 7 12 7m-3-3 3 3-3 3',
  pause: 'M9 5v14M15 5v14',
  back: 'M20 12H4m6-6-6 6 6 6',
}
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}

export default function KokiHuntViewer() {
  const { t } = useI18n()
  const [id, select] = useState<HuntId>('cinder')
  const [angle, setAngle] = useState<Angle>('側面')
  const [compare, showReference] = useState(false)
  const [spin, setSpin] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewport = useRef<ReturnType<typeof studio> | null>(null)
  const sheet = studies[id]
  const hunt = HUNTS[id === 'cinder' ? 0 : 1]
  const [x, y, width, height] = sheet[angle].split(' ')

  useEffect(() => {
    let active = true
    setStatus('loading')
    makeMonster(id)
      .then((model) => {
        if (!active) {
          clearScene(model.root)
          return
        }
        try {
          viewport.current = studio(canvas.current!, model, () => setSpin(false))
        } catch (error) {
          clearScene(model.root)
          throw error
        }
        setStatus('ready')
      })
      .catch(() => {
        if (active) setStatus('error')
      })
    return () => {
      active = false
      viewport.current?.dispose()
      viewport.current = null
    }
  }, [id])
  useEffect(() => {
    viewport.current?.preset(angle)
  }, [status, angle, compare])
  useEffect(() => {
    viewport.current?.spin(spin)
  }, [status, spin, angle, compare])
  function switchView(view: Angle) {
    setSpin(false)
    if (view === angle) viewport.current?.preset(view)
    setAngle(view)
  }

  return (
    <main className="hunt-studio" data-id={id}>
      <header>
        <strong>
          <Icon name="cube" />
          MODEL VIEWER
        </strong>
        <div className="hs-group">
          {HUNTS.map((item) => (
            <button key={item.id} aria-pressed={item.id === id} onClick={() => select(item.id)}>
              {t(item.name)}
            </button>
          ))}
        </div>
        <a href="#/koki-hunt">
          <Icon name="back" />
          {t('ゲームへ戻る')}
        </a>
      </header>
      <div className="hs-info">
        <div>
          <small>
            0{id === 'cinder' ? 1 : 2}　/　{id.toUpperCase()}
          </small>
          <h1>{t(hunt.name)}</h1>
        </div>
        <button
          className="hs-compare"
          aria-pressed={compare}
          onClick={() => {
            setSpin(false)
            showReference(!compare)
          }}
        >
          <Icon name="compare" />
          {t('原画と比較')}
        </button>
      </div>
      <section className="hs-stage" data-side={angle === '側面'}>
        <div>
          <canvas ref={canvas} aria-label={t(hunt.name) + ' 3D'} />
          {status !== 'ready' && (
            <p role="status">
              {status === 'error' ? t('3D描画を開始できません。WebGL 2 を使えるブラウザで開いてください。') : t('読み込み中…')}
            </p>
          )}
          {compare && <small>3D</small>}
        </div>
        {compare && (
          <div className="hs-reference">
            <small>{t('原画')}</small>
            <svg role="img" aria-label={t(hunt.name) + ' ' + t(angle)} viewBox={sheet[angle]}>
              <clipPath id="study-crop">
                <rect x={x} y={y} width={width} height={height} />
              </clipPath>
              <image href={sheet.url} width={sheet.width} height={sheet.height} clipPath="url(#study-crop)" />
            </svg>
          </div>
        )}
      </section>
      <div className="hs-tools">
        <div className="hs-group">
          {views.map((view) => (
            <button key={view} aria-pressed={angle === view && !spin} onClick={() => switchView(view)}>
              {t(view)}
            </button>
          ))}
        </div>
        <button aria-pressed={spin} onClick={() => setSpin(!spin)}>
          <Icon name={spin ? 'pause' : 'spin'} />
          {t('自動回転')}
        </button>
        <button onClick={() => switchView(angle)} aria-label={t('リセット')} title={t('リセット')}>
          <Icon name="reset" />
        </button>
      </div>
      <div className="hs-hint">{t('ドラッグで回転　・　スクロール／ピンチで拡大縮小　・　右ドラッグで移動')}</div>
    </main>
  )
}
