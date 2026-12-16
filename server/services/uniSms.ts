const UNISMS_SMS_URL = "https://unismsapi.com/api/sms";

export type UniSmsConfig = {
  apiKey: string;
  senderId: string;
};

export class UniSmsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UniSmsError";
  }
}

function sanitizeProviderDetail(
  value: string,
  config: UniSmsConfig,
  phone: string
) {
  const encodedCredentials = Buffer.from(`${config.apiKey}:`).toString("base64");
  return value
    .replaceAll(config.apiKey, "[redacted]")
    .replaceAll(encodedCredentials, "[redacted]")
    .replaceAll(phone, "[redacted]")
    .replace(
      /\b((?:proxy-)?authorization)\b\s*[:=][\s\S]*$/gi,
      "$1=[redacted]"
    )
    .replace(/\bBasic\s+[A-Za-z0-9+/=_-]+/gi, "Basic [redacted]")
    .replace(
      /\b(api[_ -]?key|token|password)\b\s*[:=]\s*[^,\s;]+/gi,
      "$1=[redacted]"
    )
    .replace(/(?:\+|00)?\s*\(?\d(?:[\s().-]*\d){8,}\)?/g, "[redacted]")
    .replace(/\d(?:[\s().-]*\d){5,}/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function collectValidationErrors(
  value: unknown,
  config: UniSmsConfig,
  phone: string,
  field = "",
  depth = 0
): string[] {
  if (depth > 3) return [];

  if (typeof value === "string" || typeof value === "number") {
    const detail = sanitizeProviderDetail(String(value), config, phone);
    return detail ? [field ? `${field}: ${detail}` : detail] : [];
  }

  if (Array.isArray(value)) {
    return value.flatMap(item =>
      collectValidationErrors(item, config, phone, field, depth + 1)
    );
  }

  if (typeof value === "object" && value !== null) {
    return Object.entries(value as Record<string, unknown>).flatMap(
      ([key, nested]) =>
        collectValidationErrors(
          nested,
          config,
          phone,
          field ? `${field}.${key}` : key,
          depth + 1
        )
    );
  }

  return [];
}

function getProviderErrorDetails(
  payload: unknown,
  config: UniSmsConfig,
  phone: string
) {
  if (typeof payload !== "object" || payload === null) {
    return "malformed response";
  }

  const body = payload as Record<string, unknown>;
  const message =
    typeof body.message === "object" && body.message !== null
      ? (body.message as Record<string, unknown>)
      : undefined;
  const fields = [
    body.error,
    body.error_code,
    body.code,
    typeof body.message === "string" ? body.message : undefined,
    message?.fail_reason,
  ]
    .filter(
      (value): value is string | number =>
        typeof value === "string" || typeof value === "number"
    )
    .map(value => sanitizeProviderDetail(String(value), config, phone))
    .filter(Boolean);

  // UniSMS returns HTTP 422 validation and account/credit failures in "errors".
  // Extract only bounded, sanitized leaf messages; never log the raw response.
  fields.push(
    ...collectValidationErrors(body.errors, config, phone).slice(0, 6)
  );

  return fields.length ? fields.join("; ").slice(0, 240) : "no provider error details";
}

function logProviderFailure(
  status: number | null,
  details: string
) {
  console.error("[UniSMS] SMS delivery failed", { status, details });
}

export function getUniSmsConfig(): UniSmsConfig {
  const apiKey = process.env.UNISMS_API_KEY?.trim();
  const senderId = process.env.UNISMS_SENDER_ID?.trim() || "Unisoft";
  if (!apiKey) {
    throw new UniSmsError("Phone verification is temporarily unavailable.");
  }

  return { apiKey, senderId };
}

function formatUniSmsRecipient(phone: string) {
  const compactPhone = phone.trim().replace(/[\s().-]/g, "");
  if (/^09\d{9}$/.test(compactPhone)) {
    return `+63${compactPhone.slice(1)}`;
  }
  if (/^\+?639\d{9}$/.test(compactPhone)) {
    return compactPhone.startsWith("+") ? compactPhone : `+${compactPhone}`;
  }

  throw new UniSmsError("Phone number must be a valid Philippine mobile number.");
}

export async function sendUniSms(
  config: UniSmsConfig,
  phone: string,
  content: string
) {
  const recipient = formatUniSmsRecipient(phone);
  let response: Response;
  try {
    response = await fetch(UNISMS_SMS_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.apiKey}:`).toString(
          "base64"
        )}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient,
        content,
        sender_id: config.senderId,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const errorName =
      error instanceof Error &&
      ["AbortError", "TimeoutError", "TypeError"].includes(error.name)
        ? error.name
        : "NetworkError";
    logProviderFailure(null, errorName);
    throw new UniSmsError(
      "Could not deliver the verification code. Please try again later."
    );
  }

  let responseText: string;
  try {
    responseText = await response.text();
  } catch {
    logProviderFailure(response.status, "could not read provider response");
    throw new UniSmsError(
      "Could not deliver the verification code. Please try again later."
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(responseText);
  } catch {
    logProviderFailure(response.status, "malformed JSON response");
    throw new UniSmsError(
      "Could not deliver the verification code. Please try again later."
    );
  }

  if (!response.ok || response.status !== 201) {
    logProviderFailure(
      response.status,
      getProviderErrorDetails(payload, config, phone)
    );
    throw new UniSmsError(
      "Could not deliver the verification code. Please try again later."
    );
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("message" in payload) ||
    typeof payload.message !== "object" ||
    payload.message === null ||
    !("status" in payload.message) ||
    payload.message.status !== "pending" ||
    !("fail_reason" in payload.message) ||
    payload.message.fail_reason != null
  ) {
    logProviderFailure(
      response.status,
      getProviderErrorDetails(payload, config, phone)
    );
    throw new UniSmsError(
      "Could not deliver the verification code. Please try again later."
    );
  }
}
