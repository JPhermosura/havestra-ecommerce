import { AxiosError } from "axios";
import { describe, expect, it } from "vitest";
import { getRegistrationErrorMessage } from "./AuthContext.js";

describe("registration request errors", () => {
  it("explains how to recover from a network failure", () => {
    expect(
      getRegistrationErrorMessage(new AxiosError("Network Error", "ERR_NETWORK"))
    ).toContain("If the account was created, sign in instead.");
  });

  it("explains how to recover from a timed-out request", () => {
    expect(
      getRegistrationErrorMessage(
        new AxiosError("Request timed out", "ECONNABORTED")
      )
    ).toContain("Registration timed out");
  });

  it("directs duplicate-phone registrations to sign in", () => {
    const error = Object.assign(
      new AxiosError("Request failed", "ERR_BAD_REQUEST"),
      {
        response: {
          data: { error: "Phone number already registered." },
          status: 409,
        },
      }
    );

    expect(getRegistrationErrorMessage(error)).toBe(
      "An account already uses this phone number. Sign in to continue."
    );
  });

  it("preserves safe server validation messages", () => {
    const error = Object.assign(
      new AxiosError("Request failed", "ERR_BAD_REQUEST"),
      {
        response: {
          data: { error: "Secure ID document storage is unavailable." },
          status: 503,
        },
      }
    );

    expect(getRegistrationErrorMessage(error)).toBe(
      "Secure ID document storage is unavailable."
    );
  });
});
