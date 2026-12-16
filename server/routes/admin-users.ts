import { Router } from "express";
import { UserModel } from "../models/User.js";
import { requireAuth, requireRole, AuthRequest } from "../middleware/auth.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import {
  adminAccountFilter,
  isAdminAccountRole,
} from "../utils/adminAccountFilter.js";

const router = Router();

// List users with search, role filter and pagination
router.get("/", requireAuth, requireRole("admin"), async (req: AuthRequest, res) => {
  try {
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const role = req.query.role;
    const search = req.query.search;
    const suspended = req.query.suspended;
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 200 ||
      (role !== undefined && !isAdminAccountRole(role)) ||
      (search !== undefined &&
        (typeof search !== "string" || search.length > 100)) ||
      (suspended !== undefined &&
        suspended !== "true" &&
        suspended !== "false")
    ) {
      return res.status(400).json({
        error: "Invalid user search, filter, or pagination parameters.",
      });
    }

    const query: any = adminAccountFilter(
      isAdminAccountRole(role) ? role : undefined
    );
    if (typeof search === "string" && search.trim()) {
      const q = escapeRegex(search.trim());
      query.$or = [
        { name: { $regex: q, $options: "i" } },
        { phone: { $regex: q, $options: "i" } },
        { email: { $regex: q, $options: "i" } },
      ];
    }
    if (suspended !== undefined) {
      query.isSuspended =
        suspended === "true" ? true : { $ne: true };
    }

    const total = await UserModel.countDocuments(query);
    const users = await UserModel.find(query)
      .select("-password")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    return res.json({
      users,
      total,
      page,
      pages: Math.ceil(total / limit),
    });
  } catch (err) {
    console.error("/api/admin/users GET error", err);
    return res.status(500).json({ error: "Failed to list users" });
  }
});

// Get user details
router.get("/:id", requireAuth, requireRole("admin"), async (req: AuthRequest, res) => {
  try {
    const user = await UserModel.findById(req.params.id).select("-password");
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(user);
  } catch (err) {
    console.error("/api/admin/users/:id GET error", err);
    return res.status(500).json({ error: "Failed to fetch user" });
  }
});

// Suspend account
router.put("/:id/suspend", requireAuth, requireRole("admin"), async (req: AuthRequest, res) => {
  try {
    const user = await UserModel.findById(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.role === "admin") {
      return res.status(409).json({
        error: "Admin accounts cannot be suspended through user management.",
      });
    }
    user.isSuspended = true;
    await user.save();
    return res.json({ success: true });
  } catch (err) {
    console.error("/api/admin/users/:id/suspend PUT error", err);
    return res.status(500).json({ error: "Failed to suspend user" });
  }
});

// Reactivate account
router.put("/:id/reactivate", requireAuth, requireRole("admin"), async (req: AuthRequest, res) => {
  try {
    const user = await UserModel.findById(req.params.id);
    if (!user) return res.status(404).json({ error: "User not found" });
    user.isSuspended = false;
    await user.save();
    return res.json({ success: true });
  } catch (err) {
    console.error("/api/admin/users/:id/reactivate PUT error", err);
    return res.status(500).json({ error: "Failed to reactivate user" });
  }
});
import { deletePrivateIdImage } from "../services/idDocuments.js";

// Delete account
router.delete("/:id", requireAuth, requireRole("admin"), async (req: AuthRequest, res) => {
  try {
    const user = await UserModel.findById(req.params.id).select(
      "+idFrontDocumentId +idBackDocumentId"
    );
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.role === "admin") {
      return res.status(409).json({
        error: "Admin accounts cannot be deleted through user management.",
      });
    }
    const documentIds = [user.idFrontDocumentId, user.idBackDocumentId];
    await user.deleteOne();
    const deleteResults = await Promise.allSettled(documentIds.map(deletePrivateIdImage));
    const cleanupFailures = deleteResults.filter(result => result.status === "rejected").length;
    if (cleanupFailures) {
      console.error("[Admin.Users] Private document cleanup incomplete", { cleanupFailures });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error("/api/admin/users/:id DELETE error", err);
    return res.status(500).json({ error: "Failed to delete user" });
  }
});

export default router;
