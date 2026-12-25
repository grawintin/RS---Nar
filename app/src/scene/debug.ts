/**
 * КТ-19: режим фиксированной камеры для сравнения «до/после» — `?debug` в адресе.
 *
 * Что делает режим:
 *  - камера стоит в одном и том же ракурсе (обзор улицы, см. DEBUG_CAM в diorama.ts),
 *    жесты, колесо и полёты к дому не действуют;
 *  - время в сцене стоит на 0: снег, дым, машины, мерцание света и пыль в фонарях
 *    не двигаются (см. FreezeTime в App.tsx);
 *  - Math.random детерминированный (mulberry32), чтобы случайные частицы и пыль
 *    вставали на одни и те же места и кадры совпадали от запуска к запуску;
 *  - CSS-анимации и переходы выключены (html.nv-debug в index.css).
 *
 * Состояние страницы при этом обычное: кнопки и карточка участка работают,
 * подсказка скрыта, чтобы не закрывать сцену. Чистый кадр без интерфейса — `?debug&ui=0`.
 */
export const DEBUG = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')

if (DEBUG) {
  let seed = 0x9e3779b9
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  try {
    document.documentElement.classList.add('nv-debug')
  } catch {
    /* */
  }
}
