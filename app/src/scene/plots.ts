import plotsData from '@data/plots.json'

export type Plot = (typeof plotsData.plots)[number]
export type HouseType = { name: string; [k: string]: unknown }

export const PLOTS = plotsData.plots as Plot[]
export const LAYOUT = plotsData.layout
export const HOUSE_TYPES = plotsData.houseTypes as unknown as Record<string, HouseType>

/** Сдвиг объёма дома без гаража к центру участка (см. Street.tsx). */
export function houseShiftOf(p: Plot) {
  return p.houseType === 'with_garage' ? 0 : 2.0
}

/* КТ-10c: участки сдвинуты на bufferX_m от Советской; границы участков — для улицы/лесополосы. */
export const BUFFER_X = Number((LAYOUT as { bufferX_m?: number }).bufferX_m ?? 0)
export const PLOT_X0 = Math.min(...PLOTS.map((p) => p.layout.x_center_m - p.layout.width_m / 2))
export const PLOT_X1 = Math.max(...PLOTS.map((p) => p.layout.x_center_m + p.layout.width_m / 2))
