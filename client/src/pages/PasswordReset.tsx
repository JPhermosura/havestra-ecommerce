import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Eye, EyeOff, Loader2, Lock, Phone } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ResetStep = "phone" | "otp" | "password" | "success";

const OTP_LIFETIME_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

export default function PasswordReset() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetProof, setResetProof] = useState<string | null>(null);
  const [step, setStep] = useState<ResetStep>("phone");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [resendAvailableAt, setResendAvailableAt] = useState<number | null>(
    null
  );
  const [now, setNow] = useState(Date.now());
  const submittingRef = useRef(false);
  const {
    requestPasswordResetOtp,
    verifyPasswordResetOtp,
    completePasswordReset,
  } = useAuth();
  const [, navigate] = useLocation();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const secondsUntilResend = resendAvailableAt
    ? Math.max(0, Math.ceil((resendAvailableAt - now) / 1000))
    : 0;
  const secondsUntilExpiry = otpExpiresAt
    ? Math.max(0, Math.ceil((otpExpiresAt - now) / 1000))
    : 0;

  const handleRequestCode = async (
    event?: React.FormEvent | React.MouseEvent
  ) => {
    event?.preventDefault();
    if (submittingRef.current) return;

    const normalizedPhone = phone.trim();
    if (!/^09\d{9}$/.test(normalizedPhone)) {
      setError("Enter a valid phone number starting with 09.");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setError("");
    setMessage("");
    try {
      await requestPasswordResetOtp(normalizedPhone);
      setPhone(normalizedPhone);
      setCode("");
      setResetProof(null);
      setStep("otp");
      setOtpExpiresAt(Date.now() + OTP_LIFETIME_MS);
      setResendAvailableAt(Date.now() + RESEND_COOLDOWN_MS);
      setMessage(
        "If an account exists for this number, the request has been received. " +
          "If you don't receive a code, wait before requesting another."
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not request a password reset code."
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleVerifyCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit verification code.");
      return;
    }
    if (!otpExpiresAt || Date.now() >= otpExpiresAt) {
      setError("This code has expired. Request a new code to continue.");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setError("");
    try {
      const proof = await verifyPasswordResetOtp(phone, code);
      setResetProof(proof);
      setCode("");
      setStep("password");
      setMessage("");
    } catch (verificationError) {
      setError(
        verificationError instanceof Error
          ? verificationError.message
          : "Could not verify the code."
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    if (newPassword.length < 6) {
      setError("Your new password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    if (!resetProof) {
      setError("Your reset verification has expired. Request a new code.");
      setStep("phone");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setError("");
    try {
      await completePasswordReset(phone, resetProof, newPassword);
      setResetProof(null);
      setNewPassword("");
      setConfirmPassword("");
      setStep("success");
      setMessage("");
    } catch (resetError) {
      setError(
        resetError instanceof Error
          ? resetError.message
          : "Could not reset the password."
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const changePhone = () => {
    setStep("phone");
    setCode("");
    setResetProof(null);
    setNewPassword("");
    setConfirmPassword("");
    setOtpExpiresAt(null);
    setResendAvailableAt(null);
    setError("");
    setMessage("");
  };

  const goToLogin = () => navigate("/login", { replace: true });

  return (
    <div className="verification-theme flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-lg bg-white p-8 shadow-lg">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-500 text-white">
            <Lock size={22} />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Reset password</h1>
          <p className="mt-2 text-sm text-gray-600">
            {step === "phone" &&
              "Enter your registered phone number to receive a reset code."}
            {step === "otp" && "Enter the 6-digit code if one arrives."}
            {step === "password" && "Choose a new password for your account."}
            {step === "success" && "Your password has been updated."}
          </p>
        </div>

        {step === "phone" && (
          <form onSubmit={handleRequestCode} className="space-y-4">
            <div>
              <label
                htmlFor="reset-phone"
                className="mb-2 block text-sm font-medium text-gray-700"
              >
                Phone number
              </label>
              <div className="relative">
                <Phone
                  className="absolute left-3 top-3 text-gray-400"
                  size={18}
                />
                <Input
                  id="reset-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={event => setPhone(event.target.value)}
                  placeholder="09171234567"
                  aria-describedby={error ? "reset-error" : undefined}
                  className="w-full pl-10"
                  disabled={isSubmitting}
                />
              </div>
            </div>
            {error && (
              <p id="reset-error" role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="mr-2 animate-spin" />
                  Requesting code...
                </>
              ) : (
                "Send reset code"
              )}
            </Button>
          </form>
        )}

        {step === "otp" && (
          <form onSubmit={handleVerifyCode} className="space-y-4">
            <p className="text-sm text-gray-600">
              If an account exists for{" "}
              <span className="font-medium">{phone}</span>, a 6-digit code may
              arrive. Codes expire in 10 minutes. If you don&apos;t receive one,
              wait before requesting another.
            </p>
            {message && (
              <p role="status" className="text-sm text-emerald-700">
                {message}
              </p>
            )}
            <div>
              <label
                htmlFor="reset-code"
                className="mb-2 block text-sm font-medium text-gray-700"
              >
                Verification code
              </label>
              <Input
                id="reset-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={event =>
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="000000"
                className="w-full text-center tracking-[0.4em]"
                disabled={isSubmitting || secondsUntilExpiry === 0}
              />
            </div>
            {secondsUntilExpiry === 0 ? (
              <p className="text-sm text-amber-700">
                This code has expired. Request a new code to continue.
              </p>
            ) : (
              <p className="text-sm text-gray-500">
                Code expires in {Math.floor(secondsUntilExpiry / 60)}:
                {String(secondsUntilExpiry % 60).padStart(2, "0")}.
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <Button
              type="submit"
              disabled={isSubmitting || secondsUntilExpiry === 0}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="mr-2 animate-spin" />
                  Verifying...
                </>
              ) : (
                "Verify code"
              )}
            </Button>
            <div className="flex items-center justify-between text-sm">
              <button
                type="button"
                onClick={changePhone}
                disabled={isSubmitting}
                className="text-gray-600 hover:text-gray-800"
              >
                Change phone
              </button>
              <button
                type="button"
                onClick={handleRequestCode}
                disabled={isSubmitting || secondsUntilResend > 0}
                className="font-medium text-emerald-700 disabled:text-gray-400"
              >
                {secondsUntilResend > 0
                  ? `Resend in ${secondsUntilResend}s`
                  : "Resend code"}
              </button>
            </div>
          </form>
        )}

        {step === "password" && (
          <form onSubmit={handleSetPassword} className="space-y-4">
            <PasswordField
              id="new-password"
              label="New password"
              value={newPassword}
              onChange={setNewPassword}
              visible={showNewPassword}
              onToggle={() => setShowNewPassword(value => !value)}
              disabled={isSubmitting}
            />
            <PasswordField
              id="confirm-password"
              label="Confirm new password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              visible={showConfirmPassword}
              onToggle={() => setShowConfirmPassword(value => !value)}
              disabled={isSubmitting}
            />
            <p className="text-xs text-gray-500">
              Passwords must be at least 6 characters long.
            </p>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="mr-2 animate-spin" />
                  Updating password...
                </>
              ) : (
                "Set new password"
              )}
            </Button>
            <button
              type="button"
              onClick={changePhone}
              disabled={isSubmitting}
              className="w-full text-sm text-gray-600 hover:text-gray-800"
            >
              Start over
            </button>
          </form>
        )}

        {step === "success" && (
          <div className="space-y-4 text-center">
            <p role="status" className="text-emerald-700">
              Your password was reset successfully. You can now sign in with
              your new password.
            </p>
            <Button
              type="button"
              onClick={goToLogin}
              className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white"
            >
              Return to sign in
            </Button>
          </div>
        )}

        {step !== "success" && (
          <div className="mt-6 text-center">
            <Link
              href="/login"
              className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 hover:text-emerald-800"
            >
              <ArrowLeft size={16} />
              Back to sign in
            </Link>
          </div>
        )}
        {step === "success" && (
          <p className="mt-6 text-center text-sm text-gray-600">
            Need another account?{" "}
            <Link
              href="/login"
              className="font-medium text-emerald-700 hover:text-emerald-800"
            >
              Sign in
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  visible,
  onToggle,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  visible: boolean;
  onToggle: () => void;
  disabled: boolean;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-medium text-gray-700"
      >
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          value={value}
          onChange={event => onChange(event.target.value)}
          placeholder="At least 6 characters"
          className="w-full pr-10"
          disabled={disabled}
        />
        <button
          type="button"
          onClick={onToggle}
          aria-label={
            visible
              ? `Hide ${label.toLowerCase()}`
              : `Show ${label.toLowerCase()}`
          }
          className="absolute right-3 top-2/4 -translate-y-2/4 text-gray-500 hover:text-gray-700"
          disabled={disabled}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}
