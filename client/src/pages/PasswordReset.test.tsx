import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    requestPasswordResetOtp: vi.fn(),
    verifyPasswordResetOtp: vi.fn(),
    completePasswordReset: vi.fn(),
  }),
}));

vi.mock("wouter", async () => {
  const { createElement } = await import("react");
  return {
    Link: ({
      href,
      children,
      ...props
    }: {
      href: string;
      children: ReactNode;
      [key: string]: unknown;
    }) => createElement("a", { href, ...props }, children),
    useLocation: () => ["/forgot-password", vi.fn()],
  };
});

import PasswordReset from "./PasswordReset.js";

describe("PasswordReset mobile controls", () => {
  it("renders the phone field and primary action at 44px minimum height", () => {
    const markup = renderToStaticMarkup(createElement(PasswordReset));
    const phoneInput = markup.match(
      /<input\b[^>]*id="reset-phone"[^>]*>/
    )?.[0];
    const sendButton = markup.match(
      /<button\b[^>]*type="submit"[^>]*>Send reset code<\/button>/
    )?.[0];

    expect(phoneInput).toContain("h-11");
    expect(sendButton).toContain("h-11");
  });
});
