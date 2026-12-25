import { useMemo } from 'react'
import * as THREE from 'three'

/* ------------------------------------------------------------------ */
/* «Красное&Белое» на месте бывшего заезда на вторую улицу             */
/* (северо-западный угол квартала, фасад — на ул. Советскую, запад)    */
/* ------------------------------------------------------------------ */

const W = 14
const D = 9
const PL = 0.45 // цоколь
const H = 3.6 // стена
const TOP = PL + H // 4.05
const RISE = 1.55
const OV = 0.65

/* --------------------------- текстуры ----------------------------- */

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

let _sign: THREE.CanvasTexture | null = null
function signTex() {
  if (_sign) return _sign
  _sign = canvasTex(1150, 125, (g) => {
    g.fillStyle = '#b0221c'
    g.fillRect(0, 0, 1150, 125)
    g.strokeStyle = '#f3ebdf'
    g.lineWidth = 6
    g.strokeRect(8, 8, 1134, 109)
    g.fillStyle = '#ffffff'
    g.font = 'bold 82px "DejaVu Sans", Arial, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('Красное&Белое', 575, 67)
  })
  return _sign
}

let _stripes: THREE.Texture | null = null
function stripeTex() {
  if (_stripes) return _stripes
  const t = canvasTex(128, 8, (g) => {
    g.fillStyle = '#c1271f'
    g.fillRect(0, 0, 64, 8)
    g.fillStyle = '#f3ece0'
    g.fillRect(64, 0, 64, 8)
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(9, 1)
  _stripes = t
  return t
}

let _open: THREE.CanvasTexture | null = null
function openTex() {
  if (_open) return _open
  _open = canvasTex(256, 64, (g) => {
    g.fillStyle = '#122b18'
    g.fillRect(0, 0, 256, 64)
    g.fillStyle = '#8dffa8'
    g.font = 'bold 44px "DejaVu Sans", Arial, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('ОТКРЫТО', 128, 34)
  })
  return _open
}

let _glow: THREE.CanvasTexture | null = null
function glowTex() {
  if (_glow) return _glow
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.25, 'rgba(255,255,255,0.5)')
  grd.addColorStop(0.6, 'rgba(255,255,255,0.12)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  _glow = t
  return t
}

/* --------------------------- фасад -------------------------------- */

const FRAME = '#efe9df'
const RED = '#9d2a22'
const WARM = { color: '#ffd9a0', emissive: '#ffab45', emissiveIntensity: 2.3 }

function ShopWindow({ x, w, h, y0 }: { x: number; w: number; h: number; y0: number }) {
  const z = -D / 2
  const yc = y0 + h / 2
  const cols = [-0.25, 0.25]
  return (
    <group>
      {/* рама */}
      <mesh position={[x, yc, z - 0.03]}>
        <boxGeometry args={[w + 0.22, h + 0.22, 0.12]} />
        <meshStandardMaterial color={FRAME} roughness={0.6} />
      </mesh>
      {/* тёплое стекло */}
      <mesh position={[x, yc, z - 0.1]}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial {...WARM} roughness={0.4} side={THREE.DoubleSide} />
      </mesh>
      {/* переплёты: 3 вертикальные секции */}
      {cols.map((c) => (
        <mesh key={c} position={[x + c * w, yc, z - 0.11]}>
          <boxGeometry args={[0.07, h, 0.05]} />
          <meshStandardMaterial color={FRAME} roughness={0.6} />
        </mesh>
      ))}
      {/* фрамуга */}
      <mesh position={[x, y0 + h * 0.68, z - 0.11]}>
        <boxGeometry args={[w, 0.08, 0.05]} />
        <meshStandardMaterial color={FRAME} roughness={0.6} />
      </mesh>
      {/* подоконник */}
      <mesh position={[x, y0 - 0.07, z - 0.16]}>
        <boxGeometry args={[w + 0.46, 0.1, 0.3]} />
        <meshStandardMaterial color={FRAME} roughness={0.6} />
      </mesh>
    </group>
  )
}

function Door({ open }: { open: THREE.Texture }) {
  const z = -D / 2
  return (
    <group>
      <mesh position={[0, 0.45 + 1.2, z - 0.03]}>
        <boxGeometry args={[1.74, 2.52, 0.12]} />
        <meshStandardMaterial color={FRAME} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.45 + 1.19, z - 0.1]}>
        <planeGeometry args={[1.46, 2.32]} />
        <meshStandardMaterial {...WARM} roughness={0.4} side={THREE.DoubleSide} />
      </mesh>
      {/* поперечины двери */}
      {[0.62, 1.72].map((y) => (
        <mesh key={y} position={[0, y, z - 0.11]}>
          <boxGeometry args={[1.46, 0.07, 0.05]} />
          <meshStandardMaterial color={FRAME} roughness={0.6} />
        </mesh>
      ))}
      {/* ручки */}
      {[-0.2, 0.2].map((hx) => (
        <mesh key={hx} position={[hx, 1.28, z - 0.17]}>
          <boxGeometry args={[0.04, 0.44, 0.06]} />
          <meshStandardMaterial color="#2b2e33" metalness={0.7} roughness={0.35} />
        </mesh>
      ))}
      {/* табличка «ОТКРЫТО» на стекле */}
      <mesh position={[0, 2.28, z - 0.13]}>
        <planeGeometry args={[0.74, 0.185]} />
        <meshBasicMaterial map={open} side={THREE.DoubleSide} />
      </mesh>
      {/* ступени */}
      <mesh position={[0, 0.17, z - 0.62]}>
        <boxGeometry args={[2.8, 0.24, 1.1]} />
        <meshStandardMaterial color="#8b8f97" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.07, z - 1.38]}>
        <boxGeometry args={[3.1, 0.14, 0.6]} />
        <meshStandardMaterial color="#7f848c" roughness={0.9} />
      </mesh>
    </group>
  )
}

function StoreBuilding() {
  const sign = useMemo(signTex, [])
  const stripe = useMemo(stripeTex, [])
  const open = useMemo(openTex, [])
  const glow = useMemo(glowTex, [])

  const ang = Math.atan(RISE / (D / 2 + OV))
  const slope = Math.hypot(D / 2 + OV, RISE)
  const zMid = (D / 2 + OV) / 2
  const yMid = TOP + RISE / 2

  const gableGeo = useMemo(() => {
    const sh = new THREE.Shape()
    sh.moveTo(-D / 2, 0)
    sh.lineTo(D / 2, 0)
    sh.lineTo(0, RISE - 0.04)
    sh.closePath()
    return new THREE.ShapeGeometry(sh)
  }, [])

  return (
    <group>
      {/* цоколь */}
      <mesh position={[0, PL / 2, 0]}>
        <boxGeometry args={[W + 0.12, PL, D + 0.12]} />
        <meshStandardMaterial color="#5b6068" roughness={0.9} />
      </mesh>
      {/* стены */}
      <mesh position={[0, PL + H / 2, 0]}>
        <boxGeometry args={[W, H, D]} />
        <meshStandardMaterial color="#e7ddcc" roughness={0.9} />
      </mesh>
      {/* красные угловые пилястры */}
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[sx * (W / 2 - 0.14), PL + H / 2, sz * (D / 2 - 0.14)]}>
          <boxGeometry args={[0.42, H, 0.42]} />
          <meshStandardMaterial color={RED} roughness={0.8} />
        </mesh>
      ))}

      {/* крыша: два ската */}
      {[1, -1].map((s) => (
        <group key={s}>
          <mesh position={[0, yMid, s * zMid]} rotation={[s * ang, 0, 0]}>
            <boxGeometry args={[W + 1.1, 0.16, slope + 0.06]} />
            <meshStandardMaterial color="#7d3a33" roughness={0.7} metalness={0.3} />
          </mesh>
          {/* снег на скате */}
          <mesh
            position={[0, yMid + 0.17 * Math.cos(ang), s * (zMid + 0.17 * Math.sin(ang))]}
            rotation={[s * ang, 0, 0]}
          >
            <boxGeometry args={[W + 1.15, 0.16, slope + 0.04]} />
            <meshStandardMaterial color="#e4ecf7" roughness={1} />
          </mesh>
        </group>
      ))}

      {/* фронтоны */}
      <mesh geometry={gableGeo} position={[W / 2, TOP, 0]} rotation={[0, Math.PI / 2, 0]}>
        <meshStandardMaterial color="#e7ddcc" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={gableGeo} position={[-W / 2, TOP, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <meshStandardMaterial color="#e7ddcc" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>

      {/* большие витрины */}
      <ShopWindow x={-4.2} w={4.3} h={1.72} y0={1.08} />
      <ShopWindow x={4.2} w={4.3} h={1.72} y0={1.08} />

      {/* дверь с крылечком */}
      <Door open={open} />

      {/* полосатые козырьки над витринами */}
      {[-4.2, 4.2].map((x) => (
        <mesh key={x} position={[x, 2.72, -D / 2 - 0.45]} rotation={[-0.45, 0, 0]}>
          <boxGeometry args={[4.8, 0.05, 0.92]} />
          <meshStandardMaterial map={stripe} roughness={0.8} />
        </mesh>
      ))}

      {/* вывеска */}
      <mesh position={[0, 3.5, -D / 2 - 0.07]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[9.2, 1.0]} />
        <meshBasicMaterial map={sign} />
      </mesh>

      {/* козырёк над дверью + снег */}
      <mesh position={[0, 3.02, -D / 2 - 0.58]} rotation={[-0.1, 0, 0]}>
        <boxGeometry args={[3.0, 0.1, 1.2]} />
        <meshStandardMaterial color="#7d3a33" roughness={0.7} metalness={0.3} />
      </mesh>
      <mesh position={[0, 3.12, -D / 2 - 0.58]} rotation={[-0.1, 0, 0]}>
        <boxGeometry args={[3.06, 0.14, 1.24]} />
        <meshStandardMaterial color="#e4ecf7" roughness={1} />
      </mesh>

      {/* лампа над дверью */}
      <mesh position={[0, 2.74, -D / 2 - 0.9]}>
        <sphereGeometry args={[0.11, 12, 10]} />
        <meshStandardMaterial color="#ffe2b0" emissive="#ffbe6a" emissiveIntensity={3.2} />
      </mesh>
      <sprite position={[0, 2.74, -D / 2 - 0.9]} scale={[2.4, 2.4, 1]}>
        <spriteMaterial map={glow} color="#ffb35c" transparent opacity={0.8} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <pointLight position={[0, 2.6, -D / 2 - 1.0]} color="#ffb867" intensity={36} distance={18} decay={2} />

      {/* гирлянда из лампочек по краю козырька (лампово) */}
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[-1.28 + i * 0.32, 2.82, -D / 2 - 1.14]}>
          <sphereGeometry args={[0.045, 8, 6]} />
          <meshStandardMaterial color="#ffe2b0" emissive="#ffb85c" emissiveIntensity={2.6} />
        </mesh>
      ))}

      {/* мелочи у входа: урна, лавка, маленькие ёлки */}
      <mesh position={[2.3, PL + 0.4, -D / 2 - 1.05]}>
        <cylinderGeometry args={[0.2, 0.17, 0.8, 10]} />
        <meshStandardMaterial color="#39404a" roughness={0.7} metalness={0.3} />
      </mesh>
      <mesh position={[-2.5, 0.5, -D / 2 - 0.45]}>
        <boxGeometry args={[1.7, 0.08, 0.42]} />
        <meshStandardMaterial color="#6b4a33" roughness={0.8} />
      </mesh>
      {[-3.1, -1.9].map((bx) => (
        <mesh key={bx} position={[bx, 0.24, -D / 2 - 0.45]}>
          <boxGeometry args={[0.1, 0.5, 0.38]} />
          <meshStandardMaterial color="#3a3f46" roughness={0.7} />
        </mesh>
      ))}
      {[-6.6, 6.6].map((fx) => (
        <group key={fx} position={[fx, 0, -D / 2 - 0.75]}>
          <mesh position={[0, 0.35, 0]}>
            <cylinderGeometry args={[0.06, 0.08, 0.7, 6]} />
            <meshStandardMaterial color="#2a2521" roughness={1} />
          </mesh>
          <mesh position={[0, 1.0, 0]}>
            <coneGeometry args={[0.62, 1.5, 8]} />
            <meshStandardMaterial color="#1e3a2d" roughness={1} />
          </mesh>
          <mesh position={[0, 1.05, 0]}>
            <coneGeometry args={[0.36, 0.6, 8]} />
            <meshStandardMaterial color="#e4ecf7" roughness={1} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/* ---------------------- парковка (мировая) ------------------------ */

function Car({ color }: { color: string }) {
  // длина вдоль X, «нос» в +X
  const wheels: [number, number][] = [
    [1.3, -0.8],
    [1.3, 0.8],
    [-1.3, -0.8],
    [-1.3, 0.8],
  ]
  return (
    <group>
      <mesh position={[0, 0.62, 0]}>
        <boxGeometry args={[4.1, 0.62, 1.72]} />
        <meshStandardMaterial color={color} roughness={0.45} metalness={0.5} />
      </mesh>
      <mesh position={[-0.2, 1.2, 0]}>
        <boxGeometry args={[2.3, 0.34, 1.6]} />
        <meshStandardMaterial color="#15202e" roughness={0.25} metalness={0.6} />
      </mesh>
      <mesh position={[-0.2, 1.42, 0]}>
        <boxGeometry args={[2.2, 0.08, 1.58]} />
        <meshStandardMaterial color={color} roughness={0.45} metalness={0.5} />
      </mesh>
      {wheels.map(([wx, wz], i) => (
        <mesh key={i} position={[wx, 0.32, wz]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.32, 0.32, 0.22, 14]} />
          <meshStandardMaterial color="#15171b" roughness={0.9} />
        </mesh>
      ))}
      {/* фонари: спереди светлые, сзади красные (не горят — машина припаркована) */}
      {[-0.52, 0.52].map((lz) => (
        <mesh key={lz} position={[2.06, 0.72, lz]}>
          <boxGeometry args={[0.05, 0.13, 0.34]} />
          <meshStandardMaterial color="#d9dde4" roughness={0.4} />
        </mesh>
      ))}
      {[-0.52, 0.52].map((lz) => (
        <mesh key={`r${lz}`} position={[-2.06, 0.72, lz]}>
          <boxGeometry args={[0.05, 0.13, 0.34]} />
          <meshStandardMaterial color="#7a1512" roughness={0.4} />
        </mesh>
      ))}
    </group>
  )
}

function Parking() {
  const glow = useMemo(glowTex, [])
  const lines = [0, 1, 2, 3, 4, 5].map((k) => 47.6 + k * 2.58)
  return (
    <group>
      {/* асфальт: 8.2 × 15.2 м, вплотную к Советской (x = −4.9) */}
      <mesh position={[-0.8, 0.05, 54]}>
        <boxGeometry args={[8.2, 0.05, 15.2]} />
        <meshStandardMaterial color="#3b414c" roughness={0.95} />
      </mesh>
      {/* разметка: 5 мест по 2.58 м */}
      {lines.map((z) => (
        <mesh key={z} position={[-2.0, 0.086, z]}>
          <boxGeometry args={[4.8, 0.02, 0.12]} />
          <meshStandardMaterial color="#e6e6e0" roughness={0.9} />
        </mesh>
      ))}
      {/* две машины: места 2 и 4 */}
      <group position={[-2.15, 0, 51.47]}>
        <Car color="#2c3e5c" />
      </group>
      <group position={[-2.15, 0, 56.63]}>
        <Car color="#9aa3ad" />
      </group>
      {/* тёплые пятна света от витрин на асфальте */}
      {[49.8, 54, 58.2].map((z) => (
        <mesh key={z} rotation={[-Math.PI / 2, 0, 0]} position={[1.6, 0.09, z]}>
          <planeGeometry args={[5.6, 4.6]} />
          <meshBasicMaterial map={glow} color="#ff9f4a" transparent opacity={0.28} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ))}
    </group>
  )
}

/** Магазин целиком: корпус стоит фасадом на запад (к Советской), центр (9, 0, 54). */
export default function Store() {
  return (
    <group>
      <Parking />
      <group position={[9, 0, 54]} rotation={[0, Math.PI / 2, 0]}>
        <StoreBuilding />
      </group>
    </group>
  )
}
