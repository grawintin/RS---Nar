import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

/* ------------------------------------------------------------------ */
/* Улица Советская: машины едут по двум средним полосам (по одной в   */
/* каждую сторону). Полосы совпадают со следами колёс на асфальте.    */
/* ------------------------------------------------------------------ */

const LANE_PLUS = -15.8 // движение на +Z (по правой стороне)
const LANE_MINUS = -7.4 // движение на −Z
const Z_MIN = -99
const Z_MAX = 99
const Z_SPAN = Z_MAX - Z_MIN

type Car = { lane: number; dir: 1 | -1; z: number; speed: number; color: string }

const FLEET: Car[] = [
  { lane: LANE_PLUS, dir: 1, z: -78, speed: 9.2, color: '#8f98a8' },
  { lane: LANE_PLUS, dir: 1, z: -22, speed: 8.1, color: '#b6bcc8' },
  { lane: LANE_PLUS, dir: 1, z: 38, speed: 10.4, color: '#3a4456' },
  { lane: LANE_PLUS, dir: 1, z: 84, speed: 8.8, color: '#c8ccd4' },
  { lane: LANE_MINUS, dir: -1, z: 66, speed: 9.6, color: '#2f3a4a' },
  { lane: LANE_MINUS, dir: -1, z: 12, speed: 8.4, color: '#a3aab6' },
  { lane: LANE_MINUS, dir: -1, z: -46, speed: 10.0, color: '#5d4a3f' },
  { lane: LANE_MINUS, dir: -1, z: -88, speed: 9.0, color: '#9aa3b0' },
]

function CarBody({ color }: { color: string }) {
  return (
    <group>
      {/* кузов */}
      <mesh position={[0, 0.62, 0]}>
        <boxGeometry args={[1.78, 0.62, 4.2]} />
        <meshStandardMaterial color={color} roughness={0.5} metalness={0.35} />
      </mesh>
      {/* кабина со стёклами */}
      <mesh position={[0, 1.1, -0.25]}>
        <boxGeometry args={[1.6, 0.62, 2.2]} />
        <meshStandardMaterial color="#1d2530" roughness={0.25} metalness={0.5} />
      </mesh>
      {/* снег на крыше */}
      <mesh position={[0, 1.45, -0.25]}>
        <boxGeometry args={[1.5, 0.08, 2.0]} />
        <meshStandardMaterial color="#dfe7f2" roughness={1} />
      </mesh>
      {/* колёса */}
      {(
        [
          [-0.84, 1.35],
          [0.84, 1.35],
          [-0.84, -1.35],
          [0.84, -1.35],
        ] as const
      ).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.34, z]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.34, 0.34, 0.22, 12]} />
          <meshStandardMaterial color="#15181d" roughness={0.9} />
        </mesh>
      ))}
      {/* фары (перед = +Z) */}
      {[-0.55, 0.55].map((x, i) => (
        <mesh key={i} position={[x, 0.74, 2.11]}>
          <boxGeometry args={[0.32, 0.16, 0.06]} />
          <meshBasicMaterial color="#ffe4ac" />
        </mesh>
      ))}
      {/* задние фонари */}
      {[-0.58, 0.58].map((x, i) => (
        <mesh key={i} position={[x, 0.74, -2.11]}>
          <boxGeometry args={[0.3, 0.12, 0.05]} />
          <meshBasicMaterial color="#ff5a45" />
        </mesh>
      ))}
    </group>
  )
}

export default function Traffic() {
  const refs = useRef<(THREE.Group | null)[]>([])
  const state = useMemo(() => FLEET.map((c) => ({ ...c })), [])

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.05)
    state.forEach((c, i) => {
      c.z += c.dir * c.speed * step
      if (c.z > Z_MAX) c.z -= Z_SPAN
      if (c.z < Z_MIN) c.z += Z_SPAN
      const g = refs.current[i]
      if (g) g.position.z = c.z
    })
  })

  return (
    // КТ-11: имя «traffic» — setupShadows пропускает машины (тени статичные, едущие машины их не дают)
    <group name="traffic">
      {state.map((c, i) => (
        <group
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          position={[c.lane, 0.06, c.z]}
          rotation={[0, c.dir === 1 ? 0 : Math.PI, 0]}
        >
          <CarBody color={c.color} />
        </group>
      ))}
    </group>
  )
}
