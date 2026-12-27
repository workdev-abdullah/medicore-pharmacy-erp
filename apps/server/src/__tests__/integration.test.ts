import http from 'node:http';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { resetEnvCache } from '../config/env.js';
import { ProductModel } from '../modules/catalog/product.model.js';
import { PharmacistModel } from '../modules/compliance/pharmacist.model.js';
import { PrescriberModel } from '../modules/compliance/prescriber.model.js';
import { ScheduleH1RegisterModel } from '../modules/compliance/registers.model.js';
import { CustomerModel } from '../modules/customers/customer.model.js';
import { CashRegisterModel } from '../modules/finance/finance.models.js';
import { reconcileBatch, recordOpeningStock } from '../modules/inventory/inventory.service.js';
import { BranchModel } from '../modules/org/branch.model.js';
import { OrganizationModel } from '../modules/org/organization.model.js';
import { SupplierModel } from '../modules/purchases/purchase.models.js';
import { seedDefaultRegulatoryRules } from '../modules/regulatory/regulatory.service.js';
import { RoleModel } from '../modules/users/role.model.js';
import { UserModel } from '../modules/users/user.model.js';
import { WholesaleBuyerModel, WholesalePriceListModel } from '../modules/wholesale/wholesale.models.js';
import { defaultOutboxWorker } from '../shared/outbox.worker.js';
import { defaultScheduledWorker } from '../shared/scheduled.worker.js';
import { runInTransaction } from '../shared/transaction.js';

let replset: MongoMemoryReplSet | null = null;
let usingLocalReplSet = false;
let server: http.Server | null = null;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_ACCESS_SECRET = 'test_secret_key_that_is_at_least_32_characters_long';

  const isolatedDbName = `medicore_test_${Date.now()}`;
  const localRsUri =
    process.env.TEST_MONGODB_URI ||
    `mongodb://127.0.0.1:27017/${isolatedDbName}?replicaSet=rs0`;

  try {
    // Use existing local Windows MongoDB rs0 replica set (instant startup, no binary download)
    await mongoose.connect(localRsUri, { serverSelectionTimeoutMS: 3000 });
    usingLocalReplSet = true;
    process.env.MONGODB_URI = localRsUri;
  } catch {
    // Fallback to MongoMemoryReplSet only if local rs0 is not running
    await mongoose.disconnect().catch(() => undefined);
    replset = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    const memUri = replset.getUri();
    process.env.MONGODB_URI = memUri;
    await mongoose.connect(memUri);
  }

  resetEnvCache();
  const app = createApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));

  // Pre-initialize collections & indexes before running multi-document ACID transactions
  await Promise.all(
    Object.values(mongoose.models).map((m) => m.init().catch(() => undefined))
  );
}, 120000);

afterAll(async () => {
  await defaultOutboxWorker.stop().catch(() => undefined);
  defaultScheduledWorker.stop();

  if (server?.listening) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }

  try {
    if (usingLocalReplSet && mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
    }
  } finally {
    await mongoose.disconnect().catch(() => undefined);
    if (replset) {
      await replset.stop();
    }
  }
});

async function bootstrapTenant(tag: string) {
  const org = await OrganizationModel.create({
    name: `Org ${tag}`,
    legalName: `Org ${tag} Healthcare Pvt Ltd`,
    gstin: `19AABC${tag[0]!.toUpperCase()}1234F1Z5`,
  });
  const branch1 = await BranchModel.create({
    organizationId: org._id,
    name: `Retail ${tag}`,
    code: `R${tag}`.toUpperCase().slice(0, 6),
    stateCode: '19',
    address: 'Kolkata',
    drugLicenseNos: ['WB-20-101', 'WB-21-102'],
    wholesaleLicenseNos: ['WB-20B-201', 'WB-21B-202'],
    hasScheduleXLicense: false,
    hasNdpsAuthorization: false,
  });
  const branch2 = await BranchModel.create({
    organizationId: org._id,
    name: `Hub ${tag}`,
    code: `W${tag}`.toUpperCase().slice(0, 6),
    stateCode: '19',
    address: 'Salt Lake',
    wholesaleLicenseNos: ['WB-20B-202'],
  });
  await seedDefaultRegulatoryRules(String(org._id));

  const email = `owner-${tag}@test.local`;
  const owner = await UserModel.create({
    organizationId: org._id,
    name: `Owner ${tag}`,
    email,
    passwordHash: await bcrypt.hash('Password@123', 10),
    isOrgOwner: true,
    allowedBranchIds: [branch1._id, branch2._id],
  });
  const pharmacist = await PharmacistModel.create({
    organizationId: org._id,
    fullLegalName: `R.Ph. ${tag}`,
    statePharmacyCouncil: 'West Bengal Pharmacy Council',
    registrationNumber: `WBPC-${tag.toUpperCase()}`,
    qualification: 'B.Pharm',
    linkedUserId: owner._id,
    assignedBranchIds: [branch1._id, branch2._id],
    verificationStatus: 'VERIFIED',
    createdBy: owner._id,
  });
  await CashRegisterModel.create({
    organizationId: org._id,
    branchId: branch1._id,
    registerId: 'POS-01',
    openedBy: owner._id,
    openingCashPaise: 500000,
    status: 'OPEN',
  });

  const login = await request(server!)
    .post('/api/v1/auth/login')
    .set('x-client-platform', 'android')
    .send({ email, password: 'Password@123' });
  return { org, branch1, branch2, owner, pharmacist, token: login.body.data.accessToken as string };
}

describe('MEDICORE Production-Ready Integration Suite (Replica Set)', () => {
  it(
    'validates fast Retail POS (OTC direct, Schedule H/H1 physical Rx without photo upload, H1 CSV export, cashier block, Schedule X/Unknown block)',
    async () => {
      const { org, branch1, owner, pharmacist, token } = await bootstrapTenant('ret');
      const doc = await PrescriberModel.create({
        organizationId: org._id,
        fullName: 'Dr. Anirban Sen',
        registrationAuthority: 'WBMC',
        registrationNumber: 'WBMC-55101',
        professionalAddress: '18 Shakespeare Sarani, Kolkata',
        verificationStatus: 'VERIFIED',
        createdBy: owner._id,
      });

      const [otc, pregaH1, schX, unknownMed] = await Promise.all([
        ProductModel.create({
          organizationId: org._id,
          name: 'Dolo 650',
          sku: 'DOLO-1',
          manufacturerId: 'M1',
          classification: 'NON_PRESCRIPTION',
          scheduleFlags: ['OTC'],
          prescriptionRequired: false,
          regulatoryVerified: true,
          mrpPaise: 3400,
          defaultRetailPricePaise: 3200,
          defaultWholesalePricePaise: 2500,
        }),
        ProductModel.create({
          organizationId: org._id,
          name: 'Pregabalin 75mg',
          sku: 'PREG-1',
          manufacturerId: 'M2',
          classification: 'SCHEDULE_H1',
          scheduleFlags: ['H1'],
          prescriptionRequired: true,
          separateH1RegisterRequired: true,
          activeIngredients: ['pregabalin'],
          regulatoryVerified: true,
          mrpPaise: 14500,
          defaultRetailPricePaise: 14000,
          defaultWholesalePricePaise: 11000,
        }),
        ProductModel.create({
          organizationId: org._id,
          name: 'Schedule X Drug',
          sku: 'SCHX-1',
          manufacturerId: 'M3',
          classification: 'SCHEDULE_X',
          scheduleFlags: ['X'],
          prescriptionRequired: true,
          scheduleXDuplicateRetentionRequired: true,
          regulatoryVerified: true,
          mrpPaise: 20000,
          defaultRetailPricePaise: 20000,
          defaultWholesalePricePaise: 15000,
        }),
        ProductModel.create({
          organizationId: org._id,
          name: 'Unclassified Drug',
          sku: 'UNK-1',
          manufacturerId: 'M4',
          classification: 'UNKNOWN',
          scheduleFlags: ['UNKNOWN'],
          regulatoryVerified: false,
          mrpPaise: 5000,
          defaultRetailPricePaise: 5000,
          defaultWholesalePricePaise: 4000,
        }),
      ]);

      await runInTransaction(async (session) => {
        for (const p of [otc, pregaH1, schX, unknownMed]) {
          await recordOpeningStock({
            organizationId: org._id,
            branchId: branch1._id,
            productId: p._id,
            manufacturerId: p.manufacturerId,
            batchNumber: `B-${p.sku}`,
            expiryDate: new Date('2029-01-01'),
            quantity: 20,
            unitCostPaise: 2000,
            mrpPaise: p.mrpPaise,
            retailPricePaise: p.defaultRetailPricePaise,
            wholesalePricePaise: p.defaultWholesalePricePaise,
            userId: owner._id,
            session,
          });
        }
      });

      // 1. Direct OTC sale with ONLY Name + Mobile (no Rx/doctor) + family member sharing same mobile not merged
      const s1 = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-prod-otc-member-01')
        .send({
          saleType: 'RETAIL',
          customerName: 'Aarav Sen',
          customerPhone: '9830011111',
          paymentMethod: 'CASH',
          items: [{ productId: String(otc._id), quantity: 1 }],
        });
      expect(s1.status).toBe(201);
      expect(s1.body.data.prescriptionSnapshot).toBeUndefined();

      const s2 = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-prod-otc-member-02')
        .send({
          saleType: 'RETAIL',
          customerName: 'Riya Sen',
          customerPhone: '+91 9830011111',
          paymentMethod: 'UPI',
          items: [{ productId: String(otc._id), quantity: 1 }],
        });
      expect(s2.status).toBe(201);
      expect(await CustomerModel.countDocuments({ organizationId: org._id, phoneNormalized: '+919830011111' })).toBe(2);

      // 2. Schedule H1 without physicalPrescription MUST be blocked
      const h1NoRx = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-prod-h1-norx-01')
        .send({
          saleType: 'RETAIL',
          customerName: 'Aarav Sen',
          customerPhone: '9830011111',
          paymentMethod: 'CASH',
          items: [{ productId: String(pregaH1._id), quantity: 1 }],
        });
      expect(h1NoRx.status).toBe(400);

      // 3. Cashier WITHOUT prescriptions.review CANNOT dispense Schedule H1
      const cashierRole = await RoleModel.create({
        organizationId: org._id,
        name: 'Cashier',
        slug: 'cashier-t',
        permissions: ['sales.create', 'sales.view'],
      });
      await UserModel.create({
        organizationId: org._id,
        name: 'Cashier',
        email: 'cashier-ret@test.local',
        passwordHash: await bcrypt.hash('Password@123', 10),
        roleIds: [cashierRole._id],
        allowedBranchIds: [branch1._id],
      });
      const cLogin = await request(server!)
        .post('/api/v1/auth/login')
        .set('x-client-platform', 'android')
        .send({ email: 'cashier-ret@test.local', password: 'Password@123' });
      const cToken = cLogin.body.data.accessToken;

      const cashierH1 = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${cToken}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-prod-cashier-h1-01')
        .send({
          saleType: 'RETAIL',
          customerName: 'Aarav Sen',
          customerPhone: '9830011111',
          paymentMethod: 'UPI',
          physicalPrescription: {
            physicalPrescriptionChecked: true,
            prescriptionDate: '2026-12-26',
            prescriberId: String(doc._id),
            doctorName: doc.fullName,
            pharmacistId: String(pharmacist._id),
          },
          items: [{ productId: String(pregaH1._id), quantity: 1 }],
        });
      expect(cashierH1.status).toBe(403);

      // 4. Pharmacist approves physical prescription (NO photo upload!) -> creates H1 Register & CSV export works
      const phH1 = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-prod-ph-h1-0001')
        .send({
          saleType: 'RETAIL',
          customerName: 'Aarav Sen',
          customerPhone: '9830011111',
          paymentMethod: 'UPI',
          physicalPrescription: {
            physicalPrescriptionChecked: true,
            prescriptionRefNo: 'RX-ONE-TIME-01',
            prescriptionDate: '2026-12-26',
            prescriberId: String(doc._id),
            doctorName: doc.fullName,
            pharmacistId: String(pharmacist._id),
            repeatDispensingAllowed: false,
          },
          items: [{ productId: String(pregaH1._id), quantity: 2 }],
        });
      expect(phH1.status).toBe(201);
      expect(phH1.body.data.prescriptionSnapshot.h1RegisterSerialNos).toHaveLength(1);
      expect(await ScheduleH1RegisterModel.countDocuments({ branchId: branch1._id })).toBe(1);

      // Reusing non-repeatable prescriptionRefNo MUST be blocked!
      const reuseRx = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-prod-ph-h1-reuse')
        .send({
          saleType: 'RETAIL',
          customerName: 'Aarav Sen',
          customerPhone: '9830011111',
          paymentMethod: 'UPI',
          physicalPrescription: {
            physicalPrescriptionChecked: true,
            prescriptionRefNo: 'RX-ONE-TIME-01',
            prescriptionDate: '2026-12-26',
            prescriberId: String(doc._id),
            doctorName: doc.fullName,
            pharmacistId: String(pharmacist._id),
            repeatDispensingAllowed: false,
          },
          items: [{ productId: String(pregaH1._id), quantity: 1 }],
        });
      expect(reuseRx.status).toBe(400);

      const h1Csv = await request(server!)
        .get('/api/v1/compliance/registers/h1?format=csv')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id));
      expect(h1Csv.status).toBe(200);
      expect(h1Csv.text).toContain('Pregabalin 75mg');

      // 5. Schedule X & UNKNOWN classifications MUST be blocked
      for (const restricted of [schX, unknownMed]) {
        const blocked = await request(server!)
          .post('/api/v1/sales')
          .set('Authorization', `Bearer ${token}`)
          .set('X-Branch-Id', String(branch1._id))
          .set('Idempotency-Key', `idem-block-${String(restricted._id)}`)
          .send({
            saleType: 'RETAIL',
            customerName: 'Aarav Sen',
            customerPhone: '9830011111',
            paymentMethod: 'UPI',
            items: [{ productId: String(restricted._id), quantity: 1 }],
          });
        expect(blocked.status).toBe(403);
      }
    },
    30000
  );

  it(
    'validates independent Wholesale B2B (buyer licence verification, MOQ/tier pricing, credit ledger, zero Rx coupling), Stock Transfers & Online Ordering',
    async () => {
      const { org, branch1, branch2, owner, pharmacist, token } = await bootstrapTenant('ws');
      const med = await ProductModel.create({
        organizationId: org._id,
        name: 'Amox 625',
        sku: 'AMOX-WS1',
        manufacturerId: 'GSK',
        classification: 'SCHEDULE_H',
        scheduleFlags: ['H'],
        prescriptionRequired: true,
        regulatoryVerified: true,
        mrpPaise: 22000,
        defaultRetailPricePaise: 21000,
        defaultWholesalePricePaise: 17000,
      });
      const batch = await runInTransaction((session) =>
        recordOpeningStock({
          organizationId: org._id,
          branchId: branch1._id,
          productId: med._id,
          manufacturerId: 'GSK',
          batchNumber: 'WS-B1',
          expiryDate: new Date('2029-01-01'),
          quantity: 50,
          unitCostPaise: 14000,
          mrpPaise: 22000,
          retailPricePaise: 21000,
          wholesalePricePaise: 17000,
          userId: owner._id,
          session,
        })
      );

      // Unverified buyer MUST be blocked for regulated wholesale supply
      const buyer = await WholesaleBuyerModel.create({
        organizationId: org._id,
        businessName: 'Apollo Partner Store',
        buyerType: 'RETAIL_PHARMACY',
        contactPerson: 'Manager',
        phoneNormalized: '+919830055555',
        address: 'Kolkata',
        stateCode: '19',
        drugLicenses: [{ formType: 'Form 20/21', licenseNumber: 'WB-20-9999', validUntil: new Date('2029-01-01') }],
        licenseVerificationStatus: 'PENDING',
        creditLimitPaise: 5000000,
      });
      await WholesalePriceListModel.create({
        organizationId: org._id,
        name: 'Bulk Tier',
        items: [{ productId: med._id, minOrderQty: 5, unitPricePaise: 16500, tiers: [{ minQty: 10, unitPricePaise: 15500 }] }],
      });

      const unverifiedWs = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-ws-unverified-0001')
        .send({
          saleType: 'WHOLESALE',
          taxMode: 'EXCLUSIVE',
          wholesaleBuyerId: String(buyer._id),
          paidAmountPaise: 0,
          items: [{ productId: String(med._id), quantity: 10 }],
        });
      expect(unverifiedWs.status).toBe(403);

      // Verify buyer licence -> test MOQ rejection (qty 2 < 5) -> then valid bulk credit sale (qty 10 -> tier price 15500!)
      await request(server!)
        .post(`/api/v1/wholesale/buyers/${buyer._id}/verify-license`)
        .set('Authorization', `Bearer ${token}`)
        .send({ licenseVerificationStatus: 'VERIFIED' });

      const moqFail = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-ws-moq-fail-0001')
        .send({
          saleType: 'WHOLESALE',
          taxMode: 'EXCLUSIVE',
          wholesaleBuyerId: String(buyer._id),
          paidAmountPaise: 0,
          items: [{ productId: String(med._id), quantity: 2 }],
        });
      expect(moqFail.status).toBe(400);

      const wsOk = await request(server!)
        .post('/api/v1/sales')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-ws-valid-bulk-0001')
        .send({
          saleType: 'WHOLESALE',
          taxMode: 'EXCLUSIVE',
          wholesaleBuyerId: String(buyer._id),
          wholesaleSignedOrderRef: 'PO-2026-88',
          competentPersonName: 'S. Roy',
          paidAmountPaise: 0,
          items: [{ productId: String(med._id), quantity: 10 }],
        });
      expect(wsOk.status).toBe(201);
      expect(wsOk.body.data.items[0].unitPricePaise).toBe(15500);
      expect(wsOk.body.data.prescriptionSnapshot).toBeUndefined(); // ZERO patient prescription data!
      expect(wsOk.body.data.wholesaleSnapshot.signedOrderRef).toBe('PO-2026-88');

      // Inter-branch stock transfer (10 units branch1 -> branch2) + reconciliation
      const transferRes = await request(server!)
        .post('/api/v1/inventory/transfers')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-transfer-b1-b2-001')
        .send({
          destinationBranchId: String(branch2._id),
          batchId: String(batch._id),
          quantity: 10,
          reason: 'Branch replenishment',
        });
      expect(transferRes.status).toBe(201);
      const recon1 = await reconcileBatch(String(org._id), String(branch1._id), String(batch._id));
      expect(recon1.matches).toBe(true);
      expect(recon1.batch.qtyOnHand).toBe(30);

      // Online Ordering: regulated HOME_DELIVERY blocked; BRANCH_PICKUP reserves stock -> requires physical Rx on branch completion!
      const homeDelBlocked = await request(server!)
        .post('/api/v1/storefront/orders')
        .send({
          branchId: String(branch1._id),
          customerName: 'Online User',
          customerPhone: '9830088888',
          fulfillmentType: 'HOME_DELIVERY',
          items: [{ productId: String(med._id), quantity: 2 }],
        });
      expect(homeDelBlocked.status).toBe(400);

      const onlineRes = await request(server!)
        .post('/api/v1/storefront/orders')
        .send({
          branchId: String(branch1._id),
          customerName: 'Online User',
          customerPhone: '9830088888',
          fulfillmentType: 'BRANCH_PICKUP',
          items: [{ productId: String(med._id), quantity: 2 }],
        });
      expect(onlineRes.status).toBe(201);
      expect(onlineRes.body.data.order.status).toBe('PENDING_PHARMACIST_VERIFICATION');
      const orderId = onlineRes.body.data.order.id;

      // Unauthorized access without token MUST fail (403)
      const unauthOrder = await request(server!).get(`/api/v1/storefront/orders/${orderId}`);
      expect(unauthOrder.status).toBe(403);

      // Completing regulated online order WITHOUT physical prescription MUST fail (400)
      const badComplete = await request(server!)
        .post(`/api/v1/orders/${orderId}/complete`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .send({ paymentMethod: 'UPI' });
      expect(badComplete.status).toBe(400);

      // Completing with Registered Pharmacist physical prescription verification succeeds!
      const okComplete = await request(server!)
        .post(`/api/v1/orders/${orderId}/complete`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .send({
          paymentMethod: 'UPI',
          physicalPrescription: {
            physicalPrescriptionChecked: true,
            prescriptionDate: '2026-12-26',
            doctorName: 'Dr. Roy',
            pharmacistId: String(pharmacist._id),
          },
        });
      expect(okComplete.status).toBe(200);
      expect(okComplete.body.data.order.status).toBe('COMPLETED');
      expect(okComplete.body.data.sale.invoiceNumber).toBeTruthy();

      // Purchase + Purchase Return test
      const supplier = await SupplierModel.create({
        organizationId: org._id,
        name: 'WB Dist',
        phone: '+919830044444',
        stateCode: '19',
      });
      const purchRes = await request(server!)
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-purch-ret-0001')
        .send({
          supplierId: String(supplier._id),
          supplierInvoiceNo: 'SUP-INV-100',
          paidAmountPaise: 0,
          items: [
            {
              productId: String(med._id),
              batchNumber: 'WS-B2',
              expiryDate: '2029-12-31',
              quantity: 10,
              unitCostPaise: 13000,
              mrpPaise: 22000,
            },
          ],
        });
      expect(purchRes.status).toBe(201);

      const prRes = await request(server!)
        .post(`/api/v1/purchases/${purchRes.body.data._id}/returns`)
        .set('Authorization', `Bearer ${token}`)
        .set('X-Branch-Id', String(branch1._id))
        .set('Idempotency-Key', 'idem-purch-return-dn-1')
        .send({
          reason: 'Damaged outer carton',
          items: [{ productId: String(med._id), batchNumber: 'WS-B2', quantity: 3 }],
        });
      expect(prRes.status).toBe(201);
      expect(prRes.body.data.debitNoteNumber).toMatch(/\/DEBIT_NOTE\//);
    },
    30000
  );
});