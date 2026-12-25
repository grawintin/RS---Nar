import * as THREE from 'three'
import { LAYOUT, PLOTS, houseShiftOf } from './plots'
import type { Plot } from './plots'

/**
 * Ракурс «фронтальная диорама» (вариант 7 листа docs/kt11_angles_mob.png): камера чуть левее фронта
 * (азимут −50°), сверху под 30°, FOV 30°. Фасады видны на ~56%, крыши — на ~50%, в кадр влезает
 * больше домов. Ракурс жёстко зафиксирован: вращения нет. Адрес ?az=&el=&fov= перекрывает значения
 * (для сравнения вариантов).
 */
const _Q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
const _num = (k: string, d: number) => {
  const v = _Q?.get(k)
  return v != null && Number.isFinite(Number(v)) ? Number(v) : d
}
export const FOV = _num('fov', 30)
export const AZ = THREE.MathUtils.degToRad(_num('az', -50))
export const EL = THREE.MathUtils.degToRad(_num('el', 30))

/** Высота точки, в которую смотрит камера. */
export const TARGET_Y = 3.2
/** Плоскость земли, по которой считается точка «под пальцем». */
export const GROUND_Y = 0

const UP_Y = new THREE.Vector3(0, 1, 0)

/** Направление от точки взгляда к камере (единичный вектор). */
export const DIR = new THREE.Vector3(
  Math.sin(AZ) * Math.cos(EL),
  Math.sin(EL),
  -Math.cos(AZ) * Math.cos(EL),
).normalize()
/** Направление взгляда камеры. */
export const FWD = DIR.clone().negate()
/** Экранные оси в мировых координатах: «вправо» и «вверх». */
export const RIGHT = new THREE.Vector3().crossVectors(FWD, UP_Y).normalize()
export const UP = new THREE.Vector3().crossVectors(RIGHT, FWD).normalize()

/** tan(FOV/2) */
export const T = Math.tan(THREE.MathUtils.degToRad(FOV / 2))

export const DIST_MIN = 36
export const DIST_MAX = 360
/** Куда можно сдвинуть точку взгляда (в метрах сцены). */
// КТ-10c: крайняя правая точка — конец сдвинутой улицы (streetLength_m = 246.5 + запас)
export const BOUNDS = { xMin: -4, xMax: LAYOUT.streetLength_m + 4, zMin: -2, zMax: 26 }

/** Туман: камера стоит далеко (50–360 м), поэтому дальности заданы с запасом. */
export const FOG_NEAR = 190
export const FOG_FAR = 1000

/** КТ-12 hero: камера вокруг цели. Без az/el/ty — прежний ракурс диорамы (AZ/EL/TARGET_Y). */
export type Cam = {
  x: number
  z: number
  dist: number
  /** Горизонт. угол камеры вокруг цели, рад. 0 — камера строго перед фасадом (фасад смотрит в −Z). */
  az?: number
  /** Угол над горизонтом, рад. */
  el?: number
  /** Высота точки взгляда, м. */
  ty?: number
}

/** Направление «от цели к камере» для произвольного азимута и угла места (рад). az = 0 — камера строго перед фасадом (−Z). */
export function dirOf(az: number, el: number, out = new THREE.Vector3()) {
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize()
}
export const camAz = (c: Cam) => c.az ?? AZ
export const camEl = (c: Cam) => c.el ?? EL
export const camTy = (c: Cam) => c.ty ?? TARGET_Y
export type View = { w: number; h: number; aspect: number }

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

export function viewport(): View {
  const w = typeof window === 'undefined' ? 1280 : Math.max(1, window.innerWidth)
  const h = typeof window === 'undefined' ? 800 : Math.max(1, window.innerHeight)
  return { w, h, aspect: w / h }
}

/**
 * Диапазон масштаба. far — «весь план»: на широком экране ~100 м улицы (5 участков),
 * на телефоне ~90 м (4–5 участков). near — самый крупный план.
 */
export function zoomRange(view: View = viewport()) {
  // «весь план» — вся улица целиком (КТ-10c: 246.5 м) + полоса Советской с лесополосой, если экран позволяет; иначе — предел DIST_MAX
  const far = clamp((LAYOUT.streetLength_m + 34) / (2 * T * view.aspect), DIST_MIN + 10, DIST_MAX)
  return { near: DIST_MIN, far }
}

export function overviewCam(view: View = viewport()): Cam {
  // КТ-10c: центр кадра — середина улицы от правого края Советской до конца разворотного круга,
  // чуть левее (−12 м), чтобы в обзор попали полоса Советской и лесополоса перед первым участком
  const x0 = LAYOUT.sovetskaya.rightEdgeX_m
  const x1 = LAYOUT.deadEnd.centerX_m + LAYOUT.deadEnd.radius_m
  return { x: (x0 + x1) / 2 - 12, z: 13, dist: zoomRange(view).far }
}

/** КТ-13: вид «План» — камера сверху (чуть с юга, чтобы lookAt не вырождался).
 *  Улица ложится вдоль длинной стороны экрана: на широком — слева-направо (как в диораме),
 *  на узком (телефон) — снизу-вверх. Масштаб подбирается по краям улицы (дорога + задворки),
 *  чтобы она влезала целиком на любом экране. */
export const PLAN_EL = Math.PI / 2 - 0.03
export const PLAN_DIST_MAX = 640
/** КТ-19 (?debug): неподвижный ракурс «обзор улицы» для сравнения кадров «до/после».
 *  Зависит только от размера окна — жесты и выбор дома на него не влияют. */
export const DEBUG_CAM: Cam = overviewCam()

export function planCam(view: View = viewport()): Cam {
  const portrait = view.aspect < 1
  // крайние точки плана: полоса Советской слева, конец улицы справа, дорога спереди, задворки с лесом сзади
  const X0 = LAYOUT.sovetskaya.rightEdgeX_m - 2
  const X1 = LAYOUT.streetLength_m + 6
  const Z0 = -12
  const Z1 = 50
  const az = portrait ? -Math.PI / 2 : 0
  const pts = [
    new THREE.Vector3(X0, 0, Z0),
    new THREE.Vector3(X0, 0, Z1),
    new THREE.Vector3(X1, 0, Z0),
    new THREE.Vector3(X1, 0, Z1),
  ]
  const cx0 = (X0 + X1) / 2
  const cz0 = (Z0 + Z1) / 2
  let cam: Cam = { x: cx0, z: cz0, dist: 100, az, el: PLAN_EL }
  const FIT = 0.96 // доля экрана, которую занимает план (полный NDC = 1)
  for (let it = 0; it < 16; it++) {
    const b = ndcOf(cam, pts, view)
    // 1) масштаб: габарит плана в NDC должен стать 2*FIT по обеим осям
    const s = Math.max(b.w / (2 * FIT), b.h / (2 * FIT))
    cam = { ...cam, dist: clamp(cam.dist * s, 46, PLAN_DIST_MAX) }
    const b2 = ndcOf(cam, pts, view)
    // 2) центр габарита — в центр экрана (численная производная по x,z)
    const ex = b2.cx
    const ey = b2.cy
    if (Math.abs(ex) < 0.002 && Math.abs(ey) < 0.002 && Math.abs(s - 1) < 0.004) break
    const h = 1
    const bx = ndcOf({ ...cam, x: cam.x + h }, pts, view)
    const bz = ndcOf({ ...cam, z: cam.z + h }, pts, view)
    const a11 = (bx.cx - b2.cx) / h
    const a12 = (bz.cx - b2.cx) / h
    const a21 = (bx.cy - b2.cy) / h
    const a22 = (bz.cy - b2.cy) / h
    const det = a11 * a22 - a12 * a21
    if (Math.abs(det) < 1e-12) break
    const dx = (-ex * a22 + ey * a12) / det
    const dz = (-a11 * ey + a21 * ex) / det
    cam = { ...cam, x: cam.x + dx, z: cam.z + dz }
  }
  return cam
}

export function clampCam(c: Cam, view: View = viewport()): Cam {
  const r = zoomRange(view)
  // КТ-13: вид «План» (камера почти строго сверху, el ≈ 90°) — свои границы и своя дальность:
  // улица целиком (с дорогой и задворками) должна влезать даже на узком экране
  const plan = c.el != null && c.el > 1.4
  const out: Cam = {
    x: clamp(c.x, plan ? BOUNDS.xMin - 60 : BOUNDS.xMin, plan ? BOUNDS.xMax + 60 : BOUNDS.xMax),
    z: clamp(c.z, plan ? -30 : BOUNDS.zMin, plan ? 60 : BOUNDS.zMax),
    dist: clamp(c.dist, r.near, plan ? PLAN_DIST_MAX : r.far),
  }
  if (c.az != null) out.az = c.az
  if (c.el != null) out.el = c.el
  if (c.ty != null) out.ty = c.ty
  return out
}

/** Положение камеры в мире для данного Cam. */
export function camPos(c: Cam, out = new THREE.Vector3()) {
  const d = dirOf(camAz(c), camEl(c))
  return out.set(c.x + d.x * c.dist, camTy(c) + d.y * c.dist, c.z + d.z * c.dist)
}

/** Базис камеры для произвольного ракурса (позиция, оси экрана) — по нему считаются NDC и луч в землю. */
function basisOf(c: Cam) {
  const d = dirOf(camAz(c), camEl(c))
  const fwd = d.clone().negate()
  const right = new THREE.Vector3().crossVectors(fwd, UP_Y).normalize()
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize()
  const ty = camTy(c)
  const pos = new THREE.Vector3(c.x + d.x * c.dist, ty + d.y * c.dist, c.z + d.z * c.dist)
  return { fwd, right, up, pos }
}

/**
 * Точка на земле под точкой экрана (пиксели). Луч из камеры через пиксель до плоскости y = 0.
 * null — если луч не упирается в землю (для нашего ракурса всё видимое поле — земля, но на всякий случай).
 */
export function groundAt(c: Cam, sx: number, sy: number, view: View = viewport()): { x: number; z: number } | null {
  const nx = (sx / view.w) * 2 - 1
  const ny = 1 - (sy / view.h) * 2
  const b = basisOf(c)
  const kx = nx * T * view.aspect
  const ky = ny * T
  const dx = b.fwd.x + b.right.x * kx + b.up.x * ky
  const dy = b.fwd.y + b.right.y * kx + b.up.y * ky
  const dz = b.fwd.z + b.right.z * kx + b.up.z * ky
  if (dy > -1e-4) return null
  const t = (GROUND_Y - b.pos.y) / dy
  return { x: b.pos.x + dx * t, z: b.pos.z + dz * t }
}

/**
 * Масштаб. k < 1 — приблизить, k > 1 — отдалить.
 * Если задана точка экрана (sx, sy) — точка земли под ней остаётся на месте (колесо, щипок).
 * Если не задана — масштабируется центр экрана (ползунок).
 */
export function zoomCam(c: Cam, k: number, view: View = viewport(), sx?: number, sy?: number): Cam {
  const r = zoomRange(view)
  const dist = clamp(c.dist * k, r.near, r.far)
  if (sx == null || sy == null) return clampCam({ ...c, dist }, view)
  const before = groundAt(c, sx, sy, view)
  const after = groundAt({ x: c.x, z: c.z, dist }, sx, sy, view)
  if (!before || !after) return clampCam({ ...c, dist }, view)
  return clampCam({ x: c.x + before.x - after.x, z: c.z + before.z - after.z, dist }, view)
}

/** Значение ползунка 0…1 по расстоянию: 1 — самый крупный план, 0 — «весь план». */
export function zoomValue(dist: number, view: View = viewport()): number {
  const r = zoomRange(view)
  return clamp(1 - Math.log(dist / r.near) / Math.log(r.far / r.near), 0, 1)
}

/** Расстояние по значению ползунка 0…1. */
export function distForZoom(v: number, view: View = viewport()): number {
  const r = zoomRange(view)
  return clamp(r.near * Math.pow(r.far / r.near, 1 - clamp(v, 0, 1)), r.near, r.far)
}

/* ---------------------- кадрирование дома над нижней панелью ---------------------- */

export type Box = { min: THREE.Vector3; max: THREE.Vector3 }

/** Габарит дома (включая свес крыши и небольшой запас) в мировых координатах. */
export function houseBox(p: Plot): Box {
  const g = p.houseType === 'with_garage'
  const hx = p.layout.x_center_m + houseShiftOf(p)
  const W = g ? 13.5 : 14.2 // ширина объёма (крыло гаража входит в W)
  const D = g ? 10.7 : 11.2 // глубина объёма
  const ext = g ? 1.5 : 0 // крыло выступает вперёд от фасада
  const H = g ? 5.4 : 5.1 // цоколь + стена + кровля
  const zf = LAYOUT.houseFrontZ_m
  return {
    min: new THREE.Vector3(hx - W / 2 - 0.6 - 1.3, 0, zf - ext - 0.6 - 1.2),
    max: new THREE.Vector3(hx + W / 2 + 0.6 + 1.3, H + 0.4, zf + D + 0.6 + 1.0),
  }
}

function boxCorners(b: Box): THREE.Vector3[] {
  const out: THREE.Vector3[] = []
  for (const x of [b.min.x, b.max.x])
    for (const y of [b.min.y, b.max.y])
      for (const z of [b.min.z, b.max.z]) out.push(new THREE.Vector3(x, y, z))
  return out
}

/** NDC-габарит (x,y ∈ [-1,1]) набора точек для камеры cam. */
function ndcOf(c: Cam, pts: THREE.Vector3[], view: View): { x0: number; x1: number; y0: number; y1: number; cx: number; cy: number; w: number; h: number } {
  const b = basisOf(c)
  const { pos, fwd, right, up } = b
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const p of pts) {
    const vx = p.x - pos.x, vy = p.y - pos.y, vz = p.z - pos.z
    const depth = vx * fwd.x + vy * fwd.y + vz * fwd.z
    const rx = vx * right.x + vy * right.y + vz * right.z
    const uy = vx * up.x + vy * up.y + vz * up.z
    const nx = rx / (depth * T * view.aspect)
    const ny = uy / (depth * T)
    if (nx < x0) x0 = nx
    if (nx > x1) x1 = nx
    if (ny < y0) y0 = ny
    if (ny > y1) y1 = ny
  }
  return { x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }
}

/**
 * Камера для показа участка «крупно»: дом целиком в видимой области НАД нижней панелью (sheetH px),
 * по центру этой области. Ракурс тот же (фиксированный), подбираются только сдвиг и масштаб.
 */
/* КТ-12 hero-v2: ракурс выбранного дома. Фасад смотрит в −Z, луна светит с (−X, −Z),
 * поэтому камера — спереди-слева (3/4): виден фасад и освещённая боковая стена, а вход/крыльцо — ближний угол.
 * az=−24° (мягкий разворот от диорамных −50°), el=22° (ниже диорамных 30° — фасад читается, крыша видна; почему не ниже — см. HERO_EL).
 * Адреса ?haz=&hel= перекрывают значения (для сравнения вариантов). */
export const HERO_AZ = THREE.MathUtils.degToRad(_num('haz', -24))
/** el=22°: ниже диорамных 30° (фасад читается, крыша видна), но выше 16°: при низком угле камера стоит
 *  на высоте фонарей южной стороны (z≈−9, y≈8) и плафон фонаря у домов 7 и 9 (оба в продаже) оказывается ровно
 *  перед крыльцом; при 22° фонари уходят за нижнюю шторку (проверено рейкастом: 0 перекрытий у всех 10 домов,
 *  на телефоне тоже). Ореол фонаря (спрайт 12 м) в 8–10 м от камеры гасится в StreetLamp по расстоянию (10→45 м). */
export const HERO_EL = THREE.MathUtils.degToRad(_num('hel', 22))
/** Ближний предел дальности для hero-кадра (на карте предел свой — DIST_MIN). */
export const HERO_DIST_MIN = 16

export function focusCam(p: Plot, view: View = viewport(), sheetH = 0, sheetW = 0): Cam {
  const pts = boxCorners(houseBox(p))
  const mobile = view.w <= 760
  const padX = mobile ? 12 : 48
  // КТ-17: при открытом доме верхние кнопки скрыты — сверху остаётся только «Домой» над шторкой,
  // поэтому дом можно поднять почти к самому краю (было 66 на мобильных, 24 на десктопе)
  const padTop = 14
  const padBottom = 14
  // КТ-22: на десктопе (ширина > 760) панель участка стоит слева — свободная область справа от неё
  const rect = mobile
    ? { left: padX, right: view.w - padX, top: padTop, bottom: Math.max(padTop + 120, view.h - sheetH - padBottom) }
    : { left: sheetW + 16, right: view.w - 48, top: padTop, bottom: view.h - padBottom }
  // цель в NDC
  const cx = ((rect.left + rect.right) / 2 / view.w) * 2 - 1
  const cy = 1 - ((rect.top + rect.bottom) / 2 / view.h) * 2
  const hw = ((rect.right - rect.left) / view.w) * 2
  const hh = ((rect.bottom - rect.top) / view.h) * 2

  const b0 = houseBox(p)
  let cam: Cam = { x: (b0.min.x + b0.max.x) / 2, z: (b0.min.z + b0.max.z) / 2, dist: 70, az: HERO_AZ, el: HERO_EL }
  // цель hero-кадра не ограничиваем BOUNDS карты: на узком экране кадр хочет увести точку взгляда вперёд
  // (к улице), чтобы дом встал по центру видимой области; ограничены только дальность и цель по x
  const clampHero = (c: Cam): Cam => ({
    ...c,
    x: clamp(c.x, BOUNDS.xMin - 80, BOUNDS.xMax + 80),
    dist: clamp(c.dist, HERO_DIST_MIN, DIST_MAX),
  })
  for (let it = 0; it < 20; it++) {
    const b = ndcOf(cam, pts, view)
    // 1) масштаб: габарит дома должен вписаться в прямоугольник
    const s = Math.max(b.w / hw, b.h / hh)
    cam.dist = clamp(cam.dist * s, HERO_DIST_MIN, DIST_MAX)
    const b2 = ndcOf(cam, pts, view)
    const ex = b2.cx - cx
    const ey = b2.cy - cy
    if (Math.abs(ex) < 0.001 && Math.abs(ey) < 0.001 && Math.abs(s - 1) < 0.004) break
    // 2) сдвиг: численная производная центра габарита по (x, z)
    const h = 0.5
    const bx = ndcOf({ ...cam, x: cam.x + h }, pts, view)
    const bz = ndcOf({ ...cam, z: cam.z + h }, pts, view)
    const a11 = (bx.cx - b2.cx) / h
    const a12 = (bz.cx - b2.cx) / h
    const a21 = (bx.cy - b2.cy) / h
    const a22 = (bz.cy - b2.cy) / h
    const det = a11 * a22 - a12 * a21
    if (Math.abs(det) < 1e-9) break
    const dx = (-ex * a22 + ey * a12) / det
    const dz = (-a11 * ey + a21 * ex) / det
    cam = clampHero({ ...cam, x: cam.x + dx, z: cam.z + dz })
  }
  return cam
}

/** Ближайший к точке (x) участок — для подписей и тестов. */
export function plotAt(x: number): Plot | null {
  let best: Plot | null = null
  let d = Infinity
  for (const p of PLOTS) {
    const dd = Math.abs(p.layout.x_center_m - x)
    if (dd < d) {
      d = dd
      best = p
    }
  }
  return best
}
