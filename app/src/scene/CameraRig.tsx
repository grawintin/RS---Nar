import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useUi } from './ui'
import { DEBUG } from './debug'
import { motionMs, prefersReducedMotion } from './motion'
import { AZ, EL, TARGET_Y, DEBUG_CAM, camAz, camEl, camTy, dirOf, clampCam, groundAt, viewport, zoomCam } from './diorama'

type P = { x: number; y: number }

/**
 * Камера-диорама с фиксированным ракурсом.
 * — Сдвиг: перетаскивание «как на карте» — точка земли, за которую взялись, остаётся под пальцем (1:1,
 *   считается лучом в плоскость земли), без инерции и без догоняющего сглаживания.
 * — Масштаб: колесо (к точке курсора), щипок двумя пальцами (к середине) и ползунок интерфейса.
 * — Полёт к дому (КТ-12 hero): пока в состоянии anim, камера летит к cam по дуге — одновременно
 *   сдвигается цель, поворачивается азимут (к фасаду) и меняется угол над горизонтом; масштаб — геометрически
 *   (как зум), с плавным разгоном и торможением. Любой жест сразу перехватывает управление.
 * — Пока открыта карточка участка, карта неподвижна (кадр дома не сбивается).
 */
/** КТ-12 hero: длительность перелёта камеры (к дому и обратно), мс (по времени, не по кадрам). */
const FLIGHT_MS = 950
/** КТ-21: при prefers-reduced-motion полёт не анимируется — 950 мс → 0 (см. motion.ts) */

/** Положение камеры: цель (x, ty, z), наклон (az, el) и дальность. Без az/el/ty — ракурс диорамы. */
type Pose = { x: number; z: number; dist: number; az: number; el: number; ty: number }
const poseOf = (c: { x: number; z: number; dist: number; az?: number; el?: number; ty?: number }): Pose => ({
  x: c.x,
  z: c.z,
  dist: c.dist,
  az: camAz(c),
  el: camEl(c),
  ty: camTy(c),
})
/** Квинтика «плавный старт — плавный стоп»: без рывка на старте и без упора в конце. */
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
/** Кратчайший доворот по азимуту (не крутим на 350°, если нужно 10°). */
const turn = (from: number, to: number) => {
  let d = to - from
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

export default function CameraRig() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const gl = useThree((s) => s.gl)

  /** Фактически отрисованное положение камеры (риг ведёт его сам). */
  const cur = useRef<Pose & { ready: boolean }>({ x: 0, z: 0, dist: 0, az: AZ, el: EL, ty: TARGET_Y, ready: false })
  const ptrs = useRef(new Map<number, P>())
  /** Одиночный палец/мышь: точка земли, которая сейчас «под пальцем». */
  const drag = useRef<{ id: number; gx: number; gz: number } | null>(null)
  /** Два пальца: прошлое расстояние и середина. */
  const pinch = useRef<{ d: number; mx: number; my: number } | null>(null)
  /** КТ-12: полёт к дому — начало и стартовая точка; идёт по времени, а не по числу кадров. */
  const flight = useRef<{ t0: number; from: Pose } | null>(null)
  const flightTimer = useRef<number | null>(null)
  /** КТ-14: инерция карты — скорость цели (м/с) после отпускания пальца; гаснет трением. */
  const inertia = useRef({ vx: 0, vz: 0, on: false })
  /** КТ-14: след движения — из него оценивается скорость на отпускании. */
  const trace = useRef({ t: 0, vx: 0, vz: 0 })
  /** КТ-14: жест был «щипком» (два пальца) — инерцию не запускаем. */
  const wasPinch = useRef(false)

  /**
   * КТ-12: применить камеру немедленно, не дожидаясь кадра useFrame.
   * Нужно на медленном рендере (софт-рендер, слабые устройства): жест должен
   * менять картинку сразу, иначе карта «отстаёт» на кадр-два и клики бьют мимо.
   * Во время полёта (anim) не вмешиваемся — там кадры ведёт useFrame.
   */
  /** КТ-12 hero: поставить камеру по позе (цель + свои наклон и дальность). */
  const place = (p: Pose) => {
    const d = dirOf(p.az, p.el)
    camera.position.set(p.x + d.x * p.dist, p.ty + d.y * p.dist, p.z + d.z * p.dist)
    camera.lookAt(p.x, p.ty, p.z)
    camera.updateMatrixWorld()
    // КТ-12 hero: фактическая поза кадра — для замеров перелёта (window.__camPose)
    const w = window as unknown as { __camPose?: Pose }
    const o = w.__camPose ?? (w.__camPose = { x: 0, z: 0, dist: 0, az: 0, el: 0, ty: 0 })
    copyPose(o, p)
  }
  const copyPose = (dst: Pose, src: Pose) => {
    dst.x = src.x
    dst.z = src.z
    dst.dist = src.dist
    dst.az = src.az
    dst.el = src.el
    dst.ty = src.ty
  }

  const applyNow = () => {
    const st = useUi.getState()
    if (st.anim) return
    const p = poseOf(st.cam)
    copyPose(cur.current, p)
    cur.current.ready = true
    place(p)
  }

  useEffect(() => {
    const finish = () => {
      const st = useUi.getState()
      if (!st.anim) return
      copyPose(cur.current, poseOf(st.cam))
      cur.current.ready = true
      flight.current = null
      useUi.setState({ anim: false })
      applyNow()
    }
    // КТ-12: любое изменение камеры в состоянии (жест карты, ползунок, клавиши, список) применяем сразу,
    // не дожидаясь кадра useFrame — иначе на медленном рендере карта отстаёт и клики бьют мимо.
    const unsub = useUi.subscribe((st, prev) => {
      if (DEBUG) return // КТ-19: фиксированная камера — состояние камеры не применяем
      if (st.cam !== prev.cam && !st.anim) applyNow()
      if (st.anim && !prev.anim) {
        inertia.current.on = false
        flight.current = { t0: performance.now(), from: poseOf(cur.current) }
        if (flightTimer.current != null) window.clearTimeout(flightTimer.current)
        // полёт завершается по таймеру: даже если кадров нет, состояние и камера встанут в цель
        flightTimer.current = window.setTimeout(() => {
          flightTimer.current = null
          finish()
        }, motionMs(FLIGHT_MS))
      } else if (st.anim && prev.anim && st.cam !== prev.cam) {
        // цель сменилась на ходу (закрыли карточку и сразу выбрали другой дом) — летим дальше из текущей точки
        flight.current = { t0: performance.now(), from: poseOf(cur.current) }
        if (flightTimer.current != null) window.clearTimeout(flightTimer.current)
        flightTimer.current = window.setTimeout(() => {
          flightTimer.current = null
          finish()
        }, motionMs(FLIGHT_MS))
      } else if (!st.anim && prev.anim) {
        if (flightTimer.current != null) {
          window.clearTimeout(flightTimer.current)
          flightTimer.current = null
        }
        flight.current = null
      }
    })
    // КТ-12: камера встаёт в нужное положение сразу после монтирования, не дожидаясь первого кадра
    // (на медленном рендере первый кадр может прийти через секунды, и до него луч выбора бьёт мимо)
    applyNow()
    return () => {
      unsub()
      if (flightTimer.current != null) window.clearTimeout(flightTimer.current)
    }
  }, [gl])

  useEffect(() => {
    const el = gl.domElement
    if (DEBUG) return // КТ-19: ввод камеры (жесты, щипок, колесо) отключён

    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const st = useUi.getState()
      if (st.selected != null) return // открыта карточка — карта стоит
      // КТ-14: новое касание мгновенно останавливает инерцию (interruption)
      inertia.current.on = false
      trace.current.vx = 0
      trace.current.vz = 0
      trace.current.t = performance.now()
      if (st.anim) {
        // перехват во время полёта: продолжаем с того места, где камера сейчас на экране
        const c = cur.current
        st.setCam({ x: c.x, z: c.z, dist: c.dist }, false)
      }
      ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        /* без захвата тоже работает */
      }
      if (ptrs.current.size === 1) {
        const g = groundAt(useUi.getState().cam, e.clientX, e.clientY)
        drag.current = g ? { id: e.pointerId, gx: g.x, gz: g.z } : null
        pinch.current = null
        wasPinch.current = false
      } else if (ptrs.current.size === 2) {
        drag.current = null
        wasPinch.current = true
        const [a, b] = Array.from(ptrs.current.values())
        pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }
      }
    }

    const move = (e: PointerEvent) => {
      const p = ptrs.current.get(e.pointerId)
      if (!p) return
      p.x = e.clientX
      p.y = e.clientY
      const ui = useUi.getState()
      if (ui.selected != null) return
      const view = viewport()

      if (ptrs.current.size === 1) {
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        const g = groundAt(ui.cam, e.clientX, e.clientY, view)
        if (!g) return
        // мир едет за пальцем: цель сдвигаем на столько же, на сколько сместилась точка земли
        const dx = d.gx - g.x
        const dz = d.gz - g.z
        const nx = clampCam({ ...ui.cam, x: ui.cam.x + dx, z: ui.cam.z + dz }, view)
        // КТ-12: опорная точка — за ней мир «держится» пальцем; после сдвига она там, где реально оказалась
        // (с учётом ограничений карты), иначе каждый следующий шаг съедал бы предыдущий
        // КТ-14: скорость перемещения цели — для инерции после отпускания
        const now = performance.now()
        const dts = Math.max(8, now - trace.current.t) / 1000
        const vx = (nx.x - ui.cam.x) / dts
        const vz = (nx.z - ui.cam.z) / dts
        trace.current.vx = trace.current.vx * 0.4 + vx * 0.6
        trace.current.vz = trace.current.vz * 0.4 + vz * 0.6
        trace.current.t = now
        d.gx = g.x + (nx.x - ui.cam.x)
        d.gz = g.z + (nx.z - ui.cam.z)
        ui.setCam(nx, false)
        return
      }

      if (ptrs.current.size >= 2) {
        const [a, b] = Array.from(ptrs.current.values())
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        let cam = ui.cam
        const pn = pinch.current
        if (pn) {
          // середина пальцев двигает карту, расстояние — масштаб (точка под серединой остаётся на месте)
          const g0 = groundAt(cam, pn.mx, pn.my, view)
          const g1 = groundAt(cam, mx, my, view)
          if (g0 && g1) cam = clampCam({ ...cam, x: cam.x + g0.x - g1.x, z: cam.z + g0.z - g1.z }, view)
          if (d > 24 && pn.d > 24) cam = zoomCam(cam, pn.d / d, view, mx, my)
        }
        pinch.current = { d, mx, my }
        ui.setCam(cam, false)
      }
    }

    const up = (e: PointerEvent) => {
      ptrs.current.delete(e.pointerId)
      if (drag.current && drag.current.id === e.pointerId) drag.current = null
      if (ptrs.current.size < 2) pinch.current = null
      if (ptrs.current.size === 0) {
        const v = trace.current
        const idle = performance.now() - v.t
        // КТ-14: палец отпущен на ходу — карта едет дальше по инерции, скорость гаснет трением
        if (!prefersReducedMotion() && !wasPinch.current && idle < 90 && Math.hypot(v.vx, v.vz) > 25) {
          const sp = Math.hypot(v.vx, v.vz)
          const cap = sp > 600 ? 600 / sp : 1
          inertia.current = { vx: v.vx * cap, vz: v.vz * cap, on: true }
        }
        wasPinch.current = false
      }
      if (ptrs.current.size === 1 && useUi.getState().selected == null) {
        // один палец остался — продолжаем сдвиг с текущей точки под ним
        const [id, p] = Array.from(ptrs.current.entries())[0]
        const g = groundAt(useUi.getState().cam, p.x, p.y)
        drag.current = g ? { id, gx: g.x, gz: g.z } : null
      }
    }

    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (useUi.getState().selected != null) return
      const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY
      useUi.getState().zoom(Math.exp(dy * 0.0011), e.clientX, e.clientY)
    }

    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      ptrs.current.clear()
      drag.current = null
      pinch.current = null
    }
  }, [gl])

  useFrame((_state, delta) => {
    const st = useUi.getState()
    const c = cur.current
    if (DEBUG) {
      // КТ-19: фиксированная камера — всегда один и тот же обзор, ни жесты, ни полёты к дому не действуют
      copyPose(c, poseOf(DEBUG_CAM))
      c.ready = true
      place(c)
      return
    }
    if (!c.ready) {
      copyPose(c, poseOf(st.cam))
      c.ready = true
    }
    if (st.anim) {
      // КТ-12 hero: полёт по времени (квинтика), поэтому на медленном рендере он не растягивается на секунды,
      // а честно доезжает до цели за FLIGHT_MS. Цель, наклон и дальность интерполируются вместе —
      // камера описывает дугу и разворачивается к фасаду; дальность — геометрически (как зум).
      const to = poseOf(st.cam)
      const f = flight.current
      // КТ-21: prefers-reduced-motion — полёт без анимации: камера встаёт в цель сразу
      const dur = motionMs(FLIGHT_MS)
      if (!f || dur <= 0) {
        copyPose(c, to)
        flight.current = null
        useUi.setState({ anim: false })
      } else {
        const tt = Math.min(1, (performance.now() - f.t0) / dur)
        const e = ease(tt)
        c.x = f.from.x + (to.x - f.from.x) * e
        c.z = f.from.z + (to.z - f.from.z) * e
        c.ty = f.from.ty + (to.ty - f.from.ty) * e
        c.az = f.from.az + turn(f.from.az, to.az) * e
        c.el = f.from.el + (to.el - f.from.el) * e
        c.dist = f.from.dist * Math.pow(to.dist / f.from.dist, e)
        if (tt >= 1) {
          copyPose(c, to)
          flight.current = null
          useUi.setState({ anim: false })
        }
      }
    } else {
      // КТ-14: инерция после жеста — карта едет дальше, скорость гаснет трением (friction);
      // любое новое касание сбрасывает её (interruption — см. down) и упор в край тоже
      const inr = inertia.current
      if (inr.on && ptrs.current.size === 0 && !prefersReducedMotion()) {
        const dt = Math.min(0.05, delta)
        const cam = useUi.getState().cam
        const tx = cam.x + inr.vx * dt
        const tz = cam.z + inr.vz * dt
        const nx = clampCam({ ...cam, x: tx, z: tz }, viewport())
        if (Math.abs(nx.x - tx) > 0.001) inr.vx = 0
        if (Math.abs(nx.z - tz) > 0.001) inr.vz = 0
        const decay = Math.exp(-4.4 * dt)
        inr.vx *= decay
        inr.vz *= decay
        if (Math.hypot(inr.vx, inr.vz) < 5) inr.on = false
        useUi.getState().setCam(nx, false)
      }
      // обычное состояние карты: никакого запаздывания — камера ровно там, где велит состояние
      copyPose(c, poseOf(st.cam))
    }
    place(c)
  })

  return null
}
