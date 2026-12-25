import { useMemo } from 'react'
import * as THREE from 'three'
import { GhostHouse } from './House'
import { BUFFER_X, PLOT_X0, PLOT_X1 } from './plots'
import { snowMap, snowBumpMap, SNOW_COLOR } from './surface'

/* ------------------------------------------------------------------ */
/* Окружение: сосновый лес по периметру (инстансы) + чужие дома        */
/* ------------------------------------------------------------------ */

function mulberry32(a: number) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Tree = { x: number; z: number; s: number; rot: number }

/** Полосы леса вокруг улицы. Внутри полос — только сосны, ничего не пересекают. */
const BANDS: { x0: number; x1: number; z0: number; z1: number; step: number; scale?: number }[] = [
  // за участками (север, +Z) — вплотную за рядом чужих домов (их зад ~z 77)
  // КТ-12 волна 9: продлены до края земли (x=660) — раньше за x=440 лес обрывался
  { x0: -70, x1: 660, z0: 86, z1: 300, step: 10 },
  // слева от Нарядной (юг, −Z) — сразу за чужими домами (их зад ~z −29)
  { x0: -70, x1: 660, z0: -300, z1: -40, step: 10 },
  // КТ-10c: буферная полоса с соснами между ул. Советской (x = −5) и первым участком (x ≈ 40) —
  // «дополнительное пространство с деревьями» из реальности: дома стоят дальше от оживлённой дороги.
  // z0=9 и z1=−9 — чтобы кроны с разбросом ±0.45·step не залезали на полотно Нарядной (z ±3.5)
  // КТ-12 волна 2: сосны буферной полосы у первого участка прикрывали дом 1 (сильнее всего —
  // сосна у (39.9, 11.5) с масштабом 1.28) — уменьшены до 0.6 от прежнего размера: высота
  // ~3.7–6.5 м вместо 6.2–10.9 м (конёк дома 1 — 5.4 м).
  { x0: -4, x1: 40, z0: 9, z1: 86, step: 7 },
  { x0: -4, x1: 40, z0: -40, z1: -9, step: 8 },
  // за тупиком (восток, +X) — продолжение «соснового леса» из референса; КТ-10c: сдвинут на bufferX_m
  { x0: 218 + BUFFER_X, x1: 440 + BUFFER_X, z0: -40, z1: 86, step: 10 },
  // за Советской (запад, −X) — сразу за домами по Советской (зад ~x −40)
  { x0: -330, x1: -52, z0: -40, z1: 86, step: 10 },
  // западнее, севернее и южнее — закрываем пустые поля снежной подложки
  { x0: -330, x1: -70, z0: 86, z1: 300, step: 10 },
  { x0: -330, x1: -70, z0: -300, z1: -40, step: 10 },
  // дальний лес вдоль продолжения Советской: уходит в туман (реже, но крупнее — тот же силуэт)
  // КТ-12 волна 9: дальний лес закрывает ВСЮ землю (её плоскость x −440…660, z −1000…1700).
  // Раньше за x=440 и за z=−300 деревья обрывались — в углу карты оставалось пустое поле.
  { x0: -440, x1: 660, z0: 300, z1: 1700, step: 36, scale: 1.25 },
  { x0: -440, x1: 660, z0: -1000, z1: -300, step: 34, scale: 1.25 },
  { x0: 440 + BUFFER_X, x1: 660, z0: -40, z1: 86, step: 22, scale: 1.25 },
  { x0: -440, x1: -330, z0: -300, z1: 300, step: 26, scale: 1.25 },
]

/** Просеки: свободные пятна (площадка у тупика под будущий дом и т.п.). */
/** КТ-14: позиции чужих домов (GhostHouse) — по ним же строятся просеки, чтобы ёлки не росли на крышах. */
const NEIGHBOURS: { x: number; z: number; rot: number }[] = (() => {
  const out: { x: number; z: number; rot: number }[] = []
  for (let i = 0; i < 10; i++) {
    if (i === 4 || i === 7) continue // прорехи — дворы/огороды
    out.push({ x: 10.5 + i * 21 + BUFFER_X, z: 72, rot: 0 })
  }
  for (let z = -84; z <= 84; z += 24) {
    if (z === 0) continue // напротив примыкания Нарядной — свободно
    out.push({ x: -34, z, rot: -Math.PI / 2 })
  }
  return out
})()

const CLEAR: [number, number, number, number][] = [
  [195 + BUFFER_X, 216 + BUFFER_X, 2, 46], // будущий дом лицом к выезду (кад. 26); КТ-10c: сдвинут на bufferX_m
  // полотно ул. Советской и её обочины на всю длину (дорога уходит в туман) — деревья на проезжей части не растут
  [-20.5, -3.5, -850, 1550],
  // КТ-10c: магазин у Советской (корпус, парковка, подъезд) — постоянная просека в буферной лесополосе
  [-6, 18, 43, 64],
  // КТ-10c: территория участков (заборы, дворы, дома) — сосны буферной полосы не заходят за левый край первого участка
  [PLOT_X0, PLOT_X1, 3.0, 44.5],
  // КТ-12 волна 2: полотно заднего проезда (от Советской у магазина вдоль задних дворов) — деревья на нём не растут
  [-6, 252, 61.4, 67.2],
  // КТ-14: чужие дома — просека по контуру каждого дома (13×10.5 м + свес крыши + запас),
  // иначе ёлки из лесополос вырастали прямо на крышах
  ...NEIGHBOURS.map((g) => {
    const hw = Math.abs(Math.sin(g.rot)) > 0.5 ? 5.25 : 6.5
    const hd = Math.abs(Math.sin(g.rot)) > 0.5 ? 6.5 : 5.25
    return [g.x - hw - 1.8, g.x + hw + 1.8, g.z - hd - 1.8, g.z + hd + 1.8] as [number, number, number, number]
  }),
]

function inClear(x: number, z: number) {
  for (const [x0, x1, z0, z1] of CLEAR) if (x > x0 && x < x1 && z > z0 && z < z1) return true
  return false
}

function useForest() {
  return useMemo(() => {
    const rnd = mulberry32(20261219)
    const trees: Tree[] = []
    for (const b of BANDS) {
      for (let x = b.x0; x < b.x1; x += b.step) {
        for (let z = b.z0; z < b.z1; z += b.step) {
          const px = x + (rnd() - 0.5) * b.step * 0.9
          const pz = z + (rnd() - 0.5) * b.step * 0.9
          if (rnd() < 0.3) continue
          if (inClear(px, pz)) continue
          trees.push({ x: px, z: pz, s: (0.8 + rnd() * 0.6) * (b.scale ?? 1), rot: rnd() * Math.PI * 2 })
        }
      }
    }
    return trees
  }, [])
}

/** Слои сосны (как у одиночной Pine): ствол + 3 яруса кроны + 3 снежных шапки. */
const LAYERS: { y: number; h: number; rad: number; snow: boolean }[] = [
  { y: 2.2, h: 3.4, rad: 1.5, snow: false },
  { y: 4.0, h: 2.9, rad: 1.15, snow: false },
  { y: 5.5, h: 2.3, rad: 0.8, snow: false },
]
const SNOW_CAP = { yOff: 0.82, hMul: 0.36, rMul: 0.55 }

export function Forest() {
  // КТ-12 волна 7: подложка леса — тот же снег, что у земли/участков (раньше плоский цвет #aebbd1 без карты,
  // он и накрывал весь снег вне участков). Плитка 8 м, как у земли.
  const floors = useMemo(
    () => BANDS.map((b) => ({ map: snowMap(b.x1 - b.x0, b.z1 - b.z0, 12), bump: snowBumpMap(b.x1 - b.x0, b.z1 - b.z0, 12) })),
    [],
  )
  const trees = useForest()

  const meshes = useMemo(() => {
    const n = trees.length
    const dummy = new THREE.Object3D()
    const out: THREE.InstancedMesh[] = []

    // openEnded: основания конусов/ствола не видны сверху — не тратим на них треугольники
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 2.2, 6, 1, true)
    trunkGeo.translate(0, 1.1, 0)
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#2a2521', roughness: 1 })
    const trunk = new THREE.InstancedMesh(trunkGeo, trunkMat, n)

    const foliageMats = [
      new THREE.MeshStandardMaterial({ color: '#1e3a2d', roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: '#22412f', roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: '#274835', roughness: 1 }),
    ]
    const snowMat = new THREE.MeshStandardMaterial({ color: '#cfdcec', roughness: 1 })

    const foliage = LAYERS.map((l, i) => {
      const g = new THREE.ConeGeometry(l.rad, l.h, 6, 1, true)
      g.translate(0, l.y + l.h / 2, 0)
      return new THREE.InstancedMesh(g, foliageMats[i], n)
    })
    const caps = LAYERS.map((l) => {
      const g = new THREE.ConeGeometry(l.rad * SNOW_CAP.rMul, l.h * SNOW_CAP.hMul, 6, 1, true)
      g.translate(0, l.y + l.h * SNOW_CAP.yOff, 0)
      return new THREE.InstancedMesh(g, snowMat, n)
    })

    for (let i = 0; i < n; i++) {
      const t = trees[i]
      dummy.position.set(t.x, 0, t.z)
      dummy.rotation.set(0, t.rot, 0)
      dummy.scale.setScalar(t.s)
      dummy.updateMatrix()
      trunk.setMatrixAt(i, dummy.matrix)
      foliage.forEach((m) => m.setMatrixAt(i, dummy.matrix))
      caps.forEach((m) => m.setMatrixAt(i, dummy.matrix))
    }

    out.push(trunk, ...foliage, ...caps)
    out.forEach((m) => {
      m.instanceMatrix.needsUpdate = true
    })
    return out
  }, [trees])

  return (
    <group>
      {/* снежная подложка леса (чуть темнее снега — тень под кронами); никакой зелени */}
      {BANDS.map((b, i) => (
        <mesh
          key={i}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[(b.x0 + b.x1) / 2, 0.02, (b.z0 + b.z1) / 2]}
        >
          <planeGeometry args={[b.x1 - b.x0, b.z1 - b.z0]} />
          <meshStandardMaterial color={SNOW_COLOR} roughness={1} map={floors[i].map} bumpMap={floors[i].bump} bumpScale={2.2} />
        </mesh>
      ))}
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  )
}

/** Чужие дома: ряд за задним проездом (лицом к нему) + дома по западной стороне Советской. */
export function NeighbourRows() {
  const all = NEIGHBOURS

  return (
    <group>
      {all.map((g, i) => (
        <group key={i} position={[g.x, 0, g.z]}>
          <GhostHouse rot={g.rot} />
        </group>
      ))}
    </group>
  )
}
