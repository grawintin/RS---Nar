import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useUi } from '../scene/ui'
import { PLOTS, HOUSE_TYPES } from '../scene/plots'
import type { Plot } from '../scene/plots'
import { zoomValue } from '../scene/diorama'
import { DEBUG } from '../scene/debug'
import FloorPlan from './FloorPlan'
import Gallery from './Gallery'

const STATUS: Record<string, string> = { available: 'В продаже', sold: 'Продан' }
const SHORT: Record<string, string> = { with_garage: 'с гаражом', without_garage: 'без гаража' }

/** КТ-14: данные домов от заказчика (цены, площади, конструктив) — лежат в data/plots.json → houseTypes[].facts */
type HouseFacts = { price_rub: number; houseArea_m2: number; garageArea_m2: number; totalArea_m2: number; construct: Record<string, string> }
const factsOf = (key: string): HouseFacts | null => ((HOUSE_TYPES[key] as unknown as { facts?: HouseFacts })?.facts ?? null)
/** 8990000 → «8 990 000» */
const fmtRub = (v: number) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
/** КТ-23: 9.14 → «9,14» — площадь участка в сотках */
const fmtSotka = (v: number) => String(v).replace('.', ',')
/** КТ-18: площадь дома; у дома с гаражом — общая площадь вместе с гаражом (110 + 30 = 140 м²) */
const houseAreaText = (p: Plot) => {
  const f = factsOf(p.houseType)
  const total = f?.totalArea_m2 ?? (typeof p.houseArea_m2 === 'number' ? p.houseArea_m2 : null)
  if (total == null) return String(p.houseArea_m2)
  return f && f.garageArea_m2 > 0 ? `${total} м² · с гаражом` : `${total} м²`
}

/* ----------------------------- информация об участке ----------------------------- */

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="nv-row">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  )
}

/** КТ-24: цена указана со скидкой — полная (без скидки) выше на 1 000 000 ₽; подчёркиваем ненавязчиво */
const DISCOUNT_RUB = 1_000_000

/** КТ-24: номер копируется в буфер по нажатию; подсказка «✓ Скопировано» видна ~1.8 с */
function PhoneLink({ tel, label }: { tel: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const [minW, setMinW] = useState<number | null>(null)
  const ref = useRef<HTMLAnchorElement>(null)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
    },
    [],
  )
  const done = () => {
    setMinW(ref.current ? ref.current.offsetWidth : null)
    setCopied(true)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1800)
  }
  const legacyCopy = (text: string) => {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.top = '-1000px'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      if (ok) {
        done()
        return
      }
    } catch {
      /* буфер недоступен — уходим на обычный tel:-переход */
    }
    window.location.href = `tel:${tel}`
  }
  const onClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault()
    const text = label
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => legacyCopy(text))
    else legacyCopy(text)
  }
  return (
    <a
      ref={ref}
      href={`tel:${tel}`}
      className={copied ? 'copied' : ''}
      style={copied && minW ? { minWidth: minW } : undefined}
      onClick={onClick}
      title="Нажмите, чтобы скопировать номер"
    >
      {copied ? '✓ Скопировано' : label}
    </a>
  )
}

/** Нижняя шторка: камера показывает дом над ней, здесь — вся информация. */
function PlotSheet({ p }: { p: Plot }) {
  const close = useUi((s) => s.close)
  const ref = useRef<HTMLElement>(null)
  const [tab, setTab] = useState<'info' | 'plan' | 'photos'>('info')
  // КТ-15: направление перехода — на «Планировку» содержимое въезжает справа налево (движением влево),
  // обратно на «Информацию» — слева направо
  const [dir, setDir] = useState<'l' | 'r'>('l')
  const goTab = (t: 'info' | 'plan' | 'photos') => {
    if (t === tab) return
    setDir(t === 'info' ? 'r' : 'l')
    setTab(t)
  }
  const avail = p.status === 'available'
  const ht = HOUSE_TYPES[p.houseType]
  const m2 = Math.round(p.plotArea_sotka * 100)

  // сообщаем высоту панели — по ней камера кадрирует дом
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const report = () => {
      const r = el.getBoundingClientRect()
      useUi.getState().setSheet(r.height, r.width)
    }
    report()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(report) : null
    ro?.observe(el)
    window.addEventListener('resize', report)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', report)
    }
  }, [])

  return (
    <section className="nv-panel nv-sheet" ref={ref} aria-label={`Участок № ${p.number}`}>
      <div className="nv-sheet-head">
        <span className="nv-cap">Участок</span>
        <span className="nv-num">№ {p.number}</span>
        <span className={`nv-chip ${avail ? 'nv-chip-on' : 'nv-chip-off'}`}>{STATUS[p.status] ?? p.status}</span>
        <button className="nv-x" aria-label="Закрыть и вернуться к улице" onClick={close}>
          ×
        </button>
      </div>
      <div className="nv-stabs" role="tablist" aria-label="Разделы карточки">
        <button role="tab" aria-selected={tab === 'info'} className={`nv-stab ${tab === 'info' ? 'on' : ''}`} onClick={() => goTab('info')}>
          Информация
        </button>
        <button role="tab" aria-selected={tab === 'plan'} className={`nv-stab ${tab === 'plan' ? 'on' : ''}`} onClick={() => goTab('plan')}>
          Планировка
        </button>
        <button role="tab" aria-selected={tab === 'photos'} className={`nv-stab ${tab === 'photos' ? 'on' : ''}`} onClick={() => goTab('photos')}>
          Фото
        </button>
      </div>
      {/* КТ-16: обе вкладки лежат в одной ячейке сетки — окно «Планировка» того же размера, что и «Информация»,
          и план всегда виден целиком (высота панели = максимум из двух вкладок, ничего не прыгает) */}
      <div className="nv-tabstack">
        <div className={`nv-tabbody nv-slide-${dir} ${tab === 'info' ? 'on' : 'off'}`}>
          <div className="nv-rows">
            <Row k="Площадь участка" v={`${fmtSotka(p.plotArea_sotka)} соток · ${m2} м²`} />
            <Row k="Дом" v={ht?.name ?? p.houseType} />
            <Row k="Площадь дома" v={houseAreaText(p)} />
            <div className="nv-row">
              <span className="k">{p.price && avail ? 'Цена со скидкой' : 'Цена'}</span>
              <span className="v">
                {p.price ? (
                  <>
                    {avail && <s className="nv-old">{fmtRub(p.price + DISCOUNT_RUB)} ₽</s>}
                    <span className={avail ? 'nv-new' : undefined}>{fmtRub(p.price)} ₽</span>
                  </>
                ) : (
                  String(p.priceNote)
                )}
              </span>
            </div>
          </div>
          <HouseConstruct />
          <div className="nv-contacts">
            <div className="nv-contacts-t">Наши номера</div>
            <div className="nv-contacts-list">
              <PhoneLink tel="+79224843277" label="+7 922 484-32-77" />
              <PhoneLink tel="+79956479667" label="+7 995 647-96-67" />
            </div>
            <div className="nv-contacts-hint">Нажмите на номер — он скопируется</div>
          </div>
          <div className="nv-foot">Поля «уточняется» — данные ещё не подтверждены.</div>
        </div>
        <div className={`nv-tabbody nv-slide-${dir} ${tab === 'plan' ? 'on' : 'off'}`}>
          <FloorPlan p={p} />
        </div>
        <div className={`nv-tabbody nv-tab-photos nv-slide-${dir} ${tab === 'photos' ? 'on' : 'off'}`}>
          <Gallery p={p} />
        </div>
      </div>
    </section>
  )
}

/* -------- КТ-15: блок «Конструктив» — только конструктив (без цен и площадей) -------- */

function HouseConstruct() {
  // КТ-18: раскрытие через grid-template-rows 0fr→1fr — плавно, без скачка высоты
  const [open, setOpen] = useState(false)
  const g = factsOf('with_garage')
  const b = factsOf('without_garage')
  const cons = g?.construct ?? b?.construct ?? {}
  const rows: [string, string][] = [
    ['Фундамент', cons.foundation],
    ['Стены', cons.walls],
    ['Утепление', cons.insulation],
    ['Фасад', cons.facade],
    ['Кровля', cons.roof],
  ].filter((r) => !!r[1]) as [string, string][]
  if (rows.length === 0) return null
  return (
    <div className={`nv-facts${open ? ' open' : ''}`}>
      <button className="nv-facts-sum" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Конструктив
      </button>
      <div className="nv-facts-body">
        <div className="nv-facts-inner">
          <div className="nv-fact-cons">
            {rows.map(([k, v]) => (
              <div key={k} className="nv-fact-row">
                <span>{k}</span>
                <span>{v}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------ кнопка «В продаже» ------------------------------ */

function SaleButton() {
  const listOpen = useUi((s) => s.listOpen)
  const filter = useUi((s) => s.filter)
  const n = PLOTS.filter((p) => p.status === 'available').length
  return (
    <button
      className={`nv-panel nv-sale ${listOpen && filter === 'available' ? 'on' : ''}`}
      onClick={() => useUi.getState().openSaleList()}
      aria-expanded={listOpen}
      aria-label={`Дома в продаже — список из ${n} домов`}
    >
      <svg className="nv-sale-ico" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 6h16M4 12h16M4 18h16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span className="nv-sale-t">Дома в продаже</span>
      <span className="nv-sale-n">{n}</span>
      <svg className={`nv-sale-caret${listOpen ? ' up' : ''}`} width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

/* ------------------------- КТ-16: переключатель «Вечер / День» ------------------------- */

function DayButton() {
  const day = useUi((s) => s.day)
  const label = day ? 'Вечер' : 'День'
  return (
    <button
      className={`nv-panel nv-day ${day ? 'on' : ''}`}
      onClick={() => useUi.getState().setDay(!day)}
      aria-pressed={day}
      aria-label={day ? 'Включить вечерний режим' : 'Включить дневной режим'}
      title={day ? 'Вечерний режим' : 'Дневной режим'}
    >
      {day ? (
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.3 5.3l1.9 1.9M16.8 16.8l1.9 1.9M18.7 5.3l-1.9 1.9M7.2 16.8l-1.9 1.9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
      <span>{label}</span>
    </button>
  )
}

/* ------------------------- КТ-13: «В начало» и режим «План» ------------------------- */

function HomeButton() {
  return (
    <button className="nv-panel nv-home" onClick={() => useUi.getState().goHome()} aria-label="Домой — вернуться в начало" title="Домой — вернуться в начало">
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 11.5 12 4l9 7.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M6 10.5V20h12v-9.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>Домой</span>
    </button>
  )
}

function ModeToggle() {
  const plan = useUi((s) => s.plan)
  return (
    <div className="nv-panel nv-modes" role="group" aria-label="Режим просмотра">
      <button className={`nv-mode ${!plan ? 'on' : ''}`} aria-pressed={!plan} onClick={() => useUi.getState().setPlan(false)}>
        Объём
      </button>
      <button className={`nv-mode ${plan ? 'on' : ''}`} aria-pressed={plan} onClick={() => useUi.getState().setPlan(true)}>
        План
      </button>
    </div>
  )
}

/** Легенда режима «План»: чем отличаются участки. */
function PlanLegend() {
  const plan = useUi((s) => s.plan)
  if (!plan) return null
  return (
    <div className="nv-panel nv-legend" aria-label="Обозначения на плане">
      <span className="nv-legend-it"><i className="nv-dot on" />В продаже</span>
      <span className="nv-legend-it"><i className="nv-dot off" />Продано</span>
    </div>
  )
}

/* ------------------------------ список участков ------------------------------ */

function PlotList() {
  const filter = useUi((s) => s.filter)
  const setFilter = useUi((s) => s.setFilter)
  const listOpen = useUi((s) => s.listOpen)
  const selected = useUi((s) => s.selected)
  const hovered = useUi((s) => s.hovered)
  if (!listOpen) return null
  const items = PLOTS.filter((p) => filter === 'all' || p.status === filter)
  const counts = {
    all: PLOTS.length,
    available: PLOTS.filter((p) => p.status === 'available').length,
    sold: PLOTS.filter((p) => p.status === 'sold').length,
  }
  const tabs: { f: 'all' | 'available' | 'sold'; l: string }[] = [
    { f: 'all', l: 'Все' },
    { f: 'available', l: 'В продаже' },
    { f: 'sold', l: 'Продано' },
  ]
  return (
    <section className="nv-panel nv-list" aria-label="Список участков">
      <div className="nv-listhead">
        <span>Список домов</span>
        <span className="nv-count">{items.length}</span>
      </div>
      <div className="nv-tabs">
        {tabs.map((t) => (
          <button key={t.f} className={`nv-tab ${filter === t.f ? 'on' : ''}`} onClick={() => setFilter(t.f)}>
            {t.l} <span className="nv-tabc">{counts[t.f]}</span>
          </button>
        ))}
      </div>
      <ul className="nv-items">
        {items.map((p) => (
          <li key={p.number}>
            <button
              className={`nv-item ${selected === p.number ? 'sel' : ''} ${hovered === p.number ? 'hov' : ''}`}
              onClick={() => useUi.getState().selectFromList(p.number)}
              onMouseEnter={() => useUi.getState().hover(p.number)}
              onMouseLeave={() => useUi.getState().hover(null)}
              onFocus={() => useUi.getState().hover(p.number)}
              onBlur={() => useUi.getState().hover(null)}
            >
              <span className="nv-item-num">№ {p.number}</span>
              <span className="nv-item-sub">
                {SHORT[p.houseType] ?? p.houseType} · {fmtSotka(p.plotArea_sotka)} соток
              </span>
              <span className={`nv-dot ${p.status === 'available' ? 'on' : 'off'}`} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/* --------------------------- вертикальный ползунок масштаба --------------------------- */

function ZoomSlider() {
  const dist = useUi((s) => s.cam.dist)
  const sheetH = useUi((s) => s.sheetH)
  const track = useRef<HTMLDivElement>(null)
  const v = zoomValue(dist)
  const active = useRef<number | null>(null)

  const fromY = (clientY: number) => {
    const el = track.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const pad = 20 // половина бегунка, px (совпадает с CSS)
    const span = Math.max(1, r.height - pad * 2)
    const t = 1 - (clientY - r.top - pad) / span
    useUi.getState().setZoom01(Math.min(1, Math.max(0, t)))
  }

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    active.current = e.pointerId
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* */
    }
    fromY(e.clientY)
  }
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (active.current !== e.pointerId) return
    fromY(e.clientY)
  }
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    if (active.current === e.pointerId) active.current = null
  }

  return (
    <div
      className="nv-panel nv-zoom"
      style={sheetH > 0 ? { bottom: `calc(${Math.round(sheetH)}px + 32px + env(safe-area-inset-bottom, 0px))` } : undefined}
    >
      <span className="nv-zoom-cap" aria-hidden="true">
        ＋
      </span>
      <div
        ref={track}
        className="nv-zoom-track"
        role="slider"
        tabIndex={0}
        aria-label="Масштаб: приблизить или отдалить"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v * 100)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={(e) => {
          const st = useUi.getState()
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === '+') {
            e.preventDefault()
            st.setZoom01(Math.min(1, v + 0.06))
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === '-') {
            e.preventDefault()
            st.setZoom01(Math.max(0, v - 0.06))
          }
        }}
      >
        <div className="nv-zoom-rail" />
        <div className="nv-zoom-fill" style={{ height: `calc(20px + (100% - 40px) * ${v})` }} />
        <div className="nv-zoom-thumb" style={{ bottom: `calc(20px + (100% - 40px) * ${v})` }} />
      </div>
      <span className="nv-zoom-cap" aria-hidden="true">
        －
      </span>
    </div>
  )
}

/* ------------------------------ подсказка ------------------------------ */

function Hint() {
  const touched = useUi((s) => s.touched)
  const selected = useUi((s) => s.selected)
  const plan = useUi((s) => s.plan)
  if (touched || selected != null || plan || DEBUG) return null // КТ-19: в ?debug подсказка не закрывает сцену
  const close = () => useUi.setState({ touched: true })
  return (
    <div className="nv-panel nv-hint" role="note" aria-label="Как смотреть сцену">
      <div className="nv-hint-head">
        <span>Как смотреть</span>
        <button className="nv-hint-x" onClick={close} aria-label="Скрыть подсказки">
          ×
        </button>
      </div>
      <ul className="nv-hint-list">
        <li>
          <b>Управление</b> — потяните сцену мышью или пальцем
        </li>
        <li>
          <b>Приблизить</b> — колесо мыши или щипок двумя пальцами
        </li>
        <li>
          <b>Дом</b> — нажмите на него на карте или выберите в «Дома в продаже»
        </li>
        <li>
          <b>План</b> — вид сверху на все участки
        </li>
      </ul>
    </div>
  )
}

/* ----------------------------- оверлей ------------------------------ */

export default function Overlay() {
  const selected = useUi((s) => s.selected)
  const sheetH = useUi((s) => s.sheetH)
  const p = selected == null ? null : (PLOTS.find((x) => x.number === selected) ?? null)

  useEffect(() => {
    if (selected == null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useUi.getState().close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  return (
    <>
      {/* КТ-17: когда открыт дом, верхние кнопки («Дома в продаже», «Вечер/День», «Объём/План») не нужны;
          КТ-25: и «Домой» тоже скрыта — сцена над домом свободна */}
      <nav className="nv-nav" aria-label="Управление">
        {selected == null && (
          <>
            <div className="nv-topleft">
              <SaleButton />
              <DayButton />
            </div>
            <ModeToggle />
          </>
        )}
        <div
          className={`nv-botleft${selected != null ? ' has-sheet' : ''}`}
          style={{ '--nv-sheet-h': `${Math.round(sheetH)}px` } as CSSProperties}
        >
          {selected == null && <HomeButton />}
          <PlanLegend />
        </div>
        {selected == null && <ZoomSlider />}
      </nav>
      <PlotList />
      {p && <PlotSheet key={p.number} p={p} />}
      <Hint />
    </>
  )
}
