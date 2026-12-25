import { useMemo } from 'react'
import * as THREE from 'three'

type V3 = [number, number, number]

/* ------------------------------------------------------------------ */
/* процедурные текстуры (canvas, один раз на приложение)               */
/* ------------------------------------------------------------------ */

function canvas2d(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { c, g: c.getContext('2d')! }
}

let _brick: THREE.CanvasTexture | null = null
function brickBase(): THREE.CanvasTexture {
  if (_brick) return _brick
  const { c, g } = canvas2d(256, 128)
  g.fillStyle = '#a9a297' // раствор
  g.fillRect(0, 0, 256, 128)
  const bw = 32 // ~0.25 м при repeat 2.0 м на 256 px
  const bh = 16 // ~0.0625 м при repeat 0.5 м на 128 px
  const tones = ['#ffffff', '#f4f2ee', '#fbf9f6', '#eeebe5', '#f7f4ef', '#e9e5de']
  for (let r = 0; r < 128 / bh; r++) {
    const off = (r % 2) * (bw / 2)
    for (let x = -bw; x < 256 + bw; x += bw) {
      const k = (((r * 7 + (x + bw) * 3) % 64) + 64) % 64
      g.fillStyle = tones[k % tones.length]
      g.fillRect(x + off + 1, r * bh + 1, bw - 2, bh - 2)
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  _brick = t
  return t
}

const _brickMats = new Map<string, THREE.Texture>()
/** текстура кирпича, подогнанная под стену w×h (метры) */
function brickTex(w: number, h: number): THREE.Texture {
  const key = `${w.toFixed(2)}x${h.toFixed(2)}`
  let t = _brickMats.get(key)
  if (!t) {
    t = brickBase().clone()
    t.needsUpdate = true
    t.repeat.set(w / 2.0, h / 0.5)
    _brickMats.set(key, t)
  }
  return t
}

/* КТ-12 волна 6: карта рельефа кирпича — раствор утоплен, кирпичи чуть выпуклые (bumpMap) */
let _brickBump: THREE.CanvasTexture | null = null
function brickBumpBase(): THREE.CanvasTexture {
  if (_brickBump) return _brickBump
  const { c, g } = canvas2d(256, 128)
  g.fillStyle = '#3a3a3a'
  g.fillRect(0, 0, 256, 128)
  const bw = 32
  const bh = 16
  let seed = 5171
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let r = 0; r < 128 / bh; r++) {
    const off = (r % 2) * (bw / 2)
    for (let x = -bw; x < 256 + bw; x += bw) {
      const v = 186 + Math.round(rnd() * 46)
      g.fillStyle = `rgb(${v},${v},${v})`
      g.fillRect(x + off + 1.5, r * bh + 1.5, bw - 3, bh - 3)
    }
  }
  for (let i = 0; i < 900; i++) {
    const v = 120 + Math.round(rnd() * 110)
    g.fillStyle = `rgba(${v},${v},${v},0.5)`
    g.fillRect(rnd() * 256, rnd() * 128, 1, 1)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  _brickBump = t
  return t
}

const _brickBumpMats = new Map<string, THREE.Texture>()
/** карта рельефа кирпича под стену w×h — тот же repeat, что у brickTex */
function brickBumpTex(w: number, h: number): THREE.Texture {
  const key = `${w.toFixed(2)}x${h.toFixed(2)}`
  let t = _brickBumpMats.get(key)
  if (!t) {
    t = brickBumpBase().clone()
    t.needsUpdate = true
    t.repeat.set(w / 2.0, h / 0.5)
    _brickBumpMats.set(key, t)
  }
  return t
}

let _roofTex: THREE.CanvasTexture | null = null
function roofTex(): THREE.CanvasTexture {
  if (_roofTex) return _roofTex
  const { c, g } = canvas2d(64, 128)
  g.fillStyle = '#c8ccd4'
  g.fillRect(0, 0, 64, 128)
  for (let y = 0; y < 128; y += 16) {
    g.fillStyle = 'rgba(20,24,34,0.35)'
    g.fillRect(0, y, 64, 2)
    g.fillStyle = 'rgba(255,255,255,0.22)'
    g.fillRect(0, y + 2, 64, 2)
    for (let x = 0; x < 64; x += 16) {
      g.fillStyle = 'rgba(20,24,34,0.16)'
      g.fillRect(x, y + 2, 1, 14)
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.repeat.set(0.55, 0.55)
  _roofTex = t
  return t
}

/* ------------------------------------------------------------------ */
/* геометрия кровли                                                    */
/* ------------------------------------------------------------------ */

/** Вальмовая (4-скатная) кровля: прямоугольник w×d, конёк ridge на высоте h. UV — в метрах. */
export function useHipRoof(w: number, d: number, h: number, ridge: number) {
  return useMemo(() => {
    const hw = w / 2
    const hd = d / 2
    const hr = Math.min(ridge, w * 0.92) / 2
    const A: V3 = [-hw, 0, -hd]
    const B: V3 = [hw, 0, -hd]
    const C: V3 = [hw, 0, hd]
    const D: V3 = [-hw, 0, hd]
    const R1: V3 = [-hr, h, 0]
    const R2: V3 = [hr, h, 0]
    const tri = (p: V3, q: V3, r: V3) => [...p, ...q, ...r]
    const pos = new Float32Array([
      ...tri(A, R1, R2), ...tri(A, R2, B), // скат к -Z (на улицу)
      ...tri(C, R2, R1), ...tri(C, R1, D), // скат к +Z
      ...tri(B, R2, C), // правый вальма (+X)
      ...tri(D, R1, A), // левый вальма (-X)
    ])
    const uv = new Float32Array((pos.length / 3) * 2)
    for (let i = 0; i < pos.length / 3; i++) {
      uv[i * 2] = pos[i * 3]
      uv[i * 2 + 1] = pos[i * 3 + 2]
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.computeVertexNormals()
    return g
  }, [w, d, h, ridge])
}

/**
 * Скат крыла — продолжение левого ската основной кровли (одна кровля на весь дом):
 * плоскость от линии примыкания (x = xA, высота yA) вниз до карниза крыла (x = xB, yB).
 */
export function useWingRoofSlope(xA: number, yA: number, xB: number, yB: number, zF: number, zB: number) {
  return useMemo(() => {
    const tri = (p: V3, q: V3, r: V3) => [...p, ...q, ...r]
    const Af: V3 = [xA, yA, zF]
    const Ab: V3 = [xA, yA, zB]
    const Bf: V3 = [xB, yB, zF]
    const Bb: V3 = [xB, yB, zB]
    const pos = new Float32Array([...tri(Af, Ab, Bf), ...tri(Bf, Ab, Bb)])
    const uv = new Float32Array((pos.length / 3) * 2)
    for (let i = 0; i < pos.length / 3; i++) {
      uv[i * 2] = pos[i * 3]
      uv[i * 2 + 1] = pos[i * 3 + 2]
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    g.computeVertexNormals()
    return g
  }, [xA, yA, xB, yB, zF, zB])
}

/** Торцевые фронтоны ската крыла (вертикальные треугольники спереди и сзади). */
export function useWingFascia(xA: number, yA: number, xB: number, yB: number, zF: number, zB: number) {
  return useMemo(() => {
    const tri = (p: V3, q: V3, r: V3) => [...p, ...q, ...r]
    const yb = yB - 0.2 // вниз до подшивки/лобовой доски
    const pos = new Float32Array([
      // фронтон спереди (наружу −Z)
      ...tri([xA, yA, zF], [xB, yB, zF], [xB, yb, zF]),
      ...tri([xA, yA, zF], [xB, yb, zF], [xA, yb, zF]),
      // фронтон сзади (наружу +Z)
      ...tri([xA, yA, zB], [xA, yb, zB], [xB, yb, zB]),
      ...tri([xA, yA, zB], [xB, yb, zB], [xB, yB, zB]),
    ])
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.computeVertexNormals()
    return g
  }, [xA, yA, xB, yB, zF, zB])
}

/* ------------------------------------------------------------------ */
/* спецификации типов (по листам ГПТ: docs/kt3_v3_spec_from_gpt.md)    */
/* ------------------------------------------------------------------ */

type Spec = {
  W: number
  D: number
  plinth: number
  brickH: number // высота кирпичной стены от цоколя до свеса
  roofH: number // подъём кровли (скат)
  ridge: number // длина конька
  over: number // свес кровли
  colors: {
    brick: string
    insert: string
    plinth: string
    roof: string
    soffit: string
    frame: string
    door: string
    gate: string
    tile: string
    pipe: string
  }
  // фасад: всё в метрах от ЛЕВОГО края фасада (лево = сторона тупика = +X)
  door: { x: number; w: number; h: number; bottom: number }
  win: { x: number; w: number; h: number; bottom: number; sections: number }
  porch: { x: number; w: number; bottom: number; depth: number; step: number }
  col: { x: number; w: number }
  narrowWin?: { x: number; w: number; h: number; bottom: number }
  wing?: {
    x: number
    w: number
    d: number
    protrude: number // насколько выступает вперёд от главного фасада
    roofH: number
    ridge: number
    gate: { x: number; w: number; h: number; bottom: number }
  }
  pipes: number[] // X (от центра, локально)
  sideWin: { side: 1 | -1; z: number; w: number; h: number; bottom: number }[]
  rearWin?: { x: number; w: number; h: number; bottom: number }
}

const SPEC_A: Spec = {
  W: 13.5,
  D: 10.7,
  plinth: 0.45,
  brickH: 3.0,
  roofH: 1.92,
  ridge: 3.2,
  over: 0.6,
  colors: {
    brick: '#E6E4DD',
    insert: '#5A5F66',
    plinth: '#2F2F2F',
    roof: '#39414D',
    soffit: '#F7F7F7',
    frame: '#FFFFFF',
    door: '#2B2B2B',
    gate: '#2B2B2B',
    tile: '#7E7E7E',
    pipe: '#2F343B',
  },
  door: { x: 4.3, w: 0.9, h: 2.05, bottom: 0.45 },
  win: { x: 7.2, w: 1.8, h: 1.8, bottom: 1.2, sections: 3 },
  porch: { x: 4.0, w: 1.8, bottom: 0.45, depth: 0.6, step: 0.2 },
  col: { x: 4.0, w: 0.6 },
  wing: { x: 0, w: 4.0, d: 6.7, protrude: 1.5, roofH: 0.95, ridge: 1.0, gate: { x: 0.4, w: 3.2, h: 2.4, bottom: 0.45 } },
  pipes: [1.1, -1.3],
  sideWin: [{ side: -1, z: 5.2, w: 1.0, h: 1.4, bottom: 1.3 }],
}

const SPEC_B: Spec = {
  W: 14.2,
  D: 11.2,
  plinth: 0.5,
  brickH: 3.0,
  roofH: 1.6,
  ridge: 3.4,
  over: 0.6,
  colors: {
    brick: '#D8C8B0',
    insert: '#5A524B',
    plinth: '#2E2E33',
    roof: '#30353C',
    soffit: '#E8E6E8',
    frame: '#F7F7F7',
    door: '#2A2F37',
    gate: '#2A2F37',
    tile: '#7E7E7E',
    pipe: '#2F343B',
  },
  door: { x: 3.3, w: 0.9, h: 2.1, bottom: 0.5 },
  win: { x: 8.0, w: 3.0, h: 1.8, bottom: 1.2, sections: 3 },
  porch: { x: 2.9, w: 3.0, bottom: 0.5, depth: 0.6, step: 0.2 },
  col: { x: 2.9, w: 0.4 },
  pipes: [0.8],
  sideWin: [{ side: 1, z: 4.0, w: 0.9, h: 0.9, bottom: 1.5 }],
  rearWin: { x: 6.4, w: 2.0, h: 1.5, bottom: 1.3 },
}

export const HOUSE_SPECS = { A: SPEC_A, B: SPEC_B }

/* ------------------------------------------------------------------ */
/* окно                                                                */
/* ------------------------------------------------------------------ */

/**
 * КТ-11: «температура» света в окнах — чтобы дома не светились одинаково.
 * Тёплый янтарь, мягкий жёлтый, насыщенный оранжевый, светлая лампа (чуть холоднее).
 */
export const WIN_TONES = [
  { color: '#ffc06a', emissive: '#ff9a3c', emissiveIntensity: 2.2 },
  { color: '#ffd596', emissive: '#ffb45a', emissiveIntensity: 1.85 },
  { color: '#ffb268', emissive: '#ff8a36', emissiveIntensity: 2.45 },
  { color: '#ffe1b4', emissive: '#ffc678', emissiveIntensity: 1.7 },
]

function Win({
  x,
  y,
  w,
  h,
  lit,
  sections = 1,
  z = -0.05,
  rotY = 0,
  frame = '#FFFFFF',
  transom = 0,
  tone = 0,
}: {
  x: number
  y: number
  w: number
  h: number
  lit: boolean
  sections?: number
  z?: number
  rotY?: number
  frame?: string
  transom?: number // высота верхней горизонтальной фрамуги, м (0 — без фрамуги)
  tone?: number
}) {
  const f = 0.09
  const T = lit ? WIN_TONES[((tone % WIN_TONES.length) + WIN_TONES.length) % WIN_TONES.length] : null
  return (
    <group position={[x, y, z]} rotation={[0, rotY, 0]}>
      <mesh>
        <boxGeometry args={[w, h, 0.1]} />
        <meshStandardMaterial color={frame} roughness={0.55} />
      </mesh>
      <mesh position={[0, 0, -0.03]}>
        <boxGeometry args={[w - f * 2, h - f * 2, 0.1]} />
        <meshStandardMaterial
          color={T ? T.color : '#1d2733'}
          emissive={T ? T.emissive : '#000000'}
          emissiveIntensity={T ? T.emissiveIntensity : 0}
          roughness={0.2}
        />
      </mesh>
      {/* вертикальные стойки: только в нижней части, если есть фрамуга */}
      {Array.from({ length: sections - 1 }, (_, i) => (
        <mesh
          key={i}
          position={[-w / 2 + (w * (i + 1)) / sections, transom > 0 ? -(transom + f) / 2 : 0, -0.05]}
        >
          <boxGeometry args={[f, transom > 0 ? h - f * 3 - transom : h - f * 2, 0.06]} />
          <meshStandardMaterial color={frame} roughness={0.55} />
        </mesh>
      ))}
      {/* горизонтальная перемычка фрамуги */}
      {transom > 0 && (
        <mesh position={[0, h / 2 - f - transom - f / 2, -0.05]}>
          <boxGeometry args={[w - f * 2, f, 0.06]} />
          <meshStandardMaterial color={frame} roughness={0.55} />
        </mesh>
      )}
    </group>
  )
}

/* ------------------------------------------------------------------ */
/* дом                                                                 */
/* ------------------------------------------------------------------ */

/**
 * Дом по схемам ГПТ. Фасад — в z=0, корпус уходит в +Z.
 * Зритель смотрит с улицы (−Z → +Z), поэтому «слева» по фасаду = +X.
 * Все элементы заданы в метрах от ЛЕВОГО края фасада и переводятся в local x = W/2 − (x + w/2).
 */
export function HouseModel({ withGarage, lit }: { withGarage: boolean; lit: boolean }) {
  const S = withGarage ? SPEC_A : SPEC_B
  const { W, D, plinth, brickH, roofH, over, colors: C } = S
  const eave = plinth + brickH // верх стен
  const L = (xFromLeft: number, w: number) => W / 2 - (xFromLeft + w / 2)

  const wing = S.wing
  const ext = wing?.protrude ?? 0 // насколько крыло выступает вперёд от фасада
  const roofD = D + ext // контур кровли: от переднего края крыла до задней стены
  const roofCz = (D - ext) / 2 // центр контура по Z
  const roofFrontZ = -ext - over // передний край свеса
  const roof = useHipRoof(W + over * 2, roofD + over * 2, roofH, S.ridge)
  const snow = useHipRoof(W + over * 2, roofD + over * 2, roofH, S.ridge) // высота та же, что у крыши: зазор ровные 6 см по всей кровле (раньше 0.97 давал ~2 мм у конька → z-fighting)

  const doorX = L(S.door.x, S.door.w)
  const winX = L(S.win.x, S.win.w)
  const porchX = L(S.porch.x, S.porch.w)
  const colX = L(S.col.x, S.col.w)
  const porchFront = -S.porch.depth // передний край площадки (z)

  return (
    <group>
      {/* цоколь */}
      <mesh position={[0, plinth / 2, D / 2]}>
        <boxGeometry args={[W + 0.1, plinth, D + 0.1]} />
        <meshStandardMaterial color={C.plinth} roughness={0.95} />
      </mesh>

      {/* стены (коробка) */}
      <mesh position={[0, plinth + brickH / 2, D / 2]}>
        <boxGeometry args={[W, brickH, D]} />
        <meshStandardMaterial color={C.brick} roughness={0.95} />
      </mesh>

      {/* кирпичная фактура: фасад, бока, зад */}
      <mesh position={[0, plinth + brickH / 2, -0.012]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[W, brickH]} />
        <meshStandardMaterial map={brickTex(W, brickH)} bumpMap={brickBumpTex(W, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[W / 2 + 0.012, plinth + brickH / 2, D / 2]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[D, brickH]} />
        <meshStandardMaterial map={brickTex(D, brickH)} bumpMap={brickBumpTex(D, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[-W / 2 - 0.012, plinth + brickH / 2, D / 2]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[D, brickH]} />
        <meshStandardMaterial map={brickTex(D, brickH)} bumpMap={brickBumpTex(D, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[0, plinth + brickH / 2, D + 0.012]}>
        <planeGeometry args={[W, brickH]} />
        <meshStandardMaterial map={brickTex(W, brickH)} bumpMap={brickBumpTex(W, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>

      {/* тёмные вертикальные вставки по углам фасада (0.40 м) */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (W / 2 - 0.2), plinth + brickH / 2, -0.04]}>
          <boxGeometry args={[0.4, brickH, 0.05]} />
          <meshStandardMaterial color={C.insert} roughness={0.95} />
        </mesh>
      ))}
      {/* тёмные вставки по углам боковых стен */}
      {[-1, 1].map((s) => (
        <mesh key={`b${s}`} position={[s * (W / 2 + 0.03), plinth + brickH / 2, D - 0.2]}>
          <boxGeometry args={[0.05, brickH, 0.4]} />
          <meshStandardMaterial color={C.insert} roughness={0.95} />
        </mesh>
      ))}

      {/* тёмный поясок над цоколем */}
      <mesh position={[0, plinth + 0.06, -0.04]}>
        <boxGeometry args={[W, 0.12, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>

      {/* подшивка свеса (карниз 0.30) — по всему контуру кровли */}
      <mesh position={[0, eave + 0.02, roofCz]}>
        <boxGeometry args={[W + over * 2, 0.14, roofD + over * 2]} />
        <meshStandardMaterial color={C.soffit} roughness={0.8} />
      </mesh>
      <mesh position={[0, eave - 0.1, roofFrontZ - 0.01]}>
        <boxGeometry args={[W + over * 2, 0.3, 0.05]} />
        <meshStandardMaterial color={C.soffit} roughness={0.7} />
      </mesh>

      {/* кровля: одна вальмовая на весь контур (включая выступ крыла) */}
      <mesh geometry={roof} position={[0, eave + 0.16, roofCz]}>
        <meshStandardMaterial map={roofTex()} roughness={0.7} metalness={0.25} color={C.roof} />
      </mesh>
      <mesh geometry={snow} position={[0, eave + 0.22, roofCz]}>
        <meshStandardMaterial color="#dde4ef" roughness={1} />
      </mesh>

      {/* водостоки по углам фасада */}
      {[-1, 1].map((s) => (
        <mesh key={`p${s}`} position={[s * (W / 2 - 0.14), eave / 2 + 0.1, roofFrontZ + 0.06]}>
          <cylinderGeometry args={[0.055, 0.055, eave, 8]} />
          <meshStandardMaterial color={C.pipe} roughness={0.45} metalness={0.35} />
        </mesh>
      ))}

      {/* дымовые/вент. трубы */}
      {S.pipes.map((cx) => (
        <mesh key={cx} position={[cx, eave + roofH * 0.8, roofCz + 0.9]}>
          <cylinderGeometry args={[0.09, 0.09, 1.5, 10]} />
          <meshStandardMaterial color={C.pipe} roughness={0.4} metalness={0.55} />
        </mesh>
      ))}

      {/* ===== окна фасада ===== */}
      {/* тёмное кирпичное обрамление большого окна */}
      <mesh position={[winX, S.win.bottom + S.win.h / 2, -0.03]}>
        <boxGeometry args={[S.win.w + 0.32, S.win.h + 0.32, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>
      <Win x={winX} y={S.win.bottom + S.win.h / 2} w={S.win.w} h={S.win.h} lit={lit} sections={S.win.sections} frame={C.frame} />

      {S.narrowWin && (
        <>
          <mesh position={[L(S.narrowWin.x, S.narrowWin.w), S.narrowWin.bottom + S.narrowWin.h / 2, -0.03]}>
            <boxGeometry args={[S.narrowWin.w + 0.24, S.narrowWin.h + 0.24, 0.05]} />
            <meshStandardMaterial color={C.insert} roughness={0.95} />
          </mesh>
          <Win
            x={L(S.narrowWin.x, S.narrowWin.w)}
            y={S.narrowWin.bottom + S.narrowWin.h / 2}
            w={S.narrowWin.w}
            h={S.narrowWin.h}
            lit={false}
            sections={1}
            frame={C.frame}
          />
        </>
      )}

      {/* боковые окна */}
      {S.sideWin.map((sw, i) => (
        <Win
          key={i}
          x={sw.side * (W / 2 + 0.05)}
          y={sw.bottom + sw.h / 2}
          z={sw.z}
          w={sw.w}
          h={sw.h}
          lit={false}
          rotY={sw.side > 0 ? Math.PI / 2 : -Math.PI / 2}
          frame={C.frame}
        />
      ))}

      {/* заднее окно (тип B) */}
      {S.rearWin && (
        <Win
          x={L(S.rearWin.x, S.rearWin.w)}
          y={S.rearWin.bottom + S.rearWin.h / 2}
          z={D + 0.05}
          rotY={Math.PI}
          w={S.rearWin.w}
          h={S.rearWin.h}
          lit={false}
          sections={2}
          frame={C.frame}
        />
      )}

      {/* ===== крыльцо ===== */}
      {/* площадка */}
      <mesh position={[porchX, plinth / 2, porchFront / 2]}>
        <boxGeometry args={[S.porch.w, plinth, S.porch.depth]} />
        <meshStandardMaterial color={C.tile} roughness={0.9} />
      </mesh>
      {/* ступень */}
      <mesh position={[porchX, S.porch.step / 2, porchFront - 0.16]}>
        <boxGeometry args={[S.porch.w, S.porch.step, 0.32]} />
        <meshStandardMaterial color={C.tile} roughness={0.9} />
      </mesh>
      {/* колонна */}
      <mesh position={[colX, plinth + brickH / 2, -over + 0.02 + S.col.w / 2]}>
        <boxGeometry args={[S.col.w, brickH, S.col.w]} />
        <meshStandardMaterial color={C.brick} roughness={0.95} />
      </mesh>
      {/* тёмная кирпичная полоса внизу колонны */}
      <mesh position={[colX, plinth / 2, -over + 0.02 + S.col.w / 2]}>
        <boxGeometry args={[S.col.w + 0.04, plinth, S.col.w + 0.04]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>

      {/* ===== дверь ===== */}
      <mesh position={[doorX, S.door.bottom + S.door.h / 2, -0.03]}>
        <boxGeometry args={[S.door.w + 0.26, S.door.h + 0.2, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>
      <mesh position={[doorX, S.door.bottom + S.door.h / 2, -0.07]}>
        <boxGeometry args={[S.door.w, S.door.h, 0.08]} />
        <meshStandardMaterial color={C.door} roughness={0.5} metalness={0.35} />
      </mesh>
      <mesh position={[doorX + 0.3, S.door.bottom + 1.02, -0.13]}>
        <boxGeometry args={[0.05, 0.22, 0.05]} />
        <meshStandardMaterial color="#c9a25e" roughness={0.3} metalness={0.8} />
      </mesh>
      {/* фонарь у двери */}
      <mesh position={[doorX + S.door.w / 2 + 0.25, 2.35, -0.12]}>
        <boxGeometry args={[0.14, 0.2, 0.1]} />
        <meshStandardMaterial color="#ffd28a" emissive="#ffab45" emissiveIntensity={3} />
      </mesh>
      <LampGlow at={[doorX + S.door.w / 2 + 0.25, 2.35, -0.4]} s={2.6} op={0.6} />

      {/* ===== гаражное крыло (тип A) — слева от зрителя ===== */}
      {wing && (
        <group>
          {/* коробка крыла */}
          <mesh position={[L(wing.x, wing.w), plinth / 2 + 0.0, -wing.protrude + wing.d / 2]}>
            <boxGeometry args={[wing.w + 0.06, plinth, wing.d]} />
            <meshStandardMaterial color={C.plinth} roughness={0.95} />
          </mesh>
          <mesh position={[L(wing.x, wing.w), plinth + brickH / 2, -wing.protrude + wing.d / 2]}>
            <boxGeometry args={[wing.w, brickH, wing.d]} />
            <meshStandardMaterial color={C.brick} roughness={0.95} />
          </mesh>
          {/* кирпич на фасаде крыла */}
          <mesh position={[L(wing.x, wing.w), plinth + brickH / 2, -wing.protrude - 0.012]} rotation={[0, Math.PI, 0]}>
            <planeGeometry args={[wing.w, brickH]} />
            <meshStandardMaterial map={brickTex(wing.w, brickH)} bumpMap={brickBumpTex(wing.w, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
          </mesh>
          {/* внутренняя стена крыла (обращена к крыльцу) */}
          <mesh position={[L(wing.x, wing.w) - wing.w / 2 - 0.012, plinth + brickH / 2, -wing.protrude / 2]} rotation={[0, -Math.PI / 2, 0]}>
            <planeGeometry args={[wing.protrude, brickH]} />
            <meshStandardMaterial map={brickTex(wing.protrude, brickH)} bumpMap={brickBumpTex(wing.protrude, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
          </mesh>
          {/* маленькое окно рядом с воротами — на стене крыла, обращённой к крыльцу */}
          <mesh position={[L(wing.x, wing.w) - wing.w / 2 - 0.02, 1.95, -wing.protrude + 0.75]} rotation={[0, -Math.PI / 2, 0]}>
            <boxGeometry args={[0.55, 1.25, 0.08]} />
            <meshStandardMaterial color={C.frame} roughness={0.5} />
          </mesh>
          <mesh position={[L(wing.x, wing.w) - wing.w / 2 - 0.05, 1.95, -wing.protrude + 0.75]} rotation={[0, -Math.PI / 2, 0]}>
            <boxGeometry args={[0.42, 1.12, 0.06]} />
            <meshStandardMaterial color="#1d2733" roughness={0.2} />
          </mesh>

          {/* тёмные вставки по краям фасада крыла */}
          {[L(wing.x, 0.4), L(wing.x + wing.w - 0.4, 0.4)].map((cx, i) => (
            <mesh key={i} position={[cx, plinth + brickH / 2, -wing.protrude - 0.04]}>
              <boxGeometry args={[0.4, brickH, 0.05]} />
              <meshStandardMaterial color={C.insert} roughness={0.95} />
            </mesh>
          ))}

          {/* кровлю крыло получает от общего контура дома (выше) */}

          {/* ворота 3.2×2.4, низ 0.45 */}
          <mesh position={[L(wing.gate.x, wing.gate.w), wing.gate.bottom + wing.gate.h / 2, -wing.protrude - 0.05]}>
            <boxGeometry args={[wing.gate.w + 0.3, wing.gate.h + 0.15, 0.05]} />
            <meshStandardMaterial color={C.insert} roughness={0.95} />
          </mesh>
          <mesh position={[L(wing.gate.x, wing.gate.w), wing.gate.bottom + wing.gate.h / 2, -wing.protrude - 0.08]}>
            <boxGeometry args={[wing.gate.w, wing.gate.h, 0.08]} />
            <meshStandardMaterial color={C.gate} roughness={0.55} metalness={0.35} />
          </mesh>
          {[0.3, 0.62, 0.94, 1.26, 1.58, 1.9, 2.22].map((dy) => (
            <mesh key={dy} position={[L(wing.gate.x, wing.gate.w), wing.gate.bottom + dy, -wing.protrude - 0.13]}>
              <boxGeometry args={[wing.gate.w - 0.1, 0.03, 0.02]} />
              <meshStandardMaterial color="#3f454f" roughness={0.55} />
            </mesh>
          ))}
          {/* светильники у ворот */}
          {[L(wing.gate.x, 0) - 0.25, L(wing.gate.x + wing.gate.w, 0) + 0.25].map((lx, i) => (
            <group key={i}>
              <mesh position={[lx, 2.9, -wing.protrude - 0.08]}>
                <boxGeometry args={[0.14, 0.2, 0.08]} />
                <meshStandardMaterial color="#ffd28a" emissive="#ffab45" emissiveIntensity={3} />
              </mesh>
              <LampGlow at={[lx, 2.9, -wing.protrude - 0.35]} s={2.1} op={0.55} />
            </group>
          ))}
          <LampPool x={L(wing.x, wing.w)} z={-wing.protrude - 1.8} w={6.2} d={4.4} op={0.4} />
        </group>
      )}
    </group>
  )
}

/* ------------------------------------------------------------------ */
/* КТ-3 v5 (тип A): два самостоятельных объёма + ниша-вырез в углу    */
/* ------------------------------------------------------------------ */

/**
 * Геометрия по описанию заказчика (правки к v4):
 *  - гаражное крыло (слева, +X) — отдельный объём; его фасад ОТОДВИНУТ назад
 *    (wing.recess = notchD = 1.7) — в одной плоскости с дверью; крыло ниже жилой части;
 *    кровля крыла — НЕ отдельная: скат продолжает левый скат основной кровли
 *    от её карниза (x = xN, y = eave + 0.16) вниз до карниза крыла;
 *  - жилая часть (справа от гаража) — прямоугольный объём, у которого вырезан
 *    передний левый угол: это входная ниша (глубина notchD), дверь утоплена;
 *  - на самом внешнем углу (крайний левый угол жилой части, fromLeft 4.0) — массивная
 *    кирпичная колонна от цоколя до подшивки свеса; свес кровли накрывает нишу;
 *  - окно на правой части фасада: белая рама, 3 вертикальные секции + верхняя
 *    горизонтальная фрамуга;
 *  - кровли: основная вальмовая со свесами по фронту/правому/заднему фасаду,
 *    со стороны гаража её свес срезан по плоскости стены; кровля гаража
 *    примыкает к этой же стене ниже.
 *  - `withGarage=false` (дом без гаража) — ТОТ ЖЕ объём HouseA (13.5×10.7, та же ниша, колонна, дверь, окно,
 *    та же вальмовая кровля), но без гаражного крыла: слева восстанавливается обычный свес 0.6.
 * Все размеры — метры; fromLeft — от левой кромки фасада (глазами с улицы,
 * лево = +X, как и во всей сцене).
 */
export const A5 = {
  W: 13.5,
  D: 10.7,
  plinth: 0.45,
  brickH: 3.0, // стена жилой части
  roofH: 1.92,
  ridge: 3.2,
  over: 0.6, // свес основной кровли: фронт / право / зад
  notchW: 2.1, // ширина выреза-ниши (от левой кромки жилого объёма)
  notchD: 1.7, // глубина ниши
  wing: {
    w: 4.0,
    d: 9.0, // до задней стены дома (D − recess = 10.7 − 1.7)
    recess: 1.7, // фасад гаража — в одной плоскости с дверью (notchD)
    brickH: 2.3, // крыло ниже жилой части
    roofH: 0.7,
    ridge: 2.4,
    over: 0.45,
    gate: { fromLeft: 0.4, w: 3.2, h: 2.2, bottom: 0.45 },
  },
  col: { fromLeft: 4.3, w: 0.6, z: -0.15 }, // центр; внешняя грань — на fromLeft 4.0 (крайний левый угол жилой части, под углом свеса основной кровли)
  door: { fromLeft: 4.55, w: 0.9, h: 2.05, bottom: 0.45 },
  win: { fromLeft: 8.65, w: 2.4, h: 1.9, bottom: 1.15, sections: 3, transom: 0.45 },
  pipes: [1.1, -1.3],
}

function shiftTone(hex: string, dl: number) {
  const c = new THREE.Color(hex)
  c.offsetHSL(0, 0, dl)
  return `#${c.getHexString()}`
}
function toneOf(colors: Spec['colors'], variant: number): Spec['colors'] {
  if (variant === 1) return { ...colors, brick: shiftTone(colors.brick, 0.035), roof: shiftTone(colors.roof, -0.03) }
  if (variant === 2) return { ...colors, brick: shiftTone(colors.brick, -0.035), roof: shiftTone(colors.roof, 0.035) }
  return colors
}

export function HouseA({ lit, withGarage = true, tone = 0, variant = 0 }: { lit: boolean; withGarage?: boolean; tone?: number; variant?: number }) {
  const W = A5.W
  const D = A5.D
  const { plinth, brickH, over } = A5
  const C = useMemo(() => toneOf(SPEC_A.colors, variant), [variant])
  const eave = plinth + brickH
  const P = (fromLeft: number) => W / 2 - fromLeft

  // границы объёмов по X (local)
  const xR = P(W) // правый торец дома  (-6.75)
  const xN = P(4.0) // левая грань жилой части (= правый торец гаража)  (2.75)
  const xM = P(4.0 + A5.notchW) // правый край ниши (угол с колонной)  (0.65)
  const nD = A5.notchD

  // жилой объём: призма A (справа от ниши, на всю глубину) + призма B (за нишей)
  const wA = xM - xR
  const cxA = (xR + xM) / 2
  const wB = xN - xM
  const cxB = (xM + xN) / 2
  const dB = D - nD
  const czB = (nD + D) / 2

  // гаражное крыло
  const wg = A5.wing
  const wX0 = xN
  const wX1 = P(0)
  const wZ0 = wg.recess
  const wZ1 = wg.recess + wg.d
  const wCx = (wX0 + wX1) / 2
  const wCz = (wZ0 + wZ1) / 2
  const eaveW = plinth + wg.brickH

  // основная кровля: свесы фронт/право/зад; слева (к гаражу) — обрез по стене
  const rX0 = xR - over
  const rX1 = withGarage ? xN : xN + over // без крыла — обычный свес слева, как справа
  const rZ0 = -over
  const rZ1 = D + over
  const rCx = (rX0 + rX1) / 2
  const rCz = (rZ0 + rZ1) / 2
  const rW = rX1 - rX0
  const rD = rZ1 - rZ0
  const roofMain = useHipRoof(rD, rW, A5.roofH, A5.ridge) // конёк после поворота — вдоль Z
  const snowMain = useHipRoof(rD, rW, A5.roofH, A5.ridge) // см. снег на основной кровле: одинаковый скат, без схождения у конька

  // кровля крыла — НЕ отдельная: продолжение левого ската основной кровли
  const gX0 = wX0 // линия примыкания к жилой части
  const gX1 = wX1 + wg.over // карниз крыла
  const gZ0 = wZ0 - wg.over
  const gZ1 = wZ1 + wg.over
  const gCx = (gX0 + gX1) / 2
  const gCz = (gZ0 + gZ1) / 2
  const gW = gX1 - gX0
  const gD = gZ1 - gZ0
  const gYTop = eave + 0.16 // высота ската основной кровли на линии примыкания
  const gYBot = eaveW + 0.14 // карниз крыла
  const wingRoof = useWingRoofSlope(gX0, gYTop, gX1, gYBot, gZ0, gZ1)
  const wingSnow = useWingRoofSlope(gX0, gYTop + 0.06, gX1, gYBot + 0.06, gZ0, gZ1)
  const wingFascia = useWingFascia(gX0, gYTop, gX1, gYBot, gZ0, gZ1)

  const doorX = P(A5.door.fromLeft + A5.door.w / 2)
  const winX = P(A5.win.fromLeft + A5.win.w / 2)
  const colX = P(A5.col.fromLeft)
  const gateX = P(wg.gate.fromLeft + wg.gate.w / 2)

  return (
    <group>
      {/* КТ-12 волна 6: контактные AO-полосы по периметру стен (кроме арок и проёмов) */}
      {(() => {
        const xEnd = withGarage ? W / 2 : xN
        return (
          <>
            <AOBand x={(-W / 2 + xM) / 2} z={-AO_D / 2} len={xM + W / 2} rot={0} />
            <AOBand x={(xM + xEnd) / 2} z={nD - AO_D / 2} len={xEnd - xM} rot={0} />
            <AOBand x={xM + AO_D / 2} z={nD / 2} len={nD} rot={-Math.PI / 2} />
            <AOBand x={xEnd + AO_D / 2} z={(nD + D) / 2} len={D - nD} rot={-Math.PI / 2} />
            <AOBand x={-W / 2 - AO_D / 2} z={D / 2} len={D} rot={Math.PI / 2} />
            <AOBand x={(-W / 2 + xEnd) / 2} z={D + AO_D / 2} len={xEnd + W / 2} rot={Math.PI} />
          </>
        )
      })()}
      {/* ================= ЖИЛОЙ ОБЪЁМ (с вырезом-нишей в переднем левом углу) ================= */}
      <mesh position={[cxA, plinth / 2, D / 2]}>
        <boxGeometry args={[wA, plinth, D]} />
        <meshStandardMaterial color={C.plinth} roughness={0.95} />
      </mesh>
      <mesh position={[cxA, plinth + brickH / 2, D / 2]}>
        <boxGeometry args={[wA, brickH, D]} />
        <meshStandardMaterial color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[cxB, plinth / 2, czB]}>
        <boxGeometry args={[wB, plinth, dB]} />
        <meshStandardMaterial color={C.plinth} roughness={0.95} />
      </mesh>
      <mesh position={[cxB, plinth + brickH / 2, czB]}>
        <boxGeometry args={[wB, brickH, dB]} />
        <meshStandardMaterial color={C.brick} roughness={0.95} />
      </mesh>

      {/* кирпичная фактура: главный фасад (справа от ниши) */}
      <mesh position={[cxA, plinth + brickH / 2, -0.012]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[wA, brickH]} />
        <meshStandardMaterial map={brickTex(wA, brickH)} bumpMap={brickBumpTex(wA, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      {/* щека ниши (x = xM) — обращена в нишу */}
      <mesh position={[xM + 0.012, plinth + brickH / 2, nD / 2]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[nD, brickH]} />
        <meshStandardMaterial map={brickTex(nD, brickH)} bumpMap={brickBumpTex(nD, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      {/* задняя стенка ниши (z = nD) — с дверью */}
      <mesh position={[cxB, plinth + brickH / 2, nD - 0.012]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[wB, brickH]} />
        <meshStandardMaterial map={brickTex(wB, brickH)} bumpMap={brickBumpTex(wB, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      {/* правый торец, левая стена за нишей, зад */}
      <mesh position={[xR - 0.012, plinth + brickH / 2, D / 2]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[D, brickH]} />
        <meshStandardMaterial map={brickTex(D, brickH)} bumpMap={brickBumpTex(D, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[xN + 0.012, plinth + brickH / 2, czB]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[dB, brickH]} />
        <meshStandardMaterial map={brickTex(dB, brickH)} bumpMap={brickBumpTex(dB, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[(xR + xN) / 2, plinth + brickH / 2, D + 0.012]}>
        <planeGeometry args={[xN - xR, brickH]} />
        <meshStandardMaterial map={brickTex(xN - xR, brickH)} bumpMap={brickBumpTex(xN - xR, brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>

      {/* тёмная вертикальная вставка у правого угла фасада */}
      <mesh position={[xR + 0.2, plinth + brickH / 2, -0.04]}>
        <boxGeometry args={[0.4, brickH, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>
      {/* тёмный поясок над цоколем: фасад, щека ниши и её задняя стенка */}
      <mesh position={[cxA, plinth + 0.06, -0.04]}>
        <boxGeometry args={[wA, 0.12, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>
      <mesh position={[cxB, plinth + 0.06, nD - 0.04]}>
        <boxGeometry args={[wB, 0.12, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>
      <mesh position={[xM + 0.04, plinth + 0.06, nD / 2]}>
        <boxGeometry args={[0.05, 0.12, nD]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>

      {/* ================= КОЛОННА В САМОМ УГЛУ НИШИ ================= */}
      <mesh position={[colX, plinth + brickH / 2, A5.col.z]}>
        <boxGeometry args={[A5.col.w, brickH, A5.col.w]} />
        <meshStandardMaterial color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[colX, plinth / 2, A5.col.z]}>
        <boxGeometry args={[A5.col.w + 0.04, plinth, A5.col.w + 0.04]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>

      {/* ================= ПОЛ НИШИ + СТУПЕНЬ ================= */}
      <mesh position={[cxB, plinth / 2 - 0.006, nD / 2]}>
        <boxGeometry args={[wB, plinth, nD]} />
        <meshStandardMaterial color={C.tile} roughness={0.9} />
      </mesh>
      <mesh position={[doorX, 0.11, -0.16]}>
        <boxGeometry args={[1.6, 0.22, 0.32]} />
        <meshStandardMaterial color={C.tile} roughness={0.9} />
      </mesh>

      {/* ================= ДВЕРЬ (утоплена в нише) ================= */}
      <mesh position={[doorX, A5.door.bottom + A5.door.h / 2, nD - 0.03]}>
        <boxGeometry args={[A5.door.w + 0.26, A5.door.h + 0.2, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>
      <mesh position={[doorX, A5.door.bottom + A5.door.h / 2, nD - 0.07]}>
        <boxGeometry args={[A5.door.w, A5.door.h, 0.08]} />
        <meshStandardMaterial color={C.door} roughness={0.5} metalness={0.35} />
      </mesh>
      <mesh position={[doorX + 0.3, A5.door.bottom + 1.02, nD - 0.13]}>
        <boxGeometry args={[0.05, 0.22, 0.05]} />
        <meshStandardMaterial color="#c9a25e" roughness={0.3} metalness={0.8} />
      </mesh>
      <mesh position={[doorX - 0.75, 2.35, nD - 0.12]}>
        <boxGeometry args={[0.14, 0.2, 0.1]} />
        <meshStandardMaterial color="#ffd28a" emissive="#ffab45" emissiveIntensity={3} />
      </mesh>
      <LampGlow at={[doorX - 0.75, 2.35, nD - 0.4]} s={2.6} op={0.6} />
      <LampCone at={[doorX - 0.75, 2.35, nD - 0.4]} s={1.7} op={0.13} />

      {/* ================= ОКНО: правая часть фасада, 3 секции + фрамуга ================= */}
      <mesh position={[winX, A5.win.bottom + A5.win.h / 2, -0.03]}>
        <boxGeometry args={[A5.win.w + 0.32, A5.win.h + 0.32, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>
      <Win
        x={winX}
        y={A5.win.bottom + A5.win.h / 2}
        w={A5.win.w}
        h={A5.win.h}
        lit={lit}
        tone={tone}
        sections={A5.win.sections}
        transom={A5.win.transom}
        frame={C.frame}
      />
      {/* боковое окно (правый торец) */}
      <Win
        x={xR - 0.05}
        y={2.0}
        z={5.2}
        w={1.0}
        h={1.4}
        lit={false}
        rotY={-Math.PI / 2}
        frame={C.frame}
      />

      {/* ================= КРОВЛЯ ЖИЛОЙ ЧАСТИ: вальмовая, 4 ската ================= */}
      <mesh position={[rCx, eave + 0.02, rCz]}>
        <boxGeometry args={[rW, 0.14, rD]} />
        <meshStandardMaterial color={C.soffit} roughness={0.8} />
      </mesh>
      <mesh position={[rCx, eave - 0.1, rZ0]}>
        <boxGeometry args={[rW, 0.3, 0.05]} />
        <meshStandardMaterial color={C.soffit} roughness={0.7} />
      </mesh>
      <mesh position={[rX0, eave - 0.1, rCz]}>
        <boxGeometry args={[0.05, 0.3, rD]} />
        <meshStandardMaterial color={C.soffit} roughness={0.7} />
      </mesh>
      {/* левая кромка основной кровли: с крылом — только вне крыла (в створе крыла скат продолжается);
          без крыла — обычный свес на всю глубину */}
      {withGarage ? (
        <>
          <mesh position={[rX1, eave - 0.1, (rZ0 + gZ0) / 2]}>
            <boxGeometry args={[0.05, 0.3, gZ0 - rZ0]} />
            <meshStandardMaterial color={C.soffit} roughness={0.7} />
          </mesh>
          <mesh position={[rX1, eave - 0.1, (gZ1 + rZ1) / 2]}>
            <boxGeometry args={[0.05, 0.3, rZ1 - gZ1]} />
            <meshStandardMaterial color={C.soffit} roughness={0.7} />
          </mesh>
        </>
      ) : (
        <mesh position={[rX1, eave - 0.1, rCz]}>
          <boxGeometry args={[0.05, 0.3, rD]} />
          <meshStandardMaterial color={C.soffit} roughness={0.7} />
        </mesh>
      )}
      <mesh geometry={roofMain} position={[rCx, eave + 0.16, rCz]} rotation={[0, Math.PI / 2, 0]}>
        <meshStandardMaterial map={roofTex()} roughness={0.7} metalness={0.25} color={C.roof} />
      </mesh>
      <mesh geometry={snowMain} position={[rCx, eave + 0.22, rCz]} rotation={[0, Math.PI / 2, 0]}>
        <meshStandardMaterial color="#dde4ef" roughness={1} />
      </mesh>

      {/* ================= ГАРАЖНОЕ КРЫЛО: отдельный объём во всю глубину дома, отодвинут назад, ниже ================= */}
      {withGarage && (
        <>
      <mesh position={[wCx, plinth / 2, wCz]}>
        <boxGeometry args={[wg.w, plinth, wg.d]} />
        <meshStandardMaterial color={C.plinth} roughness={0.95} />
      </mesh>
      <mesh position={[wCx, plinth + wg.brickH / 2, wCz]}>
        <boxGeometry args={[wg.w, wg.brickH, wg.d]} />
        <meshStandardMaterial color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[wCx, plinth + wg.brickH / 2, wZ0 - 0.012]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[wg.w, wg.brickH]} />
        <meshStandardMaterial map={brickTex(wg.w, wg.brickH)} bumpMap={brickBumpTex(wg.w, wg.brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[wX1 + 0.012, plinth + wg.brickH / 2, wCz]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[wg.d, wg.brickH]} />
        <meshStandardMaterial map={brickTex(wg.d, wg.brickH)} bumpMap={brickBumpTex(wg.d, wg.brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      <mesh position={[wCx, plinth + wg.brickH / 2, wZ1 + 0.012]}>
        <planeGeometry args={[wg.w, wg.brickH]} />
        <meshStandardMaterial map={brickTex(wg.w, wg.brickH)} bumpMap={brickBumpTex(wg.w, wg.brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
      </mesh>
      {/* торец крыла, выходящий в нишу (полоса до стены жилой части) */}
      {nD - wZ0 > 0.01 && (
        <mesh
          position={[wX0 - 0.012, plinth + wg.brickH / 2, (wZ0 + nD) / 2]}
          rotation={[0, -Math.PI / 2, 0]}
        >
          <planeGeometry args={[nD - wZ0, wg.brickH]} />
          <meshStandardMaterial map={brickTex(nD - wZ0, wg.brickH)} bumpMap={brickBumpTex(nD - wZ0, wg.brickH)} bumpScale={0.7} color={C.brick} roughness={0.95} />
        </mesh>
      )}

      {/* ворота */}
      <mesh position={[gateX, wg.gate.bottom + wg.gate.h / 2, wZ0 - 0.05]}>
        <boxGeometry args={[wg.gate.w + 0.3, wg.gate.h + 0.15, 0.05]} />
        <meshStandardMaterial color={C.insert} roughness={0.95} />
      </mesh>
      <mesh position={[gateX, wg.gate.bottom + wg.gate.h / 2, wZ0 - 0.08]}>
        <boxGeometry args={[wg.gate.w, wg.gate.h, 0.08]} />
        <meshStandardMaterial color={C.gate} roughness={0.55} metalness={0.35} />
      </mesh>
      {[0.32, 0.65, 0.98, 1.31, 1.64, 1.97].map((dy) => (
        <mesh key={dy} position={[gateX, wg.gate.bottom + dy, wZ0 - 0.13]}>
          <boxGeometry args={[wg.gate.w - 0.1, 0.03, 0.02]} />
          <meshStandardMaterial color="#3f454f" roughness={0.55} />
        </mesh>
      ))}
      {/* светильники по бокам ворот */}
      {[P(0.2), P(3.8)].map((lx) => (
        <group key={lx}>
          <mesh position={[lx, 2.5, wZ0 - 0.08]}>
            <boxGeometry args={[0.14, 0.2, 0.08]} />
            <meshStandardMaterial color="#ffd28a" emissive="#ffab45" emissiveIntensity={3} />
          </mesh>
          <LampGlow at={[lx, 2.5, wZ0 - 0.35]} s={2.0} op={0.55} />
          <LampCone at={[lx, 2.5, wZ0 - 0.35]} s={1.6} op={0.11} />
        </group>
      ))}
      <LampPool x={wCx} z={wZ0 - 1.8} w={6.2} d={4.4} op={0.4} />

      {/* кровля крыла — продолжение левого ската основной кровли (одна кровля на весь дом) */}
      <mesh position={[gCx, eaveW + 0.02, gCz]}>
        <boxGeometry args={[gW, 0.14, gD]} />
        <meshStandardMaterial color={C.soffit} roughness={0.8} />
      </mesh>
      <mesh position={[gX1, eaveW - 0.1, gCz]}>
        <boxGeometry args={[0.05, 0.3, gD]} />
        <meshStandardMaterial color={C.soffit} roughness={0.7} />
      </mesh>
      <mesh geometry={wingFascia}>
        <meshStandardMaterial color={C.soffit} roughness={0.7} />
      </mesh>
      <mesh geometry={wingRoof}>
        <meshStandardMaterial map={roofTex()} roughness={0.7} metalness={0.25} color={C.roof} />
      </mesh>
      <mesh geometry={wingSnow}>
        <meshStandardMaterial color="#dde4ef" roughness={1} />
      </mesh>
        </>
      )}

      {/* дымовые/вент. трубы на кровле жилой части */}
      {A5.pipes.map((cx) => (
        <mesh key={cx} position={[cx, eave + A5.roofH * 0.8, rCz + 0.9]}>
          <cylinderGeometry args={[0.09, 0.09, 1.5, 10]} />
          <meshStandardMaterial color={C.pipe} roughness={0.4} metalness={0.55} />
        </mesh>
      ))}
      {/* водостоки: угол жилой части и угол крыла */}
      <mesh position={[xR + 0.14, eave / 2 + 0.1, rZ0 + 0.06]}>
        <cylinderGeometry args={[0.055, 0.055, eave, 8]} />
        <meshStandardMaterial color={C.pipe} roughness={0.45} metalness={0.35} />
      </mesh>
      {withGarage && (
        <mesh position={[wX1 - 0.14, eaveW / 2 + 0.1, gZ0 + 0.06]}>
          <cylinderGeometry args={[0.055, 0.055, eaveW, 8]} />
          <meshStandardMaterial color={C.pipe} roughness={0.45} metalness={0.35} />
        </mesh>
      )}
    </group>
  )
}

/** Приглушённый силуэт чужого дома (в тумане). */
/* ------------------------------------------------------------------ */
/* КТ-10b: мягкие ореолы ламп у дверей/ворот (additive-спрайты).       */
/* Точечные источники у каждой двери стоили как 14 лишних источников   */
/* на сцену — заменены на дешёвые светящиеся пятна, «ламповость» та же.*/
/* ------------------------------------------------------------------ */

let _lampGlow: THREE.CanvasTexture | null = null
function lampGlowTexture() {
  if (_lampGlow) return _lampGlow
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.2, 'rgba(255,255,255,0.6)')
  grd.addColorStop(0.5, 'rgba(255,255,255,0.18)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _lampGlow = t
  return t
}

/** Ореол вокруг лампы: [x,y,z] — точка лампы, s — размер пятна в метрах. */
function LampGlow({ at, s = 2.4, op = 0.62 }: { at: [number, number, number]; s?: number; op?: number }) {
  return (
    <sprite position={at} scale={[s, s, 1]}>
      <spriteMaterial map={lampGlowTexture()} color="#ffb45c" transparent opacity={op} depthWrite={false} blending={THREE.AdditiveBlending} />
    </sprite>
  )
}

/** Тёплое пятно на снегу под лампой (плоскость, additive). */
function LampPool({ x, z, w = 4.2, d = 3.2, op = 0.34 }: { x: number; z: number; w?: number; d?: number; op?: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.058, z]}>
      <planeGeometry args={[w, d]} />
      <meshBasicMaterial map={lampGlowTexture()} color="#ff9f4a" transparent opacity={op} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>
  )
}

/* ------------------------------------------------------------------ */
/* КТ-12 волна 6: контактная AO-полоса у основания стен (прижимает дом  */
/* к снегу) и мягкий конус света под лампой у двери/ворот.               */
/* ------------------------------------------------------------------ */
let _aoStrip: THREE.CanvasTexture | null = null
function aoStripTex(): THREE.CanvasTexture {
  if (_aoStrip) return _aoStrip
  const c = document.createElement('canvas')
  c.width = 8
  c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createLinearGradient(0, 0, 0, 64)
  grd.addColorStop(0, 'rgba(255,255,255,0)')
  grd.addColorStop(0.45, 'rgba(255,255,255,0.2)')
  grd.addColorStop(0.8, 'rgba(255,255,255,0.72)')
  grd.addColorStop(1, 'rgba(255,255,255,1)')
  g.fillStyle = grd
  g.fillRect(0, 0, 8, 64)
  const t = new THREE.CanvasTexture(c)
  _aoStrip = t
  return t
}
/** ширина AO-полосы, м (от стены наружу + столько же внутрь под дом) */
const AO_D = 1.7
/** полоса: непрозрачный край текстуры — у стены; rot=0 — полоса уходит в −Z от центра, rot=π/2 — в −X, rot=−π/2 — в +X, rot=π — в +Z */
function AOBand({ x, z, len, rot }: { x: number; z: number; len: number; rot: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, rot]} position={[x, 0.043, z]}>
      <planeGeometry args={[len, AO_D]} />
      <meshBasicMaterial map={aoStripTex()} color="#0b1526" transparent opacity={0.62} depthWrite={false} />
    </mesh>
  )
}

let _lampCone: THREE.CanvasTexture | null = null
function lampConeTexture(): THREE.CanvasTexture {
  if (_lampCone) return _lampCone
  const c = document.createElement('canvas')
  c.width = 8
  c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createLinearGradient(0, 0, 0, 64)
  grd.addColorStop(0, 'rgba(255,255,255,0.9)')
  grd.addColorStop(0.3, 'rgba(255,255,255,0.42)')
  grd.addColorStop(0.7, 'rgba(255,255,255,0.12)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 8, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _lampCone = t
  return t
}
/** мягкий конус света в морозном воздухе под лампой: at — точка лампы, s — радиус у земли */
function LampCone({ at, s = 1.7, op = 0.14 }: { at: [number, number, number]; s?: number; op?: number }) {
  const h = at[1] - 0.22
  return (
    <mesh position={[at[0], at[1] - h / 2, at[2]]}>
      <coneGeometry args={[s, h, 16, 1, true]} />
      <meshBasicMaterial map={lampConeTexture()} color="#ffb45c" transparent opacity={op} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
    </mesh>
  )
}

export function GhostHouse({ withGarage = false, rot = 0 }: { withGarage?: boolean; rot?: number }) {
  const W = 13
  const D = 10.5
  const roof = useHipRoof(W + 1.2, D + 1.2, 1.7, 3.2)
  return (
    <group rotation={[0, rot, 0]}>
      <mesh position={[0, 2.0, 0]}>
        <boxGeometry args={[W, 4.0, D]} />
        <meshStandardMaterial color="#18212f" transparent opacity={0.55} />
      </mesh>
      <mesh geometry={roof} position={[0, 4.0, 0]}>
        <meshStandardMaterial color="#18212f" transparent opacity={0.55} />
      </mesh>
      {withGarage && (
        <mesh position={[4.5, 1.7, -5.2]}>
          <boxGeometry args={[4, 3.4, 6.7]} />
          <meshStandardMaterial color="#18212f" transparent opacity={0.55} />
        </mesh>
      )}
    </group>
  )
}
