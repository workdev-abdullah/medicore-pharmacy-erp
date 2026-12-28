import {
  Activity, BarChart3, Building2, FileCheck2, IndianRupee, LayoutDashboard, LogOut,
  Menu, Package, Settings, ShoppingBag, ShoppingCart, Stethoscope, Truck, Users, Warehouse, X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  if (!initialized) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading session...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  async function handleLogout() {
    try {
      await apiClient.post('/auth/logout');
    } finally {
      dispatch(clearCredentials());
      navigate('/login', { replace: true });
    }
  }

  const currentPage = navItems.find((item) => item.to === pathname)?.label ?? 'MEDICORE';

  const sidebarContent = (onNavigate?: () => void) => (
    <>
      <div className="mb-5 flex items-center justify-between px-2">
        <div className="flex items-center gap-2">
          <Activity className="h-6 w-6 text-emerald-400" />
          <span className="text-xl font-bold text-white">MEDICORE</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="mb-4 px-2">
        <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-400">
          <Building2 className="h-3.5 w-3.5" /> Active Branch
        </label>
        <select
          value={activeBranchId ?? ''}
          onChange={(e) => dispatch(setActiveBranch(e.target.value))}
          className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-medium text-white"
        >
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} ({b.code})
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto pr-0.5">
        {navItems.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            onClick={onNavigate}
            className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
              pathname === to
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{label}</span>
          </Link>
        ))}
      </nav>

      <div className="mt-3 border-t border-slate-800 pt-3">
        <p className="px-2 text-sm font-semibold text-white">{user.name}</p>
        <p className="mb-2.5 truncate px-2 text-xs text-slate-400">{user.email}</p>
        <button
          type="button"
          onClick={handleLogout}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-red-500/10 hover:text-red-400"
        >
          <LogOut className="h-4 w-4" /> Logout
        </button>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-hidden bg-slate-50">
      {/* Desktop fixed sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-900 p-4 text-slate-100 lg:sticky lg:top-0 lg:flex lg:h-screen">
        {sidebarContent()}
      </aside>

      {/* Mobile drawer (closed by default) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
          />
          <aside className="relative z-10 flex h-full w-[84vw] max-w-[320px] flex-col bg-slate-900 p-4 text-slate-100 shadow-2xl">
            {sidebarContent(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-3.5 py-2.5 backdrop-blur lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 active:scale-95"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-slate-900">{currentPage}</p>
              <p className="truncate text-xs text-slate-500">MEDICORE</p>
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 overflow-x-hidden p-3.5 text-[15px] sm:p-5 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}