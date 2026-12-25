// КТ-27: автономная копия сайта — один HTML со встроенными фотографиями (data:URI).
// Нужна, когда index.html открывают как файл (HTML-просмотрщик, «Файлы» на телефоне, отправка одним файлом):
// рядом нет папки photos/, и относительные пути не работают. Для GitHub Pages НЕ используется.
// Запуск: node offline.mjs [путь-назначения]   (по умолчанию ../naryadnaya_offline.html)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'naryadnaya_offline.html')
let html = readFileSync(path.join(ROOT, 'index.html'), 'utf-8')

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' }
const dataUri = (rel) => {
  const buf = readFileSync(path.join(ROOT, rel))
  return `data:${MIME[path.extname(rel).toLowerCase()] ?? 'application/octet-stream'};base64,${buf.toString('base64')}`
}

// Карта «путь → data:URI»: в JSON участков один и тот же путь повторяется 5–10 раз,
// поэтому каждый файл встраивается один раз, а Gallery.tsx берёт его из window.__NV_PHOTOS__.
const paths = [...new Set(html.match(/photos\/[A-Za-z0-9_\/-]+\.(?:jpg|jpeg|png)/g) ?? [])].sort()
const map = {}
let missing = 0
for (const p of paths) {
  if (!existsSync(path.join(ROOT, p))) {
    console.warn('нет файла:', p)
    missing++
    continue
  }
  map[p] = dataUri(p)
}
const marker = html.indexOf('<script>/*3D ')
if (marker < 0) {
  console.error('в index.html не найден основной скрипт')
  process.exit(1)
}
html = html.slice(0, marker) + '<script>window.__NV_PHOTOS__=' + JSON.stringify(map) + '</script>\n' + html.slice(marker)
for (const [rel, re] of [['favicon.svg', /href="favicon\.svg"/g], ['favicon.ico', /href="favicon\.ico"/g]]) {
  if (existsSync(path.join(ROOT, rel))) html = html.replace(re, () => `href="${dataUri(rel)}"`)
}
html = html.replace(/<meta name="nv-build" content="[^"]*"/, '<meta name="nv-build" content="kt11c-r1-offline"')
writeFileSync(OUT, html)
console.log(`ok: ${OUT} (${(Buffer.byteLength(html) / 1048576).toFixed(1)} МБ, фото встроено: ${Object.keys(map).length}/${paths.length}, нет файлов: ${missing})`)
