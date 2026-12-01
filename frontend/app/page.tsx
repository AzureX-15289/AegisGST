export const dynamic = "force-dynamic";

type HealthResponse = { status: string };

async function getHealth(): Promise<HealthResponse> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/health`, { cache: "no-store" });
    if (!res.ok) return { status: "down" };
    return (await res.json()) as HealthResponse;
  } catch {
    return { status: "down" };
  }
}

export default async function Home() {
  const health = await getHealth();
  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold">AegisGST</h1>
      <p className="mt-4">
        Backend:{" "}
        <span className={health.status === "ok" ? "text-green-600" : "text-red-600"}>
          {health.status}
        </span>
      </p>
    </div>
  );
}