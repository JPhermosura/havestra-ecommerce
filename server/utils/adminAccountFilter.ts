export const ADMIN_ACCOUNT_ROLES = ["buyer", "seller", "admin"] as const;

export type AdminAccountRole = (typeof ADMIN_ACCOUNT_ROLES)[number];

const adminAccountRoleSet = new Set<string>(ADMIN_ACCOUNT_ROLES);

export function isAdminAccountRole(value: unknown): value is AdminAccountRole {
  return typeof value === "string" && adminAccountRoleSet.has(value);
}

export function adminAccountFilter(role?: AdminAccountRole) {
  return {
    role: role ?? { $in: [...ADMIN_ACCOUNT_ROLES] },
  };
}
