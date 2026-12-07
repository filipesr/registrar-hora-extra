'use client';

import { useState, useEffect, useMemo } from 'react';
import { Header } from '@/components/Header';
import { OvertimeForm } from '@/components/OvertimeForm';
import { OvertimeList } from '@/components/OvertimeList';
import { Summary } from '@/components/Summary';
import { FileActions } from '@/components/FileActions';
import { OvertimeData, OvertimeEntry, FormData } from '@/types/overtime';
import { LanguageProvider, useLanguage } from '@/contexts/LanguageContext';
import { SettingsModal } from '@/components/SettingsModal';
import { MonthChart } from '@/components/MonthChart';
import { chartRangeOf, computeMonth, dayOvertimeWith, DEFAULT_SCHEDULE, windowOf, type GapDecisions, type MonthSettings, type Schedule } from '@/lib/horas';
import { browserStorage, loadGaps, loadMonths, loadSchedule, saveGaps, saveMonth, saveSchedule } from '@/lib/configuracoes';


function HomeContent() {
  const { t } = useLanguage();
  const [formData, setFormData] = useState<FormData>({
    name: '',
    cpf: '',
  });

  // Carregar nome e CPF do localStorage ao montar o componente
  useEffect(() => {
    const savedName = localStorage.getItem('overtime_name');
    const savedCpf = localStorage.getItem('overtime_cpf');

    if (savedName || savedCpf) {
      setFormData((prev) => ({
        ...prev,
        name: savedName || '',
        cpf: savedCpf || '',
      }));
    }
  }, []);

  // Salvar nome e CPF no localStorage quando forem alterados
  useEffect(() => {
    if (formData.name) {
      localStorage.setItem('overtime_name', formData.name);
    }
    if (formData.cpf) {
      localStorage.setItem('overtime_cpf', formData.cpf);
    }
  }, [formData.name, formData.cpf]);

  const [entries, setEntries] = useState<OvertimeEntry[]>([]);

  // Carregar registros do localStorage ao montar o componente
  useEffect(() => {
    const savedEntries = localStorage.getItem('overtime_entries');
    if (savedEntries) {
      try {
        const parsedEntries = JSON.parse(savedEntries);
        setEntries(parsedEntries);
      } catch (err) {
        console.error('Erro ao carregar registros do localStorage:', err);
      }
    }
  }, []);

  // Salvar registros no localStorage quando forem alterados
  useEffect(() => {
    localStorage.setItem('overtime_entries', JSON.stringify(entries));
  }, [entries]);

  const handleAddEntry = (entry: OvertimeEntry) => {
    setEntries([...entries, entry]);
  };

  const handleRemoveEntry = (id: string) => {
    setEntries(entries.filter((entry) => entry.id !== id));
  };

  const handleClearAll = () => {
    setEntries([]);
    localStorage.removeItem('overtime_entries');
  };

  // The employee's schedule and the month settings (this browser only).
  const [schedule, setSchedule] = useState<Schedule>(DEFAULT_SCHEDULE);
  const [monthSettings, setMonthSettings] = useState<MonthSettings>({ holidays: [], shifts: [] });
  // The reported period: 15th of the previous month to the end of the reference month.
  const win = windowOf(entries);
  const period = win.period;
  const windowMonths = [win.from.slice(0, 7), period];
  // The period chart is off until the employee turns it on (remembered in this browser).
  const [showChart, setShowChart] = useState(false);
  useEffect(() => {
    setShowChart(browserStorage().getItem('overtime_show_chart') === 'true');
  }, []);
  const handleShowChart = (on: boolean) => {
    setShowChart(on);
    try {
      browserStorage().setItem('overtime_show_chart', String(on));
    } catch {
      // Blocked storage: the choice lasts until the page closes.
    }
  };

  // "Pausa ou nova jornada?" answers (2–8 h intervals between entries).
  const [gapDecisions, setGapDecisions] = useState<GapDecisions>({});
  useEffect(() => {
    setSchedule(loadSchedule(localStorage));
    setGapDecisions(loadGaps(localStorage));
  }, []);
  const handleGapChange = (key: string, decision: 'pause' | 'new_shift') => {
    const next = { ...gapDecisions, [key]: decision };
    setGapDecisions(next);
    saveGaps(localStorage, next);
  };
  useEffect(() => {
    setMonthSettings(loadMonths(localStorage, windowMonths));
  }, [period]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleSaveSettings = (nextSchedule: Schedule, nextMonth: MonthSettings, nextShowChart: boolean) => {
    handleShowChart(nextShowChart);
    setSchedule(nextSchedule);
    setMonthSettings(nextMonth);
    saveSchedule(localStorage, nextSchedule);
    // Each day is saved in its own month.
    for (const m of windowMonths) {
      saveMonth(localStorage, m, { holidays: nextMonth.holidays.filter((d) => d.startsWith(`${m}-`)), shifts: nextMonth.shifts.filter((x) => x.date.startsWith(`${m}-`)) });
    }
  };
  // Entries can touch months outside the window: their saved settings apply too (the modal edits the window).
  // Runs during render (also in the server prerender): browserStorage() is empty there.
  const otherMonths = (list: OvertimeEntry[]) => loadMonths(browserStorage(), list.map((e) => e.date.slice(0, 7)).filter((p) => !windowMonths.includes(p)));
  const settingsFor = (list: OvertimeEntry[]): MonthSettings => {
    const others = otherMonths(list);
    return { holidays: [...monthSettings.holidays, ...others.holidays], shifts: [...monthSettings.shifts, ...others.shifts] };
  };
  const month = useMemo(() => computeMonth(entries, schedule, settingsFor(entries), period, gapDecisions, chartRangeOf(entries, win)), [entries, schedule, monthSettings, period, gapDecisions, win.from, win.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const dayOvertime = (entry: OvertimeEntry) => dayOvertimeWith(entries, entry, schedule, settingsFor([...entries, entry]), gapDecisions);

  const overtimeData: OvertimeData = {
    ...formData,
    entries,
  };

  const existingDates = entries.map((entry) => entry.date);

  return (
    <main className="container mx-auto px-4 py-8 max-w-7xl">
      <Header
        formData={formData}
        onChange={setFormData}
        settings={<SettingsModal schedule={schedule} month={monthSettings} range={win} showChart={showChart} onSave={handleSaveSettings} />}
      />

      <OvertimeForm onAdd={handleAddEntry} existingDates={existingDates} dayOvertime={dayOvertime} />

      <Summary entries={entries} totals={month.totals} />

      <OvertimeList
        entries={entries}
        onRemove={handleRemoveEntry}
        onClearAll={handleClearAll}
        byEntry={month.byEntry}
        gaps={month.gaps}
        onGapChange={handleGapChange}
      />

      {showChart && <MonthChart chart={month.chart} />}

      <FileActions data={overtimeData} />

      <footer className="mt-12 text-center text-sm text-muted-foreground">
        <p>{t('systemCopyright')} {new Date().getFullYear()}</p>
      </footer>
    </main>
  );
}

export default function Home() {
  return (
    <LanguageProvider>
      <HomeContent />
    </LanguageProvider>
  );
}
