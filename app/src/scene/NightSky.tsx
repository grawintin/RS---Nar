import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { ATMOS, ATMOS_DAY } from './daylight'
import { useUi } from './ui'

/** Ночное небо: градиентный купол + звёзды + луна с ореолом. */
export default function NightSky() {
  const day = useUi((s) => s.day)
  const skyMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          // КТ-12 волна 1: цвета неба берём из ATMOS (раньше были захардкожены и не совпадали с палитрой света);
          // горизонт = цвет тумана, поэтому дальний план сходится с небом.
          cTop: { value: new THREE.Color(ATMOS.skyTop) },
          cMid: { value: new THREE.Color(ATMOS.skyMid) },
          cBot: { value: new THREE.Color(ATMOS.skyBot) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          uniform vec3 cTop; uniform vec3 cMid; uniform vec3 cBot;
          float nvHash(vec2 p) {
            vec3 p3 = fract(vec3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return fract((p3.x + p3.y) * p3.z);
          }
          void main() {
            float h = clamp(vDir.y, -0.2, 1.0);
            vec3 c = mix(cBot, cMid, smoothstep(0.0, 0.16, h));
            c = mix(c, cTop, smoothstep(0.16, 0.70, h));
            gl_FragColor = vec4(c, 1.0);
            // КТ-12 волна 1: небо идёт через тот же тонмаппинг и цветовое пространство, что и сцена
            // (раньше шейдер писал линейные значения «как есть» — небо было почти чёрным).
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            // дизеринг против 8-битных ступенек на градиенте
            gl_FragColor.rgb += (nvHash(gl_FragCoord.xy) - 0.5) / 255.0;
          }
        `,
      }),
    []
  )

  // КТ-16: цвета неба переключаются между вечером и днём
  useEffect(() => {
    const p = day ? ATMOS_DAY : ATMOS
    ;(skyMat.uniforms.cTop.value as THREE.Color).set(p.skyTop)
    ;(skyMat.uniforms.cMid.value as THREE.Color).set(p.skyMid)
    ;(skyMat.uniforms.cBot.value as THREE.Color).set(p.skyBot)
  }, [day, skyMat])

  const starsGeo = useMemo(() => {
    const n = 1400
    const a = new Float32Array(n * 3)
    let seed = 987654321
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let i = 0; i < n; i++) {
      const az = rnd() * Math.PI * 2
      const el = Math.asin(0.04 + rnd() * 0.96) // над горизонтом
      const R = 840
      a[i * 3] = Math.cos(el) * Math.cos(az) * R
      a[i * 3 + 1] = Math.sin(el) * R
      a[i * 3 + 2] = Math.cos(el) * Math.sin(az) * R
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(a, 3))
    return g
  }, [])

  const halo = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    grd.addColorStop(0, 'rgba(210,225,255,0.85)')
    grd.addColorStop(0.25, 'rgba(170,195,240,0.35)')
    grd.addColorStop(1, 'rgba(140,170,230,0)')
    g.fillStyle = grd
    g.fillRect(0, 0, 128, 128)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])

  const sunHalo = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    grd.addColorStop(0, 'rgba(255,250,235,0.95)')
    grd.addColorStop(0.28, 'rgba(255,236,190,0.45)')
    grd.addColorStop(1, 'rgba(255,225,170,0)')
    g.fillStyle = grd
    g.fillRect(0, 0, 128, 128)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])

  // КТ-12 волна 1: луна на стороне источника света (направление (−0.72, 0.46, −0.52) от центра улицы) —
  // тени падают от луны, а не от противоположной стороны. В стартовом ракурсе луна за камерой (как и раньше).
  const MOON = [-430, 275, -310] as const

  const SUN = [-320, 430, -300] as const

  return (
    <group>
      <mesh material={skyMat} renderOrder={-10}>
        <sphereGeometry args={[900, 32, 16]} />
      </mesh>

      {!day && (
        <>
          <points geometry={starsGeo}>
            <pointsMaterial size={1.7} sizeAttenuation={false} color="#e6eeff" transparent opacity={0.85} depthWrite={false} fog={false} />
          </points>

          {/* луна + ореол */}
          <group position={[MOON[0], MOON[1], MOON[2]]}>
            <mesh>
              <sphereGeometry args={[16, 24, 16]} />
              <meshBasicMaterial color="#e9efff" fog={false} />
            </mesh>
            <sprite scale={[130, 130, 1]}>
              <spriteMaterial map={halo} transparent depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
            </sprite>
          </group>
        </>
      )}

      {/* КТ-16: днём — солнце с тёплым ореолом */}
      {day && (
        <group position={[SUN[0], SUN[1], SUN[2]]}>
          <mesh>
            <sphereGeometry args={[22, 24, 16]} />
            <meshBasicMaterial color="#fff8e6" fog={false} />
          </mesh>
          <sprite scale={[220, 220, 1]}>
            <spriteMaterial map={sunHalo} transparent depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
          </sprite>
        </group>
      )}
    </group>
  )
}
