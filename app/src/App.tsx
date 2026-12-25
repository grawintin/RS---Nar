import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import Street from './scene/Street'
import NightSky from './scene/NightSky'
import CameraRig from './scene/CameraRig'
import Overlay from './ui/Overlay'
import { ATMOS, ATMOS_DAY } from './scene/daylight'
import { goalHouseOpen, useUi } from './scene/ui'
import { PLOTS } from './scene/plots'
import { FOG_FAR, FOG_NEAR, FOV, focusCam, viewport } from './scene/diorama'
import { dedupeGeometries, lambertize, mergeSoftOverlays, mergeStatic, setupShadows, shareMaterials } from './scene/optimize'
import { IS_HIGH, QUALITY } from './scene/quality'
import { DEBUG } from './scene/debug'

const INITIAL_QS = new URLSearchParams(window.location.search)
const INITIAL_PLOT_N = Number(INITIAL_QS.get('plot'))
const INITIAL_PLOT = Number.isFinite(INITIAL_PLOT_N) ? (PLOTS.find((p) => p.number === INITIAL_PLOT_N) ?? null) : null
const INITIAL_HIDE_UI = INITIAL_QS.get('ui') === '0'

function SceneDump() {
  const { scene, camera, gl } = useThree()
  useEffect(() => {
    const w = window as unknown as {
      __scene?: THREE.Scene
      __cam?: THREE.Camera
      __gl?: THREE.WebGLRenderer
      __ui?: typeof useUi
      __project?: (x: number, y: number, z: number) => [number, number]
      __THREE?: typeof THREE
    }
    w.__scene = scene
    w.__cam = camera
    w.__gl = gl
    w.__ui = useUi
    // мировая точка → координаты экрана (для проверок кликами)
    // КТ-12 hero: доступ к THREE из консоли/проб (рейкаст «что перекрывает дом»)
    w.__THREE = THREE
    w.__project = (x, y, z) => {
      const v = new THREE.Vector3(x, y, z).project(camera)
      return [Math.round((v.x * 0.5 + 0.5) * window.innerWidth), Math.round((-v.y * 0.5 + 0.5) * window.innerHeight)]
    }
    // оптимизация: одинаковые статические материалы — в общие (КТ-10); КТ-11: флаги теней + статическая карта теней
    const t = window.setTimeout(() => {
      const opt = shareMaterials(scene)
      const lam = lambertize(scene)
      // КТ-20 (R-1/R-2): статика — в один меш на материал, дубли геометрий — на общую
      const mrg = mergeStatic(scene)
      const dd = dedupeGeometries(scene)
      // КТ-20 (R-6): полупрозрачные AO-полосы/контактные тени — в один меш на подпись материала
      const soft = mergeSoftOverlays(scene)
      const sh = IS_HIGH ? setupShadows(scene, gl) : null
      ;(window as unknown as { __opt?: unknown; __q?: string }).__opt = { ...opt, lambert: lam, merge: mrg, dedupe: dd, soft, shadows: sh, q: QUALITY }
      ;(window as unknown as { __q?: string }).__q = QUALITY
    }, 150)
    return () => window.clearTimeout(t)
  }, [scene, camera, gl])

  // КТ-21: потеря WebGL-контекста (вкладка в фоне, нехватка памяти, сбой драйвера) —
  // понятное сообщение в #nv-err с кнопкой «Перезагрузить»; восстановление контекста —
  // перезагрузка страницы (сцена собирается заново с тем же адресом/выбранным участком).
  useEffect(() => {
    const el = gl.domElement
    const lost = (e: Event) => {
      e.preventDefault()
      const box = document.getElementById('nv-err')
      if (!box) return
      box.textContent = ''
      const b = document.createElement('b')
      b.textContent = '3D-сцена остановилась'
      const msg = document.createTextNode(
        'Браузер забрал WebGL-контекст (вкладка была в фоне, нехватка памяти или сбой драйвера). Перезагрузите страницу, чтобы вернуть сцену.',
      )
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.textContent = 'Перезагрузить'
      btn.style.cssText =
        'margin-top:8px;padding:7px 14px;border:1px solid #ffc57a80;border-radius:999px;background:#ffc57a33;color:#ffe3bd;font:600 13px system-ui,sans-serif;cursor:pointer'
      btn.addEventListener('click', () => window.location.reload())
      box.append(b, msg, document.createElement('br'), btn)
      box.style.display = 'block'
    }
    const restored = () => window.location.reload()
    el.addEventListener('webglcontextlost', lost, false)
    el.addEventListener('webglcontextrestored', restored, false)
    return () => {
      el.removeEventListener('webglcontextlost', lost, false)
      el.removeEventListener('webglcontextrestored', restored, false)
    }
  }, [gl])
  return null
}

/**
 * КТ-11: предохранитель плавности для high-тира. После прогресса (текстуры, шейдеры) меряем средний кадр:
 * медленнее 45 мс (ниже ~22 к/с) → сначала снижаем DPR до 1; не помогло → запоминаем «low» на сессию
 * и перезагружаемся в облегчённый тир (один раз, без петли). Ручной выбор ?q=high|low не трогаем.
 */
function FrameGuard() {
  if (DEBUG) return null // КТ-19: в режиме ?debug кадр заморожен, авто-снижение тира не нужно
  const setDpr = useThree((s) => s.setDpr)
  const st = useRef({ t0: 0, n: 0, sum: 0, warm: true, dropped: false, done: false, off: false })
  useEffect(() => {
    st.current = { t0: performance.now(), n: 0, sum: 0, warm: true, dropped: false, done: !IS_HIGH, off: new URLSearchParams(window.location.search).has('q') }
  }, [])
  useFrame((_, dt) => {
    const s = st.current
    if (s.done || s.off) return
    const now = performance.now()
    if (s.warm) {
      if (now - s.t0 < 3500) return
      s.warm = false
      s.n = 0
      s.sum = 0
      return
    }
    if (!(dt > 0) || dt > 2) return // вкладка была скрыта — окно не считаем (медленные кадры < 2 с считаем)
    s.sum += dt
    s.n++
    if (s.n < 6 || s.sum < 0.75) return
    const avg = s.sum / s.n
    s.n = 0
    s.sum = 0
    ;(window as unknown as { __fps?: number }).__fps = Math.round(1 / avg)
    if (avg < 0.045) return
    if (!s.dropped) {
      s.dropped = true
      setDpr(1)
      s.t0 = now
      s.warm = true
      return
    }
    s.done = true
    ;(window as unknown as { __fpsDrop?: boolean }).__fpsDrop = true
    try {
      sessionStorage.setItem('nv-q', 'low')
      const url = new URL(location.href)
      url.searchParams.delete('q')
      url.searchParams.delete('qforce')
      location.replace(url.toString())
    } catch {
      /* */
    }
  })
  return null
}

/**
 * КТ-22 (?debug): замер распределения кадров — окно 10 с после прогрева (2.5 с после первого кадра).
 * Только замер: считает интервалы между rAF-кадрами через performance.now(), в логику не вмешивается.
 * Итог — window.__fstats = { n, windowMs, p50, p95, max, over33, over50, fps, __fps, __q, __fpsDrop, nvq }
 * и строка `[nv-frames] …` в console. sessionStorage 'nv-q' читаем сами (может бросить в приватном режиме).
 */
function FrameStats() {
  const st = useRef({ phase: 0, t0: 0, prev: 0, run: 0, deltas: [] as number[] })
  useFrame(() => {
    if (!DEBUG) return
    const s = st.current
    if (s.phase === 3) return
    const now = performance.now()
    if (s.phase === 0) {
      s.t0 = now
      s.prev = now
      s.phase = 1
      return
    }
    if (s.phase === 1) {
      // прогрев: оптимизация сцены (__opt) + 2.5 с, чтобы шейдеры и текстуры устаканились
      if (now - s.t0 < 2500) return
      s.phase = 2
      s.run = now
      s.prev = now
      s.deltas = []
      return
    }
    const dt = now - s.prev
    s.prev = now
    s.deltas.push(dt)
    if (now - s.run < 10000) return
    s.phase = 3
    const d = s.deltas.slice().sort((a, b) => a - b)
    const n = d.length
    const mean = d.reduce((a, b) => a + b, 0) / n
    const pct = (p: number) => d[Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1))]
    const w = window as unknown as { __fps?: number; __q?: string; __fpsDrop?: boolean; __fstats?: unknown }
    let nvq: string | null = null
    try {
      nvq = sessionStorage.getItem('nv-q')
    } catch {
      /* */
    }
    const res = {
      n,
      windowMs: Math.round(now - s.run),
      p50: +pct(0.5).toFixed(1),
      p95: +pct(0.95).toFixed(1),
      max: +d[n - 1].toFixed(1),
      over33: d.filter((v) => v > 33).length,
      over50: d.filter((v) => v > 50).length,
      deltas: d.map((v) => +v.toFixed(1)),
      fps: Math.round(1000 / mean),
      __fps: w.__fps ?? null,
      __q: w.__q ?? null,
      __fpsDrop: w.__fpsDrop === true,
      nvq,
    }
    w.__fstats = res
    console.log(
      `[nv-frames] n=${res.n} p50=${res.p50} p95=${res.p95} max=${res.max} ms, >33мс=${res.over33}, >50мс=${res.over50}, fps=${res.fps}, __fps=${res.__fps}, __q=${res.__q}, __fpsDrop=${res.__fpsDrop}, nv-q=${res.nvq}`
    )
  })
  return null
}

/** КТ-19 (?debug): время сцены стоит на 0 — снег, дым, машины и мерцание света замирают. */
function FreezeTime() {
  const clock = useThree((s) => s.clock)
  useLayoutEffect(() => {
    if (!DEBUG) return
    clock.elapsedTime = 0
    clock.getDelta = () => 0
    clock.getElapsedTime = () => 0
  }, [clock])
  return null
}

function Atmosphere() {
  const day = useUi((s) => s.day)
  const p = day ? ATMOS_DAY : ATMOS
  const gl = useThree((s) => s.gl)
  // КТ-16: экспозиция — своя для вечера и дня; при смене режима обновляется сразу
  useEffect(() => {
    gl.toneMappingExposure = p.exposure
  }, [gl, p.exposure])
  // КТ-20 (R-4): карта теней статична (autoUpdate=false, см. setupShadows), а при смене «Вечер/День»
  // переезжает солнце/луна — перерисовываем карту один раз на переключение, чтобы тени шли от нового света
  useEffect(() => {
    gl.shadowMap.needsUpdate = true
  }, [day, gl])
  // КТ-11: источник света со стороны камеры (юго-запад), цель — середина улицы
  const target = useMemo(() => {
    const t = new THREE.Object3D()
    t.position.set(130, 0, 20)
    return t
  }, [])
  const lightRef = useRef<THREE.DirectionalLight>(null)
  useEffect(() => {
    const l = lightRef.current
    if (!l) return
    l.target = target
    target.updateMatrixWorld()
  }, [target])
  // Днём солнце выше и светит почти отвесно — тени короче, снег живой; вечером — луна сбоку.
  const sunPos: [number, number, number] = day ? [-70, 190, -120] : [-158, 184, -188]
  return (
    <>
      <color attach="background" args={[p.bg]} />
      <fog attach="fog" args={[p.fog, day ? FOG_NEAR * 1.35 : FOG_NEAR, day ? FOG_FAR * 1.5 : FOG_FAR]} />
      <hemisphereLight args={[p.hemiSky, p.hemiGround, p.hemiInt]} />
      <primitive object={target} />
      <directionalLight
        ref={lightRef}
        position={sunPos}
        intensity={day ? ATMOS_DAY.sun : ATMOS.moon}
        color={day ? ATMOS_DAY.sunColor : ATMOS.moonColor}
        castShadow={IS_HIGH}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-240}
        shadow-camera-right={240}
        shadow-camera-top={240}
        shadow-camera-bottom={-240}
        shadow-camera-near={60}
        shadow-camera-far={800}
        shadow-bias={-0.0006}
        shadow-normalBias={0.3}
        shadow-radius={day ? 2.6 : 1.6}
        shadow-intensity={day ? 0.85 : 1}
      />
      <directionalLight position={[180, 120, 240]} intensity={day ? ATMOS_DAY.rim : ATMOS.rim} color={day ? ATMOS_DAY.rimColor : ATMOS.rimColor} />
    </>
  )
}

/**
 * КТ-16: в дневном режиме окна и фонари не должны «светиться». Ищем материалы с emissive
 * и приглушаем их; запоминаем исходную интенсивность, чтобы вернуть при обратном переключении.
 */
function EmissiveMode() {
  const day = useUi((s) => s.day)
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    const k = day ? 0.2 : 1
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
      if (!m) return
      const list = Array.isArray(m) ? m : [m]
      for (const mat of list) {
        const mm = mat as THREE.MeshStandardMaterial
        if (mm.emissiveIntensity === undefined || !mm.emissive) continue
        const ud = mm.userData as { nvEmi?: number }
        if (ud.nvEmi === undefined) ud.nvEmi = mm.emissiveIntensity
        // материалы с оптимизацией общие — храним базу один раз
        mm.emissiveIntensity = ud.nvEmi * k
      }
    })
  }, [day, scene])
  return null
}

export default function App() {
  // стартовые параметры ссылки: время суток и выбранный участок
  useEffect(() => {
    const w = window as unknown as { __nvDone?: () => void }
    if (w.__nvDone) w.__nvDone()
    if (INITIAL_PLOT) {
      // ?plot=N: открываем шторку участка (если UI скрыт — сразу кадрируем без шторки)
      if (INITIAL_HIDE_UI) useUi.setState({ selected: INITIAL_PLOT.number, cam: focusCam(INITIAL_PLOT, viewport(), 0), anim: false })
      else {
        useUi.setState({ selected: INITIAL_PLOT.number })
        goalHouseOpen()
      }
    }
    try {
      const url = new URL(location.href)
      url.searchParams.delete('ui')
      history.replaceState(null, '', url.toString())
    } catch {
      /* file:// — адресную строку не трогаем */
    }
  }, [])

  // прямая ссылка: ?plot=N (после первого применения — не затираем раньше времени)
  const selected = useUi((s) => s.selected)
  const ready = useRef(false)
  useEffect(() => {
    if (!ready.current) {
      ready.current = true
      return
    }
    try {
      const url = new URL(location.href)
      if (selected == null) url.searchParams.delete('plot')
      else url.searchParams.set('plot', String(selected))
      history.replaceState(null, '', url.toString())
    } catch {
      /* file:// — адресную строку не трогаем */
    }
  }, [selected])

  // КТ-16: CSS-слой (виньетка/зерно) — свои для дня
  const day = useUi((s) => s.day)
  useEffect(() => {
    document.body.classList.toggle('nv-daymode', day) // 'nv-daymode', не 'nv-day': класс кнопки .nv-day уже занят
  }, [day])
  // КТ-19: класс для ?debug — css выключает анимации и переходы
  useEffect(() => {
    document.documentElement.classList.toggle('nv-debug', DEBUG)
  }, [])

  const hovered = useUi((s) => s.hovered)
  useEffect(() => {
    document.body.style.cursor = hovered != null ? 'pointer' : ''
  }, [hovered])

  // изменение размера окна: пересчитать кадр выбранного дома / границы камеры
  useEffect(() => {
    const onResize = () => useUi.getState().refresh()
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [])

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Canvas
        style={DEBUG ? { pointerEvents: 'none' } : undefined}
        dpr={[1, 1.5]}
        camera={{ position: [160, 90, -110], fov: FOV, near: 1, far: 3000 }}
        shadows="percentage"
        gl={{ toneMapping: THREE.ACESFilmicToneMapping, powerPreference: 'high-performance' }}
      >
        <Atmosphere />
        <EmissiveMode />
        <FreezeTime />
        <NightSky />
        <Street />
        <CameraRig />
        <SceneDump />
        <FrameGuard />
        <FrameStats />
      </Canvas>
      {/* КТ-11: мягкая виньетка (CSS-слой поверх канваса, клики не перехватывает) */}
      <div className="nv-vignette" aria-hidden="true" />
      {/* КТ-11c: плёночное зерно кадра (мягкий шум поверх сцены, клики не перехватывает) */}
      <div className="nv-grain" aria-hidden="true" />
      {!INITIAL_HIDE_UI && <Overlay />}
    </div>
  )
}
