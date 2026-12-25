/**
 * КТ-11: тир качества.
 *  - high — всё: статическая карта теней от луны, конусы света, дымка, дым из труб, плотный снег;
 *  - low  — без теней и объёмных эффектов (меньше спрайтов/частиц), чтобы слабые устройства и программный
 *           рендер (SwiftShader) не теряли плавность.
 * Автоопределение: программный рендер (SwiftShader/llvmpipe) или ≤2 ядер CPU → low.
 * Ручное переключение для проверок: ?q=high / ?q=low (?qforce=… — принудительно, мимо сохранённого выбора).
 * После авто-снижения FrameGuard пишет sessionStorage 'nv-q' = 'low' — его уважаем, чтобы не было петли.
 */
export type Quality = 'low' | 'high'

function detect(): Quality {
  try {
    const qs = new URLSearchParams(window.location.search)
    const q = qs.get('q') || qs.get('qforce')
    if (q === 'low' || q === 'high') return q
    try {
      const s = sessionStorage.getItem('nv-q')
      if (s === 'low' || s === 'high') return s
    } catch {
      /* */
    }
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
      try {
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      } catch {
        /* */
      }
      if (/swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(r)) return 'low'
    }
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 0 : 0
    if (cores > 0 && cores <= 2) return 'low'
  } catch {
    /* */
  }
  return 'high'
}

export const QUALITY: Quality = detect()
export const IS_HIGH = QUALITY === 'high'
