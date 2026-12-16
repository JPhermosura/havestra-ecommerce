import { Router } from "express";
import { UserModel } from "../models/User.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { escapeRegex } from "../utils/escapeRegex.js";

const router = Router();
const registrationFields =
  "name phone email role isFarmer isSellerApproved idVerificationStatus createdAt farmName farmLocation";

function sellerVerificationStatus(user: {
  isFarmer?: boolean;
  isSellerApproved?: boolean;
}): "pending" | "approved" | "rejected" {
  if (user.isSellerApproved) return "approved";
  return user.isFarmer === false ? "rejected" : "pending";
}

router.get("/", requireAuth, requireRole("admin"), async (req, res) => {
  const rawPage = req.query.page === undefined ? "1" : String(req.query.page);
  const rawLimit = req.query.limit === undefined ? "20" : String(req.query.limit);
  const page = Number(rawPage);
  const limit = Number(rawLimit);
  const search =
    typeof req.query.search === "string" ? req.query.search.trim() : "";
  const role =
    typeof req.query.role === "string" ? req.query.role.trim().toLowerCase() : "all";

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    search.length > 100 ||
    !["all", "buyer", "seller"].includes(role)
  ) {
    return res.status(400).json({
      error: "Invalid registration search, filter, or pagination parameters.",
    });
  }

  const filter: Record<string, unknown> = {
    role:
      role === "all" ? { $in: ["buyer", "seller"] } : role,
  };
  if (search) {
    const safeSearch = escapeRegex(search);
    filter.$or = [
      { name: { $regex: safeSearch, $options: "i" } },
      { phone: { $regex: safeSearch, $options: "i" } },
    ];
  }

  try {
    const [total, users] = await Promise.all([
      UserModel.countDocuments(filter),
      UserModel.find(filter)
        .select(registrationFields)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const registrations = users.map(user => ({
      id: String(user._id),
      name: user.name,
      phone: user.phone,
      ...(user.email ? { email: user.email } : {}),
      role: user.role,
      registeredAt: user.createdAt ?? null,
      ...(user.role === "seller"
        ? {
            sellerVerification: sellerVerificationStatus(user),
            ...(user.idVerificationStatus
              ? { idVerificationStatus: user.idVerificationStatus }
              : {}),
            ...(user.farmName ? { farmName: user.farmName } : {}),
            ...(user.farmLocation ? { farmLocation: user.farmLocation } : {}),
          }
        : {}),
    }));

    return res.json({
      registrations,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error("[Admin.Registrations] Failed to list registrations", {
      errorName: error instanceof Error ? error.name : "Error",
    });
    return res
      .status(500)
      .json({ error: "Failed to load registration records." });
  }
});

export default router;
