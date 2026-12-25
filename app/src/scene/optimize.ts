import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * Схлопывает одинаковые статические материалы в один общий.
 *
 * В сцене ~1100 мешей, и почти у каждого — свой meshStandardMaterial из JSX
 * (одинаковые цвета/шероховатости). Разделяемый материал даёт рендереру
 * меньше переключений состояния и загрузки uniform-ов на каждый draw call.
 *
 * Трогаем только НЕПРОЗРАЧНЫЕ MeshStandardMaterial / MeshBasicMaterial
 * (прозрачные — подсветки, ореолы, пины — анимируются через ref, их не трогаем;
 * материалы спрайтов и инстансов — тоже).
 */
export function shareMaterials(root: THREE.Object3D): { shared: number; replaced: number } {
  const cache = new Map<string, THREE.Material>()
  const used = new Set<THREE.Material>()
  const toDispose = new Set<THREE.Material>()

  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined
    if (!m || Array.isArray(m)) return
    const mm = m as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial
    const std = (m as unknown as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial === true
    const basic = (m as unknown as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial === true
    if ((!std && !basic) || m.transparent) {
      used.add(m)
      return
    }
    const key = [
      m.type,
      mm.color?.getHexString() ?? '',
      mm.roughness ?? '',
      mm.metalness ?? '',
      mm.emissive?.getHexString() ?? '',
      mm.emissiveIntensity ?? '',
      mm.map?.uuid ?? '',
      (mm as unknown as { bumpMap?: THREE.Texture }).bumpMap?.uuid ?? '', // КТ-12 волна 6: bump различает материалы
      (mm as unknown as { bumpScale?: number }).bumpScale ?? '',
      m.side,
      (mm as unknown as { flatShading?: boolean }).flatShading ? 1 : 0,
      (m as unknown as { fog?: boolean }).fog ? 1 : 0,
      m.depthWrite ? 1 : 0,
      m.opacity,
    ].join('|')
    const hit = cache.get(key)
    if (!hit) {
      cache.set(key, m)
      used.add(m)
      return
    }
    if (hit !== m) {
      mesh.material = hit
      toDispose.add(m)
    } else {
      used.add(m)
    }
  })

  let replaced = 0
  toDispose.forEach((m) => {
    if (!used.has(m)) {
      m.dispose()
      replaced++
    }
  })
  return { shared: cache.size, replaced }
}

/**
 * КТ-11: статическая карта теней. Расставляет castShadow/receiveShadow
 * (пропускает MeshBasic, прозрачное, ShaderMaterial, узел traffic;
 * плоскости PlaneGeometry/ShapeGeometry — только принимают тень)
 * и переводит gl.shadowMap в статический режим: карта рисуется один раз.
 */
export function setupShadows(scene: THREE.Object3D, gl: THREE.WebGLRenderer): { cast: number; recv: number } {
  let cast = 0
  let recv = 0
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    // узел traffic (машины едут — их тени не статичны)
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === 'traffic') return
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined
    if (!m || Array.isArray(m)) return
    const mm = m as THREE.MeshStandardMaterial & {
      isShaderMaterial?: boolean
      isSpriteMaterial?: boolean
      isPointsMaterial?: boolean
      isMeshBasicMaterial?: boolean
    }
    if (mm.isShaderMaterial || mm.isMeshBasicMaterial || mm.isSpriteMaterial || mm.isPointsMaterial) return
    if (m.transparent) return
    const gt = mesh.geometry.type
    // КТ-20: слитый статический меш хранит геометрию BufferGeometry, поэтому
    // признак «только принимает тень» перенесён в userData.nvPlane (mergeStatic)
    const nvPlane = (o.userData as { nvPlane?: boolean }).nvPlane === true
    if (gt === 'PlaneGeometry' || gt === 'ShapeGeometry' || nvPlane) {
      mesh.castShadow = false
      mesh.receiveShadow = true
      recv++
      return
    }
    mesh.castShadow = true
    mesh.receiveShadow = true
    cast++
    recv++
  })
  gl.shadowMap.autoUpdate = false
  gl.shadowMap.needsUpdate = true
  return { cast, recv }
}

/**
 * КТ-10b: матовые MeshStandardMaterial (roughness ≥ 0.85, metalness = 0) →
 * MeshLambertMaterial. Для снега/дерева/стен разницы почти нет, а шейдер
 * легче — заметно, когда в сцене есть точечные источники (каждый свет
 * считается в каждом пикселе каждого материала).
 * Возвращает, сколько материалов заменено.
 */
export function lambertize(root: THREE.Object3D): number {
  const cache = new Map<THREE.Material, THREE.Material>()
  let n = 0
  const conv = (m: THREE.Material): THREE.Material => {
    const hit = cache.get(m)
    if (hit) return hit
    const std = m as THREE.MeshStandardMaterial
    if (std.metalness !== 0 || std.roughness < 0.85 || m.transparent) return m
    const l = new THREE.MeshLambertMaterial({
      color: std.color.clone(),
      emissive: std.emissive.clone(),
      emissiveIntensity: std.emissiveIntensity,
      map: std.map ?? null,
      bumpMap: std.bumpMap ?? null, // КТ-12 волна 6: рельеф переживает перевод в Lambert
      bumpScale: std.bumpScale ?? 1,
      side: std.side,
      flatShading: std.flatShading,
      vertexColors: std.vertexColors,
      fog: std.fog,
    })
    l.name = std.name
    cache.set(m, l)
    n++
    return l
  }
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    if (Array.isArray(mesh.material)) return
    const m = mesh.material as THREE.MeshStandardMaterial
    if (!(m as unknown as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial) return
    const c = conv(m)
    if (c !== m) mesh.material = c
  })
  return n
}


/* ------------------------------------------------------------------ */
/* КТ-20 (R-1/R-2): слияние статики по материалу + дедуп геометрий     */
/* ------------------------------------------------------------------ */

type R3FNode = THREE.Object3D & { __r3f?: { handlers?: Record<string, unknown> | null } }

/** меш с обработчиками указателя (клик по дому, drag обзора) — его трогать нельзя */
function hasHandlers(o: THREE.Object3D): boolean {
  const r = (o as R3FNode).__r3f
  const h = r && r.handlers
  return !!(h && Object.keys(h).length > 0)
}

/**
 * Динамика: всё, что меняется во времени или по действию пользователя —
 * машины (группа traffic), дымка (haze), узлы с обработчиками (выбор участка,
 * перетаскивание камеры), скрытые узлы (подсветка/призрак выбранного дома).
 * Такие меши в слияние не попадают и остаются отдельными объектами.
 */
function dynAncestor(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    if (p.name === 'traffic' || p.name === 'haze') return true
    if (hasHandlers(p)) return true
    if (p.visible === false) return true
  }
  return false
}

/** подпись набора атрибутов: сливать можно только совместимые геометрии */
function geoSignature(g: THREE.BufferGeometry): string {
  const names: string[] = []
  for (const n of Object.keys(g.attributes).sort()) {
    const a = g.attributes[n] as THREE.BufferAttribute
    names.push(`${n}:${a.itemSize}${a.normalized ? 'n' : ''}`)
  }
  return `${g.index ? 'idx' : 'noidx'}|${names.join(',')}|${g.groups.length}`
}

/**
 * Сливает статические меши в один меш на материал (R-1) и убирает исходные
 * геометрии-дубли (R-2).
 *
 * Геометрия запекается в мировых координатах (applyMatrix4(matrixWorld)),
 * поэтому слитый меш лежит в корне с единичной матрицей. Берём только
 * непрозрачные Standard/Lambert (прозрачность и порядок отрисовки не задействованы).
 * castShadow/receiveShadow переносятся как были; плоскости (PlaneGeometry/
 * ShapeGeometry) помечаются userData.nvPlane — setupShadows оставляет их
 * «только принимающими тень», как и одиночные плоскости.
 *
 * Не трогаем: InstancedMesh, прозрачные/basic/shader, узлы с обработчиками,
 * поддеревья traffic/haze, скрытые узлы, меши с renderOrder!=0, с зеркальной
 * матрицей, с морфами и без нормалей.
 */
export function mergeStatic(root: THREE.Object3D): { before: number; after: number; groups: number; disposed: number } {
  root.updateMatrixWorld(true)
  const cands: THREE.Mesh[] = []
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return
    if (mesh.renderOrder !== 0) return
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined
    if (!m || Array.isArray(m)) return
    const std = (m as unknown as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial === true
    const lam = (m as unknown as { isMeshLambertMaterial?: boolean }).isMeshLambertMaterial === true
    if (!std && !lam) return
    if (m.transparent) return
    if (((m as unknown as { alphaTest?: number }).alphaTest ?? 0) > 0) return
    const g = mesh.geometry
    if (!g || !g.attributes.position || !g.attributes.normal) return
    if (g.morphAttributes && Object.keys(g.morphAttributes).length) return
    if (dynAncestor(o)) return
    const e = mesh.matrixWorld.elements
    const det = e[0] * (e[5] * e[10] - e[6] * e[9]) - e[1] * (e[4] * e[10] - e[6] * e[8]) + e[2] * (e[4] * e[9] - e[5] * e[8])
    if (det < 0) return
    cands.push(mesh)
  })

  const groups = new Map<string, THREE.Mesh[]>()
  for (const mesh of cands) {
    const m = mesh.material as THREE.Material
    const gt = mesh.geometry.type
    const plane = gt === 'PlaneGeometry' || gt === 'ShapeGeometry' // плоскостям тень не нужна (правило setupShadows)
    const key = `${m.uuid}|${geoSignature(mesh.geometry)}|${plane ? 'p' : 'o'}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}`
    const arr = groups.get(key)
    if (arr) arr.push(mesh)
    else groups.set(key, [mesh])
  }

  const merged = new THREE.Group()
  merged.name = 'merged-static'
  const toDispose: THREE.BufferGeometry[] = []
  let nGroups = 0
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const geos: THREE.BufferGeometry[] = []
    for (const mesh of list) {
      const g = mesh.geometry.clone()
      g.applyMatrix4(mesh.matrixWorld)
      geos.push(g)
    }
    const mg = mergeGeometries(geos, false)
    for (const g of geos) g.dispose()
    if (!mg) continue
    mg.computeBoundingBox()
    mg.computeBoundingSphere()
    const src = list[0]
    const out = new THREE.Mesh(mg, src.material as THREE.Material)
    out.name = `merged:${(src.material as THREE.Material).uuid}`
    out.castShadow = src.castShadow
    out.receiveShadow = src.receiveShadow
    const sgt = src.geometry.type
    if (sgt === 'PlaneGeometry' || sgt === 'ShapeGeometry') out.userData.nvPlane = true
    out.matrixAutoUpdate = false
    merged.add(out)
    nGroups++
    for (const mesh of list) {
      if (mesh.parent) mesh.parent.remove(mesh)
      toDispose.push(mesh.geometry)
    }
  }
  root.add(merged)

  // исходные геометрии, на которые после слияния больше никто не ссылается, — dispose
  const used = new Set<THREE.BufferGeometry>()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh && mesh.geometry) used.add(mesh.geometry)
  })
  let disposed = 0
  const seen = new Set<THREE.BufferGeometry>()
  for (const g of toDispose) {
    if (seen.has(g)) continue
    seen.add(g)
    if (!used.has(g)) {
      g.dispose()
      disposed++
    }
  }

  return { before: cands.length, after: cands.length - toDispose.length + nGroups, groups: nGroups, disposed }
}

/**
 * КТ-20 (R-2): дедуп одинаковых геометрий у оставшихся мешей (прозрачные,
 * инстансы, узлы с обработчиками). Два BoxGeometry с одинаковыми параметрами —
 * одна и та же геометрия; разные материалы на неё ссылаются без проблем.
 */
export function dedupeGeometries(root: THREE.Object3D): { before: number; after: number; disposed: number } {
  const first = new Map<string, THREE.BufferGeometry>()
  const all = new Set<THREE.BufferGeometry>()
  const replaced: THREE.BufferGeometry[] = []
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    // инстансы пропускаем: часть их геометрий трансформирована после создания
    // (translate), а parameters этого не отражает
    if ((o as THREE.InstancedMesh).isInstancedMesh) return
    const g = mesh.geometry as THREE.BufferGeometry & { parameters?: Record<string, unknown> }
    all.add(g)
    if (g.groups.length) return
    if (!g.parameters) return // только стандартные примитивы (Box/Plane/Sphere/Cylinder/Cone…)
    const p = g.parameters
    let pj = ''
    try {
      pj = JSON.stringify(p, (_k, v) => (typeof v === 'number' ? +v.toFixed(4) : v))
    } catch {
      /* */
    }
    if (!pj) return
    const key = `${g.type}|${geoSignature(g)}|${pj}`
    const hit = first.get(key)
    if (!hit) {
      first.set(key, g)
      return
    }
    if (hit !== g) {
      mesh.geometry = hit
      replaced.push(g)
    }
  })
  const used = new Set<THREE.BufferGeometry>()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh && mesh.geometry) used.add(mesh.geometry)
  })
  let disposed = 0
  const seen = new Set<THREE.BufferGeometry>()
  for (const g of replaced) {
    if (seen.has(g)) continue
    seen.add(g)
    if (!used.has(g)) {
      g.dispose()
      disposed++
    }
  }
  return { before: all.size, after: used.size, disposed }
}


/* ------------------------------------------------------------------ */
/* КТ-20 (R-6): слияние полупрозрачных плоских наложений (тени, AO)    */
/* ------------------------------------------------------------------ */

/**
 * Подпись «мягкого» материала-наложения: тип, цвет, прозрачность, текстура,
 * сторона, туман, тонмаппинг, vertexColors, blending, depthWrite.
 * У материалов с одинаковой подписью результат смешивания одинаков, а порядок
 * наложения слоёв одного цвета и одной прозрачности на итог не влияет.
 */
function softMatKey(m: THREE.MeshBasicMaterial): string {
  return [
    m.type,
    m.color ? m.color.getHexString() : '',
    m.opacity,
    m.map ? m.map.uuid : '',
    m.side,
    m.fog ? 1 : 0,
    m.toneMapped ? 1 : 0,
    m.vertexColors ? 1 : 0,
    m.blending,
    m.depthWrite ? 1 : 0,
  ].join('|')
}

/**
 * КТ-20 (R-6): полупрозрачные MeshBasic-наложения без записи глубины
 * (AO-полосы у домов и контактные тени на улице — ~90 плоскостей, у каждой
 * свой экземпляр материала из JSX). Сливаем в один меш на подпись материала:
 * цвет/прозрачность/текстура внутри группы одинаковы, поэтому порядок
 * смешивания между её слоями на результат не влияет.
 *
 * Не трогаем: opacity < 0.05 (подсветки выбора/наведения включаются позже
 * через useFrame, в покое их opacity = 0), additive-ореолы и конусы
 * (blending != Normal), меши с обработчиками, скрытые узлы, инстансы,
 * renderOrder != 0, альфа-тест.
 */
export function mergeSoftOverlays(root: THREE.Object3D): { before: number; after: number; groups: number; disposed: number } {
  root.updateMatrixWorld(true)
  const cands: THREE.Mesh[] = []
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return
    if (mesh.renderOrder !== 0) return
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined
    if (!m || Array.isArray(m)) return
    if ((m as unknown as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial !== true) return
    const bm = m as THREE.MeshBasicMaterial
    if (!bm.transparent || bm.blending !== THREE.NormalBlending) return
    if (bm.depthWrite !== false) return
    if (!(bm.opacity >= 0.05)) return
    if (((m as unknown as { alphaTest?: number }).alphaTest ?? 0) > 0) return
    const g = mesh.geometry
    if (!g || !g.attributes.position || !g.attributes.normal) return
    if (g.morphAttributes && Object.keys(g.morphAttributes).length) return
    if (dynAncestor(o)) return
    const e = mesh.matrixWorld.elements
    const det = e[0] * (e[5] * e[10] - e[6] * e[9]) - e[1] * (e[4] * e[10] - e[6] * e[8]) + e[2] * (e[4] * e[9] - e[5] * e[8])
    if (det < 0) return
    cands.push(mesh)
  })

  const groups = new Map<string, THREE.Mesh[]>()
  for (const mesh of cands) {
    const key = `${softMatKey(mesh.material as THREE.MeshBasicMaterial)}|${geoSignature(mesh.geometry)}`
    const arr = groups.get(key)
    if (arr) arr.push(mesh)
    else groups.set(key, [mesh])
  }

  // КТ-20 (R-6): слияние меняет порядок смешивания внутри группы, а у текстуры
  // AO-полосы альфа-градиент — в местах перекрытия полос результат бы отличался.
  // Поэтому пакуем в один меш только слои с непересекающимися мировыми AABB:
  // жадная раскладка по «корзинам» — в корзину кладём меш, если его коробка
  // не пересекает ни одну из уже лежащих там.
  const merged = new THREE.Group()
  merged.name = 'merged-soft'
  const toDispose: THREE.BufferGeometry[] = []
  let nGroups = 0
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const bins: { boxes: THREE.Box3[]; items: THREE.Mesh[] }[] = []
    for (const mesh of list) {
      const g = mesh.geometry
      if (!g.boundingBox) g.computeBoundingBox()
      const box = new THREE.Box3().copy(g.boundingBox as THREE.Box3).applyMatrix4(mesh.matrixWorld)
      box.expandByScalar(0.01)
      let bin = bins.find((b) => b.boxes.every((o) => !o.intersectsBox(box)))
      if (!bin) {
        bin = { boxes: [], items: [] }
        bins.push(bin)
      }
      bin.boxes.push(box)
      bin.items.push(mesh)
    }
    for (const bin of bins) {
      if (bin.items.length < 2) continue
      const geos: THREE.BufferGeometry[] = []
      for (const mesh of bin.items) {
        const g = mesh.geometry.clone()
        g.applyMatrix4(mesh.matrixWorld)
        geos.push(g)
      }
      const mg = mergeGeometries(geos, false)
      for (const g of geos) g.dispose()
      if (!mg) continue
      mg.computeBoundingBox()
      mg.computeBoundingSphere()
      const src = bin.items[0]
      const out = new THREE.Mesh(mg, src.material as THREE.Material)
      out.name = 'merged-soft'
      // порядок: слои земли (AO/контактные тени) под другими полупрозрачными
      // объекта́ми — так меньше всего расхождений с прежней по-объектной сортировкой
      out.renderOrder = -1
      out.matrixAutoUpdate = false
      merged.add(out)
      nGroups++
      for (const mesh of bin.items) {
        if (mesh.parent) mesh.parent.remove(mesh)
        toDispose.push(mesh.geometry)
      }
    }
  }
  root.add(merged)

  const used = new Set<THREE.BufferGeometry>()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh && mesh.geometry) used.add(mesh.geometry)
  })
  let disposed = 0
  const seen = new Set<THREE.BufferGeometry>()
  for (const g of toDispose) {
    if (seen.has(g)) continue
    seen.add(g)
    if (!used.has(g)) {
      g.dispose()
      disposed++
    }
  }

  return { before: cands.length, after: cands.length - toDispose.length + nGroups, groups: nGroups, disposed }
}
