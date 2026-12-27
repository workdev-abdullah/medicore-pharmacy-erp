import { useQuery } from '@tanstack/react-query';
import { Stethoscope } from 'lucide-react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

export function DoctorAnalyticsPage() {
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);
  const { data } = useQuery({
    queryKey: ['doctor-analytics', branchId],
    queryFn: async () => (await apiClient.get('/analytics/doctors')).data.data,
    enabled: Boolean(branchId),
  });

  const sections = [
    { title: 'Verified Prescribers', list: data?.verifiedPrescribers ?? [], badge: 'bg-emerald-100 text-emerald-800' },
    { title: 'Unverified Prescribers (Pending Review)', list: data?.unverifiedPrescribers ?? [], badge: 'bg-amber-100 text-amber-800' },
    { title: 'Unknown Prescribers', list: data?.unknownPrescribers ?? [], badge: 'bg-slate-200 text-slate-700' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Stethoscope className="h-6 w-6 text-emerald-600" /> Doctor Dispensing Analytics
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          {data?.disclaimer || 'Aggregate pharmacy prescription dispensing analytics (excludes self-purchase sales).'}
        </p>
      </div>

      {sections.map((sec) => (
        <div key={sec.title} className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-800">{sec.title} ({sec.list.length})</h2>
          {sec.list.length === 0 ? (
            <p className="py-4 text-xs text-slate-400">No qualifying prescription dispensing events recorded.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="p-2.5">Doctor</th>
                    <th className="p-2.5">Reg No.</th>
                    <th className="p-2.5 text-right">Dispensing Events</th>
                    <th className="p-2.5 text-right">Unique Patients</th>
                    <th className="p-2.5 text-right">Repeat Patients</th>
                    <th className="p-2.5">Top Dispensed Medicines</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {sec.list.map((d: any) => (
                    <tr key={d.prescriberId || d.prescriberName}>
                      <td className="p-2.5 font-semibold">{d.prescriberName}</td>
                      <td className="p-2.5 text-xs text-slate-500">{d.prescriberRegNo || '—'}</td>
                      <td className="p-2.5 text-right font-bold">{d.dispensingEventCount}</td>
                      <td className="p-2.5 text-right">{d.uniquePatientCount}</td>
                      <td className="p-2.5 text-right font-semibold text-emerald-700">{d.repeatPatientCount}</td>
                      <td className="p-2.5 text-xs text-slate-600">
                        {(d.topMedicines ?? []).slice(0, 3).map((m: any) => `${m.medicineName} (${m.dispensingEvents})`).join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
