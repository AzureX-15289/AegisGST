"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ApiError, api } from "@/lib/apiClient";
import type { MeMembership, MeUser, Uuid } from "@/types/contracts";
import { ErrorBanner } from "@/components/ui/ErrorBanner";

interface AuthContextValue {
  user: MeUser | null;
  memberships: MeMembership[];
  currentOrg: MeMembership | null;
  loading: boolean;
  refresh: () => Promise<boolean>;
  setCurrentOrg: (orgId: Uuid) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<MeUser | null>(null);
  const [memberships, setMemberships] = useState<MeMembership[]>([]);
  const [currentOrgId, setCurrentOrgId] = useState<Uuid | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const applyAccount = useCallback((me: Awaited<ReturnType<typeof api.auth.me>>) => {
    setError(null);
    setUser(me.user);
    setMemberships(me.memberships);
    setCurrentOrgId((current) =>
      me.memberships.some((membership) => membership.org_id === current)
        ? current
        : (me.memberships[0]?.org_id ?? null),
    );
  }, []);

  const clearAccount = useCallback((requestError: unknown) => {
    setUser(null);
    setMemberships([]);
    setCurrentOrgId(null);
    if (requestError instanceof ApiError && requestError.isUnauthorized()) {
      setError(null);
    } else {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to load your account. Please try again.",
      );
    }
  }, []);

  const loadAccount = useCallback(async () => {
    try {
      applyAccount(await api.auth.me());
      return true;
    } catch (requestError) {
      clearAccount(requestError);
      return false;
    } finally {
      setLoading(false);
    }
  }, [applyAccount, clearAccount]);

  const refresh = useCallback(async () => {
    setLoading(true);
    return loadAccount();
  }, [loadAccount]);

  useEffect(() => {
    let active = true;
    void api.auth
      .me()
      .then((me) => {
        if (active) applyAccount(me);
      })
      .catch((requestError: unknown) => {
        if (active) clearAccount(requestError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applyAccount, clearAccount]);

  const setCurrentOrg = useCallback(
    (orgId: Uuid) => {
      if (memberships.some((membership) => membership.org_id === orgId)) {
        setCurrentOrgId(orgId);
      }
    },
    [memberships],
  );

  const logout = useCallback(async () => {
    await api.auth.logout();
    await refresh();
  }, [refresh]);

  const currentOrg =
    memberships.find((membership) => membership.org_id === currentOrgId) ?? null;
  const value = useMemo(
    () => ({
      user,
      memberships,
      currentOrg,
      loading,
      refresh,
      setCurrentOrg,
      logout,
    }),
    [user, memberships, currentOrg, loading, refresh, setCurrentOrg, logout],
  );

  return (
    <AuthContext.Provider value={value}>
      {error && (
        <div className="fixed left-4 right-4 top-4 z-40 mx-auto max-w-2xl">
          <ErrorBanner
            message={error}
            onDismiss={() => setError(null)}
            onRetry={() => void refresh()}
          />
        </div>
      )}
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
