import type { ClientSession, Types } from 'mongoose';
import type { Permission } from '@medicore/shared-types';
import { normalizePhoneNumber } from '@medicore/shared-utils';
import { recordAuditLog } from '../../shared/auditLog.js';
import { AppError } from '../../shared/errors/AppError.js';
import { PatientModel } from './patient.model.js';
import { PharmacistModel } from './pharmacist.model.js';
import { PhysicalPrescriptionRecordModel } from './physicalPrescription.model.js';
import { PrescriberModel } from './prescriber.model.js';
import { PrescriptionRegisterModel, ScheduleH1RegisterModel, allocateRegisterSerial } from './registers.model.js';

export async function resolveOrCreatePrescriber(params: {
  organizationId: string; prescriberId?: string;
  draft?: { fullName: string; registrationAuthority?: string; registrationNumber?: string; professionalAddress?: string; };
  userId: string; session: ClientSession;
}) {
  if (params.prescriberId) {
    const existing = await PrescriberModel.findOne({ _id: params.prescriberId, organizationId: params.organizationId }).session(params.session);
    if (!existing) throw AppError.notFound('Doctor / Prescriber not found');
    if (params.draft?.professionalAddress && !existing.professionalAddress) {
      existing.professionalAddress = params.draft.professionalAddress.trim();
      await existing.save({ session: params.session });
    }
    return existing;
  }
  if (!params.draft?.fullName) throw AppError.badRequest('Doctor name from the physical prescription is required');

  const authority = params.draft.registrationAuthority?.trim().toUpperCase();
  const regNo = params.draft.registrationNumber?.trim().toUpperCase();
  if (authority && regNo) {
    const matched = await PrescriberModel.findOne({ organizationId: params.organizationId, registrationAuthority: authority, registrationNumber: regNo }).session(params.session);
    if (matched) return matched;
  }

  const [created] = await PrescriberModel.create([{
    organizationId: params.organizationId, fullName: params.draft.fullName.trim(),
    ...(authority ? { registrationAuthority: authority } : {}),
    ...(regNo ? { registrationNumber: regNo } : {}),
    ...(params.draft.professionalAddress ? { professionalAddress: params.draft.professionalAddress.trim() } : {}),
    verificationStatus: 'UNVERIFIED',
    auditHistory: [{ action: 'CREATED_FROM_PHYSICAL_RX_UNVERIFIED', actorUserId: params.userId as any, at: new Date() }],
    createdBy: params.userId,
  }], { session: params.session });
  return created!;
}

export async function resolveOrCreatePatient(params: {
  organizationId: string; patientId?: string; fullName: string; phone?: string;
  addressFromPrescription?: string; identitySource: 'SELF_PURCHASE' | 'PRESCRIPTION' | 'STAFF_VERIFIED';
  userId: string; session: ClientSession;
}) {
  if (params.patientId) {
    const existing = await PatientModel.findOne({ _id: params.patientId, organizationId: params.organizationId, status: 'ACTIVE' }).session(params.session);
    if (!existing) throw AppError.notFound('Patient not found');
    return existing;
  }
  const phoneNormalized = params.phone ? normalizePhoneNumber(params.phone) : undefined;
  const trimmedName = params.fullName.trim();
  if (phoneNormalized) {
    const exact = await PatientModel.findOne({
      organizationId: params.organizationId, phoneNormalized, status: 'ACTIVE',
      fullName: { $regex: `^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
    }).session(params.session);
    if (exact) return exact;
  }
  const [created] = await PatientModel.create([{
    organizationId: params.organizationId, fullName: trimmedName,
    ...(phoneNormalized ? { phoneNormalized } : {}),
    ...(params.addressFromPrescription ? { addressFromPrescription: params.addressFromPrescription.trim() } : {}),
    identitySource: params.identitySource, createdBy: params.userId,
  }], { session: params.session });
  return created!;
}

export async function verifyPhysicalPrescriptionAndWriteRegisters(params: {
  organizationId: string; branchId: string; branchCode: string;
  userId: string; isOrgOwner: boolean; permissions: Permission[];
  saleId: Types.ObjectId; invoiceNumber: string; customerName: string; customerPhone?: string;
  physicalPrescription: {
    physicalPrescriptionChecked: true; prescriptionRefNo?: string; prescriptionDate: string;
    prescriberId?: string; doctorName: string; doctorAddress?: string;
    doctorRegistrationAuthority?: string; doctorRegistrationNumber?: string;
    patientId?: string; patientName?: string; patientAddress?: string;
    pharmacistId: string; pharmacistAttestation: string;
    repeatDispensingAllowed: boolean; maxRepeatsAllowed: number;
  };
  dispensedItems: Array<{
    productId: Types.ObjectId; drugName: string; strengthFormulation?: string;
    manufacturer: string; batchNumber: string; expiryDate: Date; quantity: number; requiresH1Register: boolean;
  }>;
  session: ClientSession;
}) {
  if (!params.isOrgOwner && !params.permissions.includes('prescriptions.review')) {
    throw AppError.forbidden('Cashier without Registered Pharmacist permission (prescriptions.review) cannot approve Schedule H/H1 dispensing');
  }
  const rxInput = params.physicalPrescription;
  if (!rxInput.physicalPrescriptionChecked) throw AppError.badRequest('Physical prescription inspection confirmation is required');

  const pharmacist = await PharmacistModel.findOne({
    _id: rxInput.pharmacistId, organizationId: params.organizationId, isActive: true, verificationStatus: 'VERIFIED',
  }).session(params.session);
  if (!pharmacist) throw AppError.forbidden('Active verified Registered Pharmacist is required');
  if (pharmacist.validUntil && pharmacist.validUntil.getTime() < Date.now()) throw AppError.forbidden('Pharmacist registration validity has expired');
  if (pharmacist.assignedBranchIds.length > 0 && !pharmacist.assignedBranchIds.map(String).includes(params.branchId)) {
    throw AppError.forbidden('Selected Registered Pharmacist is not assigned to this branch');
  }
  if (pharmacist.linkedUserId && String(pharmacist.linkedUserId) !== params.userId) {
    throw AppError.forbidden('Impersonation blocked: logged-in user does not match selected Registered Pharmacist');
  }

  const prescriber = await resolveOrCreatePrescriber({
    organizationId: params.organizationId, prescriberId: rxInput.prescriberId,
    draft: {
      fullName: rxInput.doctorName, registrationAuthority: rxInput.doctorRegistrationAuthority,
      registrationNumber: rxInput.doctorRegistrationNumber, professionalAddress: rxInput.doctorAddress,
    },
    userId: params.userId, session: params.session,
  });

  const resolvedDoctorAddress = prescriber.professionalAddress || rxInput.doctorAddress?.trim();
  const anyH1 = params.dispensedItems.some((i) => i.requiresH1Register);
  if (anyH1 && !resolvedDoctorAddress) {
    throw AppError.badRequest('Prescriber address is legally required for Schedule H1 register compliance');
  }

  const patient = await resolveOrCreatePatient({
    organizationId: params.organizationId, patientId: rxInput.patientId,
    fullName: rxInput.patientName?.trim() || params.customerName,
    phone: params.customerPhone, addressFromPrescription: rxInput.patientAddress,
    identitySource: 'PRESCRIPTION', userId: params.userId, session: params.session,
  });

  let rxRecord = rxInput.prescriptionRefNo
    ? await PhysicalPrescriptionRecordModel.findOne({
        organizationId: params.organizationId, branchId: params.branchId, prescriptionRefNo: rxInput.prescriptionRefNo,
      }).session(params.session)
    : null;

  if (rxRecord) {
    if (!rxRecord.repeatDispensingAllowed) {
      throw AppError.badRequest(`Prescription ${rxRecord.prescriptionRefNo} has already been dispensed and does not permit repeat dispensing`);
    }
    if (rxRecord.dispenseCount >= 1 + rxRecord.maxRepeatsAllowed) {
      throw AppError.badRequest(`Prescription ${rxRecord.prescriptionRefNo} has exhausted its permitted repeat dispenses`);
    }
  } else {
    const [created] = await PhysicalPrescriptionRecordModel.create([{
      organizationId: params.organizationId, branchId: params.branchId,
      ...(rxInput.prescriptionRefNo ? { prescriptionRefNo: rxInput.prescriptionRefNo } : {}),
      prescriptionDate: new Date(rxInput.prescriptionDate),
      prescriberId: prescriber._id,
      prescriberSnapshot: {
        fullName: prescriber.fullName, registrationAuthority: prescriber.registrationAuthority,
        registrationNumber: prescriber.registrationNumber, professionalAddress: resolvedDoctorAddress,
        verificationStatus: prescriber.verificationStatus,
      },
      patientId: patient._id,
      patientSnapshot: { patientCode: patient.patientCode, fullName: patient.fullName, address: rxInput.patientAddress || patient.addressFromPrescription },
      repeatDispensingAllowed: rxInput.repeatDispensingAllowed, maxRepeatsAllowed: rxInput.maxRepeatsAllowed,
      dispenseCount: 0, dispensingEvents: [], createdBy: params.userId,
    }], { session: params.session });
    rxRecord = created!;
  }

  const now = new Date();
  const serialNumber = await allocateRegisterSerial({
    organizationId: params.organizationId, branchId: params.branchId, branchCode: params.branchCode,
    registerType: 'PRESCRIPTION', session: params.session,
  });

  const retain2Y = new Date(now); retain2Y.setFullYear(retain2Y.getFullYear() + 2);
  const retain3Y = new Date(now); retain3Y.setFullYear(retain3Y.getFullYear() + 3);

  await PrescriptionRegisterModel.create([{
    organizationId: params.organizationId, branchId: params.branchId, serialNumber, supplyDate: now,
    saleId: params.saleId, invoiceNumber: params.invoiceNumber, prescriptionId: rxRecord._id,
    prescriberId: prescriber._id, prescriberName: prescriber.fullName, prescriberAddress: resolvedDoctorAddress, prescriberRegNo: prescriber.registrationNumber,
    patientId: patient._id, patientName: patient.fullName, patientAddress: rxInput.patientAddress || patient.addressFromPrescription,
    items: params.dispensedItems.map((i) => ({
      productId: i.productId, drugName: i.drugName, strengthFormulation: i.strengthFormulation,
      quantitySupplied: i.quantity, manufacturer: i.manufacturer, batchNumber: i.batchNumber, expiryDate: i.expiryDate,
    })),
    pharmacistId: pharmacist._id, pharmacistName: pharmacist.fullLegalName, pharmacistRegNo: pharmacist.registrationNumber,
    pharmacistCouncil: pharmacist.statePharmacyCouncil, pharmacistAttestation: rxInput.pharmacistAttestation,
    retainUntil: anyH1 ? retain3Y : retain2Y,
  }], { session: params.session });

  const h1Serials: string[] = [];
  for (const item of params.dispensedItems.filter((i) => i.requiresH1Register)) {
    const h1Serial = await allocateRegisterSerial({
      organizationId: params.organizationId, branchId: params.branchId, branchCode: params.branchCode,
      registerType: 'SCHEDULE_H1', session: params.session,
    });
    h1Serials.push(h1Serial);
    await ScheduleH1RegisterModel.create([{
      organizationId: params.organizationId, branchId: params.branchId, serialNumber: h1Serial, supplyDate: now,
      saleId: params.saleId, invoiceNumber: params.invoiceNumber, prescriptionId: rxRecord._id,
      prescriberName: prescriber.fullName, prescriberAddress: resolvedDoctorAddress!, patientName: patient.fullName,
      drugName: item.drugName, quantitySupplied: item.quantity, batchNumber: item.batchNumber, expiryDate: item.expiryDate,
      pharmacistId: pharmacist._id, retainUntil: retain3Y,
    }], { session: params.session });
  }

  rxRecord.dispenseCount += 1;
  rxRecord.dispensingEvents.push({
    saleId: params.saleId, invoiceNumber: params.invoiceNumber, registerSerialNumber: serialNumber,
    pharmacistId: pharmacist._id as Types.ObjectId, pharmacistName: pharmacist.fullLegalName,
    pharmacistRegNo: pharmacist.registrationNumber, attestation: rxInput.pharmacistAttestation, dispensedAt: now,
  });
  await rxRecord.save({ session: params.session });

  await recordAuditLog({
    organizationId: params.organizationId, branchId: params.branchId, actorUserId: params.userId,
    action: 'PHYSICAL_PRESCRIPTION_DISPENSED', targetType: 'PHYSICAL_PRESCRIPTION', targetId: String(rxRecord._id),
    metadata: { serialNumber, h1Serials, pharmacistRegNo: pharmacist.registrationNumber },
  }, params.session);

  return {
    prescriptionId: rxRecord._id as Types.ObjectId, prescriptionCode: rxRecord.prescriptionRefNo,
    patientId: patient._id as Types.ObjectId, patientName: patient.fullName,
    prescriberId: prescriber._id as Types.ObjectId, prescriberName: prescriber.fullName, prescriberRegNo: prescriber.registrationNumber,
    prescriberVerificationStatus: (prescriber.verificationStatus === 'VERIFIED' ? 'VERIFIED' : 'UNVERIFIED') as 'VERIFIED' | 'UNVERIFIED' | 'UNKNOWN',
    pharmacistId: pharmacist._id as Types.ObjectId, pharmacistName: pharmacist.fullLegalName, pharmacistRegNo: pharmacist.registrationNumber,
    prescriptionRegisterSerialNo: serialNumber, h1RegisterSerialNos: h1Serials, xRegisterSerialNos: [] as string[],
  };
}
