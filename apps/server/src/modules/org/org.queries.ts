import type { ClientSession } from 'mongoose';
import { BranchModel } from './branch.model.js';
import { OrganizationModel } from './organization.model.js';

export async function getActiveOrgAndBranch(
  organizationId: string,
  branchId: string,
  session?: ClientSession
) {
  const orgQ = OrganizationModel.findById(organizationId);
  const branchQ = BranchModel.findOne({ _id: branchId, organizationId, isActive: true });
  if (session) {
    orgQ.session(session);
    branchQ.session(session);
  }
  const [org, branch] = await Promise.all([orgQ.lean(), branchQ.lean()]);
  return { org, branch };
}

export async function findActiveBranchForTenant(organizationId: string, branchId: string) {
  return BranchModel.findOne({ _id: branchId, organizationId, isActive: true }).lean();
}

export async function listActiveBranchesForUser(organizationId: string, isOrgOwner: boolean, allowedBranchIds: string[]) {
  const filter = isOrgOwner
    ? { organizationId, isActive: true }
    : { organizationId, _id: { $in: allowedBranchIds }, isActive: true };
  return BranchModel.find(filter).sort({ name: 1 }).lean();
}

export async function listAllActiveBranchesForSystemJobs() {
  return BranchModel.find({ isActive: true }).select('_id organizationId code').lean();
}
