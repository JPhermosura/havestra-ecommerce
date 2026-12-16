import { randomInt, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import request from "supertest";
import sharp from "sharp";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NotificationModel } from "../models/Notification.js";
import { OrderModel } from "../models/Order.js";
import { ProductModel } from "../models/Product.js";
import { RegistrationOtpChallengeModel } from "../models/RegistrationOtpChallenge.js";
import { UserModel } from "../models/User.js";
import { hashOtpValue } from "../services/otpSecurity.js";
import {
  assertQaMongoConnection,
  assertQaMongoUri,
} from "../utils/databaseConfig.js";

vi.mock("../middleware/audit.js", () => ({
  auditIdReviewAction: () => (_req: unknown, _res: unknown, next: () => void) =>
    next(),
}));

const mongoUri = process.env.REGISTRATION_TEST_MONGODB_URI;
const testSecret = "synthetic-registration-qa-test-secret";
const testRunId = randomUUID();
const password = "SyntheticQaPassword_927!";
const integrationDescribe = mongoUri ? describe : describe.skip;
const testPhones: string[] = [];
const testNames: string[] = [];
const testUserIds: string[] = [];
const testProductIds: string[] = [];
let testStorageDirectory = "";
let qaAdminId = "";
let syntheticProductImage = "";
let app: express.Express;

function assertHavestraQaMongoUri(uri: string) {
  assertQaMongoUri(uri);
  if (uri !== "mongodb://127.0.0.1:27017/havestra_qa") {
    throw new Error(
      "REGISTRATION_TEST_MONGODB_URI must target the local havestra_qa database."
    );
  }
}

async function allocateSyntheticPhone() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const phone = `09${randomInt(100000000, 1_000_000_000)}`;
    if (
      !testPhones.includes(phone) &&
      !(await UserModel.exists({ phone })) &&
      !(await RegistrationOtpChallengeModel.exists({ phone }))
    ) {
      testPhones.push(phone);
      return phone;
    }
  }
  throw new Error("Could not allocate an unused synthetic QA phone.");
}

async function seedRegistrationProof(phone: string) {
  const proof = randomUUID();
  const now = new Date();
  await RegistrationOtpChallengeModel.create({
    phone,
    registrationProofHash: hashOtpValue(
      "registration-proof",
      phone,
      proof
    ),
    registrationProofExpiresAt: new Date(now.getTime() + 15 * 60 * 1000),
    attempts: 0,
    resendAvailableAt: new Date(now.getTime() - 1),
    expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
  });
  return proof;
}

function adminAuthorization() {
  const token = jwt.sign({ userId: qaAdminId }, testSecret);
  return { Authorization: `Bearer ${token}` };
}

function sellerAuthorization(token: string) {
  return { Authorization: `Bearer ${token}` };
}

function sellerRegistration(
  phone: string,
  registrationProof: string,
  name: string
) {
  return request(app)
    .post("/api/auth/register")
    .field("phone", phone)
    .field("registrationProof", registrationProof)
    .field("password", password)
    .field("name", name)
    .field("role", "seller")
    .field("farmName", `Synthetic farm ${testRunId.slice(0, 8)}`)
    .field("farmLocation", "Synthetic QA location")
    .field("idType", "National ID")
    .field("idConsent", "true")
    .attach("idFront", syntheticIdImage, {
      filename: "synthetic-front.png",
      contentType: "image/png",
    })
    .attach("idBack", syntheticIdImage, {
      filename: "synthetic-back.png",
      contentType: "image/png",
    });
}

integrationDescribe("registration and commerce in isolated QA MongoDB", () => {
  beforeAll(async () => {
    assertHavestraQaMongoUri(mongoUri!);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("JWT_SECRET", testSecret);
    vi.stubEnv("UNISMS_API_KEY", "");
    vi.stubEnv("UNISMS_SENDER_ID", "");
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("SUPABASE_ID_DOCUMENTS_BUCKET", "");

    testStorageDirectory = await mkdtemp(
      path.join(tmpdir(), "havestra-registration-qa-")
    );
    vi.stubEnv(
      "ID_DOCUMENTS_DIR",
      path.join(testStorageDirectory, "private-id-documents")
    );

    await mongoose.connect(mongoUri!, { serverSelectionTimeoutMS: 3000 });
    assertQaMongoConnection(mongoose.connection);
    await Promise.all([
      UserModel.init(),
      RegistrationOtpChallengeModel.init(),
      ProductModel.init(),
      OrderModel.init(),
      NotificationModel.init(),
    ]);

    const existingAdmin = await UserModel.findOne({ role: "admin" })
      .select("_id")
      .lean();
    const adminCount = await UserModel.countDocuments({ role: "admin" });
    if (!existingAdmin || adminCount !== 1) {
      throw new Error("The expected existing QA Admin account was not found.");
    }
    qaAdminId = existingAdmin._id.toString();

    const [
      authModule,
      productModule,
      orderModule,
      verificationModule,
      approvalModule,
      adminProductModule,
    ] = await Promise.all([
      import("../routes/auth.js"),
      import("../routes/products.js"),
      import("../routes/orders.js"),
      import("../routes/admin-verifications.js"),
      import("../routes/admin-approvals.js"),
      import("../routes/admin-products.js"),
    ]);
    app = express();
    app.set("trust proxy", 1);
    app.use(express.json({ limit: "20mb" }));
    app.use(express.urlencoded({ extended: true, limit: "20mb" }));
    app.use("/api/auth", authModule.default);
    app.use("/api/products", productModule.default);
    app.use("/api/orders", orderModule.default);
    app.use("/api/admin/verifications", verificationModule.default);
    app.use("/api/admin/approvals", approvalModule.default);
    app.use("/api/admin/products", adminProductModule.default);

    const imageBuffer = await sharp({
      create: {
        width: 320,
        height: 240,
        channels: 3,
        background: { r: 80, g: 150, b: 90 },
      },
    })
      .png()
      .toBuffer();
    syntheticProductImage = `data:image/png;base64,${imageBuffer.toString("base64")}`;
  }, 30_000);

  afterAll(async () => {
    try {
      if (mongoose.connection.readyState === 1) {
        assertQaMongoConnection(mongoose.connection);
        if (testPhones.length > 0) {
          await RegistrationOtpChallengeModel.deleteMany({
            phone: { $in: testPhones },
          });
        }
        if (testUserIds.length > 0) {
          await Promise.all([
            OrderModel.deleteMany({ buyerId: { $in: testUserIds } }),
            ProductModel.deleteMany({
              _id: { $in: testProductIds },
              sellerId: { $in: testUserIds },
            }),
            NotificationModel.deleteMany({
              userId: { $in: testUserIds },
            }),
          ]);
        }
        if (testPhones.length > 0 && testNames.length > 0) {
          await UserModel.deleteMany({
            role: { $in: ["buyer", "seller"] },
            phone: { $in: testPhones },
            name: { $in: testNames },
          });
        }
        const adminCount = await UserModel.countDocuments({ role: "admin" });
        if (adminCount !== 1) {
          throw new Error("The QA Admin account count changed during testing.");
        }
      }
    } finally {
      await mongoose.disconnect();
      if (testStorageDirectory) {
        await rm(testStorageDirectory, { recursive: true, force: true });
      }
      vi.unstubAllEnvs();
    }
  }, 30_000);

  it("registers, reviews, approves, publishes, and completes a Buyer COD order", async () => {
    const buyerPhone = await allocateSyntheticPhone();
    const pendingSellerPhone = await allocateSyntheticPhone();
    const rejectedSellerPhone = await allocateSyntheticPhone();
    const buyerName = `Synthetic QA Buyer ${testRunId}`;
    const pendingSellerName = `Synthetic QA Seller ${testRunId}`;
    const rejectedSellerName = `Synthetic QA Rejected Seller ${testRunId}`;
    testNames.push(buyerName, pendingSellerName, rejectedSellerName);

    const buyerProof = await seedRegistrationProof(buyerPhone);
    const buyerRegistration = await request(app)
      .post("/api/auth/register")
      .field("phone", buyerPhone)
      .field("registrationProof", buyerProof)
      .field("password", password)
      .field("name", buyerName)
      .field("role", "buyer");
    expect(buyerRegistration.status).toBe(201);
    expect(buyerRegistration.body.user).toMatchObject({
      role: "buyer",
      idVerificationStatus: "not_submitted",
    });
    const buyerId = String(buyerRegistration.body.user.id);
    testUserIds.push(buyerId);
    expect(
      await RegistrationOtpChallengeModel.exists({ phone: buyerPhone })
    ).toBeNull();

    const pendingProof = await seedRegistrationProof(pendingSellerPhone);
    const pendingSeller = await sellerRegistration(
      pendingSellerPhone,
      pendingProof,
      pendingSellerName
    );
    expect(pendingSeller.status).toBe(201);
    expect(pendingSeller.body.user).toMatchObject({
      role: "seller",
      isIdVerified: false,
      idVerificationStatus: "pending_review",
    });
    const pendingSellerId = String(pendingSeller.body.user.id);
    testUserIds.push(pendingSellerId);
    const pendingSellerRecord = await UserModel.findById(pendingSellerId);
    expect(pendingSellerRecord).toMatchObject({
      isSellerApproved: false,
      isIdVerified: false,
      idVerificationStatus: "pending_review",
    });
    expect(
      await RegistrationOtpChallengeModel.exists({
        phone: pendingSellerPhone,
      })
    ).toBeNull();

    const rejectedProof = await seedRegistrationProof(rejectedSellerPhone);
    const rejectedSeller = await sellerRegistration(
      rejectedSellerPhone,
      rejectedProof,
      rejectedSellerName
    );
    expect(rejectedSeller.status).toBe(201);
    const rejectedSellerId = String(rejectedSeller.body.user.id);
    testUserIds.push(rejectedSellerId);

    const buyerLogin = await request(app)
      .post("/api/auth/login")
      .send({ phone: buyerPhone, password });
    const pendingSellerLogin = await request(app)
      .post("/api/auth/login")
      .send({ phone: pendingSellerPhone, password });
    expect(buyerLogin.status).toBe(200);
    expect(buyerLogin.body.user.role).toBe("buyer");
    expect(pendingSellerLogin.status).toBe(200);
    expect(pendingSellerLogin.body.user).toMatchObject({
      role: "seller",
      idVerificationStatus: "pending_review",
    });

    const duplicateSeller = await sellerRegistration(
      pendingSellerPhone,
      "unused-duplicate-proof",
      pendingSellerName
    );
    expect(duplicateSeller.status).toBe(409);
    const duplicateCheck = await UserModel.findById(pendingSellerId).select(
      "+idFrontDocumentId +idBackDocumentId"
    );
    expect(duplicateCheck?.idFrontDocumentId).toBeTruthy();
    expect(duplicateCheck?.idBackDocumentId).toBeTruthy();

    const pendingPublish = await request(app)
      .post("/api/products")
      .set(sellerAuthorization(pendingSeller.body.token))
      .send({
        name: "Synthetic QA Produce",
        title: "Synthetic QA Produce",
        price: 25,
        category: "Vegetables",
        stock: 5,
        image: syntheticProductImage,
      });
    expect(pendingPublish.status).toBe(403);

    const pendingQueue = await request(app)
      .get("/api/admin/verifications/pending?role=seller&status=pending")
      .set(adminAuthorization());
    expect(pendingQueue.status).toBe(200);
    expect(
      pendingQueue.body.items.some(
        (item: { _id: string }) => String(item._id) === pendingSellerId
      )
    ).toBe(true);

    const privateDocument = await request(app)
      .get(`/api/admin/verifications/${pendingSellerId}/document/front`)
      .set(adminAuthorization());
    expect(privateDocument.status).toBe(200);
    expect(privateDocument.headers["cache-control"]).toContain("no-store");
    expect(privateDocument.headers["content-type"]).toContain("image/jpeg");
    expect(Buffer.isBuffer(privateDocument.body)).toBe(true);

    const idApproval = await request(app)
      .put(`/api/admin/verifications/${pendingSellerId}/review`)
      .set(adminAuthorization())
      .send({ decision: "approve" });
    expect(idApproval.status).toBe(200);
    expect(idApproval.body.status).toBe("verified");

    const sellerApplicationQueue = await request(app)
      .get("/api/admin/approvals/sellers")
      .set(adminAuthorization());
    expect(sellerApplicationQueue.status).toBe(200);
    expect(
      sellerApplicationQueue.body.users.some(
        (seller: { _id: string }) => String(seller._id) === pendingSellerId
      )
    ).toBe(true);

    const sellerApproval = await request(app)
      .put(`/api/admin/approvals/sellers/${pendingSellerId}/approve`)
      .set(adminAuthorization());
    expect(sellerApproval.status).toBe(200);
    expect(sellerApproval.body.user.isSellerApproved).toBe(true);

    const sellerPublish = await request(app)
      .post("/api/products")
      .set(sellerAuthorization(pendingSeller.body.token))
      .send({
        name: "Synthetic QA Produce",
        title: "Synthetic QA Produce",
        description: "Synthetic test listing",
        price: 25,
        category: "Vegetables",
        stock: 5,
        image: syntheticProductImage,
      });
    expect(sellerPublish.status).toBe(201);
    expect(sellerPublish.body.approvalStatus).toBe("pending");
    const productId = String(sellerPublish.body._id);
    testProductIds.push(productId);

    const productApproval = await request(app)
      .put(`/api/admin/products/${productId}/approve`)
      .set(adminAuthorization());
    expect(productApproval.status).toBe(200);
    expect(productApproval.body.product.approvalStatus).toBe("approved");

    const buyerOrder = await request(app)
      .post("/api/orders")
      .set(sellerAuthorization(buyerLogin.body.token))
      .send({
        items: [{ productId, quantity: 1 }],
        shippingAddress: {
          street: "Synthetic QA address",
          city: "Synthetic QA city",
        },
        paymentMethod: "COD",
      });
    expect(buyerOrder.status).toBe(201);
    expect(buyerOrder.body.paymentMethod).toBe("cod");
    expect(buyerOrder.body.totalAmount).toBe(25);

    const sellerRejection = await request(app)
      .put(`/api/admin/approvals/sellers/${rejectedSellerId}/reject`)
      .set(adminAuthorization());
    expect(sellerRejection.status).toBe(200);
    const rejectedSellerRecord = await UserModel.findById(rejectedSellerId);
    expect(rejectedSellerRecord).toMatchObject({
      isFarmer: false,
      isSellerApproved: false,
    });
  }, 60_000);
});

const syntheticIdImage = await sharp({
  create: {
    width: 640,
    height: 400,
    channels: 3,
    background: { r: 180, g: 180, b: 180 },
  },
})
  .png()
  .toBuffer();
