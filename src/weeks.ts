// Each week's reading is its own file, fetched the first time it is opened.
import { useEffect, useState } from "react";
import type { DayContent } from "./data";

const files = import.meta.glob<DayContent[]>("./generated/weeks/*.json", { import: "default" });
const cache = new Map<string, DayContent[]>();

export async function loadWeek(slug: string): Promise<DayContent[]> {
  const cached = cache.get(slug);
  if (cached) return cached;
  const days = await files[`./generated/weeks/${slug}.json`]();
  cache.set(slug, days);
  return days;
}

/** Fetch a week early, when a finger or pointer reaches its link. */
export const warmWeek = (slug: string) => () => { loadWeek(slug).catch(() => {}); };

/** A new publish replaces these files. A page opened before that needs one reload to find them. */
function reloadOnce() {
  try {
    if (!navigator.onLine) return false;
    if (Date.now() - Number(sessionStorage.getItem("hf-reload") ?? 0) < 60_000) return false;
    sessionStorage.setItem("hf-reload", String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

export function useWeek(slug: string) {
  const [, setArrived] = useState(0);
  const [failedSlug, setFailedSlug] = useState("");
  useEffect(() => {
    if (cache.has(slug)) return;
    let live = true;
    loadWeek(slug).then(
      () => { if (live) setArrived((n) => n + 1); },
      () => { if (live && !reloadOnce()) setFailedSlug(slug); },
    );
    return () => { live = false; };
  }, [slug]);
  return { days: cache.get(slug), failed: failedSlug === slug };
}
