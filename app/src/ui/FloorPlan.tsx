import { HOUSE_TYPES, LAYOUT } from '../scene/plots'
import type { Plot } from '../scene/plots'

/**
 * КТ-16: планировка дома — единая аккуратная сетка (фасад внизу, улица под домом).
 * Топология и пропорции — с исходного плана заказчика, но комнаты выровнены по общей сетке,
 * спальня 3 — один прямоугольник (прежний «пустой блок» справа от неё вошёл в неё же).
 * Площади подписываются из data/plots.json; геометрия может чуть отличаться от квадратуры.
 */

type Rect = { x0: number; y0: number; x1: number; y1: number }
type Room = { key: string; name: string; rects: Rect[]; garage?: boolean; noArea?: boolean }

/* Сетка (условные единицы, ~1 ед. ≈ 2 см):
 * X: 72 | 435 | 443 | 622 | 631 | 641 | 650 | 767 | 776 | 1124
 * Y: 126 | 372 | 380 | 468 | 477 | 501 | 510 | 666 | 683 | 692 | 865 | 873 | 1080
 * Зазоры между стенами соседних комнат — 8–9 ед. */
const ROOMS: Room[] = [
  // спальня 1 — правый верх
  { key: 'bedroom_1', name: 'Спальня 1', rects: [{ x0: 776, y0: 126, x1: 1124, y1: 468 }] },
  // спальня 2 — под спальней 1
  { key: 'bedroom_2', name: 'Спальня 2', rects: [{ x0: 776, y0: 477, x1: 1124, y1: 666 }] },
  // кухня-гостиная — правый низ, от коридора до фасадной стены
  { key: 'kitchen_living', name: 'Кухня-гостиная', rects: [{ x0: 650, y0: 692, x1: 1124, y1: 1080 }] },
  // спальня 3 — один прямоугольник: центр-верх, включает блок справа
  { key: 'bedroom_3', name: 'Спальня 3', rects: [{ x0: 435, y0: 126, x1: 767, y1: 372 }] },
  // коридор — вертикальный, между спальней 3 и санузлами/холлом
  { key: 'corridor', name: 'Коридор', rects: [{ x0: 631, y0: 380, x1: 767, y1: 683 }] },
  // санузлы — столбцом слева от коридора
  { key: 'bath_1', name: 'Санузел 1', rects: [{ x0: 443, y0: 380, x1: 622, y1: 501 }] },
  { key: 'bath_2', name: 'Санузел 2', rects: [{ x0: 443, y0: 510, x1: 622, y1: 683 }] },
  // холл — под санузлами
  { key: 'hall', name: 'Холл', noArea: true, rects: [{ x0: 443, y0: 692, x1: 641, y1: 865 }] },
  // тамбур — входная группа на фасаде
  { key: 'tambour', name: 'Тамбур', rects: [{ x0: 435, y0: 873, x1: 641, y1: 1080 }] },
  // гараж — нижнее крыло слева (только у «дома с гаражом»)
  { key: 'garage', name: 'Гараж', garage: true, rects: [{ x0: 72, y0: 126, x1: 435, y1: 865 }] },
]

/* viewBox — по телу дома плюс поля под подписи «вход / ворота / улица» */
const VX = 30
const VY = 95
const VW = 1130
const VH = 1080

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function areaOf(areas: Record<string, unknown>, key: string): number | null {
  return num(areas?.[key])
}

const fmtArea = (v: number) => `${String(v).replace('.', ',')} м²`

function RoomShape({ r, fill, stroke }: { r: Rect; fill: string; stroke: string }) {
  return (
    <rect
      x={r.x0}
      y={r.y0}
      width={r.x1 - r.x0}
      height={r.y1 - r.y0}
      fill={fill}
      stroke={stroke}
      strokeWidth={2.8}
      strokeLinejoin="round"
    />
  )
}

/** Подпись комнаты: кегль подбирается под ширину/высоту — чтобы текст всегда влезал. */
function RoomLabel({ r, name, area, garage }: { r: Rect; name: string; area: number | null; garage?: boolean }) {
  const cx = (r.x0 + r.x1) / 2
  const cy = (r.y0 + r.y1) / 2
  const w = r.x1 - r.x0
  const h = r.y1 - r.y0
  const areaText = area != null ? fmtArea(area) : ''
  const fs = Math.max(
    20,
    Math.min(40, (w - 16) / (name.length * 0.68), area != null ? (w - 16) / (areaText.length * 0.66) : 999, area != null ? (h - 16) / 2.7 : (h - 16) / 1.7),
  )
  const fsName = fs
  const fsArea = area != null ? fs * 0.9 : 0
  const lineH = (fsName + (area != null ? fsArea : 0)) * 1.05 + (area != null ? fs * 0.2 : 0)
  const y1 = area != null ? cy - lineH / 2 + fsName * 0.55 : cy
  const y2 = y1 + fsName * 0.6 + fsArea * 0.6 + fs * 0.2
  return (
    <g>
      <text x={cx} y={y1} textAnchor="middle" dominantBaseline="middle" className={`nv-fp-name${garage ? ' nv-fp-gar' : ''}`} fontSize={fsName}>
        {name}
      </text>
      {area != null && (
        <text x={cx} y={y2} textAnchor="middle" dominantBaseline="middle" className="nv-fp-area" fontSize={fsArea}>
          {areaText}
        </text>
      )}
    </g>
  )
}

/* КТ-18: маленький план участка — где на нём стоит дом (фасад и улица внизу, как на планировке).
 * Размеры в метрах из data/plots.json: участок W×D, дом 9.5×10.7 (с гаражом — + крыло 4.0×9.0 слева,
 * утоплено вглубь на 1.7 м от фасада, как на планировке), дом стоит в 9 м от переднего края участка. */
function SitePlan({ p }: { p: Plot }) {
  const W = p.layout.width_m
  const D = p.layout.depth_m
  const hasGarage = p.houseType === 'with_garage'
  const fz = LAYOUT.houseFrontZ_m - LAYOUT.plotFrontZ_m
  const mainW = 9.5
  const mainD = 10.7
  // КТ-24: гаражное крыло — как на планировке: слева от дома, задняя стена в одну линию с задней стеной дома,
  // фасад утоплен вглубь участка (recess), а не выступает вперёд
  const gw = (LAYOUT as { garageWing?: { width_m?: number; depth_m?: number; recess_m?: number } }).garageWing ?? {}
  const garW = gw.width_m ?? 4.0
  const garD = gw.depth_m ?? 9.0
  const garRecess = gw.recess_m ?? 1.7
  const shift = hasGarage ? 0 : 2.0
  const cx = W / 2 + shift
  const x1 = cx + (hasGarage ? (mainW + garW) / 2 : mainW / 2)
  const x0 = x1 - mainW
  // SVG: y растёт вниз, передний край участка (улица) — внизу
  const mainY = D - (fz + mainD)
  const garY = D - (fz + garRecess + garD)
  return (
    <div className="nv-fp-site">
      <div className="nv-fp-site-cap">План участка</div>
      <svg
        viewBox={`-1.5 -1.5 ${W + 3} ${D + 6.5}`}
        role="img"
        aria-label={`План участка: дом ${hasGarage ? 'с гаражом' : 'без гаража'} стоит в глубине участка ${W}×${D} м`}
      >
        <title>Дом на участке</title>
        <rect x={0} y={0} width={W} height={D} rx={0.6} className="nv-fp-site-plot" />
        <rect x={x0} y={mainY} width={mainW} height={mainD} rx={0.3} className="nv-fp-site-house" />
        {hasGarage && <rect x={x0 - garW} y={garY} width={garW} height={garD} rx={0.3} className="nv-fp-site-gar" />}
        <line x1={-0.5} y1={D + 2} x2={W + 0.5} y2={D + 2} className="nv-fp-site-road" />
      </svg>
    </div>
  )
}

export default function FloorPlan({ p }: { p: Plot }) {
  const ht = HOUSE_TYPES[p.houseType] as unknown as { areas?: Record<string, unknown> } | undefined
  const areas = (ht?.areas ?? {}) as Record<string, unknown>
  const hasGarage = p.houseType === 'with_garage'
  const rooms = ROOMS.filter((r) => hasGarage || !r.garage)

  // контур дома: с гаражом — Г-образный (крыло слева), без гаража — основной объём
  const outline = hasGarage ? 'M 72 126 H 1124 V 1080 H 435 V 865 H 72 Z' : 'M 435 126 H 1124 V 1080 H 435 Z'

  return (
    <div className="nv-fp">
      <div className="nv-fp-plan">
        <svg
          viewBox={`${VX} ${VY} ${VW} ${VH}`}
          role="img"
          aria-label={`Планировка: ${hasGarage ? 'дом с гаражом' : 'дом без гаража'}`}
        >
          {/* подложка-«пятно» дома */}
          <path d={outline} className="nv-fp-shell" />
          {rooms.map((r) =>
            r.rects.map((rect, i) => (
              <RoomShape
                key={r.key + i}
                r={rect}
                fill={r.garage ? 'rgba(255,197,122,0.07)' : r.noArea ? 'rgba(120,150,200,0.07)' : 'rgba(120,150,200,0.10)'}
                stroke={r.garage ? 'rgba(255,197,122,0.45)' : 'rgba(200,215,240,0.38)'}
              />
            )),
          )}
          {rooms.map((r) => {
            const big = r.rects.reduce((a, b) => ((b.x1 - b.x0) * (b.y1 - b.y0) > (a.x1 - a.x0) * (a.y1 - a.y0) ? b : a))
            return <RoomLabel key={r.key} r={big} name={r.name} area={r.noArea ? null : areaOf(areas, r.key)} garage={r.garage} />
          })}
          {/* вход — на фасаде снизу, тамбур по центру */}
          <g className="nv-fp-door">
            <path d="M 492 1080 h 92" stroke="#ffc57a" strokeWidth={6} strokeLinecap="round" />
            <text x={538} y={1116} fontSize={30} textAnchor="middle" dominantBaseline="hanging" className="nv-fp-note">
              вход
            </text>
          </g>
          {hasGarage && (
            <g className="nv-fp-door">
              <path d="M 160 865 h 160" stroke="rgba(255,197,122,0.8)" strokeWidth={6} strokeLinecap="round" />
              <text x={240} y={898} fontSize={28} textAnchor="middle" dominantBaseline="hanging" className="nv-fp-note">
                ворота
              </text>
            </g>
          )}
          <text x={1124} y={1150} fontSize={30} textAnchor="end" className="nv-fp-note">
            ул. Нарядная
          </text>
        </svg>
      </div>
      <SitePlan p={p} />
    </div>
  )
}
