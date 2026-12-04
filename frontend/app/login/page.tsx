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

export default function LoginPage() {
  const router = useRouter();
  const {
    user,
    loading: authLoading,
    slowWakeup,
    refresh,
  } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!authLoading && user) router.replace("/");
  }, [authLoading, router, user]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    const errors: Record<string, string> = {};
    const emailInput = event.currentTarget.elements.namedItem("email");
    if (!email.trim()) {
      errors.email = "Enter your email address.";
    } else if (
      emailInput instanceof HTMLInputElement &&
      emailInput.validity.typeMismatch
    ) {
      errors.email = "Enter a valid email address.";
    }
    if (!password) errors.password = "Enter your password.";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError("Please correct the highlighted fields.");
      return;
    }
    setSubmitting(true);
    try {
      await api.auth.login({ email: email.trim(), password });
      if (!(await refresh())) {
        setError("Login succeeded, but the session could not be verified. Please retry.");
        return;
      }
      router.push("/");
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        setError("Invalid email or password.");
      } else if (requestError instanceof ApiError && requestError.isValidation()) {
        setFieldErrors(requestError.fieldErrors);
        setError(requestError.message);
      } else {
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to log in. Please try again.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (authLoading || user) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner
          label={
            user
              ? "Redirecting..."
              : slowWakeup
                ? "Waking up compliance server (first load takes ~15s)..."
                : "Checking your session..."
          }
        />
      </main>
    );
  }

  function clearFieldError(field: string) {
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  return (
    <main className="mx-auto w-full max-w-md p-6 py-12 md:p-8">
      <Card title="Log in" subtitle="Access your AegisGST account.">
        <form noValidate onSubmit={submit} className="space-y-4">
          <Input
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            error={fieldErrors.email}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              clearFieldError("email");
            }}
          />
          <Input
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={1024}
            error={fieldErrors.password}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              clearFieldError("password");
            }}
          />
          {error && (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" fullWidth loading={submitting}>
            Log in
          </Button>
          <p className="text-sm text-gray-600">
            No account?{" "}
            <Link href="/signup" className="font-medium text-blue-700 underline">
              Sign up
            </Link>
          </p>
        </form>
      </Card>
    </main>
  );
}
