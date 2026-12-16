import { afterEach, describe, expect, it, vi } from "vitest";
import {
  sendUniSms,
  type UniSmsConfig,
} from "../services/uniSms.js";

const config: UniSmsConfig = {
  apiKey: "synthetic-unisms-api-key",
  senderId: "Unisoft",
};
const phone = "09123456780";
const otp = "123456";
const content = `Your verification code is ${otp}.`;
const successBody = {
  message: { status: "pending", fail_reason: null },
};

function providerResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("UniSMS delivery", () => {
  it("uses the current endpoint and accepts the documented success response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(providerResponse(201, successBody));
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(sendUniSms(config, phone, content)).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe("https://unismsapi.com/api/sms");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.apiKey}:`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient: "+639123456780",
        content,
        sender_id: "Unisoft",
      }),
    });
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    ["09911234567", "+639911234567"],
    ["+63 991-123-4567", "+639911234567"],
    ["639911234567", "+639911234567"],
  ])("formats DITO recipient %s as %s for UniSMS", async (input, expected) => {
    const fetchMock = vi.fn().mockResolvedValue(providerResponse(201, successBody));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(sendUniSms(config, input, content)).resolves.toBeUndefined();

    const requestOptions = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(requestOptions.body))).toEqual({
      recipient: expected,
      content,
      sender_id: "Unisoft",
    });
  });

  it("rejects malformed recipients before making a provider request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendUniSms(config, "099123", content)).rejects.toMatchObject({
      name: "UniSmsError",
      message: "Phone number must be a valid Philippine mobile number.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([401, 403, 422, 429, 503])(
    "rejects HTTP %i with sanitized diagnostics",
    async status => {
      const providerError =
        `delivery failed for ${phone}; code ${otp}; api_key=${config.apiKey}`;
      const fetchMock = vi
        .fn()
        .mockResolvedValue(providerResponse(status, { error: providerError }));
      vi.stubGlobal("fetch", fetchMock);
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

      await expect(sendUniSms(config, phone, content)).rejects.toMatchObject({
        name: "UniSmsError",
        message:
          "Could not deliver the verification code. Please try again later.",
      });

      expect(log).toHaveBeenCalledWith(
        "[UniSMS] SMS delivery failed",
        expect.objectContaining({ status, details: expect.any(String) })
      );
      const diagnostics = JSON.stringify(log.mock.calls);
      expect(diagnostics).not.toContain(phone);
      expect(diagnostics).not.toContain(otp);
      expect(diagnostics).not.toContain(config.apiKey);
    }
  );

  it("captures sanitized UniSMS 422 validation details", async () => {
    const responseBody = {
      errors: {
        recipient: ["Recipient +639911234567 was rejected"],
        sender_id: ["Sender ID is not available for this account"],
      },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(providerResponse(422, responseBody));
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(sendUniSms(config, "09911234567", content)).rejects.toMatchObject({
      name: "UniSmsError",
    });

    expect(log).toHaveBeenCalledWith(
      "[UniSMS] SMS delivery failed",
      expect.objectContaining({
        status: 422,
        details: expect.stringContaining(
          "sender_id: Sender ID is not available for this account"
        ),
      })
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("+639911234567");
    expect(JSON.stringify(log.mock.calls)).not.toContain("09911234567");
  });

  it("redacts formatted phones, OTPs, API credentials, and full authorization headers", async () => {
    const encodedCredentials = Buffer.from(`${config.apiKey}:`).toString("base64");
    const providerDetail = [
      "E_PROVIDER",
      "SMS delivery rejected",
      "recipient +63 (912) 345-6780",
      "recipient 0912-345-6780",
      "recipient (0912) 345 6780",
      "OTP 654321",
      "OTP=123456X",
      "OTP 12-34-56",
      "OTP 12 34 56",
      "providerCodeABC123456XYZ",
      `api_key=${config.apiKey}`,
      `basic=${encodedCredentials}`,
      `Basic ${encodedCredentials}`,
      "Authorization: Bearer synthetic-header-token with trailing-secret",
    ].join("; ");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(providerResponse(403, { error: providerDetail }));
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(sendUniSms(config, phone, content)).rejects.toMatchObject({
      name: "UniSmsError",
    });

    const diagnostics = JSON.stringify(log.mock.calls);
    for (const secret of [
      "+63 (912) 345-6780",
      "0912-345-6780",
      "(0912) 345 6780",
      "654321",
      "123456",
      "12-34-56",
      "12 34 56",
      config.apiKey,
      encodedCredentials,
      "synthetic-header-token",
      "trailing-secret",
    ]) {
      expect(diagnostics).not.toContain(secret);
    }
    expect(diagnostics).toContain("E_PROVIDER");
    expect(diagnostics).toContain("SMS delivery rejected");
    expect(log).toHaveBeenCalledWith(
      "[UniSMS] SMS delivery failed",
      expect.objectContaining({
        status: 403,
        details: expect.stringContaining("E_PROVIDER"),
      })
    );
  });

  it("rejects malformed JSON and logs the provider status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("not-json", { status: 201 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(sendUniSms(config, phone, content)).rejects.toBeInstanceOf(
      Error
    );

    expect(log).toHaveBeenCalledWith("[UniSMS] SMS delivery failed", {
      status: 201,
      details: "malformed JSON response",
    });
  });

  it("rejects a malformed success payload", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(providerResponse(201, { message: { status: "pending" } }));
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(sendUniSms(config, phone, content)).rejects.toMatchObject({
      name: "UniSmsError",
    });

    expect(log).toHaveBeenCalledWith("[UniSMS] SMS delivery failed", {
      status: 201,
      details: "no provider error details",
    });
  });

  it("handles network timeouts without logging request data", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new DOMException("request timed out", "TimeoutError"));
    vi.stubGlobal("fetch", fetchMock);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(sendUniSms(config, phone, content)).rejects.toMatchObject({
      name: "UniSmsError",
    });

    expect(log).toHaveBeenCalledWith("[UniSMS] SMS delivery failed", {
      status: null,
      details: "TimeoutError",
    });
    const diagnostics = JSON.stringify(log.mock.calls);
    expect(diagnostics).not.toContain(phone);
    expect(diagnostics).not.toContain(otp);
    expect(diagnostics).not.toContain(config.apiKey);
  });
});
