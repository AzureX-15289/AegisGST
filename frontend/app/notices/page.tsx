"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { Textarea } from "@/components/ui/Textarea";
import { ApiError, api } from "@/lib/apiClient";
import { daysUntilDate, formatLocalDate, formatRupees } from "@/lib/formatters";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";
import type { NoticeItem, NoticeStatus } from "@/types/contracts";

const MAX_NOTICE_SIZE = 20 * 1024 * 1024;
const STATUS_PRIORITY: Record<NoticeStatus, number> = {
  open: 0,
  approved: 1,
  resolved: 2,
};

function prioritizeNotices(notices: NoticeItem[]): NoticeItem[] {
  return [...notices].sort((left, right) => {
    const statusOrder = STATUS_PRIORITY[left.status] - STATUS_PRIORITY[right.status];
    if (statusOrder !== 0) return statusOrder;
    return (left.due_date ?? "9999-12-31").localeCompare(
      right.due_date ?? "9999-12-31",
    );
  });
}

function statusTranslationKey(status: NoticeStatus) {
  if (status === "approved") return "statusApproved";
  if (status === "resolved") return "statusResolved";
  return "statusOpen";
}

export default function NoticesPage() {
  const router = useRouter();
  const {
    user,
    currentOrg,
    loading: authLoading,
    slowWakeup,
    locale,
    t,
    refresh,
  } = useAuth();
  const tr = useT();
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<"load" | "action">("load");
  const [success, setSuccess] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [loadedOrgId, setLoadedOrgId] = useState<string | null>(null);
  const uploadForm = useRef<HTMLFormElement>(null);

  const canManageNotices =
    currentOrg?.role === "owner" || currentOrg?.role === "accountant";
  const noticesLoading = loading || loadedOrgId !== currentOrg?.org_id;
  const prioritizedNotices = useMemo(
    () => prioritizeNotices(notices),
    [notices],
  );

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!currentOrg) {
      router.replace("/dashboard");
      return;
    }

    let active = true;
    api.notices
      .list(currentOrg.org_id)
      .then((result) => {
        if (active) {
          setNotices(result);
          setError(null);
          setLoadedOrgId(currentOrg.org_id);
          setDrafts(Object.fromEntries(result.map((notice) => [
            notice.id,
            notice.draft_reply,
          ])));
        }
      })
      .catch(async (requestError: unknown) => {
        if (!active) return;
        setLoadedOrgId(currentOrg.org_id);
        if (requestError instanceof ApiError && requestError.isUnauthorized()) {
          await refresh();
          if (active) router.replace("/login");
          return;
        }
        setErrorKind("load");
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to load notices. Please try again.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, currentOrg, refresh, reloadToken, router, user]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    if (!currentOrg || !canManageNotices) {
      setErrorKind("action");
      setError("Only owners and accountants can upload notices.");
      return;
    }
    if (!selectedFile) {
      setErrorKind("action");
      setError("Choose a PDF, JPEG, or PNG notice to continue.");
      return;
    }
    if (selectedFile.size > MAX_NOTICE_SIZE) {
      setErrorKind("action");
      setError("The notice file must be 20 MB or smaller.");
      return;
    }

    setUploading(true);
    try {
      const notice = await api.notices.upload(currentOrg.org_id, selectedFile);
      setNotices((current) => [...current, notice]);
      setDrafts((current) => ({
        ...current,
        [notice.id]: notice.draft_reply,
      }));
      setSelectedFile(null);
      uploadForm.current?.reset();
      setSuccess(t("noticeUploaded"));
    } catch (requestError) {
      setErrorKind("action");
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to triage this notice. Please try again.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleApprove(notice: NoticeItem) {
    if (!currentOrg || notice.status !== "open" || approvingId) return;
    setError(null);
    setSuccess(null);
    const draftReply = drafts[notice.id] ?? notice.draft_reply;
    if (!draftReply.trim()) {
      setErrorKind("action");
      setError("Add a reply before approving this draft.");
      return;
    }

    setApprovingId(notice.id);
    try {
      const updated = await api.notices.approve(
        currentOrg.org_id,
        notice.id,
        draftReply,
      );
      setNotices((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setDrafts((current) => ({
        ...current,
        [updated.id]: updated.draft_reply,
      }));
      setSuccess(t("approvalSaved"));
    } catch (requestError) {
      setErrorKind("action");
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to approve this reply. Please try again.",
      );
    } finally {
      setApprovingId(null);
    }
  }

  function retryNoticeLoad() {
    setError(null);
    setLoading(true);
    setReloadToken((token) => token + 1);
  }

  if (authLoading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner
          label={
            slowWakeup
              ? "Waking up compliance server (first load takes ~15s)..."
              : t("loading")
          }
        />
      </main>
    );
  }
  if (!user || !currentOrg) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={t("loading")} />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-6 py-10 md:p-8">
      <header>
        <p className="text-sm font-medium text-blue-700">{currentOrg.org_name}</p>
        <h1 className="mt-1 text-2xl font-bold text-gray-950">{t("noticeTitle")}</h1>
        <p className="mt-1 text-sm text-gray-600">{t("noticeDescription")}</p>
      </header>

      {error && (
        <ErrorBanner
          message={tr(error)}
          onDismiss={() => setError(null)}
          onRetry={errorKind === "load" ? retryNoticeLoad : undefined}
        />
      )}
      {success && (
        <p
          role="status"
          className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
        >
          {success}
        </p>
      )}

      {canManageNotices && (
        <Card title={t("uploadNotice")}>
          <form
            ref={uploadForm}
            className="space-y-4"
            onSubmit={(event) => void handleUpload(event)}
          >
            <Input
              type="file"
              label={t("noticeFile")}
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              disabled={uploading}
              onChange={(event) => {
                setSelectedFile(event.target.files?.[0] ?? null);
                setError(null);
              }}
            />
            <Button type="submit" loading={uploading}>
              {t("triageNotice")}
            </Button>
          </form>
        </Card>
      )}

      <section aria-label={t("noticeTitle")} className="space-y-4">
        {noticesLoading ? (
          <div className="py-12">
            <LoadingSpinner label={t("loadingNotices")} />
          </div>
        ) : error ? null : prioritizedNotices.length === 0 ? (
          <Card>
            <p className="py-4 text-center text-sm text-gray-600">
              {t("noNotices")}
            </p>
          </Card>
        ) : (
          prioritizedNotices.map((notice) => {
            const days = notice.due_date ? daysUntilDate(notice.due_date) : null;
            const deadlineLabel =
              days === null
                ? t("noDeadline")
                : days < 0
                  ? t("overdueByDays", { days: Math.abs(days) })
                  : days === 0
                    ? t("dueToday")
                    : t("dueInDays", { days });
            const deadlineClasses =
              days === null
                ? "bg-gray-100 text-gray-700"
                : days < 0
                ? "bg-red-100 text-red-800"
                : days <= 7
                  ? "bg-amber-100 text-amber-900"
                  : "bg-green-100 text-green-800";
            const approved = notice.status !== "open";

            return (
              <Card
                key={notice.id}
                title={notice.notice_type}
                subtitle={notice.reference_no
                  ? `${t("referenceNo")}: ${notice.reference_no}`
                  : undefined}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${deadlineClasses}`}>
                    {deadlineLabel}
                    {notice.due_date
                      ? ` · ${formatLocalDate(notice.due_date, locale)}`
                      : ""}
                  </span>
                  <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-700">
                    {t(statusTranslationKey(notice.status))}
                  </span>
                </div>

                <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-medium text-gray-500">{t("dueDate")}</dt>
                    <dd className="mt-1 text-sm text-gray-900">
                      {notice.due_date
                        ? formatLocalDate(notice.due_date, locale)
                        : t("noDeadline")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-gray-500">
                      {t("amountDemanded")}
                    </dt>
                    <dd className="mt-1 font-semibold tabular-nums text-gray-950">
                      {formatRupees(notice.amount_demanded, locale)}
                    </dd>
                  </div>
                </dl>

                <p className="mt-4 rounded-lg bg-blue-50 p-4 text-sm leading-6 text-blue-950">
                  {notice.plain_explanation}
                </p>

                <div className="mt-4 space-y-3">
                  <Textarea
                    label={t("draftReply")}
                    value={drafts[notice.id] ?? notice.draft_reply}
                    maxLength={20000}
                    rows={6}
                    disabled={approved || approvingId === notice.id}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [notice.id]: event.target.value,
                      }))
                    }
                  />
                  {notice.status === "open" && (
                    <Button
                      type="button"
                      loading={approvingId === notice.id}
                      disabled={Boolean(approvingId)}
                      onClick={() => void handleApprove(notice)}
                    >
                      {t("approveDraftReply")}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })
        )}
      </section>
    </main>
  );
}
