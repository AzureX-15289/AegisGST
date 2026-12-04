"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { useAuth } from "@/lib/authContext";

export default function Home() {
  const { user, memberships, loading, slowWakeup, logout } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    setError(null);
    setLoggingOut(true);
    try {
      await logout();
    } catch (logoutError) {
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
        <LoadingSpinner
          label={
            slowWakeup
              ? "Waking up compliance server (first load takes ~15s)..."
              : "Checking your session..."
          }
        />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto w-full max-w-3xl p-6 py-16 md:p-8 md:py-24">
        {error && (
          <div className="mb-6">
            <ErrorBanner message={error} onDismiss={() => setError(null)} />
          </div>
        )}
        <h1 className="text-4xl font-bold tracking-tight text-gray-950">AegisGST</h1>
        <p className="mt-3 max-w-xl text-lg text-gray-600">
          The shield between your business and the paperwork.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className="inline-flex items-center rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
          >
            Sign up
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-6 py-12 md:p-8">
      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-gray-500">AegisGST</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-950">
            Hi, {user.email}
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
      </div>
      <Card title="Your organizations">
        {memberships.length > 0 ? (
          <ul className="divide-y divide-gray-100">
            {memberships.map((membership) => (
              <li
                key={membership.org_id}
                className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
              >
                <span className="font-medium text-gray-900">
                  {membership.org_name}
                </span>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium capitalize text-gray-700">
                  {membership.role}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-600">
            No organizations are associated with this account.
          </p>
        )}
      </Card>
      <Link
        href="/dashboard"
        className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
      >
        Go to dashboard
      </Link>
    </main>
  );
}
