import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ShieldCheck, Stethoscope, UserCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

export function CompliancePage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);
  const [tab, setTab] = useState<'h1' | 'doctors' | 'pharmacists' | 'rules'>('h1');
  const [h1Search, setH1Search] = useState('');
  const [docName, setDocName] = useState('');
  const [docAuth, setDocAuth] = useState('WBMC');
  const [docReg, setDocReg] = useState('');
  const [docAddr, setDocAddr] = useState('');

  const { data: h1Rows = [] } = useQuery({
    queryKey: ['h1-reg', branchId, h1Search],
    queryFn: async () => (await apiClient.get(`/compliance/registers/h1?search=${encodeURIComponent(h1Search)}`)).data.data,
    enabled: Boolean(branchId) && tab === 'h1',
  });
  const { data: doctors = [] } = useQuery({ queryKey: ['doctors'], queryFn: async () => (await apiClient.get('/compliance/prescribers')).data.data, enabled: tab === 'doctors' });
  const { data: pharmacists = [] } = useQuery({ queryKey: ['pharmacists-all'], queryFn: async () => (await apiClient.get('/compliance/pharmacists?includeInactive=true')).data.data, enabled: tab === 'pharmacists' });
  const { data: rules = [] } = useQuery({ queryKey: ['reg-rules'], queryFn: async () => (await apiClient.get('/regulatory/rules')).data.data, enabled: tab === 'rules' });

  const addDoctor = useMutation({
    mutationFn: () => apiClient.post('/compliance/prescribers', { fullName: docName, registrationAuthority: docAuth, registrationNumber: docReg, professionalAddress: docAddr }),
    onSuccess: () => { setDocName(''); setDocReg(''); setDocAddr(''); qc.invalidateQueries({ queryKey: ['doctors'] }); },
  });

  const verifyDoctor = useMutation({
    mutationFn: (id: string) => apiClient.post(`/compliance/prescribers/${id}/verify`, { verificationStatus: 'VERIFIED' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['doctors'] }),
  });

  async function downloadH1Csv() {
    const res = await apiClient.get(`/compliance/registers/h1?format=csv&search=${encodeURIComponent(h1Search)}`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a'); a.href = url; a.download = 'schedule_h1_register.csv'; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Doctors, Pharmacists & Statutory Registers</h1>
        <div className="flex rounded-xl border bg-white p-1 text-xs font-semibold">
          <button onClick={() => setTab('h1')} className={`rounded-lg px-3 py-1.5 ${tab === 'h1' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}>Schedule H1 Register</button>
          <button onClick={() => setTab('doctors')} className={`rounded-lg px-3 py-1.5 ${tab === 'doctors' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}>Doctor Master</button>
          <button onClick={() => setTab('pharmacists')} className={`rounded-lg px-3 py-1.5 ${tab === 'pharmacists' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}>Pharmacists</button>
          <button onClick={() => setTab('rules')} className={`rounded-lg px-3 py-1.5 ${tab === 'rules' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}>CDSCO 2026 Rules</button>
        </div>
      </div>

      {tab === 'h1' && (
        <div className="space-y-4 rounded-2xl border bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input value={h1Search} onChange={(e) => setH1Search(e.target.value)} placeholder="Search H1 register by drug, patient, doctor, invoice..." className="w-72 rounded-lg border px-3 py-1.5 text-sm" />
            <button onClick={downloadH1Csv} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
              <Download className="h-3.5 w-3.5" /> Export H1 CSV (3-Year Inspection)
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr><th className="p-2">Serial</th><th className="p-2">Date</th><th className="p-2">Prescriber & Address</th><th className="p-2">Patient</th><th className="p-2">Drug & Batch</th><th className="p-2">Qty</th><th className="p-2">Retain Until</th></tr>
              </thead>
              <tbody className="divide-y">
                {h1Rows.map((r: any) => (
                  <tr key={r._id}>
                    <td className="p-2 font-mono font-bold">{r.serialNumber}</td>
                    <td className="p-2">{new Date(r.supplyDate).toLocaleDateString('en-IN')}</td>
                    <td className="p-2"><b>{r.prescriberName}</b><div className="text-slate-500">{r.prescriberAddress}</div></td>
                    <td className="p-2">{r.patientName}</td>
                    <td className="p-2">{r.drugName} ({r.batchNumber})</td>
                    <td className="p-2 font-bold">{r.quantitySupplied}</td>
                    <td className="p-2">{new Date(r.retainUntil).toLocaleDateString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'doctors' && (
        <div className="space-y-4">
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); addDoctor.mutate(); }} className="flex flex-wrap gap-2 rounded-xl border bg-white p-4">
            <input required value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="Doctor Full Name *" className="rounded-lg border px-3 py-1.5 text-sm" />
            <input value={docAuth} onChange={(e) => setDocAuth(e.target.value)} placeholder="Council (e.g. WBMC)" className="w-32 rounded-lg border px-3 py-1.5 text-sm" />
            <input value={docReg} onChange={(e) => setDocReg(e.target.value)} placeholder="Reg No." className="w-36 rounded-lg border px-3 py-1.5 text-sm" />
            <input value={docAddr} onChange={(e) => setDocAddr(e.target.value)} placeholder="Clinic/Hospital Address" className="flex-1 rounded-lg border px-3 py-1.5 text-sm" />
            <button className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white">Add Doctor</button>
          </form>
          <div className="rounded-2xl border bg-white p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><Stethoscope className="h-4 w-4 text-emerald-600" /> Doctor Master ({doctors.length})</h2>
            <div className="divide-y">
              {doctors.map((d: any) => (
                <div key={d._id} className="flex items-center justify-between py-2.5 text-sm">
                  <div><b>{d.fullName}</b> {d.registrationNumber ? `(${d.registrationAuthority}: ${d.registrationNumber})` : ''} <span className="text-xs text-slate-500">{d.professionalAddress}</span></div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${d.verificationStatus === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{d.verificationStatus}</span>
                    {d.verificationStatus !== 'VERIFIED' && <button onClick={() => verifyDoctor.mutate(d._id)} className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">Verify</button>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'pharmacists' && (
        <div className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><UserCheck className="h-4 w-4 text-emerald-600" /> Registered Pharmacists ({pharmacists.length})</h2>
          <div className="divide-y">
            {pharmacists.map((ph: any) => (
              <div key={ph._id} className="flex justify-between py-2.5 text-sm">
                <div><b>{ph.fullLegalName}</b> — {ph.qualification}<div className="text-xs text-slate-500">{ph.statePharmacyCouncil} • Reg: {ph.registrationNumber}</div></div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">{ph.isActive ? 'ACTIVE' : 'INACTIVE'}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'rules' && (
        <div className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Versioned CDSCO Gazette Rules ({rules.length})</h2>
          <div className="divide-y">
            {rules.map((r: any) => (
              <div key={r._id} className="py-3 text-sm">
                <div className="flex justify-between"><b>{r.title}</b><span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold">{r.status}</span></div>
                <p className="text-xs text-slate-600">{r.description}</p>
                <p className="text-[11px] text-slate-500">Gazette: {r.gazetteNotificationRef} • Effective: {new Date(r.effectiveFrom).toLocaleDateString('en-IN')} • Classification: {r.classification}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
