import {
  Activity, BarChart3, Building2, FileCheck2, IndianRupee, LayoutDashboard, LogOut,
  Package, Settings, ShoppingBag, ShoppingCart, Stethoscope, Truck, Users, Warehouse,
} from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { apiClient } from '../services/api';
import type { RootState } from '../store';
import { clearCredentials, setActiveBranch } from '../store/authSlice';

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/pos', label: 'Retail POS', icon: ShoppingCart },
  { to: '/wholesale', label: 'Wholesale B2B', icon: Warehouse },
  { to: '/orders', label: 'Online Orders', icon: ShoppingBag },
  { to: '/inventory', label: 'Inventory & Catalog', icon: Package },
  { to: '/purchases', label: 'Purchases & Suppliers', icon: Truck },
  { to: '/customers', label: 'Customers & Buyers', icon: Users },
  { to: '/compliance', label: 'Doctors & H1 Register', icon: FileCheck2 },
  { to: '/finance', label: 'Finance & Register', icon: IndianRupee },
  { to: '/reports', label: 'Reports & BI', icon: BarChart3 },
  { to: '/doctor-analytics', label: 'Doctor Analytics', icon: Stethoscope },
  { to: '/settings', label: 'Licences & Settings', icon: Settings },
];

export function AdminLayout() {
  const { pathname } = useLocation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, branches, activeBranchId, initialized } = useSelector((s: RootState) => s.auth);

  if (!initialized) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading session...</div>;
  if (!user) return <Navigate to="/login" replace />;

  async function handleLogout() {
    try { await apiClient.post('/auth/logout'); } finally { dispatch(clearCredentials()); navigate('/login', { replace: true }); }
  }

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-900 p-4 text-slate-100">
        <div className="mb-5 flex items-center gap-2 px-2"><Activity className="h-6 w-6 text-emerald-400" /><span className="text-xl font-bold text-white">MEDICORE</span></div>
        <div className="mb-4 px-2">
          <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-400"><Building2 className="h-3.5 w-3.5" /> Active Branch</label>
          <select value={activeBranchId ?? ''} onChange={(e) => dispatch(setActiveBranch(e.target.value))} className="w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-white">
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}
          </select>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto">
          {navItems.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition ${pathname === to ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>
              <Icon className="h-4 w-4 shrink-0" />{label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-slate-800 pt-3">
          <p className="px-2 text-xs font-semibold text-white">{user.name}</p>
          <p className="mb-2 truncate px-2 text-[11px] text-slate-400">{user.email}</p>
          <button onClick={handleLogout} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-red-500/10 hover:text-red-400"><LogOut className="h-4 w-4" /> Logout</button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto p-6"><Outlet /></main>
    </div>
  );
}
