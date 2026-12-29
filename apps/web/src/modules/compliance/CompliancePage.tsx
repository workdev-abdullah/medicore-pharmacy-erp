import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Download, FileText, Printer, ShieldAlert, ShieldCheck, Stethoscope, UserCheck } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

type ComplianceTab = 'h1' | 'x' | 'rx' | 'doctors' | 'pharmacists' | 'rules';
type RegDatePreset = 'ALL' | '30D' | '90D' | '1Y' | 'CUSTOM';

function toInputDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function CompliancePage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);

  const [tab, setTab] = useState<ComplianceTab>('h1');
  const [regSearch, setRegSearch] = useState('');
  const [datePreset, setDatePreset] = useState<RegDatePreset>('ALL');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 90);
    return toInputDate(d);
  });
  const [customTo, setCustomTo] = useState(() => toInputDate(new Date()));

  const [docName, setDocName] = useState('');
  const [docAuth, setDocAuth] = useState('WBMC');
  const [docReg, setDocReg] = useState('');
  const [docAddr, setDocAddr] = useState('');

  const regParams = useMemo(() => {
    const params: Record<string, string> = {};
    if (regSearch.trim()) params.search = regSearch.trim();
    if (datePreset === 'ALL') return params;

    const now = new Date();
    const toDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    let fromDate: Date;

    if (datePreset === '30D') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
    } else if (datePreset === '90D') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 89, 0, 0, 0, 0);
    } else if (datePreset === '1Y') {
      fromDate = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate(), 0, 0, 0, 0);
    } else {
      if (customFrom) params.from = new Date(`${customFrom}T00:00:00`).toISOString();
      if (customTo) params.to = new Date(`${customTo}T23:59:59.999`).toISOString();
      return params;
    }

    params.from = fromDate.toISOString();
    params.to = toDate.toISOString();
    return params;
  }, [regSearch, datePreset, customFrom, customTo]);

  const { data: h1Rows = [], isLoading: loadingH1 } = useQuery({
    queryKey: ['h1-reg', branchId, regParams],
    queryFn: async () => (await apiClient.get('/compliance/registers/h1', { params: regParams })).data.data,
    enabled: Boolean(branchId) && tab === 'h1',
  });

  const { data: xRows = [], isLoading: loadingX } = useQuery({
    queryKey: ['x-reg', branchId, regParams],
    queryFn: async () => (await apiClient.get('/compliance/registers/x', { params: regParams })).data.data,
    enabled: Boolean(branchId) && tab === 'x',
  });

  const { data: rxRows = [], isLoading: loadingRx } = useQuery({
    queryKey: ['rx-reg', branchId, regParams],
    queryFn: async () => (await apiClient.get('/compliance/registers/prescription', { params: regParams })).data.data,
    enabled: Boolean(branchId) && tab === 'rx',
  });

  const { data: doctors = [] } = useQuery({
    queryKey: ['doctors'],
    queryFn: async () => (await apiClient.get('/compliance/prescribers')).data.data,
    enabled: tab === 'doctors',
  });

  const { data: pharmacists = [] } = useQuery({
    queryKey: ['pharmacists-all'],
    queryFn: async () => (await apiClient.get('/compliance/pharmacists?includeInactive=true')).data.data,
    enabled: tab === 'pharmacists',
  });

  const { data: rules = [] } = useQuery({
    queryKey: ['reg-rules'],
    queryFn: async () => (await apiClient.get('/regulatory/rules')).data.data,
    enabled: tab === 'rules',
  });

  const addDoctor = useMutation({
    mutationFn: () =>
      apiClient.post('/compliance/prescribers', {
        fullName: docName,
        registrationAuthority: docAuth,
        registrationNumber: docReg,
        professionalAddress: docAddr,
      }),
    onSuccess: () => {
      setDocName('');
      setDocReg('');
      setDocAddr('');
      qc.invalidateQueries({ queryKey: ['doctors'] });
    },
  });

  const verifyDoctor = useMutation({
    mutationFn: (id: string) => apiClient.post(`/compliance/prescribers/${id}/verify`, { verificationStatus: 'VERIFIED' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['doctors'] }),
  });

  async function downloadRegisterCsv(kind: 'h1' | 'x' | 'rx') {
    const endpoint =
      kind === 'h1'
        ? '/compliance/registers/h1'
        : kind === 'x'
          ? '/compliance/registers/x'
          : '/compliance/registers/prescription';
    const filename =
      kind === 'h1'
        ? `schedule_h1_register_${toInputDate(new Date())}.csv`
        : kind === 'x'
          ? `schedule_x_nrx_register_${toInputDate(new Date())}.csv`
          : `prescription_register_${toInputDate(new Date())}.csv`;

    const res = await apiClient.get(endpoint, {
      params: { ...regParams, format: 'csv' },
      responseType: 'blob',
    });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const isRegisterTab = tab === 'h1' || tab === 'x' || tab === 'rx';
  const activeRegisterRows: any[] = tab === 'h1' ? h1Rows : tab === 'x' ? xRows : rxRows;
  const activeRegisterLoading = tab === 'h1' ? loadingH1 : tab === 'x' ? loadingX : loadingRx;
  const activeRegisterTitle =
    tab === 'h1'
      ? 'Schedule H1 Statutory Register (3-Year Retention under Drugs & Cosmetics Rules)'
      : tab === 'x'
        ? 'Schedule X / NRX Controlled Drugs Register (2-Year Statutory Inspection)'
        : 'Prescription Dispensing Register (Rule 65)';

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          body * { visibility: hidden; }
          #compliance-print-root, #compliance-print-root * { visibility: visible; }
          #compliance-print-root {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            border: none !important;
            box-shadow: none !important;
            padding: 0 !important;
          }
          .no-print-reg { display: none !important; }
          .print-only-reg { display: block !important; }
        }
      `}</style>

      <div className="no-print-reg flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Doctors, Pharmacists &amp; Statutory Registers</h1>
          <p className="text-xs text-slate-500">
            Drug Inspector ready Schedule H1, Schedule X / NRX &amp; Prescription registers with Print &amp; CSV export.
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl border bg-white p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('h1')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'h1' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Schedule H1
          </button>
          <button
            type="button"
            onClick={() => setTab('x')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'x' ? 'bg-rose-600 text-white' : 'text-slate-600'}`}
          >
            Schedule X / NRX
          </button>
          <button
            type="button"
            onClick={() => setTab('rx')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'rx' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
          >
            Rx Register
          </button>
          <button
            type="button"
            onClick={() => setTab('doctors')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'doctors' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Doctor Master
          </button>
          <button
            type="button"
            onClick={() => setTab('pharmacists')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'pharmacists' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Pharmacists
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'rules' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            CDSCO 2026 Rules
          </button>
        </div>
      </div>

      {/* STATUTORY REGISTER TABS (H1, X/NRX, PRESCRIPTION) */}
      {isRegisterTab && (
        <div id="compliance-print-root" className="space-y-4 rounded-2xl border bg-white p-5">
          {/* Print-Only Header for Drug Inspector */}
          <div className="print-only-reg hidden border-b-2 border-slate-800 pb-3">
            <h2 className="text-base font-bold uppercase text-slate-900">{activeRegisterTitle}</h2>
            <p className="text-xs text-slate-600">
              Printed on: {new Date().toLocaleString('en-IN')} • Total Entries: {activeRegisterRows.length}
              {datePreset === 'CUSTOM' ? ` • Period: ${customFrom} to ${customTo}` : ` • Filter: ${datePreset}`}
            </p>
          </div>

          {/* Filter & Action Toolbar */}
          <div className="no-print-reg flex flex-col gap-3 border-b pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {tab === 'x' ? (
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                ) : (
                  <FileText className="h-4 w-4 text-emerald-600" />
                )}
                <h2 className="text-sm font-bold text-slate-900">
                  {activeRegisterTitle} ({activeRegisterRows.length})
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  disabled={activeRegisterRows.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Print Inspection Copy (A4)
                </button>
                <button
                  type="button"
                  onClick={() => downloadRegisterCsv(tab)}
                  disabled={activeRegisterRows.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                value={regSearch}
                onChange={(e) => setRegSearch(e.target.value)}
                placeholder="Search by drug, batch, patient, doctor, or invoice..."
                className="w-full rounded-lg border px-3 py-1.5 text-xs sm:w-80"
              />

              <div className="flex flex-wrap items-center gap-1.5">
                <Calendar className="mr-1 hidden h-3.5 w-3.5 text-slate-400 sm:block" />
                {(['30D', '90D', '1Y', 'ALL', 'CUSTOM'] as RegDatePreset[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setDatePreset(p)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      datePreset === p
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {p === 'ALL' ? 'All Time' : p === 'CUSTOM' ? 'Custom' : p}
                  </button>
                ))}
              </div>
            </div>

            {datePreset === 'CUSTOM' && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-2 font-medium text-slate-600">
                  From
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="rounded-lg border px-2 py-1 text-xs"
                  />
                </label>
                <label className="flex items-center gap-2 font-medium text-slate-600">
                  To
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="rounded-lg border px-2 py-1 text-xs"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Register Data Table */}
          <div className="overflow-x-auto">
            {tab === 'rx' ? (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="p-2">Serial</th>
                    <th className="p-2">Date / Invoice</th>
                    <th className="p-2">Prescriber</th>
                    <th className="p-2">Patient</th>
                    <th className="p-2">Dispensed Medicines</th>
                    <th className="p-2">Pharmacist</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {activeRegisterLoading ? (
                    <tr><td colSpan={6} className="p-6 text-center text-slate-400">Loading register...</td></tr>
                  ) : activeRegisterRows.length === 0 ? (
                    <tr><td colSpan={6} className="p-6 text-center text-slate-400">No prescription register entries found.</td></tr>
                  ) : (
                    activeRegisterRows.map((r: any) => (
                      <tr key={r._id}>
                        <td className="p-2 font-mono font-bold">{r.serialNumber || '—'}</td>
                        <td className="p-2">
                          <div>{r.supplyDate ? new Date(r.supplyDate).toLocaleDateString('en-IN') : '—'}</div>
                          <div className="font-mono text-[10px] text-slate-500">{r.invoiceNumber || ''}</div>
                        </td>
                        <td className="p-2 font-medium">{r.prescriberName || '—'}</td>
                        <td className="p-2">{r.patientName || '—'}</td>
                        <td className="p-2">
                          {Array.isArray(r.items)
                            ? r.items.map((i: any) => `${i.drugName || i.productName} (${i.quantitySupplied ?? i.quantity})`).join(', ')
                            : r.drugName || '—'}
                        </td>
                        <td className="p-2">
                          <div>{r.pharmacistName || '—'}</div>
                          {r.pharmacistRegNo && <div className="text-[10px] text-slate-500">Reg: {r.pharmacistRegNo}</div>}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="p-2">Serial</th>
                    <th className="p-2">Date / Invoice</th>
                    <th className="p-2">Prescriber &amp; Address</th>
                    <th className="p-2">Patient</th>
                    <th className="p-2">Drug, Batch &amp; Exp</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2">Retain Until</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {activeRegisterLoading ? (
                    <tr><td colSpan={7} className="p-6 text-center text-slate-400">Loading statutory register...</td></tr>
                  ) : activeRegisterRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-400">
                        No {tab === 'h1' ? 'Schedule H1' : 'Schedule X / NRX'} entries found for this filter.
                      </td>
                    </tr>
                  ) : (
                    activeRegisterRows.map((r: any) => (
                      <tr key={r._id}>
                        <td className="p-2 font-mono font-bold">{r.serialNumber || '—'}</td>
                        <td className="p-2">
                          <div>{r.supplyDate ? new Date(r.supplyDate).toLocaleDateString('en-IN') : '—'}</div>
                          <div className="font-mono text-[10px] text-slate-500">{r.invoiceNumber || ''}</div>
                        </td>
                        <td className="p-2">
                          <b>{r.prescriberName || '—'}</b>
                          {r.prescriberAddress && <div className="text-[11px] text-slate-500">{r.prescriberAddress}</div>}
                        </td>
                        <td className="p-2">{r.patientName || '—'}</td>
                        <td className="p-2">
                          <div className="font-semibold">{r.drugName || '—'}</div>
                          <div className="text-[10px] text-slate-500">
                            Batch: {r.batchNumber || '—'}
                            {r.expiryDate ? ` • Exp: ${new Date(r.expiryDate).toLocaleDateString('en-IN')}` : ''}
                          </div>
                        </td>
                        <td className="p-2 text-right font-bold">{r.quantitySupplied ?? r.quantity ?? '—'}</td>
                        <td className="p-2">{r.retainUntil ? new Date(r.retainUntil).toLocaleDateString('en-IN') : '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>

          {/* Print-Only Signature Footer for Drug Inspector */}
          <div className="print-only-reg mt-8 hidden border-t border-slate-400 pt-6 text-xs">
            <div className="flex justify-between">
              <div>
                <p className="font-semibold">Verified By (Registered Pharmacist)</p>
                <p className="mt-6 text-slate-500">Signature &amp; Reg. No. ________________________</p>
              </div>
              <div className="text-right">
                <p className="font-semibold">Inspecting Officer / Drug Inspector Remarks</p>
                <p className="mt-6 text-slate-500">Signature &amp; Seal ________________________</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'doctors' && (
        <div className="space-y-4">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              addDoctor.mutate();
            }}
            className="flex flex-wrap gap-2 rounded-xl border bg-white p-4"
          >
            <input
              required
              value={docName}
              onChange={(e) => setDocName(e.target.value)}
              placeholder="Doctor Full Name *"
              className="rounded-lg border px-3 py-1.5 text-sm"
            />
            <input
              value={docAuth}
              onChange={(e) => setDocAuth(e.target.value)}
              placeholder="Council (e.g. WBMC)"
              className="w-32 rounded-lg border px-3 py-1.5 text-sm"
            />
            <input
              value={docReg}
              onChange={(e) => setDocReg(e.target.value)}
              placeholder="Reg No."
              className="w-36 rounded-lg border px-3 py-1.5 text-sm"
            />
            <input
              value={docAddr}
              onChange={(e) => setDocAddr(e.target.value)}
              placeholder="Clinic/Hospital Address"
              className="flex-1 rounded-lg border px-3 py-1.5 text-sm"
            />
            <button className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white">Add Doctor</button>
          </form>
          <div className="rounded-2xl border bg-white p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <Stethoscope className="h-4 w-4 text-emerald-600" /> Doctor Master ({doctors.length})
            </h2>
            <div className="divide-y">
              {doctors.map((d: any) => (
                <div key={d._id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <b>{d.fullName}</b> {d.registrationNumber ? `(${d.registrationAuthority}: ${d.registrationNumber})` : ''}{' '}
                    <span className="text-xs text-slate-500">{d.professionalAddress}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        d.verificationStatus === 'VERIFIED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {d.verificationStatus}
                    </span>
                    {d.verificationStatus !== 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() => verifyDoctor.mutate(d._id)}
                        className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Verify
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'pharmacists' && (
        <div className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
            <UserCheck className="h-4 w-4 text-emerald-600" /> Registered Pharmacists ({pharmacists.length})
          </h2>
          <div className="divide-y">
            {pharmacists.map((ph: any) => (
              <div key={ph._id} className="flex justify-between py-2.5 text-sm">
                <div>
                  <b>{ph.fullLegalName}</b> — {ph.qualification}
                  <div className="text-xs text-slate-500">
                    {ph.statePharmacyCouncil} • Reg: {ph.registrationNumber}
                  </div>
                </div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                  {ph.isActive ? 'ACTIVE' : 'INACTIVE'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'rules' && (
        <div className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
            <ShieldCheck className="h-4 w-4 text-emerald-600" /> Versioned CDSCO Gazette Rules ({rules.length})
          </h2>
          <div className="divide-y">
            {rules.map((r: any) => (
              <div key={r._id} className="py-3 text-sm">
                <div className="flex justify-between">
                  <b>{r.title}</b>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold">{r.status}</span>
                </div>
                <p className="text-xs text-slate-600">{r.description}</p>
                <p className="text-[11px] text-slate-500">
                  Gazette: {r.gazetteNotificationRef} • Effective: {new Date(r.effectiveFrom).toLocaleDateString('en-IN')} •
                  Classification: {r.classification}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}