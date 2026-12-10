"use client";
import { PageHeader } from "@/components/ui/PageHeader";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { ApiError, api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";
import { fieldsNeedingReview } from "@/types/contracts";
import type {
  ExtractionConfidence,
  ExtractedInvoiceFields,
  ImageAnalysisResponse,
} from "@/types/contracts";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const invoiceFields: Array<{
  key: keyof ExtractedInvoiceFields;
  label: string;
  isAmount: boolean;
}> = [
  { key: "vendor_name", label: "Vendor", isAmount: false },
  { key: "vendor_gstin", label: "Vendor GSTIN", isAmount: false },
  { key: "invoice_no", label: "Invoice number", isAmount: false },
  { key: "invoice_date", label: "Invoice date", isAmount: false },
  { key: "taxable", label: "Taxable amount", isAmount: true },
  { key: "cgst", label: "CGST", isAmount: true },
  { key: "sgst", label: "SGST", isAmount: true },
  { key: "igst", label: "IGST", isAmount: true },
  { key: "total", label: "Total", isAmount: true },
];

const LOCALE_TAGS = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  mr: "mr-IN",
  te: "te-IN",
} as const;

function displayField(
  value: string | null,
  isAmount: boolean,
  locale: keyof typeof LOCALE_TAGS,
) {
  if (value === null || value === "") return "Not detected";
  if (!isAmount) return value;
  const amount = Number.parseFloat(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat(LOCALE_TAGS[locale], {
        style: "currency",
        currency: "INR",
      }).format(amount)
    : value;
}

export async function compressImageFile(file: File): Promise<File> {
  const imageUrl = URL.createObjectURL(file);
  const image = new window.Image();
  image.decoding = "async";
  image.src = imageUrl;
  try {
    await image.decode();
  } catch {
    throw new Error("Could not decode this image. Choose a valid JPEG or PNG.");
  } finally {
    URL.revokeObjectURL(imageUrl);
  }

  const scale = Math.min(1, 1280 / image.naturalWidth);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    throw new Error("Image compression is unavailable in this browser.");
  }
  context.drawImage(image, 0, 0, width, height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (compressed) => {
        if (compressed) resolve(compressed);
        else reject(new Error("Could not compress this image. Please try again."));
      },
      "image/jpeg",
      0.82,
    );
  });
  const filename = file.name.replace(/\.[^.]+$/, "") || "invoice";
  return new File([blob], `${filename}.jpg`, {
    type: "image/jpeg",
    lastModified: file.lastModified,
  });
}

export default function UploadPage() {
  const router = useRouter();
  const {
    user,
    memberships,
    currentOrg,
    locale,
    loading: authLoading,
    slowWakeup,
    refresh,
    setCurrentOrg,
  } = useAuth();
  const t = useT();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ImageAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [uploading, setUploading] = useState(false);
  const previewRef = useRef<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const canUpload =
    currentOrg?.role === "owner" || currentOrg?.role === "accountant";

  useEffect(() => {
    if (!authLoading && !user) router.replace("/login");
    else if (!authLoading && user && !currentOrg) router.replace("/dashboard");
  }, [authLoading, currentOrg, router, user]);

  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    setError(null);
    setRetryable(false);
    setResult(null);

    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    setPreviewUrl(null);
    setFile(null);

    if (!selected) return;
    const isImage =
      selected.type.startsWith("image/") ||
      /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(selected.name);
    if (!isImage && selected.size > MAX_FILE_SIZE) {
      setError(t("The file must be 10 MB or smaller."));
      return;
    }
    if (selected.size > 25 * 1024 * 1024) {
      setError(t("The file must be 25 MB or smaller."));
      return;
    }

    if (isImage) {
      const nextPreview = URL.createObjectURL(selected);
      previewRef.current = nextPreview;
      setPreviewUrl(nextPreview);
    }
    setFile(selected);
  }

  async function handleUpload() {
    if (uploading || !file || !currentOrg) return;
    const uploadFile = file;
    const orgId = currentOrg.org_id;
    setError(null);
    setUploading(true);
    try {
      let fileToUpload = uploadFile;
      const isImage =
        uploadFile.type.startsWith("image/") ||
        /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(uploadFile.name);
      if (isImage) {
        try {
          fileToUpload = await compressImageFile(uploadFile);
        } catch {
          fileToUpload = uploadFile;
        }
      }
      if (fileToUpload.size > MAX_FILE_SIZE) {
        setError(t("The file must be 10 MB or smaller."));
        return;
      }
      const analysis = await api.vision.analyzeImage(orgId, fileToUpload);
      setResult(analysis);
      setRetryable(false);
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setRetryable(
        !(requestError instanceof ApiError) || requestError.status >= 500,
      );
      setError(
        requestError instanceof ApiError && requestError.status === 502
          ? t("Could not read this bill. Try another image or retry.")
          : requestError instanceof Error
            ? t(requestError.message)
            : t("Unable to extract invoice details. Please try again."),
      );
    } finally {
      setUploading(false);
    }
  }

  function resetUpload() {
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    setPreviewUrl(null);
    setFile(null);
    setResult(null);
    setError(null);
    setRetryable(false);
  }

  if (authLoading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner
          label={
            slowWakeup
              ? t("Waking up compliance server (first load takes ~15s)...")
              : t("Checking your session...")
          }
        />
      </main>
    );
  }
  if (!user) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={t("Redirecting to login...")} />
      </main>
    );
  }
  if (!currentOrg) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={t("Redirecting to your dashboard...")} />
      </main>
    );
  }

  const reviewFields = new Set<keyof ExtractionConfidence>(
    result ? fieldsNeedingReview(result.confidence) : [],
  );

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-6 py-10 md:p-8">
      <PageHeader
        backHref="/dashboard"
        backLabel={t("Back to dashboard")}
        eyebrow={t("Bill extraction")}
        title={t("Upload a bill")}
        subtitle={
          currentOrg
            ? t("Uploading for {org}.", { org: currentOrg.org_name })
            : t("No organization is available for this account.")
        }
        orgName={currentOrg?.org_name}
      />
      {memberships.length > 1 && currentOrg && (
        <label className="flex flex-wrap items-center gap-3 text-sm font-medium text-gray-800">
          {t("Organization")}
          <select
            aria-label={t("Current organization")}
            value={currentOrg.org_id}
            disabled={uploading}
            onChange={(event) => {
              resetUpload();
              setCurrentOrg(event.target.value);
            }}
            className="rounded-md border border-gray-300 bg-white px-3 py-2"
          >
            {memberships.map((membership) => (
              <option key={membership.org_id} value={membership.org_id}>
                {membership.org_name}
              </option>
            ))}
          </select>
        </label>
      )}

      {error && (
        <ErrorBanner
          message={t(error)}
          onDismiss={() => setError(null)}
          onRetry={
            retryable && file && currentOrg
              ? () => void handleUpload()
              : undefined
          }
        />
      )}

      {!currentOrg ? (
        <Card title={t("Organization required")}>
          <p className="text-sm text-gray-600">
            {t("Join or create an organization before uploading invoices.")}
          </p>
        </Card>
      ) : !canUpload ? (
        <Card title={t("Upload permission required")}>
          <p className="text-sm text-gray-600">
            {t("Only organization owners and accountants can upload invoices.")}
          </p>
        </Card>
      ) : (
        <>
          {!result && (
            <Card title={t("Select or capture a bill")}>
              <div className="space-y-4">
                <Input
                  label={t("Invoice file")}
                  type="file"
                  accept="image/*,.pdf,application/pdf,.csv,.txt"
                  disabled={uploading}
                  onChange={chooseFile}
                  hint={t("PDF, photo, or image up to 10 MB.")}
                />

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={uploading}
                  onChange={chooseFile}
                  className="sr-only"
                />

                {previewUrl ? (
                  <div className="relative h-64 w-full overflow-hidden rounded-xl bg-slate-50 dark:bg-[#141C2F]">
                    <Image
                      src={previewUrl}
                      alt={t("Selected invoice preview")}
                      fill
                      unoptimized
                      className="object-contain"
                      sizes="(max-width: 768px) 100vw, 50vw"
                    />
                  </div>
                ) : file ? (
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-white/10 dark:bg-[#141C2F]">
                    <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                      {file.name}
                    </span>
                    <span className="ml-3 shrink-0 font-mono text-xs text-slate-500">
                      {file.type || t("Document")}
                    </span>
                  </div>
                ) : null}

                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={uploading}
                    onClick={() => cameraInputRef.current?.click()}
                    className="w-full sm:w-auto"
                  >
                    <span className="inline-flex items-center justify-center gap-2">
                      <svg
                        className="h-4 w-4 shrink-0"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                        <circle cx="12" cy="13" r="3" />
                      </svg>
                      <span>{t("Take photo")}</span>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    loading={uploading}
                    disabled={!file}
                    onClick={() => void handleUpload()}
                    className="w-full sm:w-auto"
                  >
                    {uploading ? t("Extracting...") : t("Extract invoice details")}
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {result && (
            <Card
              title={t("Extraction review")}
              subtitle={t("Invoice status: {status}", {
                status: t(result.status.replaceAll("_", " ")),
              })}
            >
              {result.duplicate && (
                <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                  {t("This bill has already been uploaded for this org.")}
                </p>
              )}
              <div className="grid gap-6 lg:grid-cols-2">
                {previewUrl && (
                  <div className="relative min-h-72 overflow-hidden rounded-lg bg-gray-50">
                    <Image
                      src={previewUrl}
                      alt={t("Uploaded invoice")}
                      fill
                      unoptimized
                      className="object-contain"
                      sizes="(max-width: 1024px) 100vw, 50vw"
                    />
                  </div>
                )}
                <dl className="grid content-start gap-3 sm:grid-cols-2">
                  {invoiceFields.map(({ key, label, isAmount }) => {
                    const confidence = result.confidence[key];
                    const needsReview = reviewFields.has(key);
                    return (
                      <div
                        key={key}
                        className={`rounded-lg border p-3 ${
                          needsReview
                            ? "border-amber-300 bg-amber-50"
                            : "border-gray-200 bg-white"
                        }`}
                      >
                        <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">
                          {label}
                        </dt>
                        <dd className="mt-1 break-words text-sm font-medium text-gray-900">
                          {t(displayField(result.extracted[key], isAmount, locale))}
                        </dd>
                        <dd className="mt-1 text-xs text-gray-500">
                          {needsReview
                            ? (
                                <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">
                                  {t("Needs review")}
                                </span>
                              )
                            : t("{percent}% confidence", {
                                percent: Math.round(confidence * 100),
                              })}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/dashboard"
                  className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                >
                  {t("Back to dashboard")}
                </Link>
                <Button type="button" variant="secondary" onClick={resetUpload}>
                  {t("Upload another")}
                </Button>
              </div>
            </Card>
          )}
        </>
      )}
    </main>
  );
}
