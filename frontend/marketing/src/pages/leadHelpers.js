export const base = '/leads/workspace/'
export const sum = (rows, k) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0)
export const rate = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—')
export const times = (a, b) => (b ? (a / b).toFixed(2) + 'x' : '—')
export const col = (l, render, n = 1) => ({ l, render, n })
export const fields = (rows) =>
  rows.map(([k, l, t, o], i) => ({ k, l, t, o, required: i === 0 || t === 'sel', req: t === 'sel' }))
