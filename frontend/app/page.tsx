"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Me = {
  user: { id: string; email: string; locale: string };
  memberships: { org_id: string; org_name: string; role: string }[];
};

export default function Home() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/me`, {
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setMe(d);
        setLoading(false);
      })
      .catch(() => {
        setMe(null);
        setLoading(false);
      });
  }, []);

  async function logout() {
    await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/logout`, {
      method: "POST",
      credentials: "include",
    });
    setMe(null);
    router.refresh();
  }

  if (loading) return <p className="p-8 text-gray-500">Loading...</p>;

  if (!me) {
    return (
      <div className="p-8 max-w-md">
        <h1 className="text-2xl font-bold">AegisGST</h1>
        <p className="mt-2 text-gray-600">
          The shield between your business and the paperwork.
        </p>
        <div className="mt-6 flex gap-3">
          <Link
            href="/login"
            className="rounded bg-black text-white px-4 py-2 text-sm"
          >
            Log in
          </Link>
          <Link href="/signup" className="rounded border px-4 py-2 text-sm">
            Sign up
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-md">
      <h1 className="text-2xl font-bold">Hi, {me.user.email}</h1>
      <ul className="mt-4 space-y-2">
        {me.memberships.map((m) => (
          <li key={m.org_id} className="border rounded p-3">
            <div className="font-medium">{m.org_name}</div>
            <div className="text-sm text-gray-500">{m.role}</div>
          </li>
        ))}
      </ul>
      <button onClick={logout} className="mt-6 text-sm underline">
        Log out
      </button>
    </div>
  );
}