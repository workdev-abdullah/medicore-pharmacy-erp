import { Router } from 'express';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { getDoctorDispensingAnalytics } from './doctorAnalytics.service.js';
import {
  getCustomerIntelligenceReport,
  getGstSummaryReport,
  getInventoryAndProductReport,
  getPartiesAndPurchaseReport,
  getSalesAndProfitReport,
} from './reports.service.js';

export const analyticsRouter = Router();

analyticsRouter.get('/overview', authenticate, requireBranchAccess, requirePermission('reports.view'), async (req, res, next) => {
  try {
    res.json({
      success: true,
      data: await getSalesAndProfitReport({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
        from: req.query.from ? new Date(String(req.query.from)) : undefined,
        to: req.query.to ? new Date(String(req.query.to)) : undefined,
      }),
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/inventory', authenticate, requireBranchAccess, requirePermission('reports.view'), async (req, res, next) => {
  try {
    res.json({
      success: true,
      data: await getInventoryAndProductReport({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
      }),
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/customers', authenticate, requireBranchAccess, requirePermission('reports.view'), async (req, res, next) => {
  try {
    res.json({
      success: true,
      data: await getCustomerIntelligenceReport({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
        from: req.query.from ? new Date(String(req.query.from)) : undefined,
        to: req.query.to ? new Date(String(req.query.to)) : undefined,
      }),
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/parties', authenticate, requireBranchAccess, requirePermission('reports.view'), async (req, res, next) => {
  try {
    res.json({
      success: true,
      data: await getPartiesAndPurchaseReport({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
      }),
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/gst', authenticate, requireBranchAccess, requirePermission('reports.view'), async (req, res, next) => {
  try {
    res.json({
      success: true,
      data: await getGstSummaryReport({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
        from: req.query.from ? new Date(String(req.query.from)) : undefined,
        to: req.query.to ? new Date(String(req.query.to)) : undefined,
      }),
    });
  } catch (err) {
    next(err);
  }
});

analyticsRouter.get('/doctors', authenticate, requirePermission('reports.view'), async (req, res, next) => {
  try {
    const branchId = (req.query.branchId as string | undefined) || (req.headers['x-branch-id'] as string | undefined);
    res.json({
      success: true,
      data: await getDoctorDispensingAnalytics({
        organizationId: req.auth!.organizationId,
        branchId: branchId?.trim() || undefined,
        fromDate: req.query.from ? new Date(String(req.query.from)) : undefined,
        toDate: req.query.to ? new Date(String(req.query.to)) : undefined,
        granularity: (req.query.granularity as any) ?? 'monthly',
      }),
    });
  } catch (err) {
    next(err);
  }
});