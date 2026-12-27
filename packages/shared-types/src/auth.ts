export type Permission =
  | 'sales.create'
  | 'sales.view'
  | 'sales.cancel'
  | 'sales.return'
  | 'sales.discount.override'
  | 'sales.price.override'
  | 'sales.handover'
  | 'wholesale.create'
  | 'wholesale.manage'
  | 'orders.manage'
  | 'prescriptions.view'
  | 'prescriptions.review'
  | 'prescribers.manage'
  | 'pharmacists.manage'
  | 'registers.view'
  | 'inventory.view'
  | 'inventory.adjust'
  | 'inventory.transfer'
  | 'inventory.quarantine.release'
  | 'inventory.dispose'
  | 'purchase.create'
  | 'purchase.view'
  | 'purchase.return'
  | 'finance.view'
  | 'finance.manage'
  | 'reports.view'
  | 'users.manage'
  | 'settings.manage';

export const ALL_PERMISSIONS: Permission[] = [
  'sales.create', 'sales.view', 'sales.cancel', 'sales.return',
  'sales.discount.override', 'sales.price.override', 'sales.handover',
  'wholesale.create', 'wholesale.manage', 'orders.manage',
  'prescriptions.view', 'prescriptions.review',
  'prescribers.manage', 'pharmacists.manage', 'registers.view',
  'inventory.view', 'inventory.adjust', 'inventory.transfer', 'inventory.quarantine.release', 'inventory.dispose',
  'purchase.create', 'purchase.view', 'purchase.return',
  'finance.view', 'finance.manage', 'reports.view',
  'users.manage', 'settings.manage',
];

export interface BranchSummary {
  id: string;
  name: string;
  code: string;
  stateCode: string;
  address?: string;
  phone?: string;
  gstin?: string;
  drugLicenseNos?: string[];
  wholesaleLicenseNos?: string[];
  hasScheduleXLicense?: boolean;
  hasNdpsAuthorization?: boolean;
  isActive: boolean;
}

export interface AuthUser {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  phone?: string;
  isOrgOwner: boolean;
  permissions: Permission[];
  allowedBranchIds: string[];
}

export interface LoginResponseData {
  accessToken: string;
  refreshToken?: string;
  user: AuthUser;
  branches: BranchSummary[];
}
