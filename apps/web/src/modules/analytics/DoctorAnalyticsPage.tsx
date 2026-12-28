import { formatINR } from '@medicore/shared-utils';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar, ChevronDown, ChevronUp, Download, Pill, Search,
  ShieldAlert, Stethoscope, TrendingUp, Users,
} from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

type DatePreset = 'ALL' | 'TODAY' | '7D' | '30D' | 'MONTH' | 'CUSTOM';
type Granularity = 'monthly' | 'quarterly' | 'yearly';

function toInputDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function DoctorAnalyticsPage() {
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);
  const [preset, setPreset] = useState<DatePreset>('30D');
  const [granularity, setGranularity] = useState<Granularity>('monthly');
  const [search, setSearch] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toInputDate(d);
  });
  const [customTo, setCustomTo] = useState(() => toInputDate(new Date()));

  const queryParams = useMemo(() => {
    const params: Record<string, string> = { granularity };
    if (branchId) params.branchId = branchId;

    if (preset === 'ALL') return params;

    const now = new Date();
    let fromDate: Date;
    const toDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (preset === 'TODAY') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    } else if (preset === '7D') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
    } else if (preset === '30D') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
    } else if (preset === 'MONTH') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    } else {
      if (customFrom) params.from = new Date(`${customFrom}T00:00:00`).toISOString();
      if (customTo) params.to = new Date(`${customTo}T23:59:59.999`).toISOString();
      return params;
    }

    params.from = fromDate.toISOString();
    params.to = toDate.toISOString();
    return params;
  }, [branchId, preset, granularity, customFrom, customTo]);

  const { data, isLoading } = useQuery({
    queryKey: ['doctor-analytics', queryParams],
    queryFn: async () => (await apiClient.get('/analytics/doctors', { params: queryParams })).data.data,
    enabled: Boolean(branchId),
  });

  const summary = data?.summary ?? {};
  const overallTrend: any[] = data?.overallTrend ?? [];
  const topPrescribedMedicines: any[] = data?.topPrescribedMedicines ?? [];
  const maxTrendEvents = Math.max(1, ...overallTrend.map((t) => t.events ?? 0));

  const q = search.trim().toLowerCase();
  const filterList = (list: any[]) => {
    if (!q) return list;
    return list.filter((d) => {
      const nameMatch = String(d.prescriberName ?? '').toLowerCase().includes(q);
      const regMatch = String(d.prescriberRegNo ?? '').toLowerCase().includes(q);
      const medMatch = (d.topMedicines ?? []).some((m: any) =>
        String(m.medicineName ?? '').toLowerCase().includes(q),
      );
      return nameMatch || regMatch || medMatch;
    });
  };

  const sections = [
    {
      title: 'Verified Prescribers',
      list: filterList(data?.verifiedPrescribers ?? []),
      badge: 'bg-emerald-100 text-emerald-800',
    },
    {
      title: 'Unverified Prescribers (Pending Review)',
      list: filterList(data?.unverifiedPrescribers ?? []),
      badge: 'bg-amber-100 text-amber-800',
    },
    {
      title: 'Unknown Prescribers',
      list: filterList(data?.unknownPrescribers ?? []),
      badge: 'bg-slate-200 text-slate-700',
    },
  ];

  function handleExportCsv() {
    const allRows = [
      ...(data?.verifiedPrescribers ?? []),
      ...(data?.unverifiedPrescribers ?? []),
      ...(data?.unknownPrescribers ?? []),
    ].map((d: any) => [
      d.prescriberName,
      d.prescriberRegNo || '',
      d.verificationStatus,
      d.dispensingEventCount ?? 0,
      d.uniquePatientCount ?? 0,
      d.repeatPatientCount ?? 0,
      `${d.repeatRatePercent ?? 0}%`,
      ((d.totalDispensedValuePaise ?? 0) / 100).toFixed(2),
      ((d.avgDispensingValuePaise ?? 0) / 100).toFixed(2),
      d.scheduleH1Events ?? 0,
      d.controlledEvents ?? 0,
      (d.topMedicines ?? [])
        .slice(0, 5)
        .map((m: any) => `${m.medicineName} (${m.dispensingEvents})`)
        .join('; '),
    ]);

    downloadCsv(
      `medicore-doctor-analytics-${toInputDate(new Date())}.csv`,
      [
        'Doctor',
        'Reg No',
        'Status',
        'Dispensing Events',
        'Unique Patients',
        'Repeat Patients',
        'Repeat Rate',
        'Dispensed Value (INR)',
        'Avg Rx Value (INR)',
        'Schedule H1 Rx',
        'NRX/Controlled Rx',
        'Top Medicines',
      ],
      allRows,
    );
  }

  return (
    <div className="space-y-5">
      {/* Header + Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900 sm:text-2xl">
            <Stethoscope className="h-6 w-6 shrink-0 text-emerald-600" />
            Doctor Dispensing Analytics
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {data?.disclaimer || 'Aggregate pharmacy prescription dispensing analytics (excludes self-purchase sales).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={(summary.totalPrescribers ?? 0) === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {/* Filters Row */}
      <div className="flex flex-col gap-3 rounded-2xl border bg-white p-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="mr-1 hidden h-4 w-4 text-slate-400 sm:block" />
          {(['TODAY', '7D', '30D', 'MONTH', 'ALL', 'CUSTOM'] as DatePreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                preset === p
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {p === 'MONTH' ? 'This Month' : p === 'TODAY' ? 'Today' : p === 'ALL' ? 'All Time' : p === 'CUSTOM' ? 'Custom' : p}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search doctor, reg no, medicine..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <select
            value={granularity}
            onChange={(e) => setGranularity(e.target.value as Granularity)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="monthly">Monthly Trend</option>
            <option value="quarterly">Quarterly Trend</option>
            <option value="yearly">Yearly Trend</option>
          </select>
        </div>
      </div>

      {preset === 'CUSTOM' && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 text-xs">
          <label className="flex items-center gap-2 font-medium text-slate-600">
            From
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800"
            />
          </label>
          <label className="flex items-center gap-2 font-medium text-slate-600">
            To
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800"
            />
          </label>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-2xl border bg-white p-8 text-center text-xs text-slate-500">
          Loading doctor dispensing analytics...
        </div>
      ) : (
        <>
          {/* Summary KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs text-slate-500">Total Rx Dispensed</p>
              <p className="mt-1 text-lg font-bold text-slate-900">{summary.totalDispensingEvents ?? 0}</p>
              <p className="mt-1 text-[11px] text-slate-500">
                Active Doctors: {summary.totalPrescribers ?? 0} (Verified: {summary.verifiedCount ?? 0})
              </p>
            </div>

            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs text-slate-500">Total Rx Value</p>
              <p className="mt-1 text-lg font-bold text-emerald-700">
                {formatINR(summary.totalDispensedValuePaise ?? 0)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Avg Rx Bill: {formatINR(summary.avgDispensingValuePaise ?? 0)}
              </p>
            </div>

            <div className="rounded-xl border bg-white p-4">
              <p className="flex items-center gap-1 text-xs text-slate-500">
                <Users className="h-3.5 w-3.5 text-emerald-600" /> Repeat Patient Rate
              </p>
              <p className="mt-1 text-lg font-bold text-emerald-700">{summary.overallRepeatRatePercent ?? 0}%</p>
              <p className="mt-1 text-[11px] text-slate-500">
                Repeat: {summary.overallRepeatPatients ?? 0} / Unique: {summary.overallUniquePatients ?? 0}
              </p>
            </div>

            <div className="rounded-xl border bg-white p-4">
              <p className="flex items-center gap-1 text-xs text-slate-500">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-600" /> Schedule H1 &amp; NRX Events
              </p>
              <p className="mt-1 text-lg font-bold text-amber-700">
                {(summary.totalScheduleH1Events ?? 0) + (summary.totalControlledEvents ?? 0)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                H1: {summary.totalScheduleH1Events ?? 0} • NRX/Controlled: {summary.totalControlledEvents ?? 0}
              </p>
            </div>
          </div>

          {/* Trend + Top Prescribed Medicines */}
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border bg-white p-5">
              <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <TrendingUp className="h-4 w-4 text-emerald-600" /> Prescription Volume Trend ({granularity})
              </h2>
              {overallTrend.length === 0 ? (
                <p className="py-4 text-xs text-slate-400">No prescription trend data in selected range.</p>
              ) : (
                <div className="space-y-2">
                  {overallTrend.slice(-12).map((t) => (
                    <div key={t.period} className="flex items-center gap-2 text-xs">
                      <span className="w-16 shrink-0 font-semibold text-slate-600">{t.period}</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${Math.round(((t.events ?? 0) / maxTrendEvents) * 100)}%` }}
                        />
                      </div>
                      <span className="w-14 text-right font-semibold text-slate-800">{t.events} Rx</span>
                      <span className="w-24 text-right text-[11px] text-slate-500">{formatINR(t.valuePaise ?? 0)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border bg-white p-5">
              <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Pill className="h-4 w-4 text-emerald-600" /> Top Prescribed Medicines (Stock Demand)
              </h2>
              {topPrescribedMedicines.length === 0 ? (
                <p className="py-4 text-xs text-slate-400">No prescribed medicine data yet.</p>
              ) : (
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2">Medicine</th>
                        <th className="p-2 text-right">Rx Count</th>
                        <th className="p-2 text-right">Qty</th>
                        <th className="p-2 text-right">Doctors</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {topPrescribedMedicines.map((m) => (
                        <tr key={m.medicineName}>
                          <td className="p-2 font-medium text-slate-800">{m.medicineName}</td>
                          <td className="p-2 text-right font-semibold text-emerald-700">{m.dispensingEvents}</td>
                          <td className="p-2 text-right text-slate-600">{m.totalQty}</td>
                          <td className="p-2 text-right text-slate-500">{m.prescriberCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Prescriber Category Tables */}
          {sections.map((sec) => (
            <div key={sec.title} className="rounded-2xl border bg-white p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-800">
                  {sec.title} ({sec.list.length})
                </h2>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${sec.badge}`}>
                  {sec.list.length} {sec.list.length === 1 ? 'Doctor' : 'Doctors'}
                </span>
              </div>

              {sec.list.length === 0 ? (
                <p className="py-4 text-xs text-slate-400">No qualifying prescription dispensing events recorded.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2.5">Doctor</th>
                        <th className="p-2.5">Reg No.</th>
                        <th className="p-2.5 text-right">Rx Events</th>
                        <th className="p-2.5 text-right">Unique / Repeat</th>
                        <th className="p-2.5 text-right">Dispensed Value</th>
                        <th className="p-2.5 text-right">H1 / NRX</th>
                        <th className="p-2.5">Top Dispensed Medicines</th>
                        <th className="p-2.5 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {sec.list.map((d: any) => {
                        const rowKey = d.prescriberKey || d.prescriberId || d.prescriberName;
                        const isOpen = expandedKey === rowKey;
                        return (
                          <Fragment key={rowKey}>
                            <tr
                              onClick={() => setExpandedKey(isOpen ? null : rowKey)}
                              className="cursor-pointer hover:bg-slate-50"
                            >
                              <td className="p-2.5">
                                <div className="font-semibold text-slate-900">{d.prescriberName}</div>
                                {d.lastDispensedAt && (
                                  <div className="text-[10px] text-slate-400">
                                    Last Rx: {new Date(d.lastDispensedAt).toLocaleDateString('en-IN')}
                                  </div>
                                )}
                              </td>
                              <td className="p-2.5 text-slate-500">{d.prescriberRegNo || '—'}</td>
                              <td className="p-2.5 text-right font-bold text-slate-900">{d.dispensingEventCount}</td>
                              <td className="p-2.5 text-right">
                                <span>{d.uniquePatientCount}</span>
                                {' / '}
                                <span className="font-semibold text-emerald-700">{d.repeatPatientCount}</span>
                                <div className="text-[10px] text-slate-400">{d.repeatRatePercent ?? 0}% repeat</div>
                              </td>
                              <td className="p-2.5 text-right">
                                <div className="font-semibold text-emerald-700">
                                  {formatINR(d.totalDispensedValuePaise ?? 0)}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  Avg {formatINR(d.avgDispensingValuePaise ?? 0)}
                                </div>
                              </td>
                              <td className="p-2.5 text-right">
                                {(d.scheduleH1Events ?? 0) + (d.controlledEvents ?? 0) > 0 ? (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                    H1:{d.scheduleH1Events ?? 0} • NRX:{d.controlledEvents ?? 0}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">0</span>
                                )}
                              </td>
                              <td className="max-w-xs truncate p-2.5 text-slate-600">
                                {(d.topMedicines ?? [])
                                  .slice(0, 3)
                                  .map((m: any) => `${m.medicineName} (${m.dispensingEvents})`)
                                  .join(', ') || '—'}
                              </td>
                              <td className="p-2.5 text-right text-slate-400">
                                {isOpen ? <ChevronUp className="ml-auto h-4 w-4" /> : <ChevronDown className="ml-auto h-4 w-4" />}
                              </td>
                            </tr>

                            {isOpen && (
                              <tr className="bg-slate-50/80">
                                <td colSpan={8} className="p-4">
                                  <div className="grid gap-4 md:grid-cols-2">
                                    <div>
                                      <p className="mb-2 text-[11px] font-bold uppercase text-slate-500">
                                        Top 10 Medicines Prescribed
                                      </p>
                                      <div className="space-y-1">
                                        {(d.topMedicines ?? []).map((m: any) => (
                                          <div
                                            key={m.medicineName}
                                            className="flex justify-between rounded bg-white px-2.5 py-1 text-xs"
                                          >
                                            <span className="font-medium text-slate-800">{m.medicineName}</span>
                                            <span className="text-slate-600">
                                              {m.dispensingEvents} Rx • Qty {m.totalQty ?? '-'}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>

                                    <div>
                                      <p className="mb-2 text-[11px] font-bold uppercase text-slate-500">
                                        Period-wise Trend ({granularity})
                                      </p>
                                      <div className="space-y-1">
                                        {(d.trendDetails ?? []).length === 0 ? (
                                          <p className="text-xs text-slate-400">No trend data.</p>
                                        ) : (
                                          (d.trendDetails ?? []).map((pt: any) => (
                                            <div
                                              key={pt.period}
                                              className="flex justify-between rounded bg-white px-2.5 py-1 text-xs"
                                            >
                                              <span className="font-medium text-slate-700">{pt.period}</span>
                                              <span>
                                                <b>{pt.events}</b> Rx • {formatINR(pt.valuePaise ?? 0)}
                                              </span>
                                            </div>
                                          ))
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}