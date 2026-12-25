import { useMemo } from 'react'
import * as THREE from 'three'
import plotsData from '@data/plots.json'
import { LAYOUT } from './plots'

/* ------------------------------------------------------------------ */
/* Задворки участков (КТ-12): за домами — ёлочки.                      */
/* Таблички «ПРОДАН / ПРОДАЁТСЯ» на заднем заборе и обжитые дворы      */
/* (баня, сарай, дровник, грядки, снеговик, дорожка) убраны по         */
/* решению заказчика — вместо них редкие ёлочки в снегу.               */
/* ------------------------------------------------------------------ */

type Plot = (typeof plotsData)['plots'][number]

/** Части ёлочки: ствол + три яруса конусов + снежные «шапки» на ярусах. */
const SPRUCE_PARTS: { geo: () => THREE.BufferGeometry; color: string; y: number; h: number }[] = [
  { geo: () => new THREE.CylinderGeometry(0.1, 0.16, 1.25, 6), color: '#2a2521', y: 0, h: 1.25 },
  { geo: () => new THREE.ConeGeometry(1.25, 2.1, 8), color: '#1e3a2d', y: 0.85, h: 2.1 },
  { geo: () => new THREE.ConeGeometry(0.95, 1.7, 8), color: '#22412f', y: 2.1, h: 1.7 },
  { geo: () => new THREE.ConeGeometry(0.65, 1.35, 8), color: '#274835', y: 3.15, h: 1.35 },
  { geo: () => new THREE.ConeGeometry(0.6, 0.62, 8), color: '#cfdcec', y: 0.85 + 2.1 * 0.8, h: 0.62 },
  { geo: () => new THREE.ConeGeometry(0.46, 0.5, 8), color: '#cfdcec', y: 2.1 + 1.7 * 0.8, h: 0.5 },
  { geo: () => new THREE.ConeGeometry(0.32, 0.4, 8), color: '#cfdcec', y: 3.15 + 1.35 * 0.8, h: 0.4 },
]

/**
 * Ёлочки в задворках: 2–3 на участок, детерминированно (один и тот же лес при каждой загрузке).
 * Всё — инстансами: 7 InstancedMesh на все участки, без роста draw calls.
 */
function Spruces() {
  const built = useMemo(() => {
    const plots = plotsData.plots as Plot[]
    const trees: { x: number; z: number; s: number; rot: number }[] = []
    let seed = 20261222
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (const p of plots) {
      const cx = p.layout.x_center_m
      const halfW = p.layout.width_m / 2
      const n = 2 + (p.number % 2) // 2 или 3 ёлочки
      for (let i = 0; i < n; i++) {
        trees.push({
          x: cx + (rnd() * 2 - 1) * (halfW - 3.0),
          z: 27.5 + rnd() * 14.5, // от зада дома (~21.2) до заднего забора (44.2)
          s: 0.62 + rnd() * 0.5,
          rot: rnd() * Math.PI * 2,
        })
      }
    }
    const dummy = new THREE.Object3D()
    const meshes = SPRUCE_PARTS.map((part) => {
      const mat = new THREE.MeshStandardMaterial({ color: part.color, roughness: 1 })
      const mesh = new THREE.InstancedMesh(part.geo(), mat, trees.length)
      trees.forEach((t, i) => {
        dummy.position.set(t.x, (part.y + part.h / 2) * t.s, t.z)
        dummy.rotation.set(0, t.rot, 0)
        dummy.scale.set(t.s, t.s, t.s)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
      return mesh
    })
    return { meshes, count: trees.length }
  }, [])

  return (
    <group name="backyards">
      {built.meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  )
}

export function Backyards() {
  return <Spruces />
}

/* ------------------------- задний проезд ------------------------- */

/**
 * Задний проезд к домам соседней улицы (за нашими участками): полотно вдоль задних дворов
 * (z ≈ 62.2..66.4).
 * КТ-12, волна 2: проезд идёт от ул. Советской — заезд рядом с магазином (за его северной стеной,
 * за парковкой), вдоль всего ряда чужих домов. Съезд к разворотному кругу Нарядной (x ≈ 199,
 * через 9-й участок) убран: с ул. Нарядной проезд не соединяется.
 */
export function BackLane() {
  const built = useMemo(() => {
    const x0 = LAYOUT.sovetskaya.rightEdgeX_m // −5: примыкает к Советской, без наложения
    const x1 = 250 // конец ряда чужих домов соседней улицы (последний ~x 239.5)
    const z0 = 62.2
    const z1 = 66.4
    const len = x1 - x0
    const xc = (x0 + x1) / 2
    const zc = (z0 + z1) / 2

    // сугробы по краям проезда (инстансы)
    let seed = 777
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    const drifts: { x: number; z: number; sx: number; sz: number }[] = []
    for (let x = x0 + 2; x < x1 + 6; x += 9) {
      drifts.push({ x: x + (rnd() - 0.5) * 2, z: z0 - 0.45, sx: 2.2 + rnd() * 0.8, sz: 0.5 + rnd() * 0.15 })
      drifts.push({ x: x + 4 + (rnd() - 0.5) * 2, z: z1 + 0.45, sx: 2.2 + rnd() * 0.8, sz: 0.5 + rnd() * 0.15 })
    }
    const dGeo = new THREE.SphereGeometry(1, 10, 6)
    const dMat = new THREE.MeshStandardMaterial({ color: '#c9d5e8', roughness: 1 })
    const dMesh = new THREE.InstancedMesh(dGeo, dMat, drifts.length)
    const d = new THREE.Object3D()
    drifts.forEach((r, i) => {
      d.position.set(r.x, 0.05, r.z)
      d.rotation.set(0, 0, 0)
      d.scale.set(r.sx, 0.26, r.sz)
      d.updateMatrix()
      dMesh.setMatrixAt(i, d.matrix)
    })
    dMesh.instanceMatrix.needsUpdate = true

    return { xc, zc, len, z0, z1, dMesh }
  }, [])

  const laneMat = { color: '#a3aec3', roughness: 1 }
  const trackMat = { color: '#7d8aa2', roughness: 1, transparent: true, opacity: 0.55 }

  return (
    <group name="back-lane">
      {/* полотно проезда (утоптанный снег) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[built.xc, 0.024, built.zc]}>
        <planeGeometry args={[built.len, built.z1 - built.z0]} />
        <meshStandardMaterial {...laneMat} />
      </mesh>
      {/* колея */}
      {[built.zc - 0.7, built.zc + 0.7].map((z) => (
        <mesh key={z} rotation={[-Math.PI / 2, 0, 0]} position={[built.xc, 0.034, z]}>
          <planeGeometry args={[built.len - 1, 0.5]} />
          <meshStandardMaterial {...trackMat} />
        </mesh>
      ))}
      {/* сугробы по краям */}
      <primitive object={built.dMesh} />
    </group>
  )
}
