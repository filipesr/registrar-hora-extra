// Copiado de payroll2@9b9b29b por scripts/sync-regras.mjs — não editar; rode `pnpm sync-regras`.
import type { Currency } from '../domain/types'

/** PYG rounds to integers; BRL/USD to 2 decimals. */
export function roundAmount(value: number, currency: Currency): number {
  if (currency === 'PYG') return Math.round(value)
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function group(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function fixed(value: number, decimals: number): string {
  const negative = value < 0
  const [int, dec] = Math.abs(value).toFixed(decimals).split('.')
  const out = decimals > 0 ? `${group(int)},${dec}` : group(int)
  return negative && Number(`${int}.${dec ?? '0'}`) !== 0 ? `-${out}` : out
}

/** 1289714 -> "1.289.714,00" */
export function formatNumber(value: number): string {
  return fixed(Math.round((value + Math.sign(value) * Number.EPSILON) * 100) / 100, 2)
}

/** BRL "R$ 7.000,00"; PYG "7.000.000,00 ₲"; USD "$ 1.000,00" */
export function formatCurrency(value: number, currency: Currency): string {
  const n = formatNumber(roundAmount(value, currency))
  if (currency === 'BRL') return `R$ ${n}`
  if (currency === 'USD') return `$ ${n}`
  return `${n} ₲`
}

/** PYG "₲ 8.289.714"; BRL "R$ 7.831,38"; USD "US$ 1.099,38" */
export function formatReceiptAmount(value: number, currency: Currency): string {
  if (currency === 'PYG') return `₲ ${fixed(Math.round(value), 0)}`
  const n = fixed(roundAmount(value, currency), 2)
  return currency === 'BRL' ? `R$ ${n}` : `US$ ${n}`
}
