import axios, { type InternalAxiosRequestConfig } from 'axios';
import { store } from '../store';
import { clearCredentials, setCredentials } from '../store/authSlice';

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]!) : null;
}

export const apiClient = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  const { accessToken, activeBranchId } = store.getState().auth;
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  if (activeBranchId) config.headers['X-Branch-Id'] = activeBranchId;
  const csrf = readCookie('medicore_csrf_token');
  if (csrf) config.headers['X-CSRF-Token'] = csrf;
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

apiClient.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retried?: boolean }) | undefined;
    if (!original || error.response?.status !== 401 || original._retried) {
      return Promise.reject(error);
    }

    const url = original.url ?? '';
    if (url.includes('/auth/login') || url.includes('/auth/refresh')) {
      return Promise.reject(error);
    }

    // Never auto-retry state-mutating financial/stock requests unless protected by a stable Idempotency-Key
    const method = (original.method ?? 'get').toLowerCase();
    const isSafeMethod = method === 'get' || method === 'head' || method === 'options';
    const hasIdempotencyKey = Boolean(original.headers?.['Idempotency-Key']);
    if (!isSafeMethod && !hasIdempotencyKey) {
      return Promise.reject(error);
    }

    original._retried = true;
    try {
      if (!refreshPromise) {
        refreshPromise = apiClient
          .post('/auth/refresh')
          .then((res) => {
            if (res.data?.success && res.data?.data) {
              store.dispatch(
                setCredentials({
                  accessToken: res.data.data.accessToken,
                  user: res.data.data.user,
                  branches: res.data.data.branches,
                })
              );
              return res.data.data.accessToken as string;
            }
            store.dispatch(clearCredentials());
            return null;
          })
          .catch(() => {
            store.dispatch(clearCredentials());
            return null;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      const newToken = await refreshPromise;
      if (!newToken) return Promise.reject(error);
      original.headers.Authorization = `Bearer ${newToken}`;
      return apiClient(original);
    } catch {
      return Promise.reject(error);
    }
  }
);
