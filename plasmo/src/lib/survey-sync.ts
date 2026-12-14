import { parseCourseDetail, parseTimetable } from "./parsers";
import {
  getSyncBeefPlusSurveyStore,
  getSyncCache,
  saveBeefPlusSurveyStore,
  setSyncCache,
} from "./storage-cache";
import type { CourseDetail, TaskItem, TaskStore, TimetableStore } from "./timetable-data";

export const BEEFPLUS_SURVEY_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const FETCH_CONCURRENCY = 4;

/**
 * 1つの講義詳細データから未回答アンケートを TaskItem 配列に変換する
 * 期限切れの未回答アンケートも含め、除外せずそのまま返す。
 */
export function extractUnansweredSurveys(detail: CourseDetail, fallbackCourseName?: string): TaskItem[] {
  const courseName = detail.header?.name || fallbackCourseName || detail.id;
  return detail.surveys
    .filter((s) => s.status === "UNANSWERED")
    .map((s, index) => {
      const takeAction = s.actions.find(
        (a) => a.url.includes("/surveys/take?") || a.url.endsWith("/surveys/take") || a.label.includes("回答する"),
      );
      return {
        id: `survey:${detail.id}:${s.id || index}`,
        courseId: detail.id,
        courseName,
        kind: "SURVEY" as const,
        kindLabel: "アンケート",
        title: s.title,
        url: takeAction?.url || s.url,
        deadline: s.period.end || "",
        source: "beefplus" as const,
      };
    });
}

/**
 * 単一の講義ページが読み込まれた際、保存済みのアンケートストアの該当講義分だけを最新化する
 */
export function updateCourseSurveysInStore(detail: CourseDetail): TaskStore | undefined {
  const existing = getSyncBeefPlusSurveyStore();
  if (!existing) return undefined;

  const updatedForCourse = extractUnansweredSurveys(detail);
  const nextItems = [
    ...existing.items.filter((item) => item.courseId !== detail.id),
    ...updatedForCourse,
  ];
  const nextStore: TaskStore = {
    lastUpdated: existing.lastUpdated,
    items: nextItems,
  };
  saveBeefPlusSurveyStore(nextStore);
  return nextStore;
}

function isCacheFresh(store: TaskStore | undefined, now = Date.now()): boolean {
  if (!store?.lastUpdated) return false;
  const ts = new Date(store.lastUpdated).getTime();
  return !Number.isNaN(ts) && now - ts < BEEFPLUS_SURVEY_SYNC_COOLDOWN_MS;
}

async function fetchHtmlDocument(path: string, signal?: AbortSignal): Promise<Document | null> {
  const res = await fetch(path, {
    credentials: "include",
    signal,
  });
  if (!res.ok) return null;
  if (res.url && res.url.includes("/login")) return null;

  const html = await res.text();
  return new DOMParser().parseFromString(html, "text/html");
}

async function resolveTimetableCourses(signal?: AbortSignal): Promise<Array<{ id: string; title: string }>> {
  const cached = getSyncCache<TimetableStore>("timetableStore");
  if (cached && Object.keys(cached.courses).length > 0) {
    return Object.values(cached.courses).map((c) => ({ id: c.id, title: c.title }));
  }

  const doc = await fetchHtmlDocument("/lms/timetable", signal);
  if (!doc || !doc.querySelector("#selectTimetable")) return [];

  const parsed = parseTimetable(doc);
  try {
    setSyncCache("timetableStore", parsed);
  } catch {}
  return Object.values(parsed.courses).map((c) => ({ id: c.id, title: c.title }));
}

export interface SyncSurveysOptions {
  force?: boolean;
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
}

/**
 * 履修中の全講義から未回答アンケートを収集し、キャッシュを更新して返す
 */
export async function syncBeefPlusSurveys(options: SyncSurveysOptions = {}): Promise<TaskStore> {
  const { force = false, signal, onProgress } = options;
  const existing = getSyncBeefPlusSurveyStore();

  if (!force && isCacheFresh(existing)) {
    return existing!;
  }

  const courses = await resolveTimetableCourses(signal);
  if (courses.length === 0) {
    const emptyStore: TaskStore = { lastUpdated: new Date().toISOString(), items: [] };
    saveBeefPlusSurveyStore(emptyStore);
    return emptyStore;
  }

  const items: TaskItem[] = [];
  let completed = 0;
  let nextIndex = 0;
  let hadFetchSuccess = false;

  onProgress?.(0, courses.length);

  const worker = async () => {
    while (nextIndex < courses.length) {
      if (signal?.aborted) return;
      const current = courses[nextIndex++];

      let detail: CourseDetail | undefined;
      try {
        const doc = await fetchHtmlDocument(`/lms/course?idnumber=${encodeURIComponent(current.id)}`, signal);
        if (doc && doc.querySelector("#courseTopForm")) {
          detail = parseCourseDetail(doc, current.id);
          hadFetchSuccess = true;
          try {
            setSyncCache(`course_${current.id}`, detail);
          } catch {}
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
      }

      if (!detail) {
        detail = getSyncCache<CourseDetail>(`course_${current.id}`);
      }

      if (detail) {
        items.push(...extractUnansweredSurveys(detail, current.title));
      }

      completed += 1;
      onProgress?.(completed, courses.length);
    }
  };

  const workerCount = Math.min(FETCH_CONCURRENCY, courses.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (!hadFetchSuccess && existing) {
    return existing;
  }

  const store: TaskStore = {
    lastUpdated: new Date().toISOString(),
    items,
  };
  saveBeefPlusSurveyStore(store);
  return store;
}
