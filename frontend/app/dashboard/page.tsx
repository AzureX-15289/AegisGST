"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { useAuth } from "@/lib/authContext";

export default function DashboardPage() {
  const router = useRouter();
  const { user, memberships, currentOrg, loading, logout, setCurrentOrg } =
    useAuth();
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const redirectingAfterLogout = useRef(false);

  useEffect(() => {
    if (!loading && !user && !redirectingAfterLogout.current) {
      router.replace("/login");
    }
  }, [loading, router, user]);

  async function handleLogout() {
    setError(null);
    redirectingAfterLogout.current = true;
    setLoggingOut(true);
    try {
      await logout();
      router.replace("/");
    } catch (logoutError) {
      redirectingAfterLogout.current = false;
      setError(
        logoutError instanceof Error
          ? logoutError.message
          : "Unable to log out. Please try again.",
      );
    } finally {
      setLoggingOut(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label="Loading your dashboard..." />
      </main>
    );
  }
  if (!user) return null;

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 p-6 py-10 md:p-8">
      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-gray-500">AegisGST dashboard</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-950">
            Welcome back, {user.email}
          </h1>
        </div>
        <Button
          type="button"
          variant="ghost"
          loading={loggingOut}
          onClick={handleLogout}
        >
          Log out
        </Button>
      </header>

      {currentOrg ? (
        <Card title="Current organization">
          <div className="flex flex-wrap items-center justify-between gap-4">
            {memberships.length > 1 ? (
              <label className="flex items-center gap-3 text-sm font-medium text-gray-800">
                Organization
                <select
                  aria-label="Current organization"
                  value={currentOrg.org_id}
                  onChange={(event) => setCurrentOrg(event.target.value)}
                  className="rounded-md border border-gray-300 bg-white px-3 py-2"
                >
                  {memberships.map((membership) => (
                    <option key={membership.org_id} value={membership.org_id}>
                      {membership.org_name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="font-medium text-gray-900">{currentOrg.org_name}</p>
            )}
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium capitalize text-blue-800">
              {currentOrg.role}
            </span>
          </div>
        </Card>
      ) : (
        <Card title="No organization found">
          <p className="text-sm text-gray-600">
            This account does not currently have an organization membership.
          </p>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Upload a bill">
          <p className="mb-4 text-sm text-gray-600">
            Extract invoice details and review uncertain fields.
          </p>
          {currentOrg?.role === "owner" || currentOrg?.role === "accountant" ? (
            <Link
              href="/upload"
              className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
            >
              Upload a bill
            </Link>
          ) : (
            <p className="text-sm text-gray-500">
              Upload access is available to organization owners and accountants.
            </p>
          )}
        </Card>
        <Card title="View invoices">
          <p className="mb-4 text-sm text-gray-600">
            Review invoice details, extracted values, and compliance flags.
          </p>
          <Link
            href="/invoices"
            className="inline-flex items-center rounded-md border border-blue-600 bg-white px-4 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
          >
            View invoices
          </Link>
        </Card>
        <Card title="Leak Ledger">
          <p className="text-sm text-gray-600">
            Your compliance risks and potential savings will appear here.
          </p>
        </Card>
      </div>
    </main>
  );
}
