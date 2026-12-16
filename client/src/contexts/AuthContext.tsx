import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
} from "react";
import axios from "axios";
import {
  AUTH_TOKEN_KEY,
  AUTH_USER_KEY,
  LEGACY_AUTH_TOKEN_KEYS,
  LEGACY_AUTH_USER_KEYS,
  clearLegacyAuthSession,
  normalizeRole,
  persistAuthSession,
} from "./authSession";

export interface User {
  id: string;
  email?: string;
  name: string;
  role?: "buyer" | "seller" | "admin";
  phone?: string;
  address?: string;
  city?: string;
  country?: string;
  zipCode?: string;
  // Farmer-specific fields
  isFarmer?: boolean;
  farmName?: string;
  farmSize?: string;
  farmLocation?: string;
  idType?: string;
  isIdVerified?: boolean;
  idVerificationStatus?:
    | "not_submitted"
    | "pending"
    | "verified"
    | "pending_review"
    | "rejected";
  idNameConsistent?: boolean | null;
  latestReasonCode?:
    | "blurry_image"
    | "name_mismatch"
    | "expired_document"
    | "unsupported_document"
    | "other"
    | null;
  latestReasonNote?: string | null;
  farmType?: string; // e.g., "Rice Farm", "Vegetable Farm", "Mixed Crops"
  certifications?: string[]; // e.g., ["Organic", "GAP Certified"]
  farmDescription?: string;
  farmImages?: string[];
  yearsOfExperience?: number;
  contactInfo?: {
    phone: string;
    whatsapp?: string;
    email: string;
  };
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (phone: string, password: string) => Promise<User>;
  requestRegistrationOtp: (phone: string) => Promise<void>;
  verifyRegistrationOtp: (phone: string, code: string) => Promise<string>;
  requestPasswordResetOtp: (phone: string) => Promise<void>;
  verifyPasswordResetOtp: (phone: string, code: string) => Promise<string>;
  completePasswordReset: (
    phone: string,
    resetProof: string,
    newPassword: string
  ) => Promise<void>;
  register: (
    phone: string,
    registrationProof: string,
    password: string,
    name: string,
    role?: "buyer" | "seller",
    email?: string,
    farmName?: string,
    farmLocation?: string,
    idType?: string,
    idFrontImage?: File,
    idBackImage?: File,
    idConsent?: boolean,
    onUploadProgress?: (progress: number) => void
  ) => Promise<User>;
  logout: () => void;
  updateProfile: (profile: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function normalizeUser(userData: any): User {
  return {
    id: userData.id ?? userData._id ?? "",
    email: userData.email,
    name: userData.name,
    role: normalizeRole(userData.role),
    phone: userData.phone,
    address: userData.address,
    city: userData.city,
    country: userData.country,
    zipCode: userData.zipCode,
    isFarmer: userData.isFarmer,
    farmName: userData.farmName,
    farmSize: userData.farmSize,
    farmLocation: userData.farmLocation,
    idType: userData.idType,
    isIdVerified: userData.isIdVerified,
    idVerificationStatus:
      userData.idVerificationStatus ||
      (userData.isIdVerified ? "verified" : "not_submitted"),
    idNameConsistent: userData.idNameConsistent ?? null,
    latestReasonCode: userData.latestReasonCode ?? null,
    latestReasonNote: userData.latestReasonNote ?? null,
    farmType: userData.farmType,
    certifications: userData.certifications,
    farmDescription: userData.farmDescription,
    farmImages: userData.farmImages,
    yearsOfExperience: userData.yearsOfExperience,
    contactInfo: userData.contactInfo,
  };
}

export function getRegistrationErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const responseError = error.response?.data?.error;
    if (typeof responseError === "string" && responseError.trim()) {
      if (responseError === "Phone number already registered.") {
        return "An account already uses this phone number. Sign in to continue.";
      }
      return responseError;
    }
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return "Registration timed out. Check your connection, then try signing in before retrying.";
    }
    if (!error.response) {
      return "Could not reach the registration server. Check your connection and try again. If the account was created, sign in instead.";
    }
  }
  if (error instanceof Error) return error.message;
  return "Registration failed. Please try again.";
}

function setAxiosAuthToken(token: string | null) {
  if (token) {
    axios.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    delete axios.defaults.headers.common.Authorization;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const authErrorHandled = useRef(false);

  // Keep auth state in per-tab storage so role sessions do not overwrite each other.
  useEffect(() => {
    (async () => {
      for (const userKey of [AUTH_USER_KEY, ...LEGACY_AUTH_USER_KEYS]) {
        const storedProfile = sessionStorage.getItem(userKey);
        if (!storedProfile) continue;
        try {
          const parsedProfile = JSON.parse(storedProfile);
          if (parsedProfile && typeof parsedProfile === "object") {
            delete parsedProfile.idFrontImage;
            delete parsedProfile.idBackImage;
            sessionStorage.setItem(userKey, JSON.stringify(parsedProfile));
          }
        } catch {
          console.warn("[Auth] Ignored malformed cached profile");
        }
      }

      let savedToken =
        sessionStorage.getItem(AUTH_TOKEN_KEY) ||
        LEGACY_AUTH_TOKEN_KEYS.map(key => sessionStorage.getItem(key)).find(
          Boolean
        ) ||
        null;
      if (!savedToken) {
        savedToken =
          localStorage.getItem(AUTH_TOKEN_KEY) ||
          LEGACY_AUTH_TOKEN_KEYS.map(key => localStorage.getItem(key)).find(
            Boolean
          ) ||
          null;
        if (savedToken) sessionStorage.setItem(AUTH_TOKEN_KEY, savedToken);
      }
      const savedUserJson =
        sessionStorage.getItem(AUTH_USER_KEY) ||
        LEGACY_AUTH_USER_KEYS.map(key => sessionStorage.getItem(key)).find(
          Boolean
        );
      clearLegacyAuthSession();

      console.debug("[Auth] Initializing auth from storage", {
        savedToken: !!savedToken,
        savedUserJson: !!savedUserJson,
      });
      if (!savedToken) {
        console.debug("[Auth] No token found in storage");
        setIsLoading(false);
        return;
      }

      setToken(savedToken);
      setAxiosAuthToken(savedToken);

      try {
        const profileRes = await axios.get("/api/auth/profile");
        const profileUser = normalizeUser(profileRes.data);

        setUser(profileUser);
        setIsAuthenticated(true);
        sessionStorage.setItem(AUTH_USER_KEY, JSON.stringify(profileUser));
      } catch (err) {
        const e: any = err;
        const responseStatus = e?.response?.status;
        console.warn("[Auth] Profile fetch failed", {
          status: responseStatus,
          url: e?.config?.url,
        });

        if (responseStatus === 401 || responseStatus === 403) {
          setToken(null);
          setUser(null);
          setIsAuthenticated(false);
          setAxiosAuthToken(null);
          sessionStorage.removeItem(AUTH_TOKEN_KEY);
          sessionStorage.removeItem(AUTH_USER_KEY);
          console.debug(
            "[Auth] Cleared invalid auth storage after failed profile validation"
          );
        }

        console.error("[Auth] Profile restoration failed", {
          errorName: e instanceof Error ? e.name : "Error",
        });
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    setIsAuthenticated(!!user);
    console.debug("[Auth] isAuthenticated set to", !!user);
  }, [user]);

  const persistSession = (responseToken: string, userData: any) => {
    const normalizedUser = persistAuthSession(responseToken, userData);
    setToken(responseToken);
    setUser(normalizedUser);
    setIsAuthenticated(true);
    authErrorHandled.current = false;
    return normalizedUser;
  };

  const login = async (phone: string, password: string) => {
    if (isLoading) {
      console.debug(
        "[Auth] Login attempted while auth initialization is running"
      );
      throw new Error("Auth system is initializing");
    }

    setIsLoading(true);
    try {
      const response = await axios.post("/api/auth/login", { phone, password });

      const responseToken = response.data?.token;
      const userData = response.data?.user;
      if (!responseToken || !userData) {
        throw new Error("Login response missing token or user");
      }

      return persistSession(responseToken, userData);
    } catch (error: any) {
      let errorMessage = "Login failed. Please try again.";

      if (axios.isAxiosError(error)) {
        if (error.response?.data?.error) {
          errorMessage = String(error.response.data.error);
        } else if (
          error.code === "ECONNREFUSED" ||
          error.message.includes("Network Error")
        ) {
          errorMessage =
            "Unable to reach the authentication server. Make sure the backend is running on port 5000.";
        } else if (error.response?.status) {
          errorMessage = `Login failed (${error.response.status}). Please check your credentials and try again.`;
        } else if (error.message) {
          errorMessage = error.message;
        }
      } else if (error?.message) {
        errorMessage = error.message;
      }

      throw new Error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const requestRegistrationOtp = async (phone: string) => {
    try {
      await axios.post("/api/auth/register/otp/request", { phone });
    } catch (error: any) {
      throw new Error(
        error.response?.data?.error || "Could not request a verification code."
      );
    }
  };

  const verifyRegistrationOtp = async (phone: string, code: string) => {
    try {
      const response = await axios.post("/api/auth/register/otp/verify", {
        phone,
        code,
      });
      const proof = response.data?.registrationProof;
      if (typeof proof !== "string" || proof.length === 0) {
        throw new Error(
          "Verification response did not include registration proof."
        );
      }
      return proof;
    } catch (error: any) {
      throw new Error(
        error.response?.data?.error ||
          error.message ||
          "Could not verify the code."
      );
    }
  };

  const requestPasswordResetOtp = async (phone: string) => {
    try {
      await axios.post("/api/auth/password-reset/otp/request", { phone });
    } catch (error: any) {
      throw new Error(
        error.response?.data?.error ||
          "Could not request a password reset code."
      );
    }
  };

  const verifyPasswordResetOtp = async (phone: string, code: string) => {
    try {
      const response = await axios.post("/api/auth/password-reset/otp/verify", {
        phone,
        code,
      });
      const proof = response.data?.resetProof;
      if (typeof proof !== "string" || proof.length === 0) {
        throw new Error("Verification response did not include reset proof.");
      }
      return proof;
    } catch (error: any) {
      throw new Error(
        error.response?.data?.error ||
          error.message ||
          "Could not verify the code."
      );
    }
  };

  const completePasswordReset = async (
    phone: string,
    resetProof: string,
    newPassword: string
  ) => {
    try {
      await axios.post("/api/auth/password-reset/complete", {
        phone,
        resetProof,
        newPassword,
      });
    } catch (error: any) {
      throw new Error(
        error.response?.data?.error || "Could not reset the password."
      );
    }
  };

  const register = async (
    phone: string,
    registrationProof: string,
    password: string,
    name: string,
    role?: "buyer" | "seller",
    email?: string,
    farmName?: string,
    farmLocation?: string,
    idType?: string,
    idFrontImage?: File,
    idBackImage?: File,
    idConsent?: boolean,
    onUploadProgress?: (progress: number) => void
  ) => {
    if (!phone || !registrationProof || !password || !name) {
      throw new Error("Name, phone number, and password are required");
    }

    if (!/^09\d{9}$/.test(phone.trim())) {
      throw new Error("Phone number must start with 09 and contain 11 digits");
    }

    if (password.length < 6) {
      throw new Error("Password must be at least 6 characters");
    }
    const hasAnyIdImage = Boolean(idFrontImage || idBackImage);
    const isPassport = idType?.trim().toLowerCase() === "passport";
    const hasCompleteIdSubmission = Boolean(
      idFrontImage && (isPassport || idBackImage) && idType?.trim() && idConsent
    );
    if ((role === "seller" || hasAnyIdImage) && !hasCompleteIdSubmission) {
      throw new Error(
        isPassport
          ? "The passport information page, ID type, and consent are required for verification."
          : "Both ID photos, ID type, and consent are required for verification."
      );
    }

    try {
      const formData = new FormData();
      formData.append("phone", phone.trim());
      formData.append("registrationProof", registrationProof);
      formData.append("password", password);
      formData.append("name", name.trim());
      formData.append("role", role || "buyer");
      if (email?.trim()) formData.append("email", email.trim());
      if (farmName?.trim()) formData.append("farmName", farmName.trim());
      if (farmLocation?.trim())
        formData.append("farmLocation", farmLocation.trim());
      if (hasCompleteIdSubmission && idFrontImage && idType) {
        formData.append("idType", idType.trim());
        formData.append("idConsent", "true");
        formData.append("idFront", idFrontImage);
        if (idBackImage) formData.append("idBack", idBackImage);
      }

      const response = await axios.post("/api/auth/register", formData, {
        timeout: 120_000,
        onUploadProgress: event => {
          if (event.total)
            onUploadProgress?.(Math.round((event.loaded / event.total) * 100));
        },
      });
      const responseToken = response.data?.token;
      const userData = response.data?.user;
      if (!responseToken || !userData) {
        throw new Error("Registration response missing token or user");
      }
      return persistSession(responseToken, userData);
    } catch (error: unknown) {
      throw new Error(getRegistrationErrorMessage(error));
    }
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    setIsAuthenticated(false);
    authErrorHandled.current = false;
    sessionStorage.removeItem(AUTH_USER_KEY);
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
    for (const key of LEGACY_AUTH_USER_KEYS) sessionStorage.removeItem(key);
    for (const key of LEGACY_AUTH_TOKEN_KEYS) sessionStorage.removeItem(key);
    clearLegacyAuthSession();
    setAxiosAuthToken(null);
    console.debug("[Auth] User logged out and storage cleared");
  };

  // Add axios interceptor to handle 401 errors
  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      response => response,
      error => {
        const status = error?.response?.status;
        const url = error?.config?.url;
        const isSuspendedAccount =
          status === 403 &&
          error?.response?.data?.error ===
            "Account is suspended. Contact support.";
        // Clear invalid sessions and sessions blocked by account suspension.
        if (status === 401 || status === 403) {
          if (
            url &&
            (url.includes("/api/auth/profile") ||
              url.includes("/api/login") ||
              url.includes("/api/register") ||
              (status === 401 && url.includes("/api/admin/verifications")) ||
              isSuspendedAccount)
          ) {
            if (!authErrorHandled.current) {
              authErrorHandled.current = true;
              console.warn("[Auth] Received an authorization error", {
                status,
                url,
              });
              logout();
            }
          } else {
            console.warn("[Auth] A non-auth endpoint denied access", {
              status,
              url,
            });
          }
        }
        // Log non-auth errors as well for tracing
        if (!status) {
          console.error("[Auth] Network request failed", { url });
        }
        return Promise.reject(error);
      }
    );
    return () => axios.interceptors.response.eject(interceptor);
  }, []);

  const updateProfile = (profile: Partial<User>) => {
    if (user) {
      const updatedUser = { ...user, ...profile };
      setUser(updatedUser);
      sessionStorage.setItem(AUTH_USER_KEY, JSON.stringify(updatedUser));
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated,
        isLoading,
        login,
        requestRegistrationOtp,
        verifyRegistrationOtp,
        requestPasswordResetOtp,
        verifyPasswordResetOtp,
        completePasswordReset,
        register,
        logout,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    // Fail-safe: avoid crashing the entire app if provider is missing (HMR/circular import safe-guard)
    console.error(
      "useAuth must be used within AuthProvider — returning safe fallback"
    );
    return {
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      login: async () => {
        throw new Error("AuthProvider not initialized");
      },
      requestRegistrationOtp: async () => {
        throw new Error("AuthProvider not initialized");
      },
      verifyRegistrationOtp: async () => {
        throw new Error("AuthProvider not initialized");
      },
      requestPasswordResetOtp: async () => {
        throw new Error("AuthProvider not initialized");
      },
      verifyPasswordResetOtp: async () => {
        throw new Error("AuthProvider not initialized");
      },
      completePasswordReset: async () => {
        throw new Error("AuthProvider not initialized");
      },
      register: async () => {
        throw new Error("AuthProvider not initialized");
      },
      logout: () => {},
      updateProfile: () => {},
    } as AuthContextType;
  }
  return context;
}
