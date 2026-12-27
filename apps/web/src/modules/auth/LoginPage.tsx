import { Activity } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import type { ApiResponse, LoginResponseData } from '@medicore/shared-types';
import { apiClient } from '../../services/api';
import { setCredentials } from '../../store/authSlice';

export function LoginPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiClient.post<ApiResponse<LoginResponseData>>('/auth/login', { email, password });
      if (res.data.success && res.data.data) {
        dispatch(setCredentials({ accessToken: res.data.data.accessToken, user: res.data.data.user, branches: res.data.data.branches }));
        navigate('/', { replace: true });
      }
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'Sign in failed');
    } finally { setLoading(false); }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <Activity className="h-7 w-7 text-emerald-600" />
          <div>
            <span className="block text-2xl font-bold leading-none text-slate-900">MEDICORE</span>
            <span className="text-xs text-slate-500">Pharmacy ERP • Retail POS • Wholesale B2B</span>
          </div>
        </div>
        <h1 className="text-lg font-semibold text-slate-900">Staff Sign In</h1>
        {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Staff Email" />
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Password" />
          <button type="submit" disabled={loading} className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
