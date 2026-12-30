import { useState, useEffect, useLayoutEffect, useRef, useContext, createContext, type CSSProperties, type ReactNode } from "react";
import { Routes, Route, Link, NavLink, useParams, useLocation, useNavigationType } from "react-router-dom";
import {
  Heart, ThumbsUp, Meh, Sun, Moon, Share2, Lock, Check, ChevronLeft, ChevronRight,
  ChevronDown, Search, ExternalLink, ArrowRight, ALargeSmall, type LucideIcon,
} from "lucide-react";
import { allSeries, getSeriesColor, type Day, type WeeklySeries } from "./data";
import { useWeek, warmWeek } from "./weeks";
import mark from "./assets/hf-mark.png";
import { IN_TEXT, refUrl, splitRefs } from "./refs";

// ─── Dates ──────────────────────────────────────────────────────────────────
const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

// Parse as a local date so the timezone can't shift the day.
function fmt(iso: string | null, opts: Intl.DateTimeFormatOptions) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", opts);
}
const longDate = (iso: string | null) => fmt(iso, { weekday: "long", month: "long", day: "numeric" });
const isOpen = (day: Day, today: string) => (day.publishDate ?? "") <= today;

// Some older weeks reuse a date, so those are labelled "Day 1, Day 2" instead.
const hasOwnDates = (week: WeeklySeries) => new Set(week.days.map((d) => d.publishDate)).size === week.days.length;

function opensOn(iso: string | null, today: string) {
  const away = Math.round((Date.parse(iso ?? today) - Date.parse(today)) / 86_400_000);
  if (away === 1) return "tomorrow";
  return fmt(iso, away < 7 ? { weekday: "long" } : { month: "long", day: "numeric" });
}

function weekRange(week: WeeklySeries) {
  const first = week.days[0]?.publishDate ?? null;
  const last = week.days[week.days.length - 1]?.publishDate ?? null;
  if (!first || !last) return "";
  if (first === last) return fmt(first, { month: "short", day: "numeric", year: "numeric" });
  return `${fmt(first, { month: "short", day: "numeric" })} – ${fmt(last, { month: "short", day: "numeric", year: "numeric" })}`;
}

// ─── Content lookups ────────────────────────────────────────────────────────
type Entry = { week: WeeklySeries; day: Day };
const weeks = allSeries.flatMap((s) => s.weeks);
const entries: Entry[] = weeks.flatMap((week) => week.days.map((day) => ({ week, day })));
const keyOf = (week: WeeklySeries, day: Day) => `${week.slug}/${day.day}`;
const pathOf = (week: WeeklySeries, day: Day) => `/read/${keyOf(week, day)}`;

/** Today's devotional, or the newest one already published (weekends). */
function latestEntry(today: string): Entry {
  const open = entries.filter((e) => e.day.publishDate && e.day.publishDate <= today);
  open.sort((a, b) => b.day.publishDate!.localeCompare(a.day.publishDate!));
  return open[0] ?? entries[0];
}

// A few references already end in "ESV"; drop it so it is not printed twice.
const bareRef = (reference: string | null) => (reference ?? "").replace(/\s+\(?(ESV|CSB|NLT|GNT|NIV|KJV|NKJV|NASB)\)?$/i, "");

// ─── Color ──────────────────────────────────────────────────────────────────
// Keep each series' hue, but darken (or lighten) it until text is readable.
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function readable(hex: string, background: string) {
  const toward = luminance(background) > 0.5 ? 0 : 255;
  let color = hex;
  for (let amount = 0.04; amount <= 1 && contrast(color, background) < 4.6; amount += 0.04) {
    color = "#" + channels(hex)
      .map((c) => Math.round(c + (toward - c) * amount).toString(16).padStart(2, "0"))
      .join("");
  }
  return color;
}
function accentVars(sermonSeries?: string): CSSProperties {
  const base = sermonSeries ? getSeriesColor(sermonSeries).accent : "#7a6a5a";
  return { "--accent-l": readable(base, "#f3eee6"), "--accent-d": readable(base, "#231e18") } as CSSProperties;
}

// ─── Saved on this device ───────────────────────────────────────────────────
function load<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? "") as T; } catch { return fallback; }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}
const READ_STORE = "hf-read";
const TEXT_STORE = "hf-text";
const TEXT_SIZES = [1, 1.14, 1.28];
const loadRead = () => new Set(load<string[]>(READ_STORE, []));

// ─── Theme ──────────────────────────────────────────────────────────────────
const ThemeCtx = createContext<{ dark: boolean; toggle: () => void }>({ dark: false, toggle: () => {} });

// ─── Text rendering ─────────────────────────────────────────────────────────
// Links, **bold**, *italic* and bare web addresses, so no raw symbols show.
const INLINE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*|(?<![\w/])_([^_]+)_(?![\w/])|(https?:\/\/[^\s)\]]*[^\s)\].,;:!?"'])/g;
const prettyUrl = (s: string) => s.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

/** Every Scripture reference in a run of plain text becomes a ref.ly link. */
function refs(text: string, at: number): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(IN_TEXT)) {
    const url = refUrl(m[0]);
    if (!url) continue;
    out.push(text.slice(last, m.index), <a key={`r${at}-${m.index}`} href={url} target="_blank" rel="noreferrer" className="hf-inref">{m[0]}</a>);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const [all, linkText, linkUrl, bold, star, under, bare] = m;
    const key = m.index;
    out.push(...refs(text.slice(last, m.index), last));
    if (linkUrl) out.push(<a key={key} href={linkUrl}>{prettyUrl(linkText)}</a>);
    else if (bold) out.push(<strong key={key}>{refs(bold, key)}</strong>);
    else if (bare) out.push(<a key={key} href={bare}>{prettyUrl(bare)}</a>);
    else out.push(<em key={key}>{refs(star ?? under, key)}</em>);
    last = m.index + all.length;
  }
  out.push(...refs(text.slice(last), last));
  return out;
}

const BULLET = /^[-•]\s+/;

function Block({ text, dropCap }: { text: string; dropCap?: boolean }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const firstBullet = lines.findIndex((l) => BULLET.test(l));
  if (firstBullet >= 0 && lines.slice(firstBullet).every((l) => BULLET.test(l))) {
    return (
      <>
        {firstBullet > 0 && <p>{inline(lines.slice(0, firstBullet).join(" "))}</p>}
        <ul>{lines.slice(firstBullet).map((l, i) => <li key={i}>{inline(l.replace(BULLET, ""))}</li>)}</ul>
      </>
    );
  }
  if (lines[0]?.startsWith("> ")) return <blockquote>{inline(lines.map((l) => l.replace(/^>\s?/, "")).join(" "))}</blockquote>;
  if (/^-{3,}$/.test(text.trim())) return <hr />;
  const takeaway = text.trim().match(/^\*\*([^*]+)\*\*$/);
  if (takeaway) return <p className="hf-takeaway">{takeaway[1]}</p>;
  return <p className={dropCap && /^[A-Za-z]/.test(text) ? "hf-dropcap" : undefined}>{inline(lines.join(" "))}</p>;
}

function Rich({ text, dropCap }: { text: string | string[]; dropCap?: boolean }) {
  const blocks = (Array.isArray(text) ? text : text.split(/\n\s*\n/)).filter((b) => b.trim());
  return <div className="hf-rich">{blocks.map((b, i) => <Block key={i} text={b} dropCap={dropCap && i === 0} />)}</div>;
}

// ─── Page shell ─────────────────────────────────────────────────────────────
function useTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · Harrison Faith Devotionals` : "Harrison Faith Devotionals";
  }, [title]);
}

function Header() {
  const { dark, toggle } = useContext(ThemeCtx);
  return (
    <header className="hf-header">
      <div className="hf-header-inner">
        <Link to="/" className="hf-brand" aria-label="Harrison Faith Devotionals, today">
          <img src={mark} alt="" />
          <span><b>Harrison Faith</b><small>Devotionals</small></span>
        </Link>
        <nav className="hf-nav" aria-label="Main">
          <NavLink to="/" end className="hf-nav-today"><span>Today</span></NavLink>
          <NavLink to="/series"><span>Library</span></NavLink>
          <button type="button" className="hf-icon" onClick={toggle} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}>
            {dark ? <Sun size={20} strokeWidth={1.6} /> : <Moon size={20} strokeWidth={1.6} />}
          </button>
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="hf-footer">
      <b>Harrison Faith Church</b>
      <a href="https://harrisonfaith.church">harrisonfaith.church</a>
      <a href="https://harrisonfaith.church/faith-family-devo">Faith Family Devotional</a>
    </footer>
  );
}

function Page({ series, children }: { series?: string; children: ReactNode }) {
  return (
    <div className="hf" style={accentVars(series)}>
      <a className="hf-skip" href="#main">Skip to content</a>
      <Header />
      <main id="main" className="hf-main">{children}</main>
      <Footer />
    </div>
  );
}

// ─── Day rows (home and library share these) ────────────────────────────────
function DayRows({ week, today, read }: { week: WeeklySeries; today: string; read: Set<string> }) {
  const dated = hasOwnDates(week);
  return (
    <ol className="hf-days">
      {week.days.map((day) => {
        const open = isOpen(day, today);
        const now = day.publishDate === today;
        const done = read.has(keyOf(week, day));
        const cls = `hf-row${now ? " is-now" : ""}${open ? "" : " is-locked"}`;
        const inner = (
          <>
            <span className="hf-dow">{dated ? fmt(day.publishDate, { weekday: "short" }) : "Day"}<b>{dated ? fmt(day.publishDate, { day: "numeric" }) : day.day}</b></span>
            <span className="hf-row-text">
              <span className="hf-row-title">{day.title}</span>
              <span className="hf-row-ref">{bareRef(day.reference)}</span>
            </span>
            <span className="hf-state">
              {!open ? <Lock size={16} aria-label={`Opens ${longDate(day.publishDate)}`} />
                : done ? <><Check size={16} aria-hidden="true" /> Read</>
                : now ? <span className="hf-badge">Today</span>
                : <ChevronRight size={18} aria-hidden="true" />}
            </span>
          </>
        );
        return (
          <li key={day.day}>
            {open ? <Link to={pathOf(week, day)} className={cls} onPointerEnter={warmWeek(week.slug)}>{inner}</Link> : <div className={cls}>{inner}</div>}
          </li>
        );
      })}
    </ol>
  );
}

// ─── Home: today first ──────────────────────────────────────────────────────
function HomePage() {
  const today = todayISO();
  const { week, day } = latestEntry(today);
  const [read] = useState(loadRead);
  useTitle();
  const isToday = day.publishDate === today;
  const done = read.has(keyOf(week, day));
  const { days, failed } = useWeek(week.slug);
  const quote = days?.find((d) => d.day === day.day)?.text;
  const verse = days?.find((d) => d.memoryVerse)?.memoryVerse;
  const earlier = weeks
    .filter((w) => (w.days[0]?.publishDate ?? "") < (week.days[0]?.publishDate ?? ""))
    .sort((a, b) => (b.days[0]?.publishDate ?? "").localeCompare(a.days[0]?.publishDate ?? ""))
    .slice(0, 3);

  return (
    <Page series={week.sermonSeries}>
      <section className="hf-today">
        <p className="hf-eyebrow">{isToday ? "Today" : "Latest"} · {longDate(day.publishDate)}</p>
        <h1>{day.title}</h1>
        <p className="hf-meta">{week.title} · Day {day.day} of {week.days.length} · {day.minutes} min read</p>
        {quote ? <blockquote>“{quote}”</blockquote> : !days && !failed ? <blockquote className="is-loading" aria-hidden="true" /> : null}
        {day.reference && <p className="hf-cite">{bareRef(day.reference)} · {day.translation}</p>}
        <Link to={pathOf(week, day)} className="hf-button">
          {done ? "Read it again" : isToday ? "Read today’s devotional" : "Read this devotional"}
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </section>

      <section>
        <h2 className="hf-h2">This week</h2>
        <p className="hf-meta">{week.sermonSeries} · {week.title}</p>
        <DayRows week={week} today={today} read={read} />
      </section>

      {verse && (
        <section className="hf-card">
          <h2 className="hf-label">This week’s memory verse</h2>
          <p className="hf-verse">“{verse.text}”</p>
          <RefLinks reference={bareRef(verse.reference)} />
        </section>
      )}

      {earlier.length > 0 && (
        <section>
          <h2 className="hf-h2">Catch up</h2>
          <ul className="hf-weeks-list">
            {earlier.map((w) => (
              <li key={w.slug}>
                <Link to={pathOf(w, w.days[0])} onPointerEnter={warmWeek(w.slug)}>
                  <span className="hf-row-text">
                    <span className="hf-row-title">{w.title}</span>
                    <span className="hf-row-ref">{w.sermonSeries} · {weekRange(w)}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/series" className="hf-textlink">Browse all {entries.length} devotionals <ArrowRight size={16} aria-hidden="true" /></Link>
        </section>
      )}
    </Page>
  );
}

// ─── Reading tools ──────────────────────────────────────────────────────────
function TextSizeButton() {
  const [size, setSize] = useState(() => load<number>(TEXT_STORE, 0) % TEXT_SIZES.length);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--reading", String(TEXT_SIZES[size]));
    save(TEXT_STORE, size);
  }, [size]);
  return (
    <button type="button" className="hf-tool" onClick={() => setSize((s) => (s + 1) % TEXT_SIZES.length)}
      aria-label={`Text size ${size + 1} of ${TEXT_SIZES.length}. Change text size.`}>
      <ALargeSmall size={18} aria-hidden="true" /> Text
    </button>
  );
}

function ShareButton({ title, text, url }: { title: string; text: string; url: string }) {
  const [toast, setToast] = useState("");
  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title, text, url }); } catch { /* cancelled */ }
      return;
    }
    try { await navigator.clipboard.writeText(url); setToast("Link copied"); }
    catch { setToast("Copy the link from the address bar"); }
    setTimeout(() => setToast(""), 2400);
  }
  return (
    <>
      <button type="button" className="hf-tool" onClick={share}><Share2 size={16} aria-hidden="true" /> Share</button>
      <div role="status" className={`hf-toast${toast ? " is-on" : ""}`}>{toast}</div>
    </>
  );
}

// ─── Reactions ──────────────────────────────────────────────────────────────
// Anonymous one-tap feedback. Each tap is saved by the Worker and sent to GA4.
declare global {
  interface Window { gtag?: (...args: unknown[]) => void }
}

// Stored keys stay stable even if labels change, so past data lines up.
type ReactionKey = "spoke" | "helpful" | "not_today";
const REACTIONS: { key: ReactionKey; label: string; Icon: LucideIcon }[] = [
  { key: "spoke", label: "This was for me today", Icon: Heart },
  { key: "helpful", label: "Helpful", Icon: ThumbsUp },
  { key: "not_today", label: "Not for me today", Icon: Meh },
];
const REACTIONS_STORE = "hf-reactions";
const VISITOR_STORE = "hf-visitor";

function getVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_STORE);
    if (existing) return existing;
  } catch { /* storage unavailable: use a one-off id */ }
  let id: string;
  if (typeof crypto.randomUUID === "function") {
    id = crypto.randomUUID();
  } else {
    // RFC 4122 v4 UUID from random bytes, for older browsers.
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  try { localStorage.setItem(VISITOR_STORE, id); } catch { /* ignore */ }
  return id;
}

function ReactionBar({ week, day, today }: { week: WeeklySeries; day: Day; today: string }) {
  const pageKey = keyOf(week, day);
  const [selected, setSelected] = useState<ReactionKey | null>(() => load<Record<string, ReactionKey>>(REACTIONS_STORE, {})[pageKey] ?? null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function choose(key: ReactionKey) {
    if (key === selected || status === "saving") return;
    const previous = selected;
    setSelected(key);
    setStatus("saving");
    window.gtag?.("event", "devotional_reaction", { reaction: key, series: week.slug, day: day.day, devotional_title: day.title });
    try {
      const res = await fetch("/.netlify/functions/reactions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: week.slug, day: day.day, reaction: key, visitorId: getVisitorId() }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      save(REACTIONS_STORE, { ...load<Record<string, ReactionKey>>(REACTIONS_STORE, {}), [pageKey]: key });
      setStatus("saved");
    } catch {
      setSelected(previous);
      setStatus("error");
    }
  }

  return (
    <section className="hf-react">
      <h2>{day.publishDate === today ? "How did today’s devotional land?" : "How did this devotional land?"}</h2>
      <div role="group" aria-label="Your response to this devotional" className="hf-react-grid">
        {REACTIONS.map(({ key, label, Icon }) => (
          <button key={key} type="button" onClick={() => choose(key)} aria-pressed={selected === key} disabled={status === "saving"}>
            <Icon size={22} strokeWidth={selected === key ? 2.2 : 1.5} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="hf-react-note">
        {status === "error" ? "Something went wrong. Please try again." : selected ? "Thank you for sharing." : ""}
      </p>
    </section>
  );
}

// ─── Reading page ───────────────────────────────────────────────────────────
function WeekStrip({ week, current, today, read }: { week: WeeklySeries; current: number; today: string; read: Set<string> }) {
  const dated = hasOwnDates(week);
  return (
    <nav className="hf-strip" aria-label="Days this week">
      {week.days.map((d) => {
        const weekday = dated ? fmt(d.publishDate, { weekday: "short" }) : "Day";
        if (!isOpen(d, today)) {
          return (
            <span key={d.day} className="is-locked">{weekday}<b><Lock size={14} aria-label="Not open yet" /></b></span>
          );
        }
        return (
          <Link key={d.day} to={pathOf(week, d)} aria-current={d.day === current ? "page" : undefined} aria-label={`${dated ? longDate(d.publishDate) : `Day ${d.day}`}: ${d.title}`}>
            {weekday}
            <b>{dated ? fmt(d.publishDate, { day: "numeric" }) : d.day}{read.has(keyOf(week, d)) && d.day !== current && <Check size={13} aria-label="Read" />}</b>
          </Link>
        );
      })}
    </nav>
  );
}

function Pager({ week, day, today }: { week: WeeklySeries; day: Day; today: string }) {
  const prev = week.days.find((d) => d.day === day.day - 1);
  const next = week.days.find((d) => d.day === day.day + 1);
  const dated = hasOwnDates(week);
  const nameOf = (d: Day) => (dated ? fmt(d.publishDate, { weekday: "long" }) : `Day ${d.day}`);

  return (
    <nav className="hf-pager" aria-label="More devotionals">
      {prev ? (
        <Link to={pathOf(week, prev)}><small><ChevronLeft size={14} aria-hidden="true" /> {nameOf(prev)}</small><span>{prev.title}</span></Link>
      ) : (
        <Link to="/"><small><ChevronLeft size={14} aria-hidden="true" /> Home</small><span>This week</span></Link>
      )}
      {!next ? (
        <Link to="/series" className="is-next"><small>Week complete <ChevronRight size={14} aria-hidden="true" /></small><span>Browse the library</span></Link>
      ) : isOpen(next, today) ? (
        <Link to={pathOf(week, next)} className="is-next"><small>{nameOf(next)} <ChevronRight size={14} aria-hidden="true" /></small><span>{next.title}</span></Link>
      ) : (
        <div className="is-next is-locked"><small><Lock size={12} aria-hidden="true" /> <span className="sr-only">Opens </span>{opensOn(next.publishDate, today)}</small><span>{next.title}</span></div>
      )}
    </nav>
  );
}

function RefLinks({ reference, translation }: { reference: string; translation?: string | null }) {
  return (
    <p className="hf-refs">
      {splitRefs(reference, translation ?? "ESV").map((r) =>
        r.url ? (
          <a key={r.label} href={r.url} target="_blank" rel="noreferrer" className="hf-refchip">
            {r.label} <ExternalLink size={13} aria-hidden="true" />
            <span className="sr-only">(opens on ref.ly)</span>
          </a>
        ) : (
          <span key={r.label} className="hf-version">{r.label}</span>
        ),
      )}
      {translation && <span className="hf-version">{translation}</span>}
    </p>
  );
}

function Reading({ week, day }: Entry) {
  const today = todayISO();
  const [read, setRead] = useState(loadRead);
  const end = useRef<HTMLDivElement>(null);
  const { days, failed } = useWeek(week.slug);
  const content = days?.find((d) => d.day === day.day);
  const text = content?.text;
  const { translation } = day;
  const reference = bareRef(day.reference);
  const current = latestEntry(today).week.slug === week.slug;
  useTitle(day.title);

  // Mark as read once the reader actually reaches the end of the prayer.
  useEffect(() => {
    const node = end.current;
    if (!node) return;
    const watcher = new IntersectionObserver(([hit]) => {
      if (!hit.isIntersecting) return;
      const next = loadRead().add(keyOf(week, day));
      save(READ_STORE, [...next]);
      setRead(next);
      watcher.disconnect();
    });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [week, day, content]);

  return (
    <Page series={week.sermonSeries}>
      <div className="hf-toolbar">
        <Link to={current ? "/" : "/series"} className="hf-back">
          <ChevronLeft size={18} aria-hidden="true" /> {current ? "This week" : "Library"}
        </Link>
        <div className="hf-tools">
          <TextSizeButton />
          <ShareButton title={`${day.title} · ${week.title}`} text={[reference, text && `“${text.length > 120 ? text.slice(0, 117) + "…" : text}”`].filter(Boolean).join(" ")} url={window.location.href} />
        </div>
      </div>

      <header className="hf-title">
        <p className="hf-eyebrow">{week.sermonSeries} · {week.title}</p>
        <h1>{day.title}</h1>
        <p className="hf-meta">{longDate(day.publishDate)} · {day.minutes} min read</p>
      </header>

      <WeekStrip week={week} current={day.day} today={today} read={read} />

      {!content ? (
        failed ? (
          <div className="hf-empty">
            <p className="hf-meta" role="alert">This devotional didn’t load. Check your connection.</p>
            <button type="button" className="hf-button" onClick={() => location.reload()}>Try again</button>
          </div>
        ) : (
          <div className="hf-loading" role="status">
            <span className="sr-only">Loading the devotional</span>
            <i /><i /><i /><i /><i /><i />
          </div>
        )
      ) : (
        <>
          {(text || reference) && (
            <figure className="hf-scripture">
              {text && <blockquote>“{text}”</blockquote>}
              <figcaption>
                <RefLinks reference={reference} translation={translation} />
              </figcaption>
            </figure>
          )}

          <article><Rich text={content.devotional} dropCap /></article>

          {content.questions.length > 0 && (
            <section className="hf-section">
              <h2 className="hf-label">For reflection</h2>
              <ol className="hf-questions">
                {content.questions.map((q, i) => (
                  <li key={i}><span aria-hidden="true">{["I", "II", "III", "IV", "V", "VI", "VII"][i] ?? i + 1}</span><span>{inline(q)}</span></li>
                ))}
              </ol>
            </section>
          )}

          {content.challenge && (
            <section className="hf-section hf-card">
              <h2 className="hf-label">Today’s challenge</h2>
              <Rich text={content.challenge} />
            </section>
          )}

          {content.prayer && (
            <section className="hf-section hf-prayer">
              <h2 className="hf-label">Prayer</h2>
              <Rich text={content.prayer} />
            </section>
          )}

          {content.memoryVerse && (
            <section className="hf-section hf-card">
              <h2 className="hf-label">This week’s memory verse</h2>
              <p className="hf-verse">“{content.memoryVerse.text}”</p>
              <RefLinks reference={bareRef(content.memoryVerse.reference)} />
            </section>
          )}
          <div ref={end} />

          <ReactionBar week={week} day={day} today={today} />
          <Pager week={week} day={day} today={today} />
        </>
      )}
    </Page>
  );
}

function ReadingPage() {
  const { slug, dayNum } = useParams();
  const week = weeks.find((w) => w.slug === slug);
  const day = week?.days.find((d) => d.day === Number(dayNum));
  if (!week || !day) return <NotFoundPage />;
  if (!isOpen(day, todayISO())) return <LockedPage week={week} day={day} />;
  // The key gives every devotional a fresh page (reactions, read mark).
  return <Reading key={keyOf(week, day)} week={week} day={day} />;
}

function LockedPage({ week, day }: Entry) {
  const today = todayISO();
  const latest = latestEntry(today);
  useTitle("Not open yet");
  return (
    <Page series={week.sermonSeries}>
      <div className="hf-empty">
        <Lock size={32} aria-hidden="true" />
        <p className="hf-eyebrow">{week.title} · Day {day.day}</p>
        <h1>Opens {opensOn(day.publishDate, today)}</h1>
        <p className="hf-meta">“{day.title}” unlocks on {longDate(day.publishDate)}.</p>
        <Link to={pathOf(latest.week, latest.day)} className="hf-button">Read today’s devotional</Link>
      </div>
    </Page>
  );
}

function NotFoundPage() {
  const latest = latestEntry(todayISO());
  useTitle("Page not found");
  return (
    <Page>
      <div className="hf-empty">
        <Search size={32} aria-hidden="true" />
        <h1>We couldn’t find that page</h1>
        <p className="hf-meta">The link may be old or typed wrong.</p>
        <Link to={pathOf(latest.week, latest.day)} className="hf-button">Read today’s devotional</Link>
        <Link to="/series" className="hf-textlink">Browse the library</Link>
      </div>
    </Page>
  );
}

// ─── Library ────────────────────────────────────────────────────────────────
// Remember what was open so the back button returns to the same spot.
const libraryMemory: { query: string; series: string[] | null; week: string | null } = { query: "", series: null, week: null };

function LibraryPage() {
  const today = todayISO();
  const latest = latestEntry(today);
  const [read] = useState(loadRead);
  const [query, setQuery] = useState(libraryMemory.query);
  const [openSeries, setOpenSeries] = useState<string[]>(libraryMemory.series ?? [latest.week.sermonSeries]);
  const [openWeek, setOpenWeek] = useState<string | null>(libraryMemory.week ?? latest.week.slug);
  useTitle("Library");
  useEffect(() => { Object.assign(libraryMemory, { query, series: openSeries, week: openWeek }); }, [query, openSeries, openWeek]);

  const needle = query.trim().toLowerCase();
  const results = needle
    ? entries.filter(({ week, day }) => isOpen(day, today) &&
        [day.title, day.reference, week.title, week.sermonSeries].join(" | ").toLowerCase().includes(needle))
    : [];
  results.sort((a, b) => (b.day.publishDate ?? "").localeCompare(a.day.publishDate ?? ""));

  const yearOf = (s: (typeof allSeries)[number]) => s.weeks[0]?.days[0]?.publishDate?.slice(0, 4) ?? "";
  const toggleSeries = (title: string) =>
    setOpenSeries((open) => (open.includes(title) ? open.filter((t) => t !== title) : [...open, title]));

  return (
    <Page>
      <h1 className="hf-page-title">Library</h1>
      <p className="hf-meta">{entries.length} devotionals from {allSeries.length} sermon series</p>
      <label className="hf-search">
        <Search size={18} aria-hidden="true" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Title or Scripture, like Romans 8" aria-label="Search devotionals by title or Scripture" />
      </label>

      {needle ? (
        <div className="hf-results">
          <p className="hf-meta" aria-live="polite">{results.length} {results.length === 1 ? "devotional" : "devotionals"} found</p>
          <ul className="hf-weeks-list">
            {results.slice(0, 40).map(({ week, day }) => (
              <li key={keyOf(week, day)}>
                <Link to={pathOf(week, day)} onPointerEnter={warmWeek(week.slug)}>
                  <span className="hf-row-text">
                    <span className="hf-row-title">{day.title}</span>
                    <span className="hf-row-ref">{bareRef(day.reference)} · {week.title} · {fmt(day.publishDate, { month: "short", day: "numeric", year: "numeric" })}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          {results.length > 40 && <p className="hf-meta">Showing the newest 40. Type more to narrow it.</p>}
        </div>
      ) : (
        allSeries.map((series, i) => {
          const open = openSeries.includes(series.title);
          const newest = series.weeks[0]?.days[0]?.publishDate ?? null;
          const oldest = series.weeks[series.weeks.length - 1]?.days[0]?.publishDate ?? null;
          const span = [oldest, newest].map((d) => fmt(d, { month: "short", year: "numeric" }));
          return (
            <div key={series.title}>
              {(i === 0 || yearOf(allSeries[i - 1]) !== yearOf(series)) && <h2 className="hf-year">{yearOf(series)}</h2>}
              <section className="hf-series" style={accentVars(series.title)}>
                <div className="hf-series-accent">
                  <button type="button" className="hf-disclosure" aria-expanded={open} onClick={() => toggleSeries(series.title)}>
                    <span className="hf-dot" />
                    <span className="hf-row-text">
                      <b>{series.title}</b>
                      <span className="hf-row-ref">{series.weeks.length} {series.weeks.length === 1 ? "week" : "weeks"} · {span[0] === span[1] ? span[0] : span.join(" – ")}</span>
                    </span>
                    <ChevronDown size={20} aria-hidden="true" />
                  </button>
                </div>
                {open && series.weeks.map((week) => (
                  <div key={week.slug} className="hf-week">
                    <button type="button" className="hf-disclosure" aria-expanded={openWeek === week.slug} onClick={() => setOpenWeek(openWeek === week.slug ? null : week.slug)}>
                      <span className="hf-row-text">
                        <b>{week.title}</b>
                        <span className="hf-row-ref">{weekRange(week)}</span>
                      </span>
                      <ChevronDown size={18} aria-hidden="true" />
                    </button>
                    {openWeek === week.slug && <DayRows week={week} today={today} read={read} />}
                  </div>
                ))}
              </section>
            </div>
          );
        })
      )}
    </Page>
  );
}

// ─── Reactions report (private) ─────────────────────────────────────────────
// Unlisted page for the pastor. Data is only returned when the report key
// (Worker secret REACTIONS_REPORT_KEY) is entered.
type ReportPage = {
  slug: string; day: number; weekTitle: string; dayTitle: string; sermonSeries: string;
  publishDate: string | null; counts: Partial<Record<ReactionKey, number>>; total: number; lastAt: string;
};
const REPORT_KEY_STORE = "hf-report-key";

function ReactionsReportPage() {
  const [key, setKey] = useState<string>(() => {
    try { return localStorage.getItem(REPORT_KEY_STORE) ?? ""; } catch { return ""; }
  });
  const [draft, setDraft] = useState("");
  const [pages, setPages] = useState<ReportPage[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useTitle("Reader Reactions");

  // Keep this page out of search results.
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch("/.netlify/functions/reactions-report", { headers: { "x-report-key": key } });
        if (res.status === 401) {
          try { localStorage.removeItem(REPORT_KEY_STORE); } catch { /* ignore */ }
          if (!cancelled) { setKey(""); setError("That key didn’t work."); }
          return;
        }
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
        const data = await res.json();
        try { localStorage.setItem(REPORT_KEY_STORE, key); } catch { /* ignore */ }
        if (!cancelled) setPages(data.pages);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load report.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [key]);

  function forget() {
    try { localStorage.removeItem(REPORT_KEY_STORE); } catch { /* ignore */ }
    setKey("");
    setPages(null);
  }

  const sorted = [...(pages ?? [])].sort((a, b) =>
    (b.publishDate ?? "").localeCompare(a.publishDate ?? "") || b.day - a.day);
  const totals = REACTIONS.map((r) => ({ ...r, n: sorted.reduce((s, p) => s + (p.counts[r.key] ?? 0), 0) }));
  const grand = totals.reduce((s, r) => s + r.n, 0);

  return (
    <Page>
      <h1 className="hf-page-title">Reader Reactions</h1>
      <p className="hf-meta">Private. Only people with the report key see this.</p>

      {!key && (
        <form
          onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { setKey(draft.trim()); setDraft(""); } }}
          style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 20 }}
        >
          <input className="hf-input" type="password" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Report key" aria-label="Report key" autoComplete="current-password" />
          <button type="submit" className="hf-button">View report</button>
        </form>
      )}

      {error && <p className="hf-meta" role="alert" style={{ marginTop: 14 }}>{error}</p>}
      {loading && <p className="hf-meta" style={{ marginTop: 14 }}>Loading…</p>}

      {pages && !loading && (
        <>
          <div className="hf-react-grid" style={{ marginTop: 20 }}>
            {totals.map(({ key: k, label, n }) => (
              <div key={k} className="hf-card" style={{ margin: 0, padding: 14 }}>
                <p className="hf-meta">{label}</p>
                <p className="hf-page-title" style={{ margin: 0, font: "600 1.75rem var(--serif)" }}>{n}</p>
                <p className="hf-meta">{grand ? Math.round((n / grand) * 100) : 0}% of {grand}</p>
              </div>
            ))}
          </div>

          <h2 className="hf-h2">By devotional, newest first</h2>
          {sorted.length === 0 && <p className="hf-meta">No reactions yet.</p>}
          <ul className="hf-weeks-list">
            {sorted.map((p) => (
              <li key={`${p.slug}/${p.day}`}>
                <Link to={`/read/${p.slug}/${p.day}`}>
                  <span className="hf-row-text">
                    <span className="hf-row-title">{p.dayTitle}</span>
                    <span className="hf-row-ref">{p.weekTitle} · Day {p.day}{p.publishDate ? ` · ${fmt(p.publishDate, { month: "short", day: "numeric" })}` : ""}</span>
                  </span>
                  <span className="hf-state">
                    {REACTIONS.map(({ key: k, label, Icon }) => (
                      <span key={k} className="hf-state"><Icon size={14} aria-label={label} />{p.counts[k] ?? 0}</span>
                    ))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <button type="button" className="hf-textlink" onClick={forget}>Forget key on this device</button>
        </>
      )}
    </Page>
  );
}

// ─── App ────────────────────────────────────────────────────────────────────
// New pages start at the top. The back button keeps your place.
function ScrollToTop() {
  const { pathname } = useLocation();
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (how !== "POP") window.scrollTo(0, 0);
  }, [pathname, how]);
  return null;
}

export default function App() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark");

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#16130f" : "#fbf9f6");
  }, [dark]);

  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--reading", String(TEXT_SIZES[load<number>(TEXT_STORE, 0)] ?? 1));
  }, []);

  function toggle() {
    setDark((was) => {
      try { localStorage.setItem("hf-theme-choice", was ? "light" : "dark"); } catch { /* ignore */ }
      return !was;
    });
  }

  return (
    <ThemeCtx.Provider value={{ dark, toggle }}>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/read/:slug/:dayNum" element={<ReadingPage />} />
        <Route path="/series" element={<LibraryPage />} />
        <Route path="/reactions-report" element={<ReactionsReportPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </ThemeCtx.Provider>
  );
}
