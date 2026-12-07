'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { OvertimeEntry } from '@/types/overtime';
import { calculateOvertimeHours, formatHours, getDayOfWeek, formatDate } from '@/utils/calculations';
import { Trash2 } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import type { GapChoice } from '@/lib/horas';

interface OvertimeItemProps {
  entry: OvertimeEntry;
  onRemove: (id: string) => void;
  /** HE and AN of this entry by the payroll's rules (hours). */
  hours?: { extra: number; night: number };
  /** A 2–8 h interval before this entry: pause or new jornada. */
  gap?: GapChoice;
  onGapChange?: (key: string, decision: GapChoice['decision']) => void;
}

export function OvertimeItem({ entry, onRemove, hours, gap, onGapChange }: OvertimeItemProps) {
  const { t, language } = useLanguage();
  const dayOfWeek = getDayOfWeek(entry.date, language);
  const formattedDate = formatDate(entry.date);
  const [showConfirm, setShowConfirm] = useState(false);

  const handleRemove = () => {
    onRemove(entry.id);
    setShowConfirm(false);
  };

  return (
    <>
      {gap && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-sm">
          <span>{t('gapQuestion').replace('{h}', formatHours(gap.hours))}</span>
          {(['pause', 'new_shift'] as const).map((d) => (
            <label key={d} className="flex items-center gap-1">
              <input type="radio" name={`gap-${gap.key}`} checked={gap.decision === d} onChange={() => onGapChange?.(gap.key, d)} />
              {t(d === 'pause' ? 'gapPause' : 'gapNewShift')}
            </label>
          ))}
        </div>
      )}
      <div className="p-2 bg-muted/50 rounded-lg hover:bg-muted/80 transition-colors">
        <div className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center relative">
          <div className="flex md:block md:col-span-2 justify-center">
            <span className="md:hidden font-medium mr-2">Data:</span>
            <span className="font-semibold">{formattedDate} ({dayOfWeek})</span>
          </div>
          <div className="flex md:block justify-center">
            <span className="md:hidden font-medium mr-2">Entrada:</span>
            <span>{entry.startTime}</span>
          </div>
          <div className="flex md:block justify-center">
            <span className="md:hidden font-medium mr-2">Saída:</span>
            <span>{entry.endTime}</span>
          </div>
          <div className="flex md:block justify-center">
            <span className="md:hidden font-medium mr-2">Horas:</span>
            <span>{formatHours(calculateOvertimeHours(entry.startTime, entry.endTime))}</span>
          </div>
          <div className="flex md:block justify-center" title={t('colExtraTitle')}>
            <span className="md:hidden font-medium mr-2">{t('colExtra')}:</span>
            <span className="font-semibold text-[#c2410c]">{hours?.extra ? formatHours(hours.extra) : '—'}</span>
          </div>
          <div className="flex md:block justify-center" title={t('colNightTitle')}>
            <span className="md:hidden font-medium mr-2">{t('colNight')}:</span>
            <span className="font-semibold text-[#2563eb]">{hours?.night ? formatHours(hours.night) : '—'}</span>
          </div>
          <div className="col-span-2 md:col-span-4">
            <span className='text-sm text-muted-foreground line-clamp-1 text-ellipsis '>
              {entry.description}
            </span>
          </div>
          <div className="flex justify-end col-span-2 md:col-span-1">
            <Button
              variant="destructive"
              size="sm"
              className='w-full md:w-auto'
              onClick={() => setShowConfirm(true)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      <AlertDialog open={showConfirm} onOpenChange={setShowConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('confirmRemoval')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('sureToRemove')} <strong>{formattedDate}</strong>?
              <br />
              {t('cannotBeUndone')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemove}>{t('remove')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
