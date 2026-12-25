import * as THREE from 'three'

/**
 * Единая атмосфера сцены — мягкий зимний вечер. Прежние три пресета («вечер / сумерки / ночь»)
 * и переключатель убраны: вид один.
 */
export const ATMOS = {
  // КТ-12 волна 5: палитра — как в kt12_w15 (волна 1): серо-голубая, холодные источники ~0.1–0.15;
  // тональная компрессия — ACES (как в w15), exposure 1.55, hemiInt 0.88. Тёплый свет — без изменений.
  bg: '#080c13',
  // Туман = цвет горизонта неба (skyBot), чтобы дальний план и небо сходились на горизонте.
  fog: '#1f2a3b',
  skyTop: '#070b12',
  skyMid: '#121926',
  skyBot: '#1f2a3b',
  stars: 0.7,
  hemiSky: '#9cb0cf',
  // земля под снегом отражает назад холодный свет
  hemiGround: '#525c6b',
  hemiInt: 0.42,
  moon: 2.05,
  moonColor: '#afbdd6',
  // мягкий холодный контровой свет с дальнего конца улицы (отделяет силуэты домов и крыш от дымки)
  rim: 0.42,
  rimColor: '#a2aec4',
  exposure: 1.5,
  lamp: 1.2,
  windowGlow: 0.86,
  // низкая морозная дымка и дым из труб (цвета)
  haze: '#b0b8c4',
  smokeWarm: '#c9b4a0',
  smokeCool: '#a2aab6',
}

export const col = (hex: string) => new THREE.Color(hex)


/**
 * КТ-16: второй режим — «День». Тот же зимний вечер, но со снегом и солнцем:
 * светлое небо, длинные тени от солнца, фонари и окна почти не светятся.
 */
export const ATMOS_DAY = {
  bg: '#cfe2f2',
  fog: '#dbe7f4',
  skyTop: '#4d86c8',
  skyMid: '#93bfe6',
  skyBot: '#e2edf7',
  hemiSky: '#d6e6fb',
  hemiGround: '#c4ccd6',
  hemiInt: 1.18,
  sun: 2.5,
  sunColor: '#fff2dc',
  rim: 0.3,
  rimColor: '#c6d9ef',
  exposure: 1.02,
  lamp: 0.03,
  windowGlow: 0.14,
  haze: '#eef4fa',
  smokeWarm: '#c9cdd2',
  smokeCool: '#c4cad1',
}

export type Atmos = typeof ATMOS
export const atmosOf = (day: boolean): Atmos => (day ? (ATMOS_DAY as unknown as Atmos) : ATMOS)
