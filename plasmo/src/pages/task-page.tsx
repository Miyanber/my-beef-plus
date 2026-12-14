import { AlertCircle, ClipboardList, ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageTitle } from "~components/page-title";
import { TaskView } from "~components/task/task-view";
import { BEEF2026_DASHBOARD_URL } from "~lib/parsers";
import { scrapeTasks } from "~lib/scrapers";
import {
  getBeef2026SyncStatusFromStorage,
  getBeef2026TaskStoreFromStorage,
  getBeef2026TaskSyncFromStorage,
  getSyncBeef2026TaskStore,
  getSyncBeef2026TaskSync,
  getSyncBeefPlusSurveyStore,
  getSyncBeefPlusSurveySync,
  isBeef2026SyncStale,
  requestBeef2026BackgroundSync,
  setSyncBeef2026TaskStoreCache,
  setSyncBeef2026TaskSync,
  setSyncBeefPlusSurveySync,
  watchBeef2026SyncStatus,
  watchBeef2026TaskStore,
  type Beef2026SyncStatus,
} from "~lib/storage-cache";
import { syncBeefPlusSurveys } from "~lib/survey-sync";
import type { TaskItem, TaskStore } from "~lib/timetable-data";
import { usePageData } from "~lib/use-page-data";
import { cn } from "~lib/utils";

function formatSyncTimestamp(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const ACCENT_STYLES = {
  emerald: {
    container:
      "border-emerald-300/80 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800/80 dark:bg-emerald-950/30 dark:text-emerald-200",
    switchTrack: "bg-emerald-600 dark:bg-emerald-500",
    divider: "bg-emerald-300/60 dark:bg-emerald-800/60",
    status: "text-emerald-700/85 dark:text-emerald-300/80",
    iconBtn:
      "text-emerald-700 hover:bg-emerald-200/60 dark:text-emerald-300 dark:hover:bg-emerald-800/50",
  },
  sky: {
    container:
      "border-sky-300/80 bg-sky-50/70 text-sky-900 dark:border-sky-800/80 dark:bg-sky-950/30 dark:text-sky-200",
    switchTrack: "bg-sky-600 dark:bg-sky-500",
    divider: "bg-sky-300/60 dark:bg-sky-800/60",
    status: "text-sky-700/85 dark:text-sky-300/80",
    iconBtn:
      "text-sky-700 hover:bg-sky-200/60 dark:text-sky-300 dark:hover:bg-sky-800/50",
  },
} as const;

interface SyncControlPillProps {
  label: string;
  enabled: boolean;
  onToggle: () => void;
  statusText: string;
  isSyncing: boolean;
  onManualSync: () => void;
  syncTitle: string;
  accent: keyof typeof ACCENT_STYLES;
  externalUrl?: string;
  externalTitle?: string;
}

function SyncControlPill({
  label,
  enabled,
  onToggle,
  statusText,
  isSyncing,
  onManualSync,
  syncTitle,
  accent,
  externalUrl,
  externalTitle,
}: SyncControlPillProps) {
  const styles = ACCENT_STYLES[accent];
  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition-colors",
        enabled ? styles.container : "border-border bg-card text-muted-foreground",
      )}
    >
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        onClick={onToggle}
        className="inline-flex items-center gap-2 font-semibold transition-opacity hover:opacity-85"
      >
        <span>{label}</span>
        <span
          aria-hidden="true"
          className={cn(
            "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors",
            enabled ? styles.switchTrack : "bg-muted-foreground/30",
          )}
        >
          <span
            className={cn(
              "inline-block size-3 rounded-full bg-white shadow-sm transition-transform",
              enabled ? "translate-x-3.5" : "translate-x-0.5",
            )}
          />
        </span>
      </button>

      {enabled && (
        <>
          <span className={cn("h-3.5 w-px", styles.divider)} />
          <span className={cn("text-[11px] tabular-nums", styles.status)}>{statusText}</span>
          <button
            type="button"
            onClick={onManualSync}
            disabled={isSyncing}
            title={syncTitle}
            aria-label={syncTitle}
            className={cn(
              "inline-flex size-5 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              styles.iconBtn,
            )}
          >
            <RefreshCw className={cn("size-3", isSyncing && "animate-spin")} />
          </button>
          {externalUrl && (
            <a
              href={externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={externalTitle}
              aria-label={externalTitle}
              className={cn(
                "inline-flex size-5 items-center justify-center rounded-md transition-colors",
                styles.iconBtn,
              )}
            >
              <ExternalLink className="size-3" />
            </a>
          )}
        </>
      )}
    </div>
  );
}

export function TaskPage() {
  const { data } = usePageData<TaskStore>({
    key: "taskStore",
    scrape: scrapeTasks,
  });

  const [beef2026SyncEnabled, setBeef2026SyncEnabled] = useState<boolean>(() => getSyncBeef2026TaskSync());
  const [beef2026Store, setBeef2026Store] = useState<TaskStore | undefined>(() => getSyncBeef2026TaskStore());
  const [syncStatus, setSyncStatus] = useState<Beef2026SyncStatus | undefined>(undefined);
  const autoSyncTriggeredRef = useRef(false);

  const [surveySyncEnabled, setSurveySyncEnabled] = useState<boolean>(() => getSyncBeefPlusSurveySync());
  const [surveyStore, setSurveyStore] = useState<TaskStore | undefined>(() => getSyncBeefPlusSurveyStore());
  const [isSurveySyncing, setIsSurveySyncing] = useState(false);
  const [surveyProgress, setSurveyProgress] = useState<{ completed: number; total: number } | null>(null);
  const [surveySyncError, setSurveySyncError] = useState<string | null>(null);
  const surveyAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;

    getBeef2026TaskSyncFromStorage().then((saved) => {
      if (!active) return;
      const enabled = typeof saved === "boolean" ? saved : getSyncBeef2026TaskSync();
      if (typeof saved === "boolean") {
        setBeef2026SyncEnabled(saved);
        setSyncBeef2026TaskSync(saved);
      }
      if (enabled && !autoSyncTriggeredRef.current) {
        autoSyncTriggeredRef.current = true;
        void requestBeef2026BackgroundSync(false);
      }
    });

    getBeef2026TaskStoreFromStorage().then((store) => {
      if (!active || !store) return;
      setBeef2026Store(store);
      setSyncBeef2026TaskStoreCache(store);
    });

    getBeef2026SyncStatusFromStorage().then((status) => {
      if (!active || !status) return;
      setSyncStatus(isBeef2026SyncStale(status) ? { phase: "idle" } : status);
    });

    const unwatchStore = watchBeef2026TaskStore((nextStore) => {
      if (!active) return;
      setBeef2026Store(nextStore);
    });

    const unwatchStatus = watchBeef2026SyncStatus((nextStatus) => {
      if (!active) return;
      setSyncStatus(isBeef2026SyncStale(nextStatus) ? { phase: "idle" } : nextStatus);
    });

    return () => {
      active = false;
      unwatchStore();
      unwatchStatus();
    };
  }, []);

  const runSurveySync = async (force: boolean) => {
    surveyAbortRef.current?.abort();
    const controller = new AbortController();
    surveyAbortRef.current = controller;

    setIsSurveySyncing(true);
    setSurveySyncError(null);
    setSurveyProgress(null);

    try {
      const store = await syncBeefPlusSurveys({
        force,
        signal: controller.signal,
        onProgress: (completed, total) => {
          if (!controller.signal.aborted) {
            setSurveyProgress({ completed, total });
          }
        },
      });
      if (!controller.signal.aborted) {
        setSurveyStore(store);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setSurveySyncError("アンケートの取得に失敗しました");
      }
    } finally {
      if (surveyAbortRef.current === controller) {
        setIsSurveySyncing(false);
        setSurveyProgress(null);
      }
    }
  };

  useEffect(() => {
    if (!surveySyncEnabled) {
      surveyAbortRef.current?.abort();
      setIsSurveySyncing(false);
      setSurveyProgress(null);
      return;
    }
    void runSurveySync(false);
    return () => {
      surveyAbortRef.current?.abort();
    };
  }, [surveySyncEnabled]);

  const handleToggleSurveySync = () => {
    const next = !surveySyncEnabled;
    setSurveySyncEnabled(next);
    setSyncBeefPlusSurveySync(next);
  };

  const handleManualSurveySync = () => {
    void runSurveySync(true);
  };

  const handleToggleSync = () => {
    const next = !beef2026SyncEnabled;
    setBeef2026SyncEnabled(next);
    setSyncBeef2026TaskSync(next);
    if (next) {
      autoSyncTriggeredRef.current = true;
      void requestBeef2026BackgroundSync(false);
    }
  };

  const handleManualSync = () => {
    void requestBeef2026BackgroundSync(true);
  };

  const mergedStore = useMemo<TaskStore | undefined>(() => {
    if (!data) return undefined;
    const beefPlusItems: TaskItem[] = data.items.map((item) => ({
      ...item,
      source: item.source ?? "beefplus",
    }));
    const existingUrls = new Set(beefPlusItems.map((item) => item.url));
    const surveyItems: TaskItem[] =
      surveySyncEnabled && surveyStore?.items
        ? surveyStore.items.filter((item) => !existingUrls.has(item.url))
        : [];
    const beef2026Items: TaskItem[] =
      beef2026SyncEnabled && beef2026Store?.items ? beef2026Store.items : [];

    return {
      lastUpdated: data.lastUpdated,
      items: [...beefPlusItems, ...surveyItems, ...beef2026Items],
    };
  }, [data, surveySyncEnabled, surveyStore, beef2026SyncEnabled, beef2026Store]);

  if (!mergedStore) {
    return (
      <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-10 animate-pulse">
        <div className="mx-auto flex max-w-6xl flex-col gap-6">
          <div className="h-8 w-48 rounded-lg bg-muted" />
          <div className="h-14 w-full rounded-2xl bg-muted" />
          <div className="h-80 w-full rounded-2xl bg-muted" />
        </div>
      </main>
    );
  }

  const lastSyncedLabel = formatSyncTimestamp(beef2026Store?.lastUpdated);
  const lastSurveySyncedLabel = formatSyncTimestamp(surveyStore?.lastUpdated);
  const isSyncing = syncStatus?.phase === "syncing" && !isBeef2026SyncStale(syncStatus);
  const isSyncError = !isSyncing && syncStatus?.phase === "error" && Boolean(syncStatus.errorMessage);

  return (
    <main className="flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 sm:gap-8">
        <PageTitle
          icon={<ClipboardList />}
          title="課題・テスト一覧"
          subtitle="未提出の課題・小テスト・アンケート一覧"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <SyncControlPill
                label="アンケート"
                enabled={surveySyncEnabled}
                onToggle={handleToggleSurveySync}
                statusText={
                  isSurveySyncing
                    ? surveyProgress && surveyProgress.total > 0
                      ? `${surveyProgress.completed}/${surveyProgress.total}`
                      : "取得中"
                    : surveyStore
                      ? `${surveyStore.items.length}件${lastSurveySyncedLabel ? ` · ${lastSurveySyncedLabel}` : ""}`
                      : "未取得"
                }
                isSyncing={isSurveySyncing}
                onManualSync={handleManualSurveySync}
                syncTitle="アンケートを更新"
                accent="emerald"
              />
              <SyncControlPill
                label="BEEF2026"
                enabled={beef2026SyncEnabled}
                onToggle={handleToggleSync}
                statusText={
                  isSyncing
                    ? "同期中"
                    : beef2026Store
                      ? `${beef2026Store.items.length}件${lastSyncedLabel ? ` · ${lastSyncedLabel}` : ""}`
                      : "未取得"
                }
                isSyncing={isSyncing}
                onManualSync={handleManualSync}
                syncTitle="BEEF2026 を今すぐ同期"
                accent="sky"
                externalUrl={BEEF2026_DASHBOARD_URL}
                externalTitle="BEEF2026 を開く"
              />
            </div>
          }
        />

        {((surveySyncEnabled && surveySyncError) || (beef2026SyncEnabled && isSyncError)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/90 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
            <div className="flex flex-col gap-1">
              {surveySyncEnabled && surveySyncError && (
                <div className="flex items-center gap-2">
                  <AlertCircle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>{surveySyncError}</span>
                </div>
              )}
              {beef2026SyncEnabled && isSyncError && (
                <div className="flex items-center gap-2">
                  <AlertCircle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>{syncStatus?.errorMessage}</span>
                </div>
              )}
            </div>
            {beef2026SyncEnabled && isSyncError && (
              <a
                href={BEEF2026_DASHBOARD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-amber-300/80 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-amber-900 transition-colors hover:bg-amber-100/70 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/40"
              >
                <span>BEEF2026 を開く</span>
                <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        )}

        <TaskView store={mergedStore} beef2026SyncEnabled={beef2026SyncEnabled} />
      </div>
    </main>
  );
}
