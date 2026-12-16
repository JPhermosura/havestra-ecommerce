import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "node:path";
import mongoose from "mongoose";
import authRoutes from "./routes/auth.js";
import productRoutes from "./routes/products.js";
import cartRoutes from "./routes/cart.js";
import wishlistRoutes from "./routes/wishlist.js";
import orderRoutes from "./routes/orders.js";
import notificationRoutes from "./routes/notifications.js";
import dashboardRoutes from "./routes/dashboard.js";
import reviewRoutes from "./routes/reviews.js";
import adminRoutes from "./routes/admin.js";
import adminUsersRoutes from "./routes/admin-users.js";
import adminRegistrationsRoutes from "./routes/admin-registrations.js";
import adminApprovalsRoutes from "./routes/admin-approvals.js";
import adminVerificationsRoutes from "./routes/admin-verifications.js";
import adminProductsRoutes from "./routes/admin-products.js";
import adminOrdersRoutes from "./routes/admin-orders.js";
import adminDeliveriesRoutes from "./routes/admin-deliveries.js";
import adminReportsRoutes from "./routes/admin-reports.js";
import adminComplaintsRoutes from "./routes/admin-complaints.js";
import adminHarvestRoutes from "./routes/admin-harvest.js";
import idVerificationRoutes from "./routes/id-verification.js";
import reservationRoutes from "./routes/reservations.js";
import {
  assertPrivateStoragePath,
  purgeExpiredIdDocuments,
} from "./services/idDocuments.js";
import {
  isDtiAdminProvisioningRequested,
  runDtiAdminProvisioning,
} from "./scripts/provision-dti-admin.js";
import apiErrorHandler from "./middleware/apiErrorHandler.js";
import { apiFallback } from "./middleware/apiFallback.js";
import { createCorsOptions, resolveServerHost } from "./utils/networkConfig.js";
import {
  assertQaMongoConnection,
  resolveMongoUri,
} from "./utils/databaseConfig.js";

const app = express();
app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
assertPrivateStoragePath();
app.use(cors(createCorsOptions()));
app.use("/api/webhooks", idVerificationRoutes);
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

const mongoUri = resolveMongoUri();
const port = Number(process.env.PORT || 5000);
const host = resolveServerHost();

mongoose.set("strictQuery", false);

app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api", dashboardRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/reservations", reservationRoutes);
app.use("/api/admin/users", adminUsersRoutes);
app.use("/api/admin/registrations", adminRegistrationsRoutes);
app.use("/api/admin/approvals", adminApprovalsRoutes);
app.use("/api/admin/verifications", adminVerificationsRoutes);
app.use("/api/admin/products", adminProductsRoutes);
app.use("/api/admin/orders", adminOrdersRoutes);
app.use("/api/admin/deliveries", adminDeliveriesRoutes);
app.use("/api/admin/reports", adminReportsRoutes);
app.use("/api/admin/complaints", adminComplaintsRoutes);
app.use("/api/admin/harvest", adminHarvestRoutes);

app.use("/api", apiFallback);

app.use(express.static(path.join(process.cwd(), "dist", "public")));

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.get("/*", (_req, res) => {
  res.sendFile(path.join(process.cwd(), "dist", "public", "index.html"));
});

app.use(apiErrorHandler);

async function startServer() {
  try {
    if (
      process.env.DATABASE_ENV === "qa" &&
      isDtiAdminProvisioningRequested()
    ) {
      throw new Error("Admin provisioning is disabled in local QA mode.");
    }
    if (isDtiAdminProvisioningRequested()) {
      await runDtiAdminProvisioning();
    }

    await mongoose.connect(mongoUri);
    if (process.env.DATABASE_ENV === "qa") {
      try {
        assertQaMongoConnection(mongoose.connection);
      } catch (error) {
        await mongoose.disconnect();
        throw error;
      }
    }
    console.log("✅ MongoDB Connected Successfully");
    console.log(`Database: ${mongoose.connection.name}`);
    if (process.env.DATABASE_ENV !== "qa") {
      const runIdDocumentCleanup = () => {
        void purgeExpiredIdDocuments().catch(error => {
          console.error("[IDRetention] Cleanup failed", {
            errorName: error instanceof Error ? error.name : "Error",
          });
        });
      };
      runIdDocumentCleanup();
      const cleanupTimer = setInterval(
        runIdDocumentCleanup,
        24 * 60 * 60 * 1000
      );
      cleanupTimer.unref();
    }
    app.listen(port, host, () => {
      console.log(`Server listening on http://${host}:${port}`);
    });
  } catch (error) {
    console.error("[Startup] Initialization failed", {
      errorName: error instanceof Error ? error.name : "Error",
    });
    process.exit(1);
  }
}

void startServer();

export default app;
