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
  const {
    user,
    loading: authLoading,
    slowWakeup,
    refresh,
  } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [orgName, setOrgName] = useState("");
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
    if (!orgName.trim()) {
      errors.org_name = "Enter your business name.";
    }
    const emailInput = event.currentTarget.elements.namedItem("email");
    if (!email.trim()) {
      errors.email = "Enter your email address.";
    } else if (
      emailInput instanceof HTMLInputElement &&
      emailInput.validity.typeMismatch
    ) {
      errors.email = "Enter a valid email address.";
    }
    if (password.length < 8) {
      errors.password = "Use at least 8 characters.";
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError("Please correct the highlighted fields.");
      return;
    }
    setSubmitting(true);
    try {
      await api.auth.signup({
        email,
        password,
        org_name: orgName.trim(),
      });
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
      } else if (requestError instanceof ApiError && requestError.isValidation()) {
        setFieldErrors(requestError.fieldErrors);
        setError(requestError.message);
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
      <Card title="Create account" subtitle="Set up your business workspace.">
        <form noValidate onSubmit={submit} className="space-y-4">
          <Input
            label="Business name"
            name="org_name"
            type="text"
            autoComplete="organization"
            required
            maxLength={255}
            error={fieldErrors.org_name}
            value={orgName}
            onChange={(event) => {
              setOrgName(event.target.value);
              clearFieldError("org_name");
            }}
          />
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
            autoComplete="new-password"
            minLength={8}
            maxLength={1024}
            required
            error={fieldErrors.password}
            hint="Use at least 8 characters."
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
