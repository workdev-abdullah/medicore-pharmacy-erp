import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import type { ApiResponse, LoginResponseData } from '@medicore/shared-types';
import { AdminLayout } from './layouts/AdminLayout';
import { DoctorAnalyticsPage } from './modules/analytics/DoctorAnalyticsPage';
import { ReportsPage } from './modules/analytics/ReportsPage';
import { LoginPage } from './modules/auth/LoginPage';
import { CompliancePage } from './modules/compliance/CompliancePage';
import { CustomersPage } from './modules/customers/CustomersPage';
import { DashboardPage } from './modules/dashboard/DashboardPage';
import { FinancePage } from './modules/finance/FinancePage';
import { InventoryPage } from './modules/inventory/InventoryPage';
import { OrdersPage } from './modules/orders/OrdersPage';
import { RetailPosPage } from './modules/pos/RetailPosPage';
import { PurchasesPage } from './modules/purchases/PurchasesPage';
import { SettingsPage } from './modules/settings/SettingsPage';
import { WholesalePosPage } from './modules/wholesale/WholesalePosPage';
import { apiClient } from './services/api';
import { clearCredentials, setCredentials } from './store/authSlice';

export function App() {
  const dispatch = useDispatch();
  useEffect(() => {
    apiClient.post<ApiResponse<LoginResponseData>>('/auth/refresh')
      .then((res) => {
        if (res.data.success && res.data.data) {
          dispatch(setCredentials({ accessToken: res.data.data.accessToken, user: res.data.data.user, branches: res.data.data.branches }));
        } else dispatch(clearCredentials());
      })
      .catch(() => dispatch(clearCredentials()));
  }, [dispatch]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<AdminLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/pos" element={<RetailPosPage />} />
          <Route path="/wholesale" element={<WholesalePosPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/inventory" element={<InventoryPage />} />
          <Route path="/purchases" element={<PurchasesPage />} />
          <Route path="/customers" element={<CustomersPage />} />
          <Route path="/compliance" element={<CompliancePage />} />
          <Route path="/finance" element={<FinancePage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/doctor-analytics" element={<DoctorAnalyticsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
