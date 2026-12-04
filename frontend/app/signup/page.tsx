"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { ApiError, api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";

export default function SignupPage() {
  const router = useRouter();
  const { user, loading: authLoading, refresh } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [orgName, setOrgName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!authLoading && user) router.replace("/");
  }, [authLoading, router, user]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.auth.signup({ email, password, org_name: orgName });
      if (!(await refresh())) {
        setError(
          "Your account was created, but the session could not be verified. Please log in.",
        );
        return;
      }
      router.push("/");
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 409) {
        setError("This email is already registered. Try logging in.");
      } else {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to create your account. Please try again.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (authLoading || user) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={user ? "Redirecting..." : "Checking your session..."} />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-md p-6 py-12 md:p-8">
      <Card title="Create account" subtitle="Set up your business workspace.">
        <form onSubmit={submit} className="space-y-4">
          <Input
            label="Business name"
            type="text"
            autoComplete="organization"
            required
            value={orgName}
            onChange={(event) => setOrgName(event.target.value)}
          />
          <Input
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Input
            label="Password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            hint="Use at least 8 characters."
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {error && (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" fullWidth loading={submitting}>
            Sign up
          </Button>
          <p className="text-sm text-gray-600">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-blue-700 underline">
              Log in
            </Link>
          </p>
        </form>
      </Card>
    </main>
  );
}
