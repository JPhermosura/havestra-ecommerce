import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { role: "admin", id: "synthetic-admin" },
    logout: vi.fn(),
  }),
}));

vi.mock("axios", () => ({
  default: { get: vi.fn(), put: vi.fn(), isAxiosError: () => false },
}));

import AdminVerificationPanel from "./AdminVerificationPanel.js";

describe("AdminVerificationPanel", () => {
  it("uses shared statistic cards and keeps the Back arrow visible", () => {
    const markup = renderToStaticMarkup(
      createElement(AdminVerificationPanel)
    );

    expect(markup).toContain("Identity review");
    expect(markup).toContain("Refresh queue");
    expect(markup).toContain("Back to queue");
    expect(markup).toContain("lucide-arrow-left");
    expect(markup).toContain("role-back-arrow");
    expect(markup).toContain("lucide-file-text");
    expect(markup).toContain("lucide-users");
    expect(markup).toContain("dashboard-card-icon");
    expect(markup).toContain("bg-gradient-to-br from-white to-emerald-50");
    expect(markup).toContain("Submissions match current filters");
  });
});
