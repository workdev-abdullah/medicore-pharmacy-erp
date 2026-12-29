import { Router } from 'express';
import { createPharmacistSchema, createPrescriberSchema, verifyPrescriberSchema } from '@medicore/shared-validation';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AppError } from '../../shared/errors/AppError.js';
import { PatientModel } from './patient.model.js';
import { PharmacistModel } from './pharmacist.model.js';
import { PhysicalPrescriptionRecordModel } from './physicalPrescription.model.js';
import { PrescriberModel } from './prescriber.model.js';
import { PrescriptionRegisterModel, ScheduleH1RegisterModel, ScheduleXRegisterModel } from './registers.model.js';

export const complianceRouter = Router();

const escCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

function buildSupplyDateRange(from?: unknown, to?: unknown): Record<string, Date> | undefined {
  if (!from && !to) return undefined;
  const range: Record<string, Date> = {};
  if (from) range.$gte = new Date(String(from));
  if (to) range.$lte = new Date(String(to));
  return range;
}

complianceRouter.get('/patients', authenticate, requirePermission('prescriptions.view'), async (req, res, next) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId, status: 'ACTIVE' };
    if (search) {
      filter.$or = [
        { fullName: { $regex: search, $options: 'i' } },
        { patientCode: { $regex: search, $options: 'i' } },
        { phoneNormalized: { $regex: search, $options: 'i' } },
      ];
    }
    res.json({ success: true, data: await PatientModel.find(filter).sort({ createdAt: -1 }).limit(100).lean() });
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/prescribers', authenticate, async (req, res, next) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (search) {
      filter.$or = [
        { fullName: { $regex: search, $options: 'i' } },
        { registrationNumber: { $regex: search, $options: 'i' } },
        { specialty: { $regex: search, $options: 'i' } },
      ];
    }
    res.json({
      success: true,
      data: await PrescriberModel.find(filter).sort({ verificationStatus: 1, fullName: 1 }).limit(100).lean(),
    });
  } catch (err) {
    next(err);
  }
});

complianceRouter.post(
  '/prescribers',
  authenticate,
  requirePermission('prescribers.manage'),
  validateRequest({ body: createPrescriberSchema }),
  async (req, res, next) => {
    try {
      const prescriber = await PrescriberModel.create({
        ...req.body,
        organizationId: req.auth!.organizationId,
        verificationStatus: 'UNVERIFIED',
        auditHistory: [{ action: 'CREATED', actorUserId: req.auth!.userId, at: new Date() }],
        createdBy: req.auth!.userId,
      });
      res.status(201).json({ success: true, data: prescriber });
    } catch (err) {
      next(err);
    }
  },
);

complianceRouter.post(
  '/prescribers/:prescriberId/verify',
  authenticate,
  requirePermission('prescribers.manage'),
  validateRequest({ body: verifyPrescriberSchema }),
  async (req, res, next) => {
    try {
      const prescriber = await PrescriberModel.findOne({
        _id: req.params.prescriberId,
        organizationId: req.auth!.organizationId,
      });
      if (!prescriber) throw AppError.notFound('Prescriber not found');
      prescriber.verificationStatus = req.body.verificationStatus;
      if (req.body.registrationAuthority) prescriber.registrationAuthority = req.body.registrationAuthority;
      if (req.body.registrationNumber) prescriber.registrationNumber = req.body.registrationNumber;
      if (req.body.professionalAddress) prescriber.professionalAddress = req.body.professionalAddress;
      prescriber.verifiedBy = req.auth!.userId as any;
      prescriber.verifiedAt = new Date();
      prescriber.auditHistory.push({
        action: `VERIFICATION_${req.body.verificationStatus}`,
        actorUserId: req.auth!.userId as any,
        notes: req.body.notes,
        at: new Date(),
      });
      await prescriber.save();
      res.json({ success: true, data: prescriber });
    } catch (err) {
      next(err);
    }
  },
);

complianceRouter.get('/pharmacists', authenticate, async (req, res, next) => {
  try {
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (req.query.includeInactive !== 'true') filter.isActive = true;
    res.json({ success: true, data: await PharmacistModel.find(filter).sort({ fullLegalName: 1 }).lean() });
  } catch (err) {
    next(err);
  }
});

complianceRouter.post(
  '/pharmacists',
  authenticate,
  requirePermission('pharmacists.manage'),
  validateRequest({ body: createPharmacistSchema }),
  async (req, res, next) => {
    try {
      const pharmacist = await PharmacistModel.create({
        ...req.body,
        organizationId: req.auth!.organizationId,
        validUntil: req.body.validUntil ? new Date(req.body.validUntil) : undefined,
        auditHistory: [{ action: 'REGISTERED', actorUserId: req.auth!.userId, at: new Date() }],
        createdBy: req.auth!.userId,
      });
      res.status(201).json({ success: true, data: pharmacist });
    } catch (err) {
      next(err);
    }
  },
);

complianceRouter.patch('/pharmacists/:pharmacistId/status', authenticate, requirePermission('pharmacists.manage'), async (req, res, next) => {
  try {
    const ph = await PharmacistModel.findOne({ _id: req.params.pharmacistId, organizationId: req.auth!.organizationId });
    if (!ph) throw AppError.notFound('Pharmacist not found');
    ph.isActive = Boolean(req.body.isActive);
    ph.auditHistory.push({
      action: ph.isActive ? 'ACTIVATED' : 'DEACTIVATED',
      actorUserId: req.auth!.userId as any,
      at: new Date(),
    });
    await ph.save();
    res.json({ success: true, data: ph });
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/physical-prescriptions', authenticate, requireBranchAccess, requirePermission('prescriptions.view'), async (req, res, next) => {
  try {
    res.json({
      success: true,
      data: await PhysicalPrescriptionRecordModel.find({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
      })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    });
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/registers/prescription', authenticate, requireBranchAccess, requirePermission('registers.view'), async (req, res, next) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId, branchId: req.branchId };
    if (search) {
      filter.$or = [
        { serialNumber: { $regex: search, $options: 'i' } },
        { patientName: { $regex: search, $options: 'i' } },
        { prescriberName: { $regex: search, $options: 'i' } },
        { invoiceNumber: { $regex: search, $options: 'i' } },
        { drugName: { $regex: search, $options: 'i' } },
      ];
    }
    const range = buildSupplyDateRange(req.query.from, req.query.to);
    if (range) filter.supplyDate = range;

    const rows = await PrescriptionRegisterModel.find(filter).sort({ supplyDate: -1 }).limit(1000).lean();
    if (req.query.format === 'csv') {
      const header = 'SerialNo,SupplyDate,InvoiceNo,PrescriberName,PatientName,DrugDetails,PharmacistName,PharmacistRegNo';
      const lines = rows.map((r: any) => {
        const meds = Array.isArray(r.items)
          ? r.items.map((i: any) => `${i.drugName || i.productName || ''} x${i.quantitySupplied ?? i.quantity ?? ''}`).join('; ')
          : r.drugName || '';
        return [
          r.serialNumber,
          r.supplyDate ? new Date(r.supplyDate).toISOString() : '',
          r.invoiceNumber,
          r.prescriberName,
          r.patientName,
          meds,
          r.pharmacistName,
          r.pharmacistRegNo,
        ]
          .map(escCsv)
          .join(',');
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="prescription_register.csv"');
      res.send([header, ...lines].join('\n'));
      return;
    }
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/registers/h1', authenticate, requireBranchAccess, requirePermission('registers.view'), async (req, res, next) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId, branchId: req.branchId };
    if (search) {
      filter.$or = [
        { drugName: { $regex: search, $options: 'i' } },
        { patientName: { $regex: search, $options: 'i' } },
        { prescriberName: { $regex: search, $options: 'i' } },
        { invoiceNumber: { $regex: search, $options: 'i' } },
        { batchNumber: { $regex: search, $options: 'i' } },
      ];
    }
    const range = buildSupplyDateRange(req.query.from, req.query.to);
    if (range) filter.supplyDate = range;

    const rows = await ScheduleH1RegisterModel.find(filter).sort({ supplyDate: -1 }).limit(1000).lean();
    if (req.query.format === 'csv') {
      const header =
        'SerialNo,SupplyDate,InvoiceNo,PrescriberName,PrescriberAddress,PatientName,DrugName,Quantity,BatchNo,ExpiryDate,RetainUntil';
      const lines = rows.map((r: any) =>
        [
          r.serialNumber,
          r.supplyDate ? new Date(r.supplyDate).toISOString() : '',
          r.invoiceNumber,
          r.prescriberName,
          r.prescriberAddress,
          r.patientName,
          r.drugName,
          r.quantitySupplied,
          r.batchNumber,
          r.expiryDate ? new Date(r.expiryDate).toISOString().slice(0, 10) : '',
          r.retainUntil ? new Date(r.retainUntil).toISOString().slice(0, 10) : '',
        ]
          .map(escCsv)
          .join(','),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="schedule_h1_register.csv"');
      res.send([header, ...lines].join('\n'));
      return;
    }
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

complianceRouter.get('/registers/x', authenticate, requireBranchAccess, requirePermission('registers.view'), async (req, res, next) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId, branchId: req.branchId };
    if (search) {
      filter.$or = [
        { drugName: { $regex: search, $options: 'i' } },
        { patientName: { $regex: search, $options: 'i' } },
        { prescriberName: { $regex: search, $options: 'i' } },
        { invoiceNumber: { $regex: search, $options: 'i' } },
        { batchNumber: { $regex: search, $options: 'i' } },
      ];
    }
    const range = buildSupplyDateRange(req.query.from, req.query.to);
    if (range) filter.supplyDate = range;

    const rows = await ScheduleXRegisterModel.find(filter).sort({ supplyDate: -1 }).limit(1000).lean();
    if (req.query.format === 'csv') {
      const header =
        'SerialNo,SupplyDate,InvoiceNo,PrescriberName,PrescriberAddress,PatientName,DrugName,Quantity,BatchNo,ExpiryDate,RetainUntil';
      const lines = rows.map((r: any) =>
        [
          r.serialNumber,
          r.supplyDate ? new Date(r.supplyDate).toISOString() : '',
          r.invoiceNumber,
          r.prescriberName,
          r.prescriberAddress,
          r.patientName,
          r.drugName,
          r.quantitySupplied ?? r.quantity ?? '',
          r.batchNumber,
          r.expiryDate ? new Date(r.expiryDate).toISOString().slice(0, 10) : '',
          r.retainUntil ? new Date(r.retainUntil).toISOString().slice(0, 10) : '',
        ]
          .map(escCsv)
          .join(','),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="schedule_x_nrx_register.csv"');
      res.send([header, ...lines].join('\n'));
      return;
    }
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});