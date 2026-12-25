import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import plotsData from '@data/plots.json'
import { HouseA, GhostHouse } from './House'
import { Forest, NeighbourRows } from './Surroundings'
import { ATMOS, ATMOS_DAY } from './daylight'
import Store from './Store'
import Traffic from './Traffic'
import { SOV_LEN, SOV_ZC } from './geo'
import { BackLane, Backyards } from './Yards'
import { useUi } from './ui'
import { BUFFER_X, PLOT_X0, PLOT_X1 } from './plots'
import { IS_HIGH } from './quality'
import { snowMap, snowBumpMap, snowFlakeTexture, snowBokehTexture, contactShadowTexture } from './surface'
import { prefersReducedMotion, reducedStill } from './motion'

type Plot = (typeof plotsData)['plots'][number]
const L = plotsData.layout

// КТ-12 волна 1: палитра улицы сдвинута из синей в серо-голубую (насыщенность ~0.05–0.12,
// прежние значения имели синий уклон 0.13–0.25; яркость сохранена).
const COL = {
  snow: '#c7cbd2', // КТ-12 волна 9: единый тон для земли, участков и леса (см. SNOW_COLOR). был +4% ок:  +4% — новая карта снега темнее средней (0.94), яркость кадра прежняя
  yard: '#c7cbd2', // КТ-12 волна 9: тот же снег, что земля и лес — раньше был светлее и читался пятном
  road: '#54575e',
  roadEdge: '#6f7279',
  drive: '#b0b3ba',
  fence: '#33363b',
  post: '#43464c',
  gate: '#282a2e',
  path: '#8e8a83',
}

/**
 * КТ-12: время касания берём из самого события (`timeStamp`), а не из момента, когда обработчик добежал.
 * На медленном рендере (софт-рендер, слабые устройства) между pointerdown и pointerup может пройти
 * больше 700 мс — и короткий тап считался «долгим». `timeStamp` — время, когда браузер создал событие;
 * шкала та же, что у performance.now(). Если браузер отдал epoch-время (старые движки) — откат на performance.now().
 */
function tapT(e: { nativeEvent: { timeStamp: number } }): number {
  const ts = e.nativeEvent.timeStamp
  const now = performance.now()
  return Number.isFinite(ts) && ts > 0 && ts <= now + 1000 ? ts : now
}

function Fence({ x0, x1, z }: { x0: number; x1: number; z: number }) {
  if (x1 - x0 < 0.3) return null
  const len = x1 - x0
  const n = Math.max(1, Math.round(len / 2.4))
  return (
    <group>
      <mesh position={[(x0 + x1) / 2, 1, z]}>
        <boxGeometry args={[len, 2, 0.07]} />
        <meshStandardMaterial color={COL.fence} roughness={0.8} />
      </mesh>
      {Array.from({ length: n + 1 }, (_, i) => (
        <mesh key={i} position={[x0 + (len * i) / n, 1.05, z]}>
          <boxGeometry args={[0.12, 2.15, 0.14]} />
          <meshStandardMaterial color={COL.post} roughness={0.8} />
        </mesh>
      ))}
      {/* снежная шапка на заборе */}
      <mesh position={[(x0 + x1) / 2, 2.08, z]}>
        <boxGeometry args={[len, 0.1, 0.2]} />
        <meshStandardMaterial color="#d5e0f0" roughness={1} />
      </mesh>
      {/* мягкий сугроб у основания (полуутопленное сплюснутое «облако» из сферы) */}
      <mesh position={[(x0 + x1) / 2, 0.12, z - 0.28]} scale={[len * 0.55, 0.28, 0.5]}>
        <sphereGeometry args={[1, 10, 6]} />
        <meshStandardMaterial color="#c6d2e6" roughness={1} />
      </mesh>
      {/* КТ-11c: контактная тень на снегу у основания забора (мягкое тёмное пятно) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(x0 + x1) / 2, 0.041, z - 0.1]}>
        <planeGeometry args={[len + 0.6, 2.0]} />
        <meshBasicMaterial map={contactShadowTexture()} color="#0b1526" transparent opacity={0.5} depthWrite={false} />
      </mesh>
    </group>
  )
}

/**
 * КТ-13: деревянные ворота/калитка в проёме забора — коричневые, из вертикальных досок на каркасе.
 * Сделаны, чтобы в проёме читались именно ворота, а не «дырка» в заборе или тот же забор.
 */
function Gate({ x0, x1, z, h = 2.0 }: { x0: number; x1: number; z: number; h?: number }) {
  const w = Math.max(0.6, x1 - x0)
  const n = Math.max(3, Math.round(w / 0.34))
  const pw = w / n
  const bottom = 0.22
  const cx = (x0 + x1) / 2
  const wood = ['#7b5334', '#6f4a2d', '#80573a']
  return (
    <group>
      {/* доски */}
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} position={[x0 + pw * (i + 0.5), bottom + h / 2, z]}>
          <boxGeometry args={[pw - 0.035, h, 0.07]} />
          <meshStandardMaterial color={wood[i % 3]} roughness={0.85} />
        </mesh>
      ))}
      {/* поперечины с внутренней стороны (к дому) */}
      {[bottom + 0.32, bottom + h - 0.28].map((y) => (
        <mesh key={y} position={[cx, y, z + 0.07]}>
          <boxGeometry args={[w - 0.04, 0.14, 0.06]} />
          <meshStandardMaterial color="#5c3d25" roughness={0.85} />
        </mesh>
      ))}
      {/* створка/столбик посередине — читается как ворота из двух половин */}
      {w > 1.6 && (
        <mesh position={[cx, bottom + h / 2, z + 0.09]}>
          <boxGeometry args={[0.09, h + 0.1, 0.1]} />
          <meshStandardMaterial color="#4f341f" roughness={0.85} />
        </mesh>
      )}
      {/* ручка */}
      <mesh position={[cx - (w > 1.6 ? 0.28 : 0.0), bottom + h * 0.5, z - 0.07]}>
        <boxGeometry args={[0.07, 0.22, 0.05]} />
        <meshStandardMaterial color="#2f3033" roughness={0.5} metalness={0.5} />
      </mesh>
      {/* снежная шапка на воротах */}
      <mesh position={[cx, bottom + h + 0.05, z]}>
        <boxGeometry args={[w + 0.04, 0.1, 0.16]} />
        <meshStandardMaterial color="#d5e0f0" roughness={1} />
      </mesh>
    </group>
  )
}

/**
 * Боковые заборы между участками: низкий штакетник (1.15 м) с просветами.
 * Обозначает границу участка, но не заслоняет дом соседа: сквозь планки и поверх забора всё видно.
 * Штакетины, столбы, прожилины и снежная шапка — настоящие инстансы (тонкие боксы), без
 * прозрачной alphaTest-текстуры: раньше плоскость с сеткой-текстурой рябила при изменении масштаба.
 */
function SideFences({ xs, z0, z1 }: { xs: number[]; z0: number; z1: number }) {
  const built = useMemo(() => {
    const H = 1.15
    const PITCH = 0.17 // шаг штакетин, м (планка 0.105 + просвет 0.065)
    const len = z1 - z0
    const zc = (z0 + z1) / 2
    const per = Math.max(1, Math.floor(len / PITCH))
    const postStep = 2.6
    const postsPer = Math.max(1, Math.round(len / postStep)) + 1
    const dummy = new THREE.Object3D()

    const mk = (geo: THREE.BufferGeometry, color: string, roughness: number, count: number) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness }), count)
      return m
    }

    const pickets = mk(new THREE.BoxGeometry(0.035, H, 0.105), COL.fence, 0.85, per * xs.length)
    const posts = mk(new THREE.BoxGeometry(0.1, H + 0.12, 0.1), COL.post, 0.8, postsPer * xs.length)
    const rails = mk(new THREE.BoxGeometry(0.045, 0.075, 1), '#262b33', 0.85, 2 * xs.length)
    const caps = mk(new THREE.BoxGeometry(0.15, 0.08, 1), '#d5e0f0', 1, xs.length)

    let i = 0
    let pi = 0
    let ri = 0
    let ci = 0
    xs.forEach((x) => {
      for (let k = 0; k < per; k++) {
        dummy.position.set(x, H / 2 + 0.04, z0 + (k + 0.5) * PITCH)
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(1, 1, 1)
        dummy.updateMatrix()
        pickets.setMatrixAt(i++, dummy.matrix)
      }
      for (let k = 0; k < postsPer; k++) {
        dummy.position.set(x, H / 2 + 0.06, postsPer === 1 ? zc : z0 + (len * k) / (postsPer - 1))
        dummy.scale.set(1, 1, 1)
        dummy.updateMatrix()
        posts.setMatrixAt(pi++, dummy.matrix)
      }
      for (const y of [0.35, 0.88]) {
        dummy.position.set(x, y, zc)
        dummy.scale.set(1, 1, len)
        dummy.updateMatrix()
        rails.setMatrixAt(ri++, dummy.matrix)
      }
      dummy.position.set(x, H + 0.09, zc)
      dummy.scale.set(1, 1, len)
      dummy.updateMatrix()
      caps.setMatrixAt(ci++, dummy.matrix)
    })

    pickets.instanceMatrix.needsUpdate = true
    posts.instanceMatrix.needsUpdate = true
    rails.instanceMatrix.needsUpdate = true
    caps.instanceMatrix.needsUpdate = true
    return { pickets, posts, rails, caps }
  }, [xs, z0, z1])

  return (
    <group name="side-fences">
      <primitive object={built.pickets} />
      <primitive object={built.posts} />
      <primitive object={built.rails} />
      <primitive object={built.caps} />
    </group>
  )
}

/** Радиальный «фонарь»-текстура для ореолов и пятен света (одна на всё). */
let _glow: THREE.CanvasTexture | null = null
function glowTexture() {
  if (_glow) return _glow
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.22, 'rgba(255,255,255,0.55)')
  grd.addColorStop(0.55, 'rgba(255,255,255,0.14)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _glow = t
  return t
}

/** КТ-11: мягкое «облако» морозной дымки (плавный радиальный градиент, без яркого ядра). */
let _mist: THREE.CanvasTexture | null = null
function mistTexture() {
  if (_mist) return _mist
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(255,255,255,0.7)')
  grd.addColorStop(0.35, 'rgba(255,255,255,0.42)')
  grd.addColorStop(0.68, 'rgba(255,255,255,0.14)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _mist = t
  return t
}

/** КТ-13: мягкая круглая точка для «снежной пыли» в свете фонаря.
 *  Раньше pointsMaterial рисовал квадратные пиксели, а аддитивное смешение поверх тёплого ореола
 *  выбивало красный канал в 255 — частицы читались как красные искры. Теперь — мягкий круг
 *  и цвет ближе к белому. */
let _dust: THREE.CanvasTexture | null = null
function dustTexture() {
  if (_dust) return _dust
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16)
  grd.addColorStop(0, 'rgba(255,255,255,0.95)')
  grd.addColorStop(0.35, 'rgba(255,255,255,0.55)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 32, 32)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _dust = t
  return t
}

/** КТ-11: текстура светового конуса — сверху (у плафона) ярко, книзу растворяется. */
let _cone: THREE.CanvasTexture | null = null
function coneTexture() {
  if (_cone) return _cone
  const c = document.createElement('canvas')
  c.width = 16
  c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createLinearGradient(0, 0, 0, 128)
  grd.addColorStop(0, 'rgba(255,255,255,0.95)')
  grd.addColorStop(0.35, 'rgba(255,255,255,0.5)')
  grd.addColorStop(0.75, 'rgba(255,255,255,0.14)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 16, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _cone = t
  return t
}

/** КТ-11: клубок дыма из трубы — несколько мягких клякс в одной текстуре. */
let _smoke: THREE.CanvasTexture | null = null
function smokeTexture() {
  if (_smoke) return _smoke
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const blobs: [number, number, number, number][] = [
    [64, 64, 46, 0.5],
    [44, 52, 30, 0.38],
    [86, 70, 32, 0.34],
    [60, 88, 26, 0.3],
    [78, 44, 24, 0.3],
  ]
  for (const [x, y, r, a] of blobs) {
    const grd = g.createRadialGradient(x, y, 0, x, y, r)
    grd.addColorStop(0, `rgba(255,255,255,${a})`)
    grd.addColorStop(0.6, `rgba(255,255,255,${a * 0.45})`)
    grd.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grd
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _smoke = t
  return t
}

/** Уличный фонарь (тёплый свет). Направлен в сторону домов (+Z). С мягким «дыханием» пламени. */
/** Яркость точечного света уличного фонаря (6 штук на всю улицу — главный «тёплый» источник сцены). */
const LAMP_LIGHT = 150

function StreetLamp({ x, z, seed = 0 }: { x: number; z: number; seed?: number }) {
  const glow = glowTexture()
  const lightRef = useRef<THREE.PointLight>(null)
  const haloRef = useRef<THREE.Sprite>(null)
  const day = useUi((s) => s.day)
  const k = day ? ATMOS_DAY.lamp : ATMOS.lamp
  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime
    // мягкое тёплое «дыхание» ±4%, у каждого фонаря свой ритм
    const f = 1 + 0.035 * Math.sin(t * 1.7 + seed * 2.1) + 0.02 * Math.sin(t * 4.3 + seed)
    if (lightRef.current) lightRef.current.intensity = LAMP_LIGHT * k * f
    if (haloRef.current) {
      // КТ-12: ореол — спрайт 12 м; вплотную к фонарю (hero-кадр, ~8–10 м) он накрывает пол-экрана аддитивным
      // пятном и выжигает фасад. Гасим его по мере приближения камеры — вблизи свет даёт pointLight.
      const dx = camera.position.x - x, dy = camera.position.y - 5.85, dz = camera.position.z - (z + 1.15)
      const fade = THREE.MathUtils.smoothstep(Math.hypot(dx, dy, dz), 10, 45)
      ;(haloRef.current.material as THREE.SpriteMaterial).opacity = 0.72 * k * f * fade
      haloRef.current.visible = fade > 0.02
    }
  })
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 3.0, 0]}>
        <cylinderGeometry args={[0.07, 0.1, 6, 8]} />
        <meshStandardMaterial color="#2a2f36" roughness={0.6} metalness={0.5} />
      </mesh>
      <mesh position={[0, 5.95, 0.55]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.05, 0.05, 1.2, 6]} />
        <meshStandardMaterial color="#2a2f36" roughness={0.6} metalness={0.5} />
      </mesh>
      <mesh position={[0, 5.85, 1.15]}>
        <boxGeometry args={[0.55, 0.14, 0.3]} />
        <meshStandardMaterial color="#ffe4b0" emissive="#ffb45c" emissiveIntensity={4} />
      </mesh>
      {/* тёплый точечный свет: именно он даёт «ламповость» — пятна на снегу, стенах, заборах */}
      <pointLight ref={lightRef} position={[0, 5.7, 1.15]} color="#ffb867" intensity={LAMP_LIGHT} distance={58} decay={2} />
      {/* КТ-11: световой конус в морозном воздухе (только high-тир) */}
      {IS_HIGH && (
        <mesh position={[0, 2.95, 1.15]}>
          <coneGeometry args={[4.4, 5.7, 18, 1, true]} />
          <meshBasicMaterial map={coneTexture()} color="#ffb867" transparent opacity={day ? 0 : 0.3} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
        </mesh>
      )}
      {/* ореол вокруг плафона */}
      <sprite ref={haloRef} position={[0, 5.85, 1.15]} scale={[12, 12, 1]}>
        <spriteMaterial map={glow} color="#ffb35c" transparent opacity={0.72} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      {/* тёплое пятно на снегу под фонарём */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.12, 1.15]}>
        <planeGeometry args={[19, 19]} />
        <meshBasicMaterial map={glow} color="#ff9f4a" transparent opacity={day ? 0.05 : 0.5} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  )
}

/** Мягкое тёплое пятно на снегу перед окнами (добавляет «ламповости»). */
function WindowSpill({ x, z, w = 8, d = 6, op = 0.34 }: { x: number; z: number; w?: number; d?: number; op?: number }) {
  const glow = glowTexture()
  const day = useUi((s) => s.day)
  const k = day ? ATMOS_DAY.windowGlow : ATMOS.windowGlow
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.14, z]}>
      <planeGeometry args={[w, d]} />
      <meshBasicMaterial map={glow} color="#ffa04e" transparent opacity={op * k} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>
  )
}

/* ------------------------------------------------------------------ */
/* КТ-11: атмосфера — дымка, пыль в лучах, дым из труб, следы на снегу   */
/* ------------------------------------------------------------------ */

/** Низкая морозная дымка: большие мягкие спрайты вдоль улицы, медленно дрейфуют по ветру (+X). */
function Haze() {
  const tex = mistTexture()
  const day = useUi((s) => s.day)
  // КТ-11: на low-тире дымка не рисуется — глубину даёт сам туман (scenely fog), а большие полупрозрачные
  // спрайты на слабом GPU/софт-рендере дороже всего по заливке пикселей
  const n = IS_HIGH ? 12 : 0
  const items = useMemo(() => {
    const out: { x: number; y: number; z: number; sx: number; sy: number; sp: number; op: number; ph: number }[] = []
    let seed = 7771
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let i = 0; i < n; i++) {
      out.push({
        x: -20 + rnd() * 330,
        y: 1.2 + rnd() * 2.6,
        z: -18 + rnd() * 58,
        sx: 42 + rnd() * 34,
        sy: 10 + rnd() * 8,
        sp: 0.22 + rnd() * 0.3,
        op: 0.09 + rnd() * 0.06,
        ph: rnd() * Math.PI * 2,
      })
    }
    return out
  }, [n])
  const refs = useRef<(THREE.Sprite | null)[]>([])
  const frozen = useRef(false) // КТ-21: prefers-reduced-motion — дымка стоит на месте
  useFrame(({ clock }, dt) => {
    if (reducedStill(frozen)) return
    const step = Math.min(dt, 0.05)
    const t = clock.elapsedTime
    for (let i = 0; i < items.length; i++) {
      const s = refs.current[i]
      if (!s) continue
      const it = items[i]
      it.x += step * it.sp
      if (it.x > 340) it.x -= 380
      s.position.set(it.x, it.y + Math.sin(t * 0.18 + it.ph) * 0.35, it.z)
    }
  })
  return (
    <group name="haze">
      {items.map((it, i) => (
        <sprite
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          position={[it.x, it.y, it.z]}
          scale={[it.sx, it.sy, 1]}
        >
          <spriteMaterial map={tex} color={day ? ATMOS_DAY.haze : ATMOS.haze} transparent opacity={it.op * (day ? 0.6 : 1)} depthWrite={false} />
        </sprite>
      ))}
    </group>
  )
}

/** Снежная пыль, подсвеченная фонарями: точки медленно падают внутри световых конусов. */
function LampDust({ xs }: { xs: number[] }) {
  const day = useUi((s) => s.day)
  const count = IS_HIGH ? xs.length * 28 : 0
  const ref = useRef<THREE.Points>(null)
  const pos = useMemo(() => {
    const a = new Float32Array(Math.max(1, count) * 3)
    let seed = 31337
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let i = 0; i < count; i++) {
      const lx = xs[i % xs.length]
      const r = Math.sqrt(rnd()) * 3.3
      const ang = rnd() * Math.PI * 2
      a[i * 3] = lx + Math.cos(ang) * r
      a[i * 3 + 1] = 0.5 + rnd() * 5.0
      a[i * 3 + 2] = -3.25 + Math.sin(ang) * r
    }
    return a
  }, [xs, count])
  const frozen = useRef(false) // КТ-21: prefers-reduced-motion — пыль в конусах фонарей стоит
  useFrame((_, dt) => {
    const p = ref.current
    if (!p || !count) return
    if (reducedStill(frozen)) return
    const arr = p.geometry.attributes.position.array as Float32Array
    const step = Math.min(dt, 0.05)
    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] -= step * (0.22 + (i % 5) * 0.05)
      if (arr[i * 3 + 1] < 0.35) arr[i * 3 + 1] = 5.5
    }
    p.geometry.attributes.position.needsUpdate = true
  })
  if (!count) return null
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[pos, 3]} />
      </bufferGeometry>
      <pointsMaterial map={dustTexture()} size={0.16} color="#fff1dc" transparent opacity={day ? 0.14 : 0.55} depthWrite={false} sizeAttenuation />
    </points>
  )
}

const SMOKE_WARM = new THREE.Color(ATMOS.smokeWarm)
const SMOKE_COOL = new THREE.Color(ATMOS.smokeCool)

/** Дым из трубы: спрайты-«клубки» поднимаются, расширяются, сносятся ветром и растворяются. */
function ChimneySmoke({ x, y, z, seed = 0, n = 9 }: { x: number; y: number; z: number; seed?: number; n?: number }) {
  const sprites = useMemo(() => {
    const tex = smokeTexture()
    const arr: THREE.Sprite[] = []
    for (let i = 0; i < n; i++) {
      const m = new THREE.SpriteMaterial({ map: tex, color: '#a9b8d2', transparent: true, opacity: 0, depthWrite: false })
      arr.push(new THREE.Sprite(m))
    }
    return arr
  }, [n])
  const frozen = useRef(false) // КТ-21: prefers-reduced-motion — дым из трубы стоит
  useFrame(({ clock }) => {
    if (reducedStill(frozen)) return
    const t = clock.elapsedTime
    for (let i = 0; i < sprites.length; i++) {
      const ph = (t * 0.1 + i / sprites.length + seed * 0.37) % 1
      const s = sprites[i]
      const sway = Math.sin(t * 0.45 + i * 1.7 + seed) * (0.2 + ph * 1.0)
      s.position.set(ph * ph * 10 + sway, ph * 15, Math.cos(t * 0.37 + i * 2.1 + seed) * 0.3 * ph)
      const sc = 0.9 + ph * 6.4
      s.scale.set(sc, sc, 1)
      const mat = s.material as THREE.SpriteMaterial
      mat.opacity = 0.3 * Math.sin(Math.PI * Math.min(1, ph * 1.12)) * (1 - ph * 0.5)
      mat.color.copy(SMOKE_WARM).lerp(SMOKE_COOL, Math.min(1, ph * 1.5))
    }
  })
  return (
    <group position={[x, y, z]}>
      {sprites.map((s, i) => (
        <primitive key={i} object={s} />
      ))}
    </group>
  )
}

/** Следы на снегу: цепочка от калитки/ворот к крыльцу (один инстанс-меш на всю улицу). */
function Footprints({ plots }: { plots: Plot[] }) {
  const mesh = useMemo(() => {
    const items: { x: number; z: number; rot: number }[] = []
    let seed = 5150
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (const p of plots) {
      const x = p.layout.x_center_m
      const hasGarage = p.houseType === 'with_garage'
      const houseShift = hasGarage ? 0 : 2.0
      const halfW = 13.5 / 2
      const doorX = x + houseShift + 1.75
      const gx = hasGarage ? x + (halfW - 2.0) : doorX
      const z0 = 3.7
      const z1 = 11.5
      const steps = 12
      const ang = Math.atan2(doorX - gx, z1 - z0)
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1)
        items.push({
          x: gx + (doorX - gx) * t + (i % 2 === 0 ? -0.17 : 0.17) + (rnd() - 0.5) * 0.12,
          z: z0 + (z1 - z0) * t + (rnd() - 0.5) * 0.3,
          rot: ang + (rnd() - 0.5) * 0.3,
        })
      }
    }
    const g = new THREE.SphereGeometry(1, 8, 6)
    const m = new THREE.MeshLambertMaterial({ color: '#9db0cd' })
    const im = new THREE.InstancedMesh(g, m, items.length)
    const d = new THREE.Object3D()
    items.forEach((it, i) => {
      d.position.set(it.x, 0.075, it.z)
      d.rotation.set(0, it.rot, 0)
      d.scale.set(0.16, 0.02, 0.3)
      d.updateMatrix()
      im.setMatrixAt(i, d.matrix)
    })
    im.instanceMatrix.needsUpdate = true
    return im
  }, [plots])
  return <primitive object={mesh} />
}

/** Колеи на дорогах (мягкие тёмные полосы). */
const _trackMat = new THREE.MeshStandardMaterial({ color: '#39404e', roughness: 1, transparent: true, opacity: 0.55 })
/** Колеи: один разделяемый материал на все 8 полос (меньше переключений состояния). */
function Tracks() {
  const zs = [-2.2, -0.7, 0.7, 2.2]
  // КТ-10c: колеи вдоль Нарядной — по всей длине ряда участков (от первого до последнего), а не по старым 0..188
  const nx = (PLOT_X0 + PLOT_X1) / 2
  const nlen = PLOT_X1 - PLOT_X0
  return (
    <group>
      {zs.map((z) => (
        <mesh key={`n${z}`} position={[nx, 0.075, z]} rotation={[-Math.PI / 2, 0, 0]} material={_trackMat}>
          <planeGeometry args={[nlen, 0.42]} />
        </mesh>
      ))}
      {[-16.6, -15.0, -8.2, -6.6].map((x) => (
        <mesh key={`s${x}`} position={[x, 0.075, SOV_ZC]} rotation={[-Math.PI / 2, 0, 0]} material={_trackMat}>
          <planeGeometry args={[0.42, SOV_LEN - 1]} />
        </mesh>
      ))}
    </group>
  )
}

/** Инстанс-сугробы: сплюснутые полусферы вдоль краёв дороги и вокруг разворота. */
function Drifts({ positions }: { positions: { x: number; z: number; y?: number; sx: number; sy: number; sz: number; rot: number }[] }) {
  const mesh = useMemo(() => {
    const g = new THREE.SphereGeometry(1, 10, 6)
    const m = new THREE.MeshStandardMaterial({ color: '#c9d5e8', roughness: 1 })
    const im = new THREE.InstancedMesh(g, m, positions.length)
    const d = new THREE.Object3D()
    positions.forEach((p, i) => {
      d.position.set(p.x, p.y ?? 0.05, p.z)
      d.rotation.set(0, p.rot, 0)
      d.scale.set(p.sx, p.sy, p.sz)
      d.updateMatrix()
      im.setMatrixAt(i, d.matrix)
    })
    im.instanceMatrix.needsUpdate = true
    return im
  }, [positions])
  return <primitive object={mesh} />
}

function useDrifts() {
  return useMemo(() => {
    const out: { x: number; z: number; y?: number; sx: number; sy: number; sz: number; rot: number }[] = []
    let seed = 4242
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    // южный край Наредной (z ≈ −3.4)
    for (let x = 2 + BUFFER_X; x < 194 + BUFFER_X; x += 5.5) {
      // КТ-10c: сдвинуто на bufferX_m вместе с участками
      const s = 0.75 + rnd() * 0.5
      out.push({ x: x + (rnd() - 0.5) * 1.5, z: -3.35 + (rnd() - 0.5) * 0.2, sx: 2.0 + rnd() * 1.3, sy: 0.26 + rnd() * 0.12, sz: 0.55 + rnd() * 0.25, rot: (rnd() - 0.5) * 0.25 * s })
    }
    // дуга разворота (радиус 6.2…6.5) — снаружи от круга
    for (let a = -80; a <= 80; a += 16) {
      const r = 6.25 + rnd() * 0.2
      const rad = (a * Math.PI) / 180
      out.push({ x: L.deadEnd.centerX_m + Math.cos(rad) * r, z: Math.sin(rad) * r, sx: 1.9 + rnd() * 0.8, sy: 0.28 + rnd() * 0.1, sz: 0.5 + rnd() * 0.2, rot: rad + Math.PI / 2 })
    }
    // Советская: западная обочина x ≈ −19.4 и восточная x ≈ −4.6 (вне перекрёстка)
    const pushSov = (z: number) => {
      out.push({ x: -19.4 + (rnd() - 0.5) * 0.2, z: z + (rnd() - 0.5) * 1.5, sx: 0.55 + rnd() * 0.2, sy: 0.26 + rnd() * 0.1, sz: 2.0 + rnd() * 1.0, rot: (rnd() - 0.5) * 0.2 })
      out.push({ x: -4.7 + (rnd() - 0.5) * 0.2, z: z + 3 + (rnd() - 0.5) * 1.5, sx: 0.5 + rnd() * 0.2, sy: 0.26 + rnd() * 0.1, sz: 1.8 + rnd() * 0.8, rot: (rnd() - 0.5) * 0.2 })
    }
    // ближняя часть — как раньше, плотно
    for (let z = -120; z < 120; z += 7) {
      if (Math.abs(z) < 9) continue
      pushSov(z)
    }
    // дальше по Советской — реже: обочины уходят в туман вместе с дорогой
    for (let z = -520; z < 920; z += 12) {
      if (z > -125 && z < 125) continue
      pushSov(z)
    }
    return out
  }, [])
}

/** Падающий снег. КТ-12 волна 9.
 *  • Дальний слой — до 12 000 частиц в мировых координатах; окно едет за точкой земли под взглядом камеры.
 *  • Ближний слой — мягкие расфокусированные хлопья (боке) в кубе ±6 м вокруг камеры: сдвиг облака
 *    = сдвиг камеры в этом же кадре (без инерции), но не быстрее Vcap = 9 м/с — поток виден
 *    при зуме/драге/полёте и не превращается в мельтешение; собственное падение 0.12–0.28 м/с.
 *    Частиц 900 (high) / 300 (low). */
function Snowfall() {
  const cam = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const flake = useMemo(() => snowFlakeTexture(), [])
  const bokeh = useMemo(() => snowBokehTexture(), [])
  // ближний слой — ребёнок камеры: его позиции читаются как локальные и следуют за камерой
  // без задержки на кадр (Snowfall.useFrame выполняется раньше CameraRig.useFrame)
  useEffect(() => {
    const pts = nearRef.current
    if (!pts) return
    if (!cam.parent) scene.add(cam)
    cam.add(pts)
    return () => {
      cam.remove(pts)
    }
  }, [cam, scene])
  const H = 36
  const count = IS_HIGH ? 12000 : 7000
  const nNear = IS_HIGH ? 900 : 300

  const farRef = useRef<THREE.Points>(null)
  const nearRef = useRef<THREE.Points>(null)
  const nearReady = useRef(false)
  const nearPrev = useRef({ x: 0, y: 0, z: 0 })

  // нормированные координаты дальней тучи: u∈[-1,1], ny∈[0,1], w∈[-1,1]
  const sky = useMemo(() => {
    const a = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      a[i * 3] = Math.random() * 2 - 1
      a[i * 3 + 1] = Math.random()
      a[i * 3 + 2] = Math.random() * 2 - 1
    }
    return a
  }, [count])
  const farPos = useMemo(() => new Float32Array(count * 3), [count])
  const nearPos = useMemo(() => new Float32Array(nNear * 3), [nNear])
  // ближний слой: локальные координаты относительно камеры (куб ±6 м)
  const nearLocal = useMemo(() => new Float32Array(nNear * 3), [nNear])
  const view = useRef({ cx: 110, cz: 20, R: 90 })
  const frozen = useRef(false) // КТ-21: prefers-reduced-motion — снег стоит (один раскладывающий кадр)
  useFrame((state, dt) => {
    if (reducedStill(frozen)) return
    const c = cam.position
    const d = cam.getWorldDirection(_snowDir)
    const step = Math.min(dt, 0.05)
    const t = state.clock.elapsedTime

    // 1) куда смотрит камера: точка на земле + радиус по дальности
    let tx = view.current.cx
    let tz = view.current.cz
    if (d.y < -0.05) {
      const tt = -c.y / d.y
      if (tt > 0 && tt < 1200) {
        tx = c.x + d.x * tt
        tz = c.z + d.z * tt
      }
    }
    const D = Math.hypot(c.x - tx, c.y, c.z - tz)
    const tR = Math.min(300, Math.max(90, D * 1.6))
    const k = 1 - Math.exp(-Math.min(dt, 0.25) * 5)
    const px0 = view.current.cx
    const pz0 = view.current.cz
    const pR = view.current.R
    view.current.cx += (tx - px0) * k
    view.current.cz += (tz - pz0) * k
    view.current.R += (tR - pR) * k
    const cx = view.current.cx
    const cz = view.current.cz
    const R = view.current.R
    const dcx = cx - px0
    const dcz = cz - pz0
    const rr = pR / R

    // 2) дальний слой: мир остаётся на месте, сдвиг окна компенсируем в нормированных координатах
    const fp = farRef.current
    if (fp) {
      const p = fp.geometry.attributes.position.array as Float32Array
      const active = Math.min(count, Math.max(IS_HIGH ? 6000 : 3600, Math.round(0.74 * R * R)))
      fp.geometry.setDrawRange(0, active)
      for (let i = 0; i < count; i++) {
        const o = i * 3
        let ux = sky[o] * rr - dcx / R
        let uz = sky[o + 2] * rr - dcz / R
        let ny = sky[o + 1] - (step * (0.8 + (i % 7) * 0.17)) / H
        if (ny < 0) ny += 1
        ux += (step * (0.5 + 0.25 * Math.sin(i + ny * H * 0.15))) / R
        ux -= 2 * Math.floor((ux + 1) / 2)
        uz -= 2 * Math.floor((uz + 1) / 2)
        sky[o] = ux
        sky[o + 1] = ny
        sky[o + 2] = uz
        p[o] = cx + ux * R
        p[o + 1] = ny * H
        p[o + 2] = cz + uz * R
      }
      fp.geometry.attributes.position.needsUpdate = true
    }

    // 3) ближний слой (боке) — Points прицеплен к камере (camera.add): его позиции — в системе
    //    координат камеры (куб ±6 м), поэтому слой не отстаёт от камеры ни на кадр.
    //    Сдвиг камеры за кадр (в её осях) сдвигает хлопья в обратную сторону, но не быстрее
    //    Vcap = 9 м/с: на медленном движении — честный параллакс 1:1, на быстром — ровный поток.
    //    После остановки камеры всё замирает в тот же кадр (никакой инерции/догонки).
    const np = nearRef.current
    if (np) {
      const a = np.geometry.attributes.position.array as Float32Array
      const L = nearLocal
      const HX = 6.0
      const W2 = 2 * HX
      const rMin = 2.2
      const Vcap = 9.0
      const pv = nearPrev.current
      if (!nearReady.current) {
        nearReady.current = true
        pv.x = c.x
        pv.y = c.y
        pv.z = c.z
        for (let i = 0; i < nNear; i++) {
          const o = i * 3
          for (let k = 0; k < 8; k++) {
            const lx = (Math.random() * 2 - 1) * HX
            const ly = (Math.random() * 2 - 1) * HX
            const lz = (Math.random() * 2 - 1) * HX
            if (Math.hypot(lx, ly, lz) >= rMin) {
              L[o] = lx
              L[o + 1] = ly
              L[o + 2] = lz
              break
            }
          }
        }
      }
      const ddc = Math.min(Math.max(dt, 0.004), 0.1)
      _snowD.set(c.x - pv.x, c.y - pv.y, c.z - pv.z)
      pv.x = c.x
      pv.y = c.y
      pv.z = c.z
      // в оси камеры (камера смотрит вдоль −Z)
      _snowD.applyQuaternion(_snowQ.copy(cam.quaternion).invert())
      const lim = Vcap * ddc
      const dl = _snowD.length()
      if (dl > lim && dl > 0) _snowD.multiplyScalar(lim / dl)
      const sx = _snowD.x
      const sy = _snowD.y
      const sz = _snowD.z
      // мировые направления (снег падает вниз по мировому Y и сносится по мировому X)
      // переводим в оси камеры, раз слой теперь в её координатах
      _snowQ.copy(cam.quaternion).invert()
      _snowWX.set(1, 0, 0).applyQuaternion(_snowQ)
      _snowWY.set(0, -1, 0).applyQuaternion(_snowQ)
      _snowWZ.set(0, 0, 1).applyQuaternion(_snowQ)
      for (let i = 0; i < nNear; i++) {
        const o = i * 3
        const fall = (0.12 + (i % 5) * 0.04) * step
        const wind = (0.05 + ((i * 7) % 5) * 0.02) * step
        const sway = 0.02 * Math.sin(t * 0.5 + i * 1.7) * step
        const drift = 0.015 * Math.cos(t * 0.37 + i * 2.3) * step
        let lx = L[o] - sx + _snowWX.x * (wind + sway) + _snowWY.x * fall + _snowWZ.x * drift
        let ly = L[o + 1] - sy + _snowWX.y * (wind + sway) + _snowWY.y * fall + _snowWZ.y * drift
        let lz = L[o + 2] - sz + _snowWX.z * (wind + sway) + _snowWY.z * fall + _snowWZ.z * drift
        // заворот по граням куба
        lx = ((((lx + HX) % W2) + W2) % W2) - HX
        ly = ((((ly + HX) % W2) + W2) % W2) - HX
        lz = ((((lz + HX) % W2) + W2) % W2) - HX
        // не подпускаем вплотную к объективу — переспавн в случайную точку куба
        if (Math.hypot(lx, ly, lz) < rMin) {
          for (let k = 0; k < 8; k++) {
            const rx = (Math.random() * 2 - 1) * HX
            const ry = (Math.random() * 2 - 1) * HX
            const rz = (Math.random() * 2 - 1) * HX
            if (Math.hypot(rx, ry, rz) >= rMin) {
              lx = rx
              ly = ry
              lz = rz
              break
            }
          }
        }
        L[o] = lx
        L[o + 1] = ly
        L[o + 2] = lz
        a[o] = lx
        a[o + 1] = ly
        a[o + 2] = lz
      }
      np.geometry.attributes.position.needsUpdate = true
    }
  })

  return (
    <>
      <points ref={farRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[farPos, 3]} />
        </bufferGeometry>
        <pointsMaterial map={flake} size={0.3} color="#eef3ff" transparent opacity={0.88} depthWrite={false} sizeAttenuation />
      </points>
      <points ref={nearRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[nearPos, 3]} />
        </bufferGeometry>
        <pointsMaterial map={bokeh} size={0.1} color="#ffffff" transparent opacity={0.85} depthWrite={false} sizeAttenuation />
      </points>
    </>
  )
}

const _snowDir = new THREE.Vector3()
const _snowQ = new THREE.Quaternion()
const _snowD = new THREE.Vector3()
const _snowWX = new THREE.Vector3()
const _snowWY = new THREE.Vector3()
const _snowWZ = new THREE.Vector3()

/* ------------------------------------------------------------------ */
/* дорога: единая плоская геометрия без наложений                      */
/* ------------------------------------------------------------------ */

/**
 * Геометрия полотна ул. Нарядной: прямоугольник от стыка с Советской (x0) до разворотного круга
 * (центр cx, радиус r) + сам круг — ОДНИМ контуром, поэтому плоскости нигде не пересекаются.
 * Форма строится в координатах (x, −z): после поворота на −π/2 по X получаем плоскость XZ.
 */
function useRoadGeometry(x0: number, cx: number, r: number, halfW: number) {
  return useMemo(() => {
    const s = Math.sqrt(r * r - halfW * halfW) // где окружность круга пересекает кромку дороги
    const a = Math.atan2(-halfW, -s) // угол этой точки на окружности
    const shape = new THREE.Shape()
    shape.moveTo(x0, -halfW)
    shape.lineTo(cx - s, -halfW)
    shape.absarc(cx, 0, r, a, -a, false) // дуга через нос круга
    shape.lineTo(x0, halfW)
    shape.closePath()
    return new THREE.ShapeGeometry(shape, 64)
  }, [x0, cx, r, halfW])
}

/**
 * Снежная бровка вдоль Нарядной: полоса по каждому краю дороги + дуга вокруг разворотного круга,
 * тоже одним контуром (кольцо радиуса r..r+bw, разрезанное по x0).
 */
function useBermGeometry(x0: number, cx: number, r: number, halfW: number, bw: number) {
  return useMemo(() => {
    const ri = r
    const ro = r + bw
    const hwO = halfW + bw
    const si = Math.sqrt(ri * ri - halfW * halfW)
    const so = Math.sqrt(ro * ro - hwO * hwO)
    const ao = Math.atan2(-hwO, -so)
    const ai = Math.atan2(halfW, -si)
    const shape = new THREE.Shape()
    shape.moveTo(x0, -hwO)
    shape.lineTo(cx - so, -hwO)
    shape.absarc(cx, 0, ro, ao, -ao, false) // внешняя дуга через нос
    shape.lineTo(x0, hwO)
    shape.lineTo(x0, halfW)
    shape.lineTo(cx - si, halfW)
    shape.absarc(cx, 0, ri, ai, -ai, true) // внутренняя дуга обратно
    shape.lineTo(x0, -halfW)
    shape.closePath()
    return new THREE.ShapeGeometry(shape, 64)
  }, [x0, cx, r, halfW, bw])
}

/** Сосна (задник за тупиком — «сосновый лес» из референса). */
function Pine({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  return (
    <group position={[x, 0, z]} scale={s}>
      <mesh position={[0, 1.1, 0]}>
        <cylinderGeometry args={[0.14, 0.22, 2.2, 6]} />
        <meshStandardMaterial color="#2a2521" roughness={1} />
      </mesh>
      {[
        [2.2, 3.4, 1.5],
        [4.0, 2.9, 1.15],
        [5.5, 2.3, 0.8],
      ].map(([y, h, rad], i) => (
        <group key={i}>
          <mesh position={[0, y + h / 2, 0]}>
            <coneGeometry args={[rad, h, 8]} />
            <meshStandardMaterial color={i === 0 ? '#1e3a2d' : i === 1 ? '#22412f' : '#274835'} roughness={1} />
          </mesh>
          <mesh position={[0, y + h * 0.82, 0]}>
            <coneGeometry args={[rad * 0.55, h * 0.36, 8]} />
            <meshStandardMaterial color="#cfdcec" roughness={1} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/* ---------------- КТ-5: наведение/выбор участка ---------------- */

const _pinTex = new Map<string, THREE.CanvasTexture>()

/** КТ-14: крупный бейдж-обозначение участка на плане: круг + номер + статус. */
/** КТ-15: компактная метка участка — маленькая плашка «№ N · в продаже» (у проданных — только номер).
 *  Информирует, что дом в продаже, и НЕ перекрывает дом: метка втрое меньше прежнего круга
 *  и вынесена в палисадник перед домом (между улицей и фасадом). */
function pinTexture(n: number, avail = false) {
  const key = `${n}-${avail ? 1 : 0}-kt15`
  let t = _pinTex.get(key)
  if (t) return t
  const W = avail ? 512 : 176
  const H = avail ? 160 : 128
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  g.clearRect(0, 0, W, H)
  const FAM = '"DejaVu Sans", Arial, sans-serif'
  const rr = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath()
    g.moveTo(x + r, y)
    g.arcTo(x + w, y, x + w, y + h, r)
    g.arcTo(x + w, y + h, x, y + h, r)
    g.arcTo(x, y + h, x, y, r)
    g.arcTo(x, y, x + w, y, r)
    g.closePath()
  }
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (avail) {
    rr(4, 8, W - 8, H - 16, (H - 16) / 2)
    g.fillStyle = 'rgba(255,197,122,0.96)'
    g.fill()
    g.lineWidth = 5
    g.strokeStyle = 'rgba(255,240,210,0.92)'
    g.stroke()
    g.fillStyle = '#1b1205'
    const txt = `№ ${n} · в продаже`
    let fs = 64
    g.font = `bold ${fs}px ${FAM}`
    while (g.measureText(txt).width > W - 60 && fs > 28) {
      fs -= 2
      g.font = `bold ${fs}px ${FAM}`
    }
    g.fillText(txt, W / 2, H / 2 + 3)
  } else {
    rr(6, 12, W - 12, H - 24, (H - 24) / 2)
    g.fillStyle = 'rgba(12,18,32,0.72)'
    g.fill()
    g.lineWidth = 4
    g.strokeStyle = 'rgba(150,170,200,0.55)'
    g.stroke()
    g.fillStyle = 'rgba(196,210,232,0.88)'
    g.font = `bold ${n >= 10 ? 60 : 68}px ${FAM}`
    g.fillText(`№ ${n}`, W / 2, H / 2 + 2)
  }
  t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _pinTex.set(key, t)
  return t
}

/** КТ-15: соотношение сторон текстуры метки (ширина/высота) — чтобы спрайт не растягивался */
const pinAspect = (avail: boolean) => (avail ? 512 / 160 : 176 / 128)

/** КТ-14: «призрачная схема» дома — контур пятна дома и крыши (конёк + вальмы) на снегу участка. */
function ghostTexture(avail: boolean) {
  const key = `ghost-${avail ? 1 : 0}`
  let t = _pinTex.get(key)
  if (t) return t
  const S = 256
  const c = document.createElement('canvas')
  c.width = S
  c.height = S
  const g = c.getContext('2d')!
  g.clearRect(0, 0, S, S)
  const m = 10
  g.lineJoin = 'round'
  g.strokeStyle = avail ? 'rgba(255,205,130,0.95)' : 'rgba(150,170,200,0.55)'
  g.lineWidth = 10
  g.strokeRect(m, m, S - m * 2, S - m * 2)
  g.lineWidth = 6
  g.beginPath()
  g.moveTo(46, S / 2)
  g.lineTo(S - 46, S / 2)
  g.moveTo(m, m)
  g.lineTo(46, S / 2)
  g.moveTo(S - m, m)
  g.lineTo(S - 46, S / 2)
  g.moveTo(m, S - m)
  g.lineTo(46, S / 2)
  g.moveTo(S - m, S - m)
  g.lineTo(S - 46, S / 2)
  g.stroke()
  t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _pinTex.set(key, t)
  return t
}

/** Мягкая подсветка участка: тёплое пятно на снегу + «номерок» над домом. */
function PlotMark({
  n,
  x,
  w,
  avail = false,
  houseW = 13.5,
  houseD = 10.7,
}: {
  n: number
  x: number
  w: number
  avail?: boolean
  houseW?: number
  houseD?: number
}) {
  const glow = glowTexture()
  const hovered = useUi((s) => s.hovered)
  const selected = useUi((s) => s.selected)
  const plane = useRef<THREE.MeshBasicMaterial>(null)
  const spr = useRef<THREE.SpriteMaterial>(null)
  const mesh = useRef<THREE.Mesh>(null)
  const pin = useRef<THREE.Sprite>(null)
  // КТ-11: тёплый ореол у окна при наведении/выборе участка
  const aura = useRef<THREE.SpriteMaterial>(null)
  const auraSpr = useRef<THREE.Sprite>(null)
  // КТ-14: призрачная схема дома (видна только в режиме «План»)
  const ghost = useRef<THREE.MeshBasicMaterial>(null)
  const ghostMesh = useRef<THREE.Mesh>(null)
  useFrame(({ clock, size, camera }, dt) => {
    const t = clock.elapsedTime
    // КТ-14: режим «План» — крупные бейджи-обозначения (номер + статус) видимы у всех участков,
    // размер бейджа держится постоянным на экране (масштаб пересчитывается от камеры);
    // у продающихся — золотая пульсирующая «призрачная схема» дома, у проданных — серая.
    if (useUi.getState().plan) {
      const k = Math.min(1, dt * 8)
      if (spr.current) spr.current.opacity += (1 - spr.current.opacity) * k
      if (plane.current) plane.current.opacity += ((avail ? 0.34 : 0) - plane.current.opacity) * k
      if (aura.current) aura.current.opacity += (0 - aura.current.opacity) * k
      if (ghost.current) ghost.current.opacity += ((avail ? 0.66 + 0.22 * Math.sin(t * 2.2) : 0.3) - ghost.current.opacity) * k
      if (pin.current) {
        pin.current.visible = true
        // КТ-15: маленькая метка с постоянным экранным размером (30 px «в продаже», 22 px — продан);
        // стоит в палисаднике перед домом (между улицей и фасадом), а не на крыше
        const fov = (((camera as THREE.PerspectiveCamera).fov ?? 38) * Math.PI) / 180
        const pxPerM = size.height / 2 / (Math.tan(fov / 2) * Math.max(1, useUi.getState().cam.dist))
        const sc = (avail ? 30 : 22) / Math.max(0.05, pxPerM)
        pin.current.scale.set(sc * pinAspect(avail), sc, 1)
        pin.current.position.set(x, 0.9, L.houseFrontZ_m - 4.4)
      }
      if (mesh.current) mesh.current.visible = (plane.current?.opacity ?? 0) > 0.004
      if (ghostMesh.current) ghostMesh.current.visible = (ghost.current?.opacity ?? 0) > 0.01
      if (auraSpr.current) auraSpr.current.visible = false
      return
    }
    if (pin.current) {
      // КТ-15: в объёме — прежний номерок над крышей, но в форме вытянутой плашки (без растяжения текстуры)
      const sc3 = 2.6
      pin.current.scale.set(sc3 * pinAspect(avail), sc3, 1)
      pin.current.position.set(x, 9.4, L.houseFrontZ_m + houseD / 2)
    }
    if (ghost.current) ghost.current.opacity += (0 - ghost.current.opacity) * Math.min(1, dt * 8)
    if (ghostMesh.current) ghostMesh.current.visible = (ghost.current?.opacity ?? 0) > 0.01
    const job = selected === n ? 0.44 + 0.05 * Math.sin(t * 2.1) : hovered === n ? 0.3 : 0
    const jop = selected === n ? 1 : hovered === n ? 0.9 : 0
    const jaura = selected === n ? 0.32 : hovered === n ? 0.24 : 0
    const k = Math.min(1, dt * 6)
    if (plane.current) plane.current.opacity += (job - plane.current.opacity) * k
    if (spr.current) spr.current.opacity += (jop - spr.current.opacity) * k
    if (aura.current) aura.current.opacity += (jaura - aura.current.opacity) * k
    if (mesh.current) mesh.current.visible = (plane.current?.opacity ?? 0) > 0.004
    if (pin.current) pin.current.visible = (spr.current?.opacity ?? 0) > 0.02
    if (auraSpr.current) auraSpr.current.visible = (aura.current?.opacity ?? 0) > 0.01
  })
  return (
    <group>
      {/* КТ-14: призрачная схема дома — парит над крышей (в плане видно сверху) */}
      <mesh ref={ghostMesh} rotation={[-Math.PI / 2, 0, 0]} position={[x, 8.2, L.houseFrontZ_m + houseD / 2]} visible={false}>
        <planeGeometry args={[houseW + 1.2, houseD + 1.2]} />
        <meshBasicMaterial ref={ghost} map={ghostTexture(avail)} transparent opacity={0} depthWrite={false} />
      </mesh>
      <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.17, 9.5]} visible={false}>
        <planeGeometry args={[w * 1.15, 17]} />
        <meshBasicMaterial ref={plane} map={glow} color="#ffb055" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <sprite ref={pin} position={[x, 9.4, 13]} scale={[3.6, 3.6, 1]} visible={false}>
        <spriteMaterial ref={spr} map={pinTexture(n, avail)} transparent opacity={0} depthWrite={false} fog={false} depthTest={false} />
      </sprite>
      <sprite ref={auraSpr} position={[x - 3.1, 2.7, 12.9]} scale={[9.5, 6, 1]} visible={false}>
        <spriteMaterial ref={aura} map={glow} color="#ffb055" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
    </group>
  )
}

/** КТ-25: видимый размер капельки на экране, px (не зависит от масштаба) */
const DOT_PX = 16
let _saleDotTex: THREE.CanvasTexture | null = null
/** КТ-22/КТ-25: текстура-маркер 64×64 для капелек над домами в продаже — тёмный ободок + золотое ядро с бликом,
 *  чтобы не терялись на светлом снегу и ночном небе. */
function saleDotTexture() {
  if (_saleDotTex) return _saleDotTex
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  // тёмный ободок (контраст со снегом/небом)
  let grd = g.createRadialGradient(32, 32, 14, 32, 32, 31)
  grd.addColorStop(0, 'rgba(8,13,25,0.96)')
  grd.addColorStop(0.7, 'rgba(8,13,25,0.9)')
  grd.addColorStop(1, 'rgba(8,13,25,0)')
  g.fillStyle = grd
  g.beginPath()
  g.arc(32, 32, 31, 0, Math.PI * 2)
  g.fill()
  // золотое ядро со светлым бликом сверху-слева
  grd = g.createRadialGradient(27, 25, 1, 32, 32, 19)
  grd.addColorStop(0, '#ffe9c4')
  grd.addColorStop(0.28, '#ffd089')
  grd.addColorStop(0.72, '#ffab3d')
  grd.addColorStop(1, '#ff8d1c')
  g.fillStyle = grd
  g.beginPath()
  g.arc(32, 32, 18, 0, Math.PI * 2)
  g.fill()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _saleDotTex = t
  return t
}

/**
 * КТ-22: капельки над домами в продаже (№1, 7, 9) — один Points на три вершины (1 draw call).
 * Видны в обычном режиме, когда ничего не выбрано и не включён «План»; у наведённого дома капелька гаснет
 * (наведение показывает прежний маячок). Выбран любой дом — капелек нет (работает маячок PlotMark).
 * Покачивание: y + 0.12*sin(t*1.4 + n). Размер постоянный на экране (~16 px, КТ-25) при любом масштабе.
 */
function SaleDots({ plots }: { plots: Plot[] }) {
  const items = useMemo(
    () =>
      plots
        .filter((p) => p.status === 'available')
        .map((p) => {
          const houseD = (L.houseDepthByType_m as Record<string, number>)[p.houseType] ?? L.houseDepth_m
          return {
            n: p.number,
            x: p.layout.x_center_m + (p.houseType === 'with_garage' ? 0 : 2.0),
            y: 8.8,
            z: L.houseFrontZ_m + houseD / 2,
          }
        }),
    [plots],
  )
  const pos = useMemo(() => {
    const a = new Float32Array(items.length * 3)
    for (let i = 0; i < items.length; i++) {
      a[i * 3] = items[i].x
      a[i * 3 + 1] = items[i].y
      a[i * 3 + 2] = items[i].z
    }
    return a
  }, [items])
  const ref = useRef<THREE.Points>(null)
  const tmp = useMemo(() => new THREE.Vector3(), [])
  // КТ-22: ?debug детерминирован (Math.random = mulberry32), а создание новых three-объектов тратит 4 случайных числа на uuid.
  // Поэтому объекты капелек появляются после первого кадра — тогда последовательность ближнего слоя снега совпадает с эталоном.
  const [on, setOn] = useState(false)
  const onRef = useRef(false)
  useFrame(({ clock, camera, size }) => {
    if (!onRef.current) {
      onRef.current = true
      setOn(true)
    }
    const pts = ref.current
    if (!pts) return
    const st = useUi.getState()
    const show = st.selected == null && !st.plan
    if (pts.visible !== show) pts.visible = show
    if (!show) return
    const t = clock.elapsedTime
    const reduced = prefersReducedMotion()
    const amp = reduced ? 0 : 0.12 // КТ-22: при «уменьшить движение» капельки стоят
    const arr = pts.geometry.attributes.position.array as Float32Array
    let depth = 0
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      arr[i * 3] = it.x
      arr[i * 3 + 1] = st.hovered === it.n ? -999 : it.y + amp * Math.sin(t * 1.4 + it.n)
      arr[i * 3 + 2] = it.z
      tmp.set(it.x, it.y, it.z)
      depth += camera.position.distanceTo(tmp)
    }
    pts.geometry.attributes.position.needsUpdate = true
    const mat = pts.material as THREE.PointsMaterial
    // КТ-25: крупнее + лёгкое «дыхание», чтобы маркер продажи читался на общем плане
    const pulse = reduced ? 1 : 1 + 0.08 * Math.sin(t * 2.2)
    mat.size = (DOT_PX * pulse * (depth / Math.max(1, items.length))) / Math.max(1, size.height * 0.5)
  })
  if (!on) return null
  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[pos, 3]} />
      </bufferGeometry>
      <pointsMaterial map={saleDotTexture()} color="#ffffff" size={DOT_PX} transparent opacity={1} depthWrite={false} sizeAttenuation />
    </points>
  )
}

export default function Street() {
  const plots = plotsData.plots as Plot[]
  const zF = L.plotFrontZ_m
  const halfRoad = L.roadHalfWidth
  const dead = L.deadEnd // разворотный круг в конце улицы (вплотную за 10-м участком)
  const SOV_X1 = L.sovetskaya.rightEdgeX_m // правый край Советской = начало Нарядной (стык без нахлёста)
  const roadGeo = useRoadGeometry(SOV_X1, dead.centerX_m, dead.radius_m, halfRoad)
  const bermGeo = useBermGeometry(SOV_X1, dead.centerX_m, dead.radius_m, halfRoad, 0.5)
  // сосны за тупиком (сосновый лес из референса); впереди — место под будущий дом лицом к выезду
  // КТ-10c: сдвинуты на +bufferX_m вместе с тупиком (было 213..256)
  const pines: [number, number, number][] = [
    [253, -9, 1.1], [259, 12, 0.95], [259, -16, 1.05], [261, -2, 1.3],
    [264, 9, 1.0], [267, -8, 1.2], [268, 22, 1.1], [272, 2, 1.3], [271, -18, 0.9],
    [276, 11, 1.15], [279, -5, 1.05], [282, 18, 1.0], [283, -14, 1.2], [288, 4, 1.1],
    [290, -9, 1.25], [295, 14, 0.95], [296, -2, 1.05],
  ]

  const ghosts = [
    ...L.extraHouses.rightSide.map((g: { x: number; w: number }) => ({ x: g.x + g.w / 2, z: 22, rot: 0 })),
    ...L.extraHouses.leftSide.map((g: { x: number; z: number }) => ({ x: g.x + 9.75, z: g.z + 20.5, rot: Math.PI })),
  ]
  // общие границы участков (середина стыка) + крайние края ряда — по ним ставятся боковые заборы
  const sideFences = useMemo(() => {
    const ps = [...plots].sort((a, b) => a.layout.x_center_m - b.layout.x_center_m)
    const xs: number[] = []
    ps.forEach((p, i) => {
      const l = p.layout.x_center_m - p.layout.width_m / 2
      const r = p.layout.x_center_m + p.layout.width_m / 2
      if (i === 0) xs.push(l + 0.06)
      if (i < ps.length - 1) {
        const nr = ps[i + 1].layout.x_center_m - ps[i + 1].layout.width_m / 2
        xs.push((r + nr) / 2)
      }
      if (i === ps.length - 1) xs.push(r - 0.06)
    })
    return xs
  }, [plots])
  // КТ-10c: первый фонарь — в буферной полосе у Советской (18), остальные — прежние, сдвинутые на bufferX_m
  const lampXs = [18, 56, 92, 128, 164, 200, 230]
  // КТ-11: дым из труб — у части жилых (lit) домов; на low-тире только у двух
  const smokeHouses = useMemo(() => new Set(IS_HIGH ? [2, 4, 6, 8] : [2, 6]), [])
  const driftList = useDrifts()
  const pointerDown = useRef<{ x: number; y: number; t: number } | null>(null)
  // КТ-11c: процедурные карты снега (одна на землю, одна на участки) и текстура контактной тени
  // КТ-12 волна 6: шаг плитки мельче (36→20 м, 16→10 м) + карта рельефа — микро-контраст снега вблизи
  const groundMap = useMemo(() => snowMap(1100, 2700, 12), [])
  const yardMap = useMemo(() => snowMap(20, 36, 12), [])
  const groundBump = useMemo(() => snowBumpMap(1100, 2700, 12), [])
  const yardBump = useMemo(() => snowBumpMap(20, 36, 12), [])
  const contact = contactShadowTexture()

  return (
    <group>
      {/* земля */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[110, 0, 350]}
        onPointerDown={(e) => {
          pointerDown.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY, t: tapT(e) }
        }}
        onPointerUp={(e) => {
          const d = pointerDown.current
          pointerDown.current = null
          if (!d) return
          const moved = Math.hypot(e.nativeEvent.clientX - d.x, e.nativeEvent.clientY - d.y)
          if (moved < 7 && tapT(e) - d.t < 700 && useUi.getState().selected != null) {
            useUi.getState().close()
          }
        }}
      >
        <planeGeometry args={[1100, 2700]} />
        <meshStandardMaterial color={COL.snow} roughness={1} map={groundMap} bumpMap={groundBump} bumpScale={2.2} />
      </mesh>

      {/* задний проезд снесён; на его заезде (x −5, z 47..61) — магазин с парковкой (Store.tsx) */}
      {/* задний забор по границе участков (z = 44.2) — КТ-10c: по всей длине ряда (было 200 м от x=-5) */}
      <mesh position={[(PLOT_X0 + PLOT_X1) / 2, 1, 44.2]}>
        <boxGeometry args={[PLOT_X1 - PLOT_X0, 2, 0.07]} />
        <meshStandardMaterial color={COL.fence} roughness={0.8} />
      </mesh>

      {/* ул. Нарядная: прямое полотно + разворотный круг в торце — один контур, без наложений */}
      <mesh geometry={roadGeo} position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshStandardMaterial color={COL.road} roughness={1} side={THREE.DoubleSide} />
      </mesh>
      {/* бровка (снег по краю): полосы вдоль дороги + дуга вокруг разворота */}
      <mesh geometry={bermGeo} position={[0, 0.1, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshStandardMaterial color={COL.snow} roughness={1} side={THREE.DoubleSide} />
      </mesh>
      {/* ул. Советская: заканчивается ровно на стыке x = SOV_X1 — полотна только примыкают, не пересекаются */}
      <mesh position={[SOV_X1 - L.sovetskaya.width_m / 2, 0.03, SOV_ZC]}>
        <boxGeometry args={[L.sovetskaya.width_m, 0.06, SOV_LEN]} />
        <meshStandardMaterial color={COL.road} roughness={1} />
      </mesh>
      {/* сосновый лес за тупиком */}
      {pines.map(([px, pz, ps], i) => (
        <Pine key={i} x={px} z={pz} s={ps} />
      ))}

      {plots.map((p) => {
        const x = p.layout.x_center_m
        const w = p.layout.width_m
        const d = p.layout.depth_m
        const hasGarage = p.houseType === 'with_garage'
        const avail = p.status === 'available'
        const half = w / 2
        const lit = avail || p.number % 2 === 0
        // КТ-11: у каждого дома своя «температура» света в окне (янтарь / жёлтый / оранжевый / светлая лампа)
        const tone = (p.number * 7 + 1) % 4

        // дом: оба типа — один и тот же объём A (13.5 × 10.7): с гаражным крылом или без него.
        // без крыла (фасад 9.5) объём сдвигается к центру участка на 2.0 м — по 5.0 м до забора с каждой стороны
        const halfW = 13.5 / 2
        const houseShift = hasGarage ? 0 : 2.0
        const doorPlotX = x + houseShift + 1.75 // центр двери/ниши в координатах участка
        // ворота гаража: крыло стоит у левого края фасада (лево = +X), ворота X 0.4–3.6 от левого края

        // проём в заборе: с гаражом — под ворота (fromLeft 0.4..3.6), без гаража — калитка 1.2 м к двери
        const gap0 = hasGarage ? x + (halfW - 3.6) : doorPlotX - 0.6
        const gap1 = hasGarage ? x + (halfW - 0.4) : doorPlotX + 0.6

        return (
          <group key={p.number}>
            {/* клик/наведение: невидимый объём на фасадной части (порог касания 7 px — не мешает сдвигать диораму) */}
            <mesh
              position={[x, 3.1, 13.5]}
              onPointerOver={(e) => {
                e.stopPropagation()
                useUi.getState().hover(p.number)
              }}
              onPointerOut={(e) => {
                e.stopPropagation()
                if (useUi.getState().hovered === p.number) useUi.getState().hover(null)
              }}
              onPointerDown={(e) => {
                e.stopPropagation()
                pointerDown.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY, t: tapT(e) }
              }}
              onPointerUp={(e) => {
                e.stopPropagation()
                const d = pointerDown.current
                pointerDown.current = null
                if (!d) return
                const moved = Math.hypot(e.nativeEvent.clientX - d.x, e.nativeEvent.clientY - d.y)
                if (moved < 7 && tapT(e) - d.t < 700) useUi.getState().select(p.number)
              }}
            >
              <boxGeometry args={[w - 0.6, 6.2, 21.4]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
            </mesh>
            <PlotMark n={p.number} x={x + houseShift} w={w} avail={avail} houseW={(L.houseWidthByType_m as Record<string, number>)[p.houseType] ?? L.houseWidth_m} houseD={(L.houseDepthByType_m as Record<string, number>)[p.houseType] ?? L.houseDepth_m} />

            {/* участок */}
            <mesh position={[x, 0.012, zF + d / 2]}>
              <boxGeometry args={[w - 0.2, 0.02, d]} />
              <meshStandardMaterial color={COL.yard} roughness={1} map={yardMap} bumpMap={yardBump} bumpScale={2.2} />
            </mesh>

            {/* въезд к воротам гаража */}
            {hasGarage && (
              <mesh position={[x + halfW - 2.0, 0.03, (zF + 0.15 + L.garageWing.frontZ_m) / 2]}>
                <boxGeometry args={[3.2, 0.04, L.garageWing.frontZ_m - zF - 0.15]} />
                <meshStandardMaterial color={COL.drive} roughness={1} />
              </mesh>
            )}
            {/* дорожка от калитки к ступени ниши (центр от левого края 5.0 = центр двери) */}
            {!hasGarage && (
              <mesh position={[doorPlotX, 0.03, (zF + 0.15 + L.houseFrontZ_m - 0.34) / 2]}>
                <boxGeometry args={[1.4, 0.04, L.houseFrontZ_m - 0.34 - zF - 0.15]} />
                <meshStandardMaterial color={COL.path} roughness={1} />
              </mesh>
            )}

            {/* забор по фасаду с проёмом */}
            <Fence x0={x - half + 0.1} x1={gap0} z={zF + 0.15} />
            <Fence x0={gap1} x1={x + half - 0.1} z={zF + 0.15} />
            {/* столбы по краям проёма */}
            {[gap0, gap1].map((gx) => (
              <mesh key={gx} position={[gx, 1.05, zF + 0.15]}>
                <boxGeometry args={[0.22, 2.3, 0.22]} />
                <meshStandardMaterial color={COL.post} roughness={0.8} />
              </mesh>
            ))}
            {/* КТ-13: деревянные ворота в проёме забора — с гаражом широкие (двустворчатые),
                без гаража — калитка у двери */}
            <Gate x0={gap0 + 0.13} x1={gap1 - 0.13} z={zF + 0.15} h={hasGarage ? 2.0 : 1.92} />

            {/* КТ-11c: контактная тень под домом — мягкое пятно на снегу вокруг цоколя */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[x + houseShift, 0.039, L.houseFrontZ_m + 5.35]}>
              <planeGeometry args={[22.5, 19]} />
              <meshBasicMaterial map={contact} color="#0b1526" transparent opacity={0.55} depthWrite={false} />
            </mesh>

            {/* дом (КТ-11c: variant — лёгкий разброс тона стен/кровли между участками) */}
            <group position={[x + houseShift, 0, L.houseFrontZ_m]}>
              <HouseA lit={lit} withGarage={hasGarage} tone={tone} variant={p.number % 3} />
            </group>

            {/* КТ-11: дым из трубы у жилых домов */}
            {smokeHouses.has(p.number) && (
              <ChimneySmoke x={x + houseShift + 1.1} y={5.8} z={L.houseFrontZ_m + 6.25} seed={p.number} n={IS_HIGH ? 9 : 6} />
            )}

            {/* тёплый отсвет от больших окон у продающихся домов */}
            {avail && (
              <>
                <pointLight
                  position={[x + houseShift - 3.1, 2.1, L.houseFrontZ_m - 1.5]}
                  color="#ffb055"
                  intensity={22}
                  distance={14}
                  decay={2}
                />
                {/* мягкое пятно света на снегу перед окнами */}
                <WindowSpill x={x + houseShift} z={L.houseFrontZ_m - 2.4} w={9.5} d={7} op={0.36} />
              </>
            )}
            {!avail && lit && <WindowSpill x={x + houseShift} z={L.houseFrontZ_m - 2.2} w={7} d={5} op={0.16} />}
          </group>
        )
      })}

      {/* фонари вдоль улицы */}
      {lampXs.map((lx) => (
        <StreetLamp key={lx} x={lx} z={-4.4} seed={lx} />
      ))}

      {/* чужие дома — приглушённые силуэты в тумане */}
      {ghosts.map((g, i) => (
        <group key={i} position={[g.x, 0, g.z]}>
          <GhostHouse rot={g.rot} />
        </group>
      ))}

      {/* боковые заборы между участками (низкий штакетник, не глухой) */}
      <SideFences xs={sideFences} z0={zF + 0.22} z1={44.12} />

      {/* территория за домами: задворки участков + задний проезд вдоль ряда чужих домов */}
      <Backyards />
      <BackLane />

      <Tracks />
      <Traffic />
      <Drifts positions={driftList} />
      <Footprints plots={plots} />
      <Forest />
      <NeighbourRows />
      <Store />

      {/* КТ-11: морозная дымка и снежная пыль в лучах фонарей */}
      <Haze />
      <LampDust xs={lampXs} />
      <Snowfall />
      <SaleDots plots={plots} />
    </group>
  )
}
