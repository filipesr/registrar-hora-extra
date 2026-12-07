'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useLanguage } from '@/contexts/LanguageContext';
import { getDayOfWeek } from '@/utils/calculations';
import type { MonthResult } from '@/lib/horas';

type Range = [number, number];

/** Parts of `ranges` inside the hour starting at `from` (minutes), as % of the hour from the cell's bottom (time goes up). */
function slice(ranges: Range[], from: number): { bottom: number; size: number }[] {
  const out: { bottom: number; size: number }[] = [];
  for (const [a, b] of ranges) {
    const f = Math.max(a, from);
    const t = Math.min(b, from + 60);
    if (t > f) out.push({ bottom: ((f - from) / 60) * 100, size: ((t - f) / 60) * 100 });
  }
  return out;
}

const hh = (h: number) => String(h % 24).padStart(2, '0');

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Consecutive columns of the same month, with the month's name (the period spans two months). */
function monthSpans(columns: { date: string }[], language: string): { key: string; label: string; span: number }[] {
  const out: { key: string; label: string; span: number }[] = [];
  for (const c of columns) {
    const key = c.date.slice(0, 7);
    const last = out[out.length - 1];
    if (last?.key === key) last.span++;
    else {
      const [y, m] = key.split('-').map(Number);
      out.push({ key, span: 1, label: capitalize(new Date(y, m - 1, 1).toLocaleDateString(language === 'es' ? 'es-PY' : 'pt-BR', { month: 'long', year: 'numeric' })) });
    }
  }
  return out;
}

/**
 * The period by hour, same visual code as the payroll's attendance sheet: days in columns, hours from
 * the bottom row up; gray = worked (registered or schedule considered fulfilled), orange bar (left) = overtime,
 * blue bar (right) = night. The axis runs from the schedule start, widened to the month's entries.
 */
export function MonthChart({ chart }: { chart: MonthResult['chart'] }) {
  const { t, language } = useLanguage();
  // Latest hour on top, earliest on the bottom row.
  const hours = Array.from({ length: Math.max(0, chart.endHour - chart.startHour) }, (_, i) => chart.endHour - 1 - i);
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>{t('monthChart')}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="border-collapse text-[11px]" role="img" aria-label={t('monthChart')}>
            <thead>
              <tr>
                <th />
                {monthSpans(chart.columns, language).map((m) => (
                  <th key={m.key} colSpan={m.span} className="border-l border-gray-300 px-1 text-left font-semibold">
                    {m.label}
                  </th>
                ))}
              </tr>
              <tr>
                <th />
                {chart.columns.map((c) => (
                  <th key={c.date} className={`px-0 pb-1 text-center font-medium ${c.free ? 'text-muted-foreground' : ''}`}>
                    <div>{c.date.slice(8)}</div>
                    <div className="font-normal">{getDayOfWeek(c.date, language).slice(0, 1)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {hours.map((h) => {
                const from = h * 60;
                return (
                  <tr key={h}>
                    <th className="pr-1 text-right font-normal text-muted-foreground">{hh(h)}</th>
                    {chart.columns.map((c) => (
                      <td key={c.date} className={`relative h-4 w-6 min-w-6 border border-gray-200 p-0 ${c.free ? 'bg-gray-50' : ''}`}>
                        {slice(c.worked, from).map((p, i) => (
                          <i key={`w${i}`} className="absolute inset-x-0 block bg-[#cfcfcf]" style={{ bottom: `${p.bottom}%`, height: `${p.size}%` }} />
                        ))}
                        {slice(c.extra, from).map((p, i) => (
                          <i key={`e${i}`} className="absolute left-0 block w-[40%] bg-[#f28c28]" style={{ bottom: `${p.bottom}%`, height: `${p.size}%` }} />
                        ))}
                        {slice(c.night, from).map((p, i) => (
                          <i key={`n${i}`} className="absolute right-0 block w-[40%] bg-[#2563eb]" style={{ bottom: `${p.bottom}%`, height: `${p.size}%` }} />
                        ))}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <span className="flex items-center gap-2"><i className="inline-block h-3 w-4 bg-[#cfcfcf]" /> {t('chartWorked')}</span>
          <span className="flex items-center gap-2"><i className="inline-block h-3 w-4 bg-[#f28c28]" /> {t('chartExtra')}</span>
          <span className="flex items-center gap-2"><i className="inline-block h-3 w-4 bg-[#2563eb]" /> {t('chartNight')}</span>
        </div>
      </CardContent>
    </Card>
  );
}
