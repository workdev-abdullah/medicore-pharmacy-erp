import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Pencil,
  Plus,
  Save,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

function parseLicenceList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

export function SettingsPage() {
  const qc = useQueryClient();
  const user = useSelector((s: RootState) => s.auth.user);
  const canManage = Boolean(user?.isOrgOwner || user?.permissions.includes('settings.manage'));

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Organization form state
  const [orgName, setOrgName] = useState('');
  const [orgLegalName, setOrgLegalName] = useState('');
  const [orgGstin, setOrgGstin] = useState('');
  const [isCompositionScheme, setIsCompositionScheme] = useState(false);

  // Edit existing branch state
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [bName, setBName] = useState('');
  const [bAddress, setBAddress] = useState('');
  const [bPhone, setBPhone] = useState('');
  const [bGstin, setBGstin] = useState('');
  const [bStateCode, setBStateCode] = useState('19');
  const [bRetailLic, setBRetailLic] = useState('');
  const [bWholesaleLic, setBWholesaleLic] = useState('');
  const [bHasSchX, setBHasSchX] = useState(false);
  const [bSchXLic, setBSchXLic] = useState('');
  const [bHasNdps, setBHasNdps] = useState(false);
  const [bNdpsLic, setBNdpsLic] = useState('');

  // Add new branch toggle & state
  const [showNewBranch, setShowNewBranch] = useState(false);
  const [nbName, setNbName] = useState('');
  const [nbCode, setNbCode] = useState('');
  const [nbPrefix, setNbPrefix] = useState('');
  const [nbStateCode, setNbStateCode] = useState('19');
  const [nbAddress, setNbAddress] = useState('');
  const [nbPhone, setNbPhone] = useState('');
  const [nbGstin, setNbGstin] = useState('');
  const [nbRetailLic, setNbRetailLic] = useState('');
  const [nbWholesaleLic, setNbWholesaleLic] = useState('');

  const { data: org } = useQuery({
    queryKey: ['org-current'],
    queryFn: async () => (await apiClient.get('/org/current')).data.data,
  });
  const { data: branches = [] } = useQuery({
    queryKey: ['org-branches'],
    queryFn: async () => (await apiClient.get('/org/branches')).data.data,
  });
  const { data: users = [] } = useQuery({
    queryKey: ['org-users'],
    queryFn: async () => (await apiClient.get('/users')).data.data,
  });
  const { data: logs = [] } = useQuery({
    queryKey: ['audit-logs'],
    queryFn: async () => (await apiClient.get('/org/audit-logs')).data.data,
    enabled: canManage,
  });

  useEffect(() => {
    if (org) {
      setOrgName(org.name ?? '');
      setOrgLegalName(org.legalName ?? '');
      setOrgGstin(org.gstin ?? '');
      setIsCompositionScheme(Boolean(org.isCompositionScheme));
    }
  }, [org]);

  function startEditBranch(b: any) {
    setErrorMsg(null);
    setSuccessMsg(null);
    setEditingBranchId(b._id);
    setBName(b.name ?? '');
    setBAddress(b.address ?? '');
    setBPhone(b.phone ?? '');
    setBGstin(b.gstin ?? '');
    setBStateCode(b.stateCode ?? '19');
    setBRetailLic((b.drugLicenseNos ?? []).join(', '));
    setBWholesaleLic((b.wholesaleLicenseNos ?? []).join(', '));
    setBHasSchX(Boolean(b.hasScheduleXLicense));
    setBSchXLic(b.scheduleXLicenseNo ?? '');
    setBHasNdps(Boolean(b.hasNdpsAuthorization));
    setBNdpsLic(b.ndpsLicenseNo ?? '');
  }

  const saveOrg = useMutation({
    mutationFn: async () => {
      if (orgName.trim().length < 2 || orgLegalName.trim().length < 2) {
        throw new Error('Pharmacy Name and Legal Name must be at least 2 characters.');
      }
      return (
        await apiClient.patch('/org/current', {
          name: orgName.trim(),
          legalName: orgLegalName.trim(),
          gstin: orgGstin.trim().toUpperCase(),
          isCompositionScheme,
        })
      ).data.data;
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg('Pharmacy identity & invoice header saved! All new invoices will print these details.');
      qc.invalidateQueries({ queryKey: ['org-current'] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to update organization');
    },
  });

  const saveBranch = useMutation({
    mutationFn: async () => {
      if (!editingBranchId) return;
      if (bName.trim().length < 2) throw new Error('Branch name is required.');
      return (
        await apiClient.patch(`/org/branches/${editingBranchId}`, {
          name: bName.trim(),
          address: bAddress.trim(),
          phone: bPhone.trim(),
          gstin: bGstin.trim().toUpperCase(),
          stateCode: bStateCode.trim() || '19',
          drugLicenseNos: parseLicenceList(bRetailLic),
          wholesaleLicenseNos: parseLicenceList(bWholesaleLic),
          hasScheduleXLicense: bHasSchX,
          scheduleXLicenseNo: bSchXLic.trim().toUpperCase(),
          hasNdpsAuthorization: bHasNdps,
          ndpsLicenseNo: bNdpsLic.trim().toUpperCase(),
        })
      ).data.data;
    },
    onSuccess: (updated) => {
      setErrorMsg(null);
      setSuccessMsg(`Updated branch "${updated.name}" (${updated.code}) & Drug Licences!`);
      setEditingBranchId(null);
      qc.invalidateQueries({ queryKey: ['org-branches'] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to update branch');
    },
  });

  const createBranch = useMutation({
    mutationFn: async () => {
      const code = nbCode.trim().toUpperCase();
      if (!/^[A-Z0-9]{2,10}$/.test(code)) {
        throw new Error('Branch Code must be 2–10 uppercase letters/numbers (e.g. KOL03).');
      }
      return (
        await apiClient.post('/org/branches', {
          name: nbName.trim(),
          code,
          invoicePrefix: (nbPrefix.trim() || code).toUpperCase(),
          stateCode: nbStateCode.trim() || '19',
          ...(nbAddress.trim() ? { address: nbAddress.trim() } : {}),
          ...(nbPhone.trim() ? { phone: nbPhone.trim() } : {}),
          gstin: nbGstin.trim().toUpperCase(),
          drugLicenseNos: parseLicenceList(nbRetailLic),
          wholesaleLicenseNos: parseLicenceList(nbWholesaleLic),
          hasScheduleXLicense: false,
          hasNdpsAuthorization: false,
        })
      ).data.data;
    },
    onSuccess: (created) => {
      setErrorMsg(null);
      setSuccessMsg(`Created new branch "${created.name}" (${created.code}). Re-login to switch into it.`);
      setShowNewBranch(false);
      setNbName('');
      setNbCode('');
      setNbPrefix('');
      setNbAddress('');
      setNbPhone('');
      setNbGstin('');
      setNbRetailLic('');
      setNbWholesaleLic('');
      qc.invalidateQueries({ queryKey: ['org-branches'] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to create branch');
    },
  });

  function onOrgSubmit(e: FormEvent) {
    e.preventDefault();
    saveOrg.mutate();
  }

  function onBranchEditSubmit(e: FormEvent) {
    e.preventDefault();
    saveBranch.mutate();
  }

  function onNewBranchSubmit(e: FormEvent) {
    e.preventDefault();
    createBranch.mutate();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Settings className="h-6 w-6 text-emerald-600" /> Pharmacy Identity, Licences & Settings
          </h1>
          <p className="text-xs text-slate-500">
            Update real pharmacy legal name, GSTIN, phone, address, and Form 20/21 & 20B/21B Drug Licences printed on invoices.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowNewBranch((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" /> {showNewBranch ? 'Close New Branch' : 'Add Branch'}
          </button>
        )}
      </div>

      {!canManage && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
          View-only mode: Only Organization Owner or users with <code>settings.manage</code> permission can edit licences.
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* 1. Organization / Pharmacy Identity Form */}
      <form onSubmit={onOrgSubmit} className="space-y-4 rounded-2xl border bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Building2 className="h-4 w-4 text-emerald-600" /> Organization & Invoice Header Details
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Display / Brand Name *</label>
            <input
              required
              disabled={!canManage}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              placeholder="e.g. Najmul Medical Hall"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Legal Business Name (Printed on Bill) *</label>
            <input
              required
              disabled={!canManage}
              value={orgLegalName}
              onChange={(e) => setOrgLegalName(e.target.value)}
              placeholder="e.g. Najmul Pharmacy & Distributors"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Organization GSTIN (15-char, optional)</label>
            <input
              disabled={!canManage}
              value={orgGstin}
              onChange={(e) => setOrgGstin(e.target.value.toUpperCase())}
              placeholder="e.g. 19ABCDE1234F1Z5"
              maxLength={15}
              className="mt-1 w-full rounded-lg border px-3 py-1.5 font-mono text-sm uppercase disabled:bg-slate-50"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={isCompositionScheme}
              onChange={(e) => setIsCompositionScheme(e.target.checked)}
            />
            <span>Registered under GST Composition Scheme (prints Bill of Supply instead of Tax Invoice)</span>
          </label>
          {canManage && (
            <button
              type="submit"
              disabled={saveOrg.isPending}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {saveOrg.isPending ? 'Saving...' : 'Save Organization Info'}
            </button>
          )}
        </div>
      </form>

      {/* Optional Add New Branch Form */}
      {showNewBranch && canManage && (
        <form onSubmit={onNewBranchSubmit} className="space-y-4 rounded-2xl border border-emerald-300 bg-emerald-50/40 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-emerald-950">Create New Pharmacy Branch</h2>
            <button type="button" onClick={() => setShowNewBranch(false)} className="text-slate-500 hover:text-slate-800">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Branch Name *</label>
              <input required value={nbName} onChange={(e) => setNbName(e.target.value)} placeholder="e.g. Barasat Retail Counter" className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Branch Code * (A-Z / 0-9)</label>
              <input required value={nbCode} onChange={(e) => setNbCode(e.target.value.toUpperCase())} placeholder="e.g. KOL03" maxLength={10} className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm uppercase" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Invoice Prefix</label>
              <input value={nbPrefix} onChange={(e) => setNbPrefix(e.target.value.toUpperCase())} placeholder="Same as Code if blank" maxLength={10} className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm uppercase" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">GST State Code (WB = 19)</label>
              <input required value={nbStateCode} onChange={(e) => setNbStateCode(e.target.value)} maxLength={2} className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700">Shop Address</label>
              <input value={nbAddress} onChange={(e) => setNbAddress(e.target.value)} placeholder="Full shop address printed on invoice" className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Phone</label>
              <input value={nbPhone} onChange={(e) => setNbPhone(e.target.value)} placeholder="+91-98XXXXXXXX" className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Branch GSTIN</label>
              <input value={nbGstin} onChange={(e) => setNbGstin(e.target.value.toUpperCase())} placeholder="Optional 15-char GSTIN" maxLength={15} className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 font-mono text-sm uppercase" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700">Retail Drug Licences (comma separated)</label>
              <input value={nbRetailLic} onChange={(e) => setNbRetailLic(e.target.value)} placeholder="e.g. WB/KOL/20/12345, WB/KOL/21/12345" className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700">Wholesale Drug Licences (comma separated)</label>
              <input value={nbWholesaleLic} onChange={(e) => setNbWholesaleLic(e.target.value)} placeholder="e.g. WB/KOL/20B/12345, WB/KOL/21B/12345" className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm" />
            </div>
          </div>
          <button type="submit" disabled={createBranch.isPending} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">
            {createBranch.isPending ? 'Creating...' : 'Create Branch'}
          </button>
        </form>
      )}

      {/* 2. Branches & Drug Licences List + Inline Editor */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 rounded-2xl border bg-white p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-emerald-600" /> Branches & Drug Licence Configuration ({branches.length})
          </h2>

          {branches.map((b: any) => {
            const isEditing = editingBranchId === b._id;
            const hasPlaceholderLic = (b.drugLicenseNos ?? []).some((l: string) => l.startsWith('CONFIGURE-'));
            return (
              <div key={b._id} className="rounded-xl border border-slate-200 p-4 text-xs">
                {!isEditing ? (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {b.name} <span className="font-mono text-xs text-slate-500">({b.code})</span>
                        </p>
                        <p className="text-slate-600">
                          {b.address || 'No address set'} {b.phone ? `• Tel: ${b.phone}` : ''}
                        </p>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => startEditBranch(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit Licences & Info
                        </button>
                      )}
                    </div>

                    {hasPlaceholderLic && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900">
                        Placeholder licence detected (CONFIGURE-FORM-20/21). Click &quot;Edit Licences &amp; Info&quot; to enter your real Form 20/21 licence numbers.
                      </div>
                    )}

                    <div className="grid gap-1 pt-1 sm:grid-cols-2">
                      <p>
                        <span className="font-semibold text-slate-700">GSTIN:</span>{' '}
                        <span className="font-mono">{b.gstin || 'Unregistered'}</span> (State: {b.stateCode || '19'})
                      </p>
                      <p>
                        <span className="font-semibold text-slate-700">Invoice Prefix:</span>{' '}
                        <span className="font-mono">{b.invoicePrefix || b.code}</span>
                      </p>
                      <p className="sm:col-span-2">
                        <span className="font-semibold text-slate-700">Retail Lic (Form 20/21):</span>{' '}
                        {(b.drugLicenseNos ?? []).join(', ') || 'Not set'}
                      </p>
                      <p className="sm:col-span-2">
                        <span className="font-semibold text-slate-700">Wholesale Lic (Form 20B/21B):</span>{' '}
                        {(b.wholesaleLicenseNos ?? []).join(', ') || 'Not set'}
                      </p>
                      <p className="text-slate-500 sm:col-span-2">
                        Schedule X: {b.hasScheduleXLicense ? `Enabled (${b.scheduleXLicenseNo || 'Active'})` : 'Blocked by Default'} •
                        NDPS: {b.hasNdpsAuthorization ? `Enabled (${b.ndpsLicenseNo || 'Active'})` : 'Blocked by Default'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={onBranchEditSubmit} className="space-y-3">
                    <div className="flex items-center justify-between border-b pb-2">
                      <span className="text-sm font-bold text-emerald-900">Editing Branch: {b.code}</span>
                      <button
                        type="button"
                        onClick={() => setEditingBranchId(null)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">Branch Name *</label>
                        <input required value={bName} onChange={(e) => setBName(e.target.value)} className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm" />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">Phone Number</label>
                        <input value={bPhone} onChange={(e) => setBPhone(e.target.value)} placeholder="+91-98XXXXXXXX" className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm" />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600">Full Shop Address (Printed on Bill)</label>
                        <input value={bAddress} onChange={(e) => setBAddress(e.target.value)} placeholder="Street, Area, City, PIN, West Bengal" className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm" />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">Branch GSTIN</label>
                        <input value={bGstin} onChange={(e) => setBGstin(e.target.value.toUpperCase())} placeholder="19ABCDE1234F1Z5" maxLength={15} className="mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-sm uppercase" />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">GST State Code (West Bengal = 19)</label>
                        <input value={bStateCode} onChange={(e) => setBStateCode(e.target.value)} maxLength={2} className="mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-sm" />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Retail Drug Licences — Form 20 &amp; Form 21 (comma separated)
                        </label>
                        <input
                          value={bRetailLic}
                          onChange={(e) => setBRetailLic(e.target.value)}
                          placeholder="e.g. WB/KOL/20/012345, WB/KOL/21/012345"
                          className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Wholesale Drug Licences — Form 20B &amp; Form 21B (comma separated)
                        </label>
                        <input
                          value={bWholesaleLic}
                          onChange={(e) => setBWholesaleLic(e.target.value)}
                          placeholder="e.g. WB/KOL/20B/012345, WB/KOL/21B/012345"
                          className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 rounded-xl border bg-slate-50 p-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                          <input type="checkbox" checked={bHasSchX} onChange={(e) => setBHasSchX(e.target.checked)} />
                          <span>Has Schedule X Licence (Form 20F/20G)</span>
                        </label>
                        {bHasSchX && (
                          <input
                            value={bSchXLic}
                            onChange={(e) => setBSchXLic(e.target.value)}
                            placeholder="Schedule X Licence No."
                            className="w-full rounded border bg-white px-2 py-1 text-xs uppercase"
                          />
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                          <input type="checkbox" checked={bHasNdps} onChange={(e) => setBHasNdps(e.target.checked)} />
                          <span>Has NDPS Authorization</span>
                        </label>
                        {bHasNdps && (
                          <input
                            value={bNdpsLic}
                            onChange={(e) => setBNdpsLic(e.target.value)}
                            placeholder="NDPS Authorization No."
                            className="w-full rounded border bg-white px-2 py-1 text-xs uppercase"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={saveBranch.isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" /> {saveBranch.isPending ? 'Saving...' : 'Save Branch Changes'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBranchId(null)}
                        className="rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>

        {/* 3. Staff & Roles */}
        <div className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
            <Users className="h-4 w-4 text-emerald-600" /> Staff & Roles ({users.length})
          </h2>
          <div className="divide-y">
            {users.map((u: any) => (
              <div key={u._id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-900">{u.name}</p>
                  <p className="truncate text-slate-500">{u.email}</p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                  {u.isOrgOwner ? 'ORG OWNER' : (u.roleIds ?? []).map((r: any) => r.name).join(', ')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4. Audit Trail */}
      {canManage && (
        <div className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 text-sm font-bold text-slate-900">Recent Audit Trail ({logs.length})</h2>
          <div className="max-h-72 divide-y overflow-y-auto text-xs">
            {logs.map((l: any) => (
              <div key={l._id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  <b>{l.action}</b> • {l.targetType} ({l.targetId})
                </span>
                <span className="text-slate-400">{new Date(l.createdAt).toLocaleString('en-IN')}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}