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

export function getUniSmsConfig(): UniSmsConfig {
  const apiKey = process.env.UNISMS_API_KEY?.trim();
  const senderId = process.env.UNISMS_SENDER_ID?.trim() || "Unisoft";
  if (!apiKey) {
    throw new UniSmsError("Phone verification is temporarily unavailable.");
  }

  return { apiKey, senderId };
}

export async function sendUniSms(
  config: UniSmsConfig,
  phone: string,
  content: string
) {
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
        recipient: phone,
        content,
        sender_id: config.senderId,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new UniSmsError(
      "Could not deliver the verification code. Please try again later."
    );
  }

  if (!response.ok || response.status !== 201) {
    throw new UniSmsError(
      "Could not deliver the verification code. Please try again later."
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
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
    throw new UniSmsError(
      "Could not deliver the verification code. Please try again later."
    );
  }
}
