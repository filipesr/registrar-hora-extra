'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { OvertimeEntry } from '@/types/overtime';
import { formatHours } from '@/utils/calculations';
import { Clock } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import type { MonthResult } from '@/lib/horas';

interface SummaryProps {
  entries: OvertimeEntry[];
  /** Totals by the payroll's rules (lib/horas). */
  totals: MonthResult['totals'];
}

export function Summary({ entries, totals }: SummaryProps) {
  const { t } = useLanguage();
  const cards: [string, string][] = [
    [t('totalRecords'), String(entries.length)],
    [t('registeredHours'), formatHours(totals.registered)],
    [t('overtimeByRule'), formatHours(totals.extra)],
    [t('nightHours'), formatHours(totals.night)],
  ];

  return (
    <Card className="mb-6 bg-gradient-to-br from-primary/10 to-primary/5 border-primary/20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-primary">
          <Clock className="h-6 w-6" />
          {t('summary')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {cards.map(([label, value]) => (
            <div key={label} className="text-center p-4 bg-background rounded-lg">
              <div className="text-sm text-muted-foreground mb-1">{label}</div>
              <div className="text-3xl font-bold text-primary">{value}</div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">{t('rulesNote')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('rulesText')}</p>
      </CardContent>
    </Card>
  );
}
