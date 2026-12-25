// Сборка одного автономного HTML из dist/ (для просмотра по file:// и в HTML-просмотрщиках).
// Запуск: node inline.mjs [путь-назначения]   (по умолчанию ../index.html — сайт в корне репозитория)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.join(HERE, 'dist')
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(HERE, '..', 'index.html')
const TAG = 'kt11c-r1'

const htmlPath = path.join(DIST, 'index.html')
if (!existsSync(htmlPath)) {
  console.error('нет dist/index.html — сначала npm run build')
  process.exit(1)
}
let html = readFileSync(htmlPath, 'utf-8')

const resolveAsset = (u) => path.join(DIST, u.replace(/^\.?\//, ''))

// 1) CSS: <link rel="stylesheet" ... href="..."> → <style>…</style>
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, href) => {
  const css = readFileSync(resolveAsset(href), 'utf-8')
  return '<style>' + css + '</style>'
})

// 2) JS: <script type="module" ... src="..."></script> → классический скрипт в обёртке (IIFE + свой console)
const consoleShim =
  'var __oc=null;try{__oc=window.console}catch(e){}' +
  'function __mk(n){return function(){try{var f=__oc&&__oc[n];if(typeof f==="function")return f.apply(__oc,arguments)}catch(e){}}}' +
  'var console={};["log","info","warn","error","debug","trace","dir","dirxml","table","group","groupCollapsed","groupEnd","time","timeEnd","timeLog","timeStamp","assert","count","countReset","clear","profile","profileEnd"].forEach(function(n){console[n]=__mk(n)});'

// Скрипт переносим в конец <body>: Vite 8 кладёт module-скрипт в <head>, а классический инлайн-скрипт
// выполняется сразу — до того, как в DOM появится #root (раньше тег и так был внизу <body>).
const scripts = []
html = html.replace(/<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*>\s*<\/script>/g, (_, src) => {
  scripts.push(src)
  return ''
})
if (!scripts.length) {
  console.error('в dist/index.html не найден module-скрипт')
  process.exit(1)
}
const wrappedScripts = scripts.map((src) => {
  const js = readFileSync(resolveAsset(src), 'utf-8')
  return (
    '<script>/*3D ' + TAG + '*/\n(function(){\n"use strict";\n' + consoleShim + '\ntry{\n' + js +
    '\n}catch(e){try{window.__nvFail&&window.__nvFail((e&&(e.stack||e.message))||String(e))}catch(_){}}\n})();\n</script>'
  )
}).join('\n')
if (!html.includes('</body>')) {
  console.error('в dist/index.html не найден </body>')
  process.exit(1)
}
html = html.replace('</body>', () => wrappedScripts + '\n  </body>')

html = html.replace(/<meta name="nv-demo" content="[^"]*"/, '<meta name="nv-demo" content="' + TAG + '"')
html = html.replace(/<meta name="nv-build" content="[^"]*"/, '<meta name="nv-build" content="' + TAG + '"')

writeFileSync(OUT, html)
console.log('ok:', OUT, (html.length / 1e6).toFixed(2) + ' МБ')
