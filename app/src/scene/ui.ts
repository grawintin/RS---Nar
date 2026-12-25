import { create } from 'zustand'
import { PLOTS } from './plots'
import { clampCam, distForZoom, focusCam, groundAt, overviewCam, planCam, viewport, zoomCam, zoomValue } from './diorama'
import type { Cam } from './diorama'

export type PlotFilter = 'all' | 'available' | 'sold'

type State = {
  selected: number | null
  hovered: number | null
  filter: PlotFilter
  listOpen: boolean
  /** Куда смотрит камера: точка на земле (x, z) и расстояние dist. */
  cam: Cam
  /** true — риг плавно летит к cam (выбор дома, возврат); false — cam применяется сразу (карта). */
  anim: boolean
  /** Куда вернуться после закрытия карточки. */
  returnCam: Cam | null
  /** Высота нижней панели с информацией (px), 0 — панели нет. Её измеряет сама панель. */
  sheetH: number
  /** КТ-22: ширина панели участка (px), 0 — панели нет. На десктопе дом кадрируется справа от неё. */
  sheetW: number
  /** Было ли уже взаимодействие с картой (после него подсказка прячется). */
  touched: boolean
  /** КТ-13: режим «План» — вид сверху на улицу (участки со статусами). */
  plan: boolean
  /** КТ-16: режим «День» (false — зимний вечер, по умолчанию). */
  day: boolean

  select: (n: number) => void
  close: () => void
  /** КТ-13: переключить вид «Объём» ↔ «План». */
  setPlan: (v: boolean) => void
  /** КТ-16: переключить время суток «Вечер» ↔ «День». */
  setDay: (v: boolean) => void
  /** КТ-13: основная кнопка «В начало» — вернуть стартовый вид улицы. */
  goHome: () => void
  hover: (n: number | null) => void
  setFilter: (f: PlotFilter) => void
  setListOpen: (v: boolean) => void
  /** Выбор из списка. */
  selectFromList: (n: number) => void
  /** Кнопка «В продаже»: открыть/закрыть список с фильтром «в продаже». */
  openSaleList: () => void

  /** Сдвиг цели (мировые метры) — перетаскивание «как на карте». */
  moveTo: (x: number, z: number) => void
  /** Масштаб: k < 1 — приблизить. Точка экрана (sx, sy) остаётся на месте. */
  zoom: (k: number, sx?: number, sy?: number) => void
  /** Ползунок: 0 — «весь план», 1 — самый крупный план. */
  setZoom01: (v: number) => void
  setCam: (c: Cam, anim: boolean) => void
  /** Панель сообщила свою высоту → пересчитать кадр выбранного дома. */
  setSheet: (h: number, w?: number) => void
  /** Показ участка крупно: дом над панелью, панель снизу. */
  frame: (n: number, anim: boolean) => void
  /** Пересчитать кадр после изменения размера окна. */
  refresh: () => void
}

/* КТ-11: порядок и значения — как в эталоне kt11_demo.html (список по умолчанию закрыт). */
/** КТ-22: цель Метрики «карточка дома открыта» (один раз на каждое открытие). */
export function goalHouseOpen() {
  try {
    const w = window as unknown as { ym?: (id: number, method: string, goal: string) => void }
    if (typeof w.ym === 'function') w.ym(115551488, 'reachGoal', 'house_open')
  } catch {
    /* Метрика не загрузилась — не мешаем */
  }
}

export const useUi = create<State>((set, get) => ({
  selected: null,
  hovered: null,
  filter: 'all',
  listOpen: false,
  cam: overviewCam(),
  anim: false,
  returnCam: null,
  sheetH: 0,
  sheetW: 0,
  touched: false,
  plan: false,
  day: false,

  select: (n) => {
    const st = get()
    if (st.selected === n) return
    set({ selected: n, hovered: null, touched: true, returnCam: st.returnCam ?? (st.plan ? null : st.cam), listOpen: false, plan: false })
    goalHouseOpen()
    if (st.sheetH > 0) get().frame(n, true)
  },

  setPlan: (v) => {
    const st = get()
    if (st.plan === v) return
    if (v) {
      set({ plan: true, selected: null, sheetH: 0, sheetW: 0, listOpen: false, returnCam: null, touched: true, cam: planCam(), anim: true })
    } else {
      set({ plan: false, touched: true, cam: clampCam(overviewCam()), anim: true })
    }
  },

  // переключение света — не взаимодействие с картой: подсказка остаётся, пока пользователь не тронет сцену
  setDay: (v) => set({ day: v }),

  goHome: () => {
    const st = get()
    if (st.selected == null && !st.plan && !st.listOpen && !st.anim && st.cam === st.cam && st.cam.dist === overviewCam().dist && st.cam.x === overviewCam().x && st.cam.z === overviewCam().z) return
    set({ selected: null, hovered: null, sheetH: 0, sheetW: 0, listOpen: false, returnCam: null, plan: false, touched: true, cam: clampCam(overviewCam()), anim: true })
  },

  close: () => {
    const st = get()
    if (st.selected == null) return
    set({ selected: null, hovered: null, sheetH: 0, sheetW: 0, returnCam: null, plan: false, cam: clampCam(st.returnCam ?? overviewCam()), anim: true })
  },

  hover: (hovered) => set({ hovered }),
  setFilter: (filter) => set({ filter }),
  setListOpen: (listOpen) => set({ listOpen }),

  selectFromList: (n) => {
    get().select(n)
  },

  openSaleList: () => {
    const st = get()
    if (st.listOpen && st.filter === 'available') {
      set({ listOpen: false })
    } else if (st.selected == null) {
      set({ filter: 'available', listOpen: true, touched: true })
    } else {
      // КТ-12 hero: камера у выбранного дома развёрнута к фасаду — при уходе к списку возвращаем её на улицу
      // (как при закрытии карточки), иначе карта осталась бы в нестандартном ракурсе
      const back = st.returnCam ?? overviewCam()
      set({ filter: 'available', listOpen: true, selected: null, hovered: null, sheetH: 0, sheetW: 0, touched: true, returnCam: null, cam: clampCam(back), anim: true })
    }
  },

  moveTo: (x, z) => {
    set({ cam: clampCam({ x, z, dist: get().cam.dist }), anim: false, touched: true })
  },

  zoom: (k, sx, sy) => {
    set({ cam: zoomCam(get().cam, k, viewport(), sx, sy), anim: false, touched: true })
  },

  setZoom01: (v) => {
    const c = get().cam
    const dist = distForZoom(v, viewport())
    set({ cam: clampCam({ ...c, dist }), anim: false, touched: true })
  },

  setCam: (cam, anim) => set({ cam: clampCam(cam), anim }),

  setSheet: (h, w = 0) => {
    const st = get()
    const changed = Math.abs(st.sheetH - h) > 0.5 || Math.abs(st.sheetW - w) > 0.5
    if (!changed) return
    const first = st.sheetH === 0
    set({ sheetH: h, sheetW: w })
    if (st.selected != null) get().frame(st.selected, first)
  },

  frame: (n, anim) => {
    const p = PLOTS.find((x) => x.number === n)
    if (!p) return
    set({ cam: focusCam(p, viewport(), get().sheetH, get().sheetW), anim })
  },

  refresh: () => {
    const st = get()
    if (st.selected == null) set({ cam: clampCam(st.cam, viewport()) })
    else get().frame(st.selected, false)
  },
}))

/** Текущее значение ползунка масштаба 0…1. */
export function zoomNow(cam: Cam): number {
  return zoomValue(cam.dist, viewport())
}

export { overviewCam, groundAt }
