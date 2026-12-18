"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { authAPI } from "./api";

export interface User {
  id: string;
  email: string;
  name?: string;
  role: "buyer" | "organizer";
}

interface AuthCtx {
  user: User | null;
  loading: boolean;
  authLoading: boolean;
  buyerLogin: (email: string, password: string) => Promise<void>;
  buyerRegister: (email: string, password: string, name?: string) => Promise<void>;
  orgLogin: (email: string, password: string) => Promise<void>;
  orgRegister: (email: string, password: string, name: string) => Promise<void>;
  demoLogin: (role: "buyer" | "organizer") => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => void;
  token: string | null;
}

const AuthContext = createContext<AuthCtx | null>(null);

function saveTokens(access: string, refresh: string, role: "buyer" | "organizer") {
  localStorage.setItem("fg_token", access);
  localStorage.setItem("fg_refresh", refresh);
  localStorage.setItem("fg_role", role);
}

function clearAuthStorage() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("fg_token");
  localStorage.removeItem("fg_refresh");
  localStorage.removeItem("fg_role");
  localStorage.removeItem("fg_admission_token");
}

function isTokenStructurallyValid(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const payloadJson = atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"));
    const payload = JSON.parse(payloadJson) as { exp?: number };
    if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) {
      return Boolean(localStorage.getItem("fg_refresh"));
    }
    return true;
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);

  const loadUser = useCallback(async () => {
    if (typeof window === "undefined") {
      setLoading(false);
      return;
    }

    const storedToken = localStorage.getItem("fg_token");
    const role = localStorage.getItem("fg_role");

    if (
      !storedToken ||
      (role !== "buyer" && role !== "organizer") ||
      !isTokenStructurallyValid(storedToken)
    ) {
      if (storedToken || role) clearAuthStorage();
      setUser(null);
      setToken(null);
      setLoading(false);
      return;
    }

    setToken(storedToken);
    try {
      const res = role === "organizer"
        ? await authAPI.orgMe()
        : await authAPI.buyerMe();
      setUser({ ...res.data, role });
      setToken(localStorage.getItem("fg_token") || storedToken);
    } catch {
      clearAuthStorage();
      setUser(null);
      setToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      await Promise.resolve();
      if (!active) return;
      await loadUser();
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, [loadUser]);

  const buyerLogin = async (email: string, password: string) => {
    const res = await authAPI.buyerLogin({ email, password });
    saveTokens(res.data.access_token, res.data.refresh_token, "buyer");
    setToken(res.data.access_token);
    await loadUser();
  };

  const buyerRegister = async (email: string, password: string, name?: string) => {
    const res = await authAPI.buyerRegister({ email, password, name });
    saveTokens(res.data.access_token, res.data.refresh_token, "buyer");
    setToken(res.data.access_token);
    await loadUser();
  };

  const orgLogin = async (email: string, password: string) => {
    const res = await authAPI.orgLogin({ email, password });
    saveTokens(res.data.access_token, res.data.refresh_token, "organizer");
    setToken(res.data.access_token);
    await loadUser();
  };

  const orgRegister = async (email: string, password: string, name: string) => {
    const res = await authAPI.orgRegister({ email, password, name });
    saveTokens(res.data.access_token, res.data.refresh_token, "organizer");
    setToken(res.data.access_token);
    await loadUser();
  };

  const demoLogin = async (role: "buyer" | "organizer") => {
    const res = await authAPI.demoLogin(role);
    saveTokens(res.data.access_token, res.data.refresh_token, role);
    setToken(res.data.access_token);
    await loadUser();
  };

  const logout = useCallback(() => {
    clearAuthStorage();
    setUser(null);
    setToken(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authLoading: loading,
        token,
        buyerLogin,
        buyerRegister,
        orgLogin,
        orgRegister,
        demoLogin,
        refreshUser: loadUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
