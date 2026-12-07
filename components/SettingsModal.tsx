'use client';

import { useEffect, useState } from 'react';
import { Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/contexts/LanguageContext';
import { getDayOfWeek } from '@/utils/calculations';
import type { MonthSettings, Schedule, WorkTime } from '@/lib/horas';

interface SettingsModalProps {
  schedule: Schedule;
  month: MonthSettings;
  /** Days the employee reports ('YYYY-MM-DD'). */
  range: { from: string; to: string };
  /** Show the period chart below the entries (off by default). */
  showChart: boolean;
  onSave: (schedule: Schedule, month: MonthSettings, showChart: boolean) => void;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const validTime = (t: WorkTime) => TIME.test(t.start) && TIME.test(t.end) && t.start !== t.end;

/** Entry and exit time inputs (outside the modal component so typing keeps the focus). */
function TimePair({ value, onChange, disabled = false, label, entryLabel, exitLabel }: { value: WorkTime; onChange: (v: WorkTime) => void; disabled?: boolean; label: string; entryLabel: string; exitLabel: string }) {
  return (
    <div className="flex items-center gap-2">
      <Input type="time" aria-label={`${label} — ${entryLabel}`} className="w-28" value={value.start} disabled={disabled} onChange={(e) => onChange({ ...value, start: e.target.value })} />
      <span className="text-muted-foreground">–</span>
      <Input type="time" aria-label={`${label} — ${exitLabel}`} className="w-28" value={value.end} disabled={disabled} onChange={(e) => onChange({ ...value, end: e.target.value })} />
    </div>
  );
}

/** Gear button + modal: the employee's schedule and the month's holidays and other shifts. */
export function SettingsModal({ schedule, month, range, showChart, onSave }: SettingsModalProps) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [weekday, setWeekday] = useState(schedule.weekday);
  const [saturday, setSaturday] = useState<WorkTime>(schedule.saturday ?? { start: '08:00', end: '15:00' });
  const [noSaturday, setNoSaturday] = useState(schedule.saturday === null);
  const [holidays, setHolidays] = useState<string[]>(month.holidays);
  const [shifts, setShifts] = useState(month.shifts);
  const [error, setError] = useState('');
  const [chartOn, setChartOn] = useState(showChart);

  // Each opening starts from the saved values.
  useEffect(() => {
    if (!open) return;
    setWeekday(schedule.weekday);
    setSaturday(schedule.saturday ?? { start: '08:00', end: '15:00' });
    setNoSaturday(schedule.saturday === null);
    setHolidays(month.holidays);
    setShifts(month.shifts);
    setChartOn(showChart);
    setError('');
  }, [open, schedule, month, showChart]);

  const days: string[] = [];
  const [fy, fm, fd] = range.from.split('-').map(Number);
  for (let d = new Date(fy, fm - 1, fd); ; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (iso > range.to) break;
    days.push(iso);
  }
  const shiftOf = (date: string) => shifts.find((s) => s.date === date);
  const setShift = (date: string, next: WorkTime | null) =>
    setShifts((list) => [...list.filter((s) => s.date !== date), ...(next ? [{ date, ...next }] : [])].sort((a, b) => a.date.localeCompare(b.date)));
  const toggleHoliday = (date: string, on: boolean) => setHolidays((list) => (on ? [...list, date].sort() : list.filter((d) => d !== date)));

  const save = () => {
    if (!validTime(weekday) || (!noSaturday && !validTime(saturday)) || shifts.some((s) => !validTime(s))) {
      setError(t('invalidSchedule'));
      return;
    }
    onSave({ weekday, saturday: noSaturday ? null : saturday }, { holidays, shifts }, chartOn);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="icon" title={t('settings')} aria-label={t('settings')}>
          <Settings className="h-5 w-5" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('settingsTitle')}</DialogTitle>
          <DialogDescription>{t('settingsDescription')}</DialogDescription>
        </DialogHeader>

        <section className="space-y-3">
          <h3 className="font-semibold">{t('mySchedule')}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="text-sm font-medium">{t('weekdays')}</div>
              <TimePair value={weekday} onChange={setWeekday} label={t('weekdays')} entryLabel={t('schedEntry')} exitLabel={t('schedExit')} />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-medium">{t('saturday')}</div>
              <TimePair value={saturday} onChange={setSaturday} disabled={noSaturday} label={t('saturday')} entryLabel={t('schedEntry')} exitLabel={t('schedExit')} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={noSaturday} onChange={(e) => setNoSaturday(e.target.checked)} /> {t('noSaturday')}
              </label>
            </div>
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">
            {t('monthDays')} ({range.from.slice(8)}/{range.from.slice(5, 7)} – {range.to.slice(8)}/{range.to.slice(5, 7)})
          </h3>
          <p className="text-sm text-muted-foreground">{t('monthDaysHelp')}</p>
          <div className="max-h-80 overflow-y-auto rounded border">
            <table className="w-full text-sm">
              <tbody>
                {days.map((date) => {
                  const shift = shiftOf(date);
                  return (
                    <tr key={date} className="border-b last:border-0">
                      <td className="whitespace-nowrap px-2 py-1">
                        {date.slice(8)}/{date.slice(5, 7)} <span className="text-muted-foreground">{getDayOfWeek(date, language)}</span>
                      </td>
                      <td className="px-2 py-1">
                        <label className="flex items-center gap-1">
                          <input type="checkbox" checked={holidays.includes(date)} onChange={(e) => toggleHoliday(date, e.target.checked)} /> {t('holiday')}
                        </label>
                      </td>
                      <td className="px-2 py-1">
                        <label className="flex items-center gap-1 whitespace-nowrap">
                          <input type="checkbox" checked={!!shift} onChange={(e) => setShift(date, e.target.checked ? { start: '07:00', end: '19:00' } : null)} /> {t('otherShift')}
                        </label>
                      </td>
                      <td className="px-2 py-1">{shift && <TimePair value={shift} onChange={(v) => setShift(date, v)} label={`${date} ${t('otherShift')}`} entryLabel={t('schedEntry')} exitLabel={t('schedExit')} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={chartOn} onChange={(e) => setChartOn(e.target.checked)} /> {t('showChart')}
        </label>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
          <Button onClick={save}>{t('save')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
