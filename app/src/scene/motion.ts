/**
 * КТ-21: доступность — «уменьшить движение» (prefers-reduced-motion: reduce).
 *
 * Один источник правды для сцены: matchMedia('(prefers-reduced-motion: reduce)').
 * Значение читается на лету (MediaQueryList.matches), поэтому переключение
 * в DevTools → Rendering → Emulate → prefers-reduced-motion действует без
 * перезагрузки страницы.
 *
 * При reduced-motion:
 *  - полёт камеры к дому/домой не анимируется: FLIGHT_MS 950 мс → 0;
 *  - инерция карты после отпускания пальца/мыши не запускается;
 *  - снег, дым из труб, дымка и пыль в конусах фонарей стоят на месте
 *    (один кадр раскладывает их, дальше useFrame выходит сразу);
 *  - CSS-анимации и переходы интерфейса выключены (index.css, media-query).
 *
 * Для остальных пользователей поведение не меняется.
 */

const QUERY = '(prefers-reduced-motion: reduce)'

let mql: MediaQueryList | null | undefined

function media(): MediaQueryList | null {
  if (mql === undefined) {
    mql = null
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') mql = window.matchMedia(QUERY)
    } catch {
      mql = null
    }
  }
  return mql
}

/** true — пользователь просит меньше анимации. */
export function prefersReducedMotion(): boolean {
  const m = media()
  return !!(m && m.matches)
}

/** Длительность перехода с учётом reduce: 950 мс → 0. */
export function motionMs(ms: number): number {
  return prefersReducedMotion() ? 0 : ms
}

/**
 * Для useFrame-эффектов (снег, дым, пыль, дымка): вернуть true — в этом кадре
 * эффект не двигается. Первый кадр после включения режима пропускается,
 * чтобы частицы успели встать на исходные позиции; при обычном режиме
 * сбрасывает флаг и возвращает false.
 */
export function reducedStill(frozen: { current: boolean }): boolean {
  if (prefersReducedMotion()) {
    if (frozen.current) return true
    frozen.current = true
    return false
  }
  frozen.current = false
  return false
}
