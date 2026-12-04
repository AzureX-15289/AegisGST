"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { ApiError, api } from "@/lib/apiClient";
import type { MeMembership, MeUser, Uuid } from "@/types/contracts";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import {
  GST_GLOSSARY,
  I18nProvider,
  normalizeLocale,
  translate,
  type Locale,
  type TranslationKey,
} from "@/lib/i18n";

interface AuthContextValue {
  user: MeUser | null;
  memberships: MeMembership[];
  currentOrg: MeMembership | null;
  loading: boolean;
  slowWakeup: boolean;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  glossary: (typeof GST_GLOSSARY)[Locale];
  t: (
    key: TranslationKey,
    variables?: Record<string, string | number>,
  ) => string;
  refresh: () => Promise<boolean>;
  setCurrentOrg: (orgId: Uuid) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<MeUser | null>(null);
  const [memberships, setMemberships] = useState<MeMembership[]>([]);
  const [currentOrgId, setCurrentOrgId] = useState<Uuid | null>(null);
  const [loading, setLoading] = useState(true);
  const [slowWakeup, setSlowWakeup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locale, setLocaleState] = useState<Locale>("en");
  const localePreference = useRef<Locale | null>(null);
  const localeResolved = useRef(false);

  const applyAccount = useCallback((me: Awaited<ReturnType<typeof api.auth.me>>) => {
    setError(null);
    setUser(me.user);
    setMemberships(me.memberships);
    localeResolved.current = true;
    setLocaleState(
      localePreference.current ?? normalizeLocale(me.user.locale),
    );
    setCurrentOrgId((current) =>
      me.memberships.some((membership) => membership.org_id === current)
        ? current
        : (me.memberships[0]?.org_id ?? null),
    );
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (localeResolved.current || localePreference.current) return;
      try {
        const savedLocale = window.localStorage.getItem("aegis-locale");
        if (savedLocale) setLocaleState(normalizeLocale(savedLocale));
      } catch {
        // The default locale remains available when browser storage is disabled.
      }
    });
    return () => window.cancelAnimationFrame(frame);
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

  const refresh = useCallback(async () => {
    setSlowWakeup(false);
    setLoading(true);
    try {
      const me = await api.auth.me();
      applyAccount(me);
      return true;
    } catch (requestError) {
      clearAccount(requestError);
      return false;
    } finally {
      setSlowWakeup(false);
      setLoading(false);
    }
  }, [applyAccount, clearAccount]);

  useEffect(() => {
    if (!loading) return;

    const timer = setTimeout(() => setSlowWakeup(true), 3000);
    return () => clearTimeout(timer);
  }, [loading]);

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
        if (active) {
          setSlowWakeup(false);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [applyAccount, clearAccount]);

  useEffect(() => {
    if (loading || !user) return;
    const isAccountRoute =
      pathname === "/account" || pathname.startsWith("/account/");
    const isCaWorkspaceRoute =
      pathname === "/accountant" || pathname.startsWith("/accountant/");
    const isCaAuthRoute =
      pathname === "/ca/login" || pathname === "/ca/signup";

    if (user.account_type === "ca" && !isAccountRoute && !isCaWorkspaceRoute) {
      router.replace("/accountant");
    } else if (
      user.account_type === "client" &&
      (isCaWorkspaceRoute || isCaAuthRoute)
    ) {
      router.replace("/dashboard");
    }
  }, [loading, pathname, router, user]);

  const setCurrentOrg = useCallback(
    (orgId: Uuid) => {
      if (memberships.some((membership) => membership.org_id === orgId)) {
        setCurrentOrgId(orgId);
      }
    },
    [memberships],
  );

  const setLocale = useCallback(
    (nextLocale: Locale) => {
      localePreference.current = nextLocale;
      localeResolved.current = true;
      setLocaleState(nextLocale);
      try {
        window.localStorage.setItem("aegis-locale", nextLocale);
      } catch {
        // The selection remains active in memory for this session.
      }
      if (!user) return;
      void api.auth
        .updateProfile({ locale: nextLocale })
        .then((updatedUser) => setUser(updatedUser))
        .catch((requestError: unknown) => {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Could not save your language preference.",
          );
        });
    },
    [user],
  );

  const t = useCallback(
    (key: TranslationKey, variables?: Record<string, string | number>) =>
      translate(locale, key, variables),
    [locale],
  );
  const glossary = GST_GLOSSARY[locale];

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
      slowWakeup,
      locale,
      setLocale,
      glossary,
      t,
      refresh,
      setCurrentOrg,
      logout,
    }),
    [
      user,
      memberships,
      currentOrg,
      loading,
      slowWakeup,
      locale,
      setLocale,
      glossary,
      t,
      refresh,
      setCurrentOrg,
      logout,
    ],
  );

  return (
    <I18nProvider locale={locale}>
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
    </I18nProvider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
