import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { AuthUser, BranchSummary } from '@medicore/shared-types';

interface AuthState {
  accessToken: string | null; user: AuthUser | null; branches: BranchSummary[];
  activeBranchId: string | null; initialized: boolean;
}
const initialState: AuthState = { accessToken: null, user: null, branches: [], activeBranchId: null, initialized: false };

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setCredentials(state, action: PayloadAction<{ accessToken: string; user: AuthUser; branches: BranchSummary[] }>) {
      state.accessToken = action.payload.accessToken;
      state.user = action.payload.user;
      state.branches = action.payload.branches;
      if (!state.activeBranchId || !action.payload.branches.some((b) => b.id === state.activeBranchId)) {
        state.activeBranchId = action.payload.branches[0]?.id ?? null;
      }
      state.initialized = true;
    },
    setActiveBranch(state, action: PayloadAction<string>) { state.activeBranchId = action.payload; },
    clearCredentials(state) { state.accessToken = null; state.user = null; state.branches = []; state.activeBranchId = null; state.initialized = true; },
  },
});

export const { setCredentials, setActiveBranch, clearCredentials } = authSlice.actions;
export default authSlice.reducer;
