import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Plot } from '../scene/plots'

/**
 * КТ-23: вкладка «Фото» — галерея реальных фотографий участка.
 * Файлы лежат в папке photos/ (корень сайта, рядом с index.html), список — data/plots.json → plots[].photos:
 *   "photos": ["photos/1/01.jpg", "photos/1/02.jpg"]
 *   или с подписью и миниатюрой: [{ "src": "photos/1/01.jpg", "thumb": "photos/thumbs/1/01.jpg", "caption": "Фасад" }]
 * Пока список пуст — заглушка «Фотографии скоро появятся здесь».
 * Клик по миниатюре — просмотр на весь экран (Esc / ← / → / клик по фону).
 */
type Photo = string | { src: string; thumb?: string; caption?: string }

const srcOf = (x: Photo) => (typeof x === 'string' ? x : (x?.src ?? ''))
/** КТ-26: в сетке — лёгкая миниатюра (~480 px), в лайтбоксе — полный кадр; без thumb — тот же файл */
const thumbOf = (x: Photo) => (typeof x === 'string' ? x : (x?.thumb ?? x?.src ?? ''))
const capOf = (x: Photo) => (typeof x === 'string' ? '' : (x?.caption ?? ''))
/** КТ-27: автономная копия (naryadnaya_offline.html) встраивает фото как data:URI и кладёт карту «путь → data:URI» в window.__NV_PHOTOS__; на сайте (GitHub) карты нет — путь остаётся как есть */
const PHOTO_MAP: Record<string, string> = (typeof window !== 'undefined' && (window as unknown as { __NV_PHOTOS__?: Record<string, string> }).__NV_PHOTOS__) || {}
const res = (u: string) => PHOTO_MAP[u] ?? u

export default function Gallery({ p }: { p: Plot }) {
  const photos = ((p.photos ?? []) as Photo[]).filter((x) => !!srcOf(x))
  const [open, setOpen] = useState<number | null>(null)
  const n = photos.length

  // Лайтбокс: Esc / ← / →; слушатель в capture-фазе — Esc закрывает фото, а не карточку участка
  useEffect(() => {
    if (open == null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(null)
      } else if (e.key === 'ArrowRight' && n > 1) {
        e.preventDefault()
        e.stopPropagation()
        setOpen((v) => (v == null ? v : (v + 1) % n))
      } else if (e.key === 'ArrowLeft' && n > 1) {
        e.preventDefault()
        e.stopPropagation()
        setOpen((v) => (v == null ? v : (v - 1 + n) % n))
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, n])

  if (!n) {
    return (
      <div className="nv-gal-empty">
        <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5.5" width="18" height="13" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="8.5" cy="10" r="1.5" fill="currentColor" />
          <path d="M4 16.5l4.5-4 3.5 3 2.6-2.3L20 17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <b>Фото участка № {p.number}</b>
        <span>Фотографии скоро появятся здесь</span>
      </div>
    )
  }

  const cur = open == null ? null : photos[open]
  return (
    <>
      <div className="nv-gal">
        {photos.map((ph, k) => (
          <button key={k} type="button" className="nv-gal-it" onClick={() => setOpen(k)} aria-label={`Открыть фото ${k + 1} из ${n}`}>
            <img src={res(thumbOf(ph))} alt={capOf(ph) || `Участок № ${p.number} — фото ${k + 1}`} loading="lazy" decoding="async" />
          </button>
        ))}
      </div>
      {cur &&
        createPortal(
          <div className="nv-lb" role="dialog" aria-modal="true" aria-label={`Фото участка № ${p.number}`} onClick={() => setOpen(null)}>
            <img
              className="nv-lb-img"
              src={res(srcOf(cur))}
              alt={capOf(cur) || `Участок № ${p.number} — фото ${(open ?? 0) + 1}`}
              onClick={(e) => e.stopPropagation()}
            />
            <button type="button" className="nv-lb-x" onClick={() => setOpen(null)} aria-label="Закрыть фото">
              ×
            </button>
            {n > 1 && (
              <>
                <button
                  type="button"
                  className="nv-lb-nav nv-lb-prev"
                  onClick={(e) => {
                    e.stopPropagation()
                    setOpen((v) => (v == null ? v : (v - 1 + n) % n))
                  }}
                  aria-label="Предыдущее фото"
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="nv-lb-nav nv-lb-next"
                  onClick={(e) => {
                    e.stopPropagation()
                    setOpen((v) => (v == null ? v : (v + 1) % n))
                  }}
                  aria-label="Следующее фото"
                >
                  ›
                </button>
              </>
            )}
            <div className="nv-lb-cap">
              {(open ?? 0) + 1} / {n}
              {capOf(cur) ? ` · ${capOf(cur)}` : ''}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
