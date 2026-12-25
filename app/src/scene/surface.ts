import * as THREE from 'three'

/* ------------------------------------------------------------------ */
/* КТ-11c: процедурные текстуры поверхностей (canvas, один раз на     */
/* приложение). Без внешних файлов, без пост-обработки.               */
/* ------------------------------------------------------------------ */

function canvas2d(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, g: c.getContext('2d')! }
}

/* ------------------------------------------------------------------ */
/* КТ-12 волна 8: снег на земле — градиентный шум (Perlin) с искажением   */
/* домена. Отличия от волны 7:                                            */
/*  • value-noise давал «клетчатые» пятна с осями по сетке → градиентный   */
/*    шум даёт округлые, случайные по направлению формы;                  */
/*  • убран сильный синий уклон в ложбинах (был перекос R−B ≈ 20);        */
/*  • контраст уменьшен примерно вдвое — снег матовый, а не «лёд»;        */
/*  • плитка 12 м вместо 8 м → реже виден повтор;                          */
/*  • «искры» (яркие пиксели) почти убраны (было 4 % площади).             */
/* ------------------------------------------------------------------ */
const SNOW_PX = 512
export const SNOW_TILE_M = 12
/** КТ-12 волна 9: один цвет снега для земли, участков и леса — раньше были три разных тона
 *  (земля #c7cbd2, участки #d1d4db, лес #c0c9d5) и на стыках читались цветные пятна. */
export const SNOW_COLOR = '#c7cbd2'

function hash2(i: number, j: number, s: number): number {
  let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 1274126177)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  n ^= n >>> 16
  return (n >>> 0) / 4294967296
}

// таблица градиентов (16 направлений) — без тригонометрии в горячем цикле
const GX = new Float32Array(16)
const GY = new Float32Array(16)
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2
  GX[i] = Math.cos(a)
  GY[i] = Math.sin(a)
}

/** градиентный шум (Perlin), периодический по P клеток — плитка сшивается без шва */
function pnoise(x: number, y: number, P: number, s: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const i0 = ((xi % P) + P) % P
  const i1 = (i0 + 1) % P
  const j0 = ((yi % P) + P) % P
  const j1 = (j0 + 1) % P
  const h00 = (hash2(i0, j0, s) * 16) | 0
  const h10 = (hash2(i1, j0, s) * 16) | 0
  const h01 = (hash2(i0, j1, s) * 16) | 0
  const h11 = (hash2(i1, j1, s) * 16) | 0
  const n00 = GX[h00] * xf + GY[h00] * yf
  const n10 = GX[h10] * (xf - 1) + GY[h10] * yf
  const n01 = GX[h01] * xf + GY[h01] * (yf - 1)
  const n11 = GX[h11] * (xf - 1) + GY[h11] * (yf - 1)
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
  const a = n00 + (n10 - n00) * u
  const b = n01 + (n11 - n01) * u
  return a + (b - a) * v
}

let _snowField: { color: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null = null

function snowField(): { color: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  if (_snowField) return _snowField
  const S = SNOW_PX
  const H = new Float32Array(S * S)
  // октавы: 1 — широкая волна на всю плитку (12 м) — «надувы»; дальше всё мельче и слабее
  const OCT: [number, number][] = [
    [1, 0.18],
    [2, 0.34],
    [4, 0.26],
    [8, 0.14],
    [16, 0.08],
    [32, 0.04],
  ]
  const WP = 2 // период искажения домена (клеток на плитку)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const tx = (x / S) * WP
      const ty = (y / S) * WP
      const wx = pnoise(tx, ty, WP, 91) * 1.1
      const wy = pnoise(tx + 5.3, ty + 1.7, WP, 131) * 1.1
      let h = 0
      for (const [P, a] of OCT) h += a * pnoise((x / S) * P + wx, (y / S) * P + wy, P, P * 17 + 3)
      H[y * S + x] = h
    }
  }
  // нормировка по фактическому размаху
  let mn = 1e9
  let mx = -1e9
  for (let i = 0; i < H.length; i++) {
    if (H[i] < mn) mn = H[i]
    if (H[i] > mx) mx = H[i]
  }
  const sc = 1 / Math.max(1e-6, mx - mn)
  for (let i = 0; i < H.length; i++) H[i] = (H[i] - mn) * sc

  const c = document.createElement('canvas')
  c.width = c.height = S
  const cb = document.createElement('canvas')
  cb.width = cb.height = S
  const gc = c.getContext('2d')!
  const gb = cb.getContext('2d')!
  const ic = gc.createImageData(S, S)
  const ib = gb.createImageData(S, S)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i2 = y * S + x
      const h = H[i2]
      const hl = H[y * S + ((x + S - 1) % S)]
      const hr = H[y * S + ((x + 1) % S)]
      const hu = H[((y + S - 1) % S) * S + x]
      const hd = H[((y + 1) % S) * S + x]
      // мягкий склон: свет как бы сверху-слева
      const slope = (hr - hl) * 0.6 + (hd - hu) * 0.4
      const dip = 1 - h
      const grain = (hash2(x, y, 991) - 0.5) * 2.2
      const v = 227 + 18 * h + slope * 90 + grain
      const k4 = i2 * 4
      ic.data[k4] = Math.max(0, Math.min(255, v - 5 * dip))
      ic.data[k4 + 1] = Math.max(0, Math.min(255, v - 1.5 * dip))
      ic.data[k4 + 2] = Math.max(0, Math.min(255, v + 4 * dip))
      ic.data[k4 + 3] = 255
      // рельеф: тот же склон, но без «крупы» — снег мягкий
      const bv = 70 + 120 * h + slope * 40
      ib.data[k4] = ib.data[k4 + 1] = ib.data[k4 + 2] = Math.max(0, Math.min(255, bv))
      ib.data[k4 + 3] = 255
    }
  }
  gc.putImageData(ic, 0, 0)
  gb.putImageData(ib, 0, 0)
  const color = new THREE.CanvasTexture(c)
  color.wrapS = color.wrapT = THREE.RepeatWrapping
  color.colorSpace = THREE.SRGBColorSpace
  color.anisotropy = 4
  const bump = new THREE.CanvasTexture(cb)
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping
  bump.anisotropy = 4
  _snowField = { color, bump }
  return _snowField
}

/**
 * Карта снега под плоскость w × d: повтор считаем без округления, чтобы плитка
 * была ровно tile метров и совпадала у земли, участков и леса.
 */
export function snowMap(w: number, d: number, tile = SNOW_TILE_M): THREE.Texture {
  const t = snowField().color.clone()
  t.needsUpdate = true
  t.repeat.set(w / tile, d / tile)
  return t
}

/* ------------------------------------------------------------------ */
/* КТ-12 волна 9: ближний слой снегопада — мягкие расфокусированные     */
/* хлопья (боке). Края растворяются почти до нуля, поэтому хлопья       */
/* читаются как снег у самого объектива, а не как яркие точки.          */
/* ------------------------------------------------------------------ */
let _bokeh: THREE.CanvasTexture | null = null
export function snowBokehTexture(): THREE.CanvasTexture {
  if (_bokeh) return _bokeh
  const S = 64
  const { c, g } = canvas2d(S, S)
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.3, 'rgba(255,255,255,0.9)')
  grd.addColorStop(0.62, 'rgba(255,255,255,0.35)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, S, S)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _bokeh = t
  return t
}

/* ------------------------------------------------------------------ */
/* Круглая мягкая снежинка для pointsMaterial (раньше точки были квадрат-  */
/* ными). Одна текстура на оба слоя снегопада.                             */
/* ------------------------------------------------------------------ */
let _flake: THREE.CanvasTexture | null = null
export function snowFlakeTexture(): THREE.CanvasTexture {
  if (_flake) return _flake
  const S = 64
  const { c, g } = canvas2d(S, S)
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.35, 'rgba(255,255,255,0.92)')
  grd.addColorStop(0.65, 'rgba(255,255,255,0.3)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, S, S)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _flake = t
  return t
}

let _contact: THREE.CanvasTexture | null = null

/**
 * Контактная тень: мягкое тёмное пятно (альфа максимальна в центре и плавно
 * сходит на нет). Используется под домами, заборами и у оснований построек —
 * «прижимает» их к снегу без реальной карты теней.
 */
export function contactShadowTexture(): THREE.CanvasTexture {
  if (_contact) return _contact
  const { c, g } = canvas2d(128, 128)
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(255,255,255,0.92)')
  grd.addColorStop(0.45, 'rgba(255,255,255,0.6)')
  grd.addColorStop(0.78, 'rgba(255,255,255,0.2)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  // чуть неровный край, чтобы пятно не читалось идеальным кругом
  let seed = 4421
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2
    const r0 = 40 + rnd() * 30
    const x = 64 + Math.cos(a) * r0
    const y = 64 + Math.sin(a) * r0
    const r = 8 + rnd() * 18
    const grd2 = g.createRadialGradient(x, y, 0, x, y, r)
    grd2.addColorStop(0, `rgba(0,0,0,${0.1 + rnd() * 0.16})`)
    grd2.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grd2
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  g.globalCompositeOperation = 'source-over'
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _contact = t
  return t
}

/* ------------------------------------------------------------------ */
/* КТ-12 волна 6: карта рельефа (bump) для снега — мягкие бугры + крупа.  */
/* Цвет не важен: bumpMap читает яркость (канал R), поэтому серый canvas. */
/* ------------------------------------------------------------------ */
/** карта рельефа снега под плоскость w × d с тем же шагом плитки, что у snowMap */
export function snowBumpMap(w: number, d: number, tile = SNOW_TILE_M): THREE.Texture {
  const t = snowField().bump.clone()
  t.needsUpdate = true
  t.repeat.set(w / tile, d / tile)
  return t
}
