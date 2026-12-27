import bcrypt from 'bcryptjs';
import { ALL_PERMISSIONS } from '@medicore/shared-types';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { getEnv } from '../config/env.js';
import { ManufacturerModel, ProductModel } from '../modules/catalog/product.model.js';
import { PharmacistModel } from '../modules/compliance/pharmacist.model.js';
import { PrescriberModel } from '../modules/compliance/prescriber.model.js';
import { CashRegisterModel } from '../modules/finance/finance.models.js';
import { recordOpeningStock } from '../modules/inventory/inventory.service.js';
import { BranchModel } from '../modules/org/branch.model.js';
import { OrganizationModel } from '../modules/org/organization.model.js';
import { SupplierModel } from '../modules/purchases/purchase.models.js';
import { seedDefaultRegulatoryRules } from '../modules/regulatory/regulatory.service.js';
import { RoleModel } from '../modules/users/role.model.js';
import { UserModel } from '../modules/users/user.model.js';
import { WholesaleBuyerModel, WholesalePriceListModel } from '../modules/wholesale/wholesale.models.js';
import { runInTransaction } from '../shared/transaction.js';

async function seed() {
  const env = getEnv();
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword || adminPassword.length < 10) {
    throw new Error(
      'Safe seed requires SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (min 10 chars) in your .env file.'
    );
  }

  await connectDatabase(env.MONGODB_URI);

  try {
    let org = await OrganizationModel.findOne({ name: 'MEDICORE Pharmacy' });
    if (!org) {
      org = await OrganizationModel.create({
        name: 'MEDICORE Pharmacy',
        legalName: 'MEDICORE Clinical & Wholesale Distributors',
        isCompositionScheme: false,
      });
    }

    let retailBranch = await BranchModel.findOne({ organizationId: org._id, code: 'KOL01' });
    if (!retailBranch) {
      retailBranch = await BranchModel.create({
        organizationId: org._id,
        name: 'Main Retail Pharmacy',
        code: 'KOL01',
        stateCode: '19',
        address: 'Kolkata, West Bengal',
        phone: '+91-33-0000-0000',
        drugLicenseNos: ['CONFIGURE-FORM-20', 'CONFIGURE-FORM-21'],
        wholesaleLicenseNos: ['CONFIGURE-FORM-20B', 'CONFIGURE-FORM-21B'],
        hasScheduleXLicense: false,
        hasNdpsAuthorization: false,
        invoicePrefix: 'KOL01',
      });
    }

    let wholesaleBranch = await BranchModel.findOne({ organizationId: org._id, code: 'KOL02' });
    if (!wholesaleBranch) {
      wholesaleBranch = await BranchModel.create({
        organizationId: org._id,
        name: 'Wholesale Distribution Hub',
        code: 'KOL02',
        stateCode: '19',
        address: 'Kolkata, West Bengal',
        wholesaleLicenseNos: ['CONFIGURE-FORM-20B', 'CONFIGURE-FORM-21B'],
        hasScheduleXLicense: false,
        hasNdpsAuthorization: false,
        invoicePrefix: 'KOL02',
      });
    }

    for (const r of [
      { name: 'Organization Owner', slug: 'org-owner', permissions: ALL_PERMISSIONS, isSystemRole: true },
      {
        name: 'Registered Pharmacist',
        slug: 'pharmacist',
        permissions: [
          'sales.create', 'sales.view', 'sales.return',
          'prescriptions.view', 'prescriptions.review', 'prescribers.manage',
          'registers.view', 'inventory.view', 'orders.manage',
        ],
        isSystemRole: true,
      },
      {
        name: 'Retail Cashier',
        slug: 'cashier',
        permissions: ['sales.create', 'sales.view', 'inventory.view'],
        isSystemRole: true,
      },
      {
        name: 'Wholesale Billing Executive',
        slug: 'wholesale-exec',
        permissions: ['sales.view', 'wholesale.create', 'wholesale.manage', 'inventory.view', 'finance.view'],
        isSystemRole: true,
      },
    ]) {
      await RoleModel.updateOne(
        { organizationId: org._id, slug: r.slug },
        { $setOnInsert: { ...r, organizationId: org._id } },
        { upsert: true }
      );
    }

    const ownerRole = await RoleModel.findOne({ organizationId: org._id, slug: 'org-owner' });
    let admin = await UserModel.findOne({ organizationId: org._id, email: adminEmail });
    if (!admin && ownerRole) {
      admin = await UserModel.create({
        organizationId: org._id,
        name: 'Pharmacy Administrator',
        email: adminEmail,
        passwordHash: await bcrypt.hash(adminPassword, 12),
        roleIds: [ownerRole._id],
        allowedBranchIds: [retailBranch._id, wholesaleBranch._id],
        isOrgOwner: true,
        isActive: true,
      });
      console.log(`✓ Seeded Organization Owner: ${adminEmail}`);
    } else if (admin) {
      console.log(`✓ Organization Owner already exists: ${adminEmail}`);
    }

    await seedDefaultRegulatoryRules(String(org._id));
    console.log('✓ CDSCO 2026 regulatory rules synced');

    if (admin) {
      await PharmacistModel.findOneAndUpdate(
        { organizationId: org._id, statePharmacyCouncil: 'West Bengal Pharmacy Council', registrationNumber: 'WBPC-SAMPLE-001' },
        {
          $setOnInsert: {
            organizationId: org._id,
            fullLegalName: 'Sample Registered Pharmacist',
            statePharmacyCouncil: 'West Bengal Pharmacy Council',
            registrationNumber: 'WBPC-SAMPLE-001',
            qualification: 'B.Pharm',
            linkedUserId: admin._id,
            assignedBranchIds: [retailBranch._id, wholesaleBranch._id],
            verificationStatus: 'VERIFIED',
            createdBy: admin._id,
          },
        },
        { upsert: true, setDefaultsOnInsert: true }
      );

      await PrescriberModel.findOneAndUpdate(
        { organizationId: org._id, registrationAuthority: 'WBMC', registrationNumber: 'WBMC-SAMPLE-001' },
        {
          $setOnInsert: {
            organizationId: org._id,
            prescriberCode: 'DOC-SAMPLE01',
            fullName: 'Dr. Sample Prescriber',
            registrationAuthority: 'WBMC',
            registrationNumber: 'WBMC-SAMPLE-001',
            professionalAddress: 'Kolkata, West Bengal',
            qualification: 'MBBS, MD',
            specialty: 'General Medicine',
            verificationStatus: 'VERIFIED',
            verifiedBy: admin._id,
            verifiedAt: new Date(),
            createdBy: admin._id,
          },
        },
        { upsert: true, setDefaultsOnInsert: true }
      );

      await CashRegisterModel.findOneAndUpdate(
        { branchId: retailBranch._id, registerId: 'POS-01', status: 'OPEN' },
        {
          $setOnInsert: {
            organizationId: org._id,
            branchId: retailBranch._id,
            registerId: 'POS-01',
            openedBy: admin._id,
            openingCashPaise: 500000,
            status: 'OPEN',
          },
        },
        { upsert: true, setDefaultsOnInsert: true }
      );

      for (const m of [
        { code: 'MICROLABS', name: 'Micro Labs Ltd.' },
        { code: 'GSK', name: 'GSK Pharmaceuticals' },
        { code: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries' },
      ]) {
        await ManufacturerModel.updateOne(
          { organizationId: org._id, code: m.code },
          { $setOnInsert: { ...m, organizationId: org._id } },
          { upsert: true }
        );
      }

      const sampleProducts = [
        {
          name: 'Dolo 650mg Strip (15 Tabs)', genericName: 'Paracetamol', strengthFormulation: '650mg Tablet',
          sku: 'DOLO650', hsnSacCode: '3004', manufacturerId: 'MICROLABS', manufacturer: 'Micro Labs Ltd.',
          category: 'Analgesic', classification: 'NON_PRESCRIPTION', scheduleFlags: ['OTC'],
          prescriptionRequired: false, regulatoryVerified: true, activeIngredients: ['paracetamol'],
          taxRateBps: 1200, mrpPaise: 3400, defaultRetailPricePaise: 3200, defaultWholesalePricePaise: 2600,
        },
        {
          name: 'Augmentin 625 Duo (10 Tabs)', genericName: 'Amoxicillin + Clavulanic Acid', strengthFormulation: '625mg Tablet',
          sku: 'AUG625', hsnSacCode: '3004', manufacturerId: 'GSK', manufacturer: 'GSK Pharmaceuticals',
          category: 'Antibiotic', classification: 'SCHEDULE_H', scheduleFlags: ['H'],
          prescriptionRequired: true, pharmacistSupervisionRequired: true, regulatoryVerified: true,
          activeIngredients: ['amoxicillin', 'clavulanic acid'],
          taxRateBps: 1200, mrpPaise: 22300, defaultRetailPricePaise: 21500, defaultWholesalePricePaise: 17500,
        },
        {
          name: 'Pregabalin 75mg Capsule (10 Caps)', genericName: 'Pregabalin', strengthFormulation: '75mg Capsule',
          sku: 'PREGA75', hsnSacCode: '3004', manufacturerId: 'SUNPHARMA', manufacturer: 'Sun Pharmaceutical Industries',
          category: 'Neurology', classification: 'SCHEDULE_H1', scheduleFlags: ['H1'],
          prescriptionRequired: true, pharmacistSupervisionRequired: true, separateH1RegisterRequired: true,
          regulatoryVerified: true, activeIngredients: ['pregabalin'],
          regulatoryRuleCodes: ['CDSCO_GSR_377E_2026_PREGABALIN_H1'],
          taxRateBps: 1200, mrpPaise: 14500, defaultRetailPricePaise: 14000, defaultWholesalePricePaise: 11000,
        },
      ];

      const createdProducts: any[] = [];
      await runInTransaction(async (session) => {
        for (const p of sampleProducts) {
          let prod = await ProductModel.findOne({ organizationId: org!._id, sku: p.sku }).session(session);
          if (!prod) {
            const [c] = await ProductModel.create([{ ...p, organizationId: org!._id }], { session });
            prod = c!;
          }
          createdProducts.push(prod);
          await recordOpeningStock({
            organizationId: org!._id,
            branchId: retailBranch!._id,
            productId: prod._id,
            manufacturerId: p.manufacturerId,
            batchNumber: `B-${p.sku}-01`,
            expiryDate: new Date('2028-06-30'),
            quantity: 100,
            unitCostPaise: Math.round(p.defaultWholesalePricePaise * 0.85),
            mrpPaise: p.mrpPaise,
            retailPricePaise: p.defaultRetailPricePaise,
            wholesalePricePaise: p.defaultWholesalePricePaise,
            userId: admin!._id,
            session,
          });
        }
      });

      await SupplierModel.findOneAndUpdate(
        { organizationId: org._id, name: 'Bengal Pharma Distributors' },
        { $setOnInsert: { organizationId: org._id, name: 'Bengal Pharma Distributors', phone: '+919830011223', stateCode: '19' } },
        { upsert: true, setDefaultsOnInsert: true }
      );

      await WholesaleBuyerModel.findOneAndUpdate(
        { organizationId: org._id, businessName: 'City Care Medical Store' },
        {
          $setOnInsert: {
            organizationId: org._id,
            buyerCode: 'WSB-SAMPLE01',
            businessName: 'City Care Medical Store',
            buyerType: 'RETAIL_PHARMACY',
            contactPerson: 'Store Manager',
            phoneNormalized: '+919831199887',
            address: 'Kolkata, West Bengal',
            stateCode: '19',
            drugLicenses: [{ formType: 'Form 20/21', licenseNumber: 'WB-SAMPLE-DL-2028', validUntil: new Date('2028-12-31') }],
            licenseVerificationStatus: 'VERIFIED',
            creditLimitPaise: 5000000,
            creditDays: 30,
          },
        },
        { upsert: true, setDefaultsOnInsert: true }
      );

      if (createdProducts[0]) {
        await WholesalePriceListModel.findOneAndUpdate(
          { organizationId: org._id, name: 'Standard Wholesale Tier List' },
          {
            $setOnInsert: {
              organizationId: org._id,
              name: 'Standard Wholesale Tier List',
              items: [{ productId: createdProducts[0]._id, minOrderQty: 5, unitPricePaise: 2500, tiers: [{ minQty: 20, unitPricePaise: 2350 }] }],
            },
          },
          { upsert: true, setDefaultsOnInsert: true }
        );
      }
    }

    console.log('✓ MEDICORE safe seed complete!');
  } finally {
    await disconnectDatabase().catch(() => undefined);
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  if (err instanceof Error && err.stack) console.error(err.stack);
  process.exitCode = 1;
});
