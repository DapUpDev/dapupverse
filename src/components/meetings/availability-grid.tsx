"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, Check, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatShortDay,
  formatTime,
  formatWhen,
  type Availability,
  type Meeting,
} from "@/components/meetings/meeting-types";
import { useApiGet } from "@/components/meetings/use-api";
import { ApiError, apiFetch } from "@/lib/api/client";
import { cn } from "@/lib/utils";

/**
 * The planner: one page for finding a time. White paper is when the
 * others who have answered are free; grey is when they are not (darker the
 * more of them are busy); the highlighter is you; an ink outline with a
 * tick is a time that works for everyone. Times filled in from Google
 * Calendar are dashed ("pencilled in") until saved. Any mentor in the
 * meeting books a time from the list beside it.
 *
 * Wide screens get the week as a grid of 15-minute cells (one click marks
 * a whole meeting, drag for more). Narrow screens get one day at a time as
 * a list of rows to tap. Days run 7 am to 10 pm in the viewer's time zone.
 */

const CELL = 15 * 60 * 1000;
const FIRST_HOUR = 7;
const LAST_HOUR = 22;
const ROWS = (LAST_HOUR - FIRST_HOUR) * 4;
const ROW_PX = 9;
/** Already booked in DapUp: hatched, never selectable. */
const HATCH =
  "repeating-linear-gradient(135deg, rgb(22 24 29 / 0.16) 0 1px, transparent 1px 5px)";
/** A rule on every hour and a fainter one on the half hour. */
const RULES = `linear-gradient(var(--border), var(--border)) 0 0 / 100% 1px no-repeat, repeating-linear-gradient(to bottom, var(--border) 0 1px, transparent 1px ${ROW_PX * 2}px, rgb(22 24 29 / 0.05) ${ROW_PX * 2}px ${ROW_PX * 2 + 1}px, transparent ${ROW_PX * 2 + 1}px ${ROW_PX * 4}px)`;
const LENGTHS = [15, 30, 45, 60];
const WIDE = "(min-width: 64rem)";

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** e.g. "New Zealand Daylight Time", for the note above the planner. */
const zoneName = () =>
  new Intl.DateTimeFormat(undefined, { timeZoneName: "long" })
    .formatToParts(new Date())
    .find((part) => part.type === "timeZoneName")?.value ?? zone();

const watchWide = (changed: () => void) => {
  const media = window.matchMedia(WIDE);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

/** Grey for a time some of the others can't do; darker the more of them. */
const wash = (missing: number) =>
  `rgb(22 24 29 / ${Math.min(0.07 + 0.09 * (missing - 1), 0.3)})`;

/** [from, to) index pairs of consecutive rows where `on` holds. */
function runs(count: number, on: (index: number) => boolean) {
  const out: [number, number][] = [];
  let from: number | null = null;
  for (let i = 0; i <= count; i++) {
    const yes = i < count && on(i);
    if (yes && from === null) from = i;
    if (!yes && from !== null) {
      out.push([from, i]);
      from = null;
    }
  }
  return out;
}

const clock = (t: number) => formatTime(new Date(t)).replace(":00", "");
/** "3 – 5 PM", "11 AM – 1 PM". */
function range(from: number, to: number) {
  const [a, b] = [clock(from), clock(to)];
  const half = /\s?[AP]M$/;
  return half.test(a) && a.slice(-2) === b.slice(-2)
    ? `${a.replace(half, "")} – ${b}`
    : `${a} – ${b}`;
}

/** What a moment is for someone in `timeZone`, and whether it's unkind. */
function there(t: number, timeZone: string) {
  try {
    const date = new Date(t);
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        hourCycle: "h23",
      }).format(date),
    );
    return {
      text: new Intl.DateTimeFormat(undefined, {
        timeZone,
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      }).format(date),
      odd: hour < 8 ? "Early" : hour >= 21 ? "Late" : null,
    };
  } catch {
    return null; // not a zone this browser knows
  }
}

/** Local calendar days the window touches, and each cell's start (ms). */
function layout(windowStart: string, windowEnd: string) {
  const start = Date.parse(windowStart);
  const end = Date.parse(windowEnd);
  const first = new Date(start);
  const days: Date[] = [];
  for (
    let d = new Date(first.getFullYear(), first.getMonth(), first.getDate());
    d.getTime() < end;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  ) {
    days.push(d);
  }
  const cell = (day: Date, row: number) =>
    new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      FIRST_HOUR + Math.floor(row / 4),
      (row % 4) * 15,
    ).getTime();
  const inWindow = (t: number) => t >= start && t < end;
  // Only days with at least one quarter hour inside the window.
  const shown = days.filter((day) =>
    Array.from({ length: ROWS }, (_, row) => cell(day, row)).some(inWindow),
  );
  return { days: shown, cell, inWindow };
}

export function AvailabilityGrid({
  meeting,
  onChanged,
}: {
  meeting: Meeting;
  onChanged: (meeting: Meeting) => void;
}) {
  const [tz] = useState(zone);
  const [tzName] = useState(zoneName);
  const [now] = useState(() => Date.now()); // render stays pure
  const wide = useSyncExternalStore(
    watchWide,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
  // The length is in the path so a mentor changing it refetches the times
  // that work (the API ignores the parameter).
  const path = `/meetings/${encodeURIComponent(meeting.id)}/availability?timezone=${encodeURIComponent(tz)}&minutes=${meeting.minutes}`;
  const [loaded, setAvailability] = useApiGet<Availability>(path);
  const [edited, setEdited] = useState<Set<number> | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [dayIndex, setDayIndex] = useState<number | null>(null);
  const [offer, setOffer] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const drag = useRef<"add" | "remove" | null>(null);
  const lastPointer = useRef<string>("mouse");

  useEffect(() => {
    const stop = () => (drag.current = null);
    window.addEventListener("pointerup", stop);
    return () => window.removeEventListener("pointerup", stop);
  }, []);

  if (loaded.state !== "ready" || !meeting.windowStart || !meeting.windowEnd) {
    return loaded.state === "loading" ? (
      <Skeleton className="h-96 w-full" />
    ) : (
      <p className="text-muted-foreground">
        Couldn&rsquo;t load the times. Refresh to try again.
      </p>
    );
  }

  const availability = loaded.data;
  const { days, cell, inWindow } = layout(
    meeting.windowStart,
    meeting.windowEnd,
  );
  const saved = new Set(availability.mine.map((iso) => Date.parse(iso)));
  const mine = edited ?? saved;
  const pencilled = availability.suggested && edited === null;
  const dirty = edited !== null || availability.suggested;
  const free = new Map(
    availability.cells.map((c) => [Date.parse(c.start), c.free]),
  );
  const booked = new Set(availability.blocked.map((iso) => Date.parse(iso)));
  const runCells = (meeting.minutes ?? 15) / 15;
  const isMentor = meeting.myRole === "mentor";
  const waitingFor = meeting.people.filter((p) => !p.filledIn);
  const others = meeting.people.filter((p) => !p.me);
  // Only people who have answered can make a time grey.
  const answered = others.filter((p) => p.filledIn);

  const markable = (t: number) => {
    const hour = new Date(t).getHours();
    return (
      inWindow(t) && !booked.has(t) && hour >= FIRST_HOUR && hour < LAST_HOUR
    );
  };
  const freeThen = (t: number) =>
    answered.filter((p) => free.get(t)?.includes(p.id));
  const missing = (t: number) => answered.length - freeThen(t).length;
  const works = (t: number) =>
    mine.has(t) && answered.length > 0 && missing(t) === 0 && markable(t);
  const whoText = (t: number) =>
    answered.length === 0
      ? "Nobody else has answered yet"
      : missing(t) === 0
        ? "Others all free"
        : freeThen(t).length
          ? `${freeThen(t)
              .map((p) => p.name.split(" ")[0])
              .join(", ")} free`
          : "Nobody else free";

  /** Mark or clear `count` cells from t, stopping at the end of the day
   * or an already-booked time. */
  const apply = (t: number, mode: "add" | "remove", count = runCells) =>
    setEdited((prev) => {
      const next = new Set(prev ?? saved);
      for (let i = 0; i < count && markable(t + i * CELL); i++) {
        if (mode === "add") next.add(t + i * CELL);
        else next.delete(t + i * CELL);
      }
      return next;
    });

  const changeLength = async (minutes: number) => {
    if (minutes === meeting.minutes) return;
    setBusy(true);
    try {
      onChanged(
        await apiFetch<Meeting>(`/meetings/${encodeURIComponent(meeting.id)}`, {
          method: "PATCH",
          body: { minutes },
        }),
      );
      setPicked(null);
    } catch {
      toast.error("Couldn't change the length. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const fresh = await apiFetch<Availability>(path, {
        method: "PUT",
        body: {
          slots: [...mine]
            .filter(inWindow)
            .sort((a, b) => a - b)
            .map((t) => new Date(t).toISOString()),
        },
      });
      setAvailability(fresh);
      setEdited(null);
      onChanged(
        await apiFetch<Meeting>(`/meetings/${encodeURIComponent(meeting.id)}`),
      );
      toast.success("Your times are saved");
    } catch {
      toast.error("Couldn't save your times. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const book = async () => {
    if (picked === null) return;
    setBusy(true);
    try {
      onChanged(
        await apiFetch<Meeting>(
          `/meetings/${encodeURIComponent(meeting.id)}/book`,
          {
            method: "POST",
            body: { startsAt: new Date(picked).toISOString() },
          },
        ),
      );
      toast.success("Booked. Invites are on their way.");
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.status !== 500
          ? error.message
          : "Couldn't book it. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  // One mentor and one student: the mentor offers up to three times and the
  // student picks one. Groups book a time that works for everyone.
  const offering = isMentor && meeting.people.length === 2;
  const sendOffer = async () => {
    setBusy(true);
    try {
      onChanged(
        await apiFetch<Meeting>(
          `/meetings/${encodeURIComponent(meeting.id)}/offer`,
          {
            method: "POST",
            body: { times: offer.map((t) => new Date(t).toISOString()) },
          },
        ),
      );
      toast.success("Offered. They'll get an email to pick one.");
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.status !== 500
          ? error.message
          : "Couldn't offer those times. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const overlay = "pointer-events-none absolute";
  const place = ([from, to]: [number, number]) => ({
    top: from * ROW_PX,
    height: (to - from) * ROW_PX,
  });

  /** The week as a grid: wide screens. */
  const week = (
    <div
      role="group"
      aria-label="Your free times"
      className="grid select-none"
      style={{
        gridTemplateColumns: `2.75rem repeat(${days.length}, minmax(0, 1fr))`,
      }}
      onPointerLeave={() => setHover(null)}
    >
      <div />
      {days.map((day) => (
        <div
          key={day.getTime()}
          className="flex flex-col items-center gap-0.5 pb-2.5"
        >
          <span className="label-caps text-subtle">
            {day.toLocaleDateString(undefined, { weekday: "short" })}
          </span>
          <span className="font-display text-xl leading-none tabular-nums">
            {day.getDate()}
          </span>
        </div>
      ))}
      <div className="relative" aria-hidden="true">
        {Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => (
          <span
            key={i}
            className="absolute right-2 -translate-y-1/2 text-[0.6875rem] whitespace-nowrap text-subtle tabular-nums"
            style={{ top: i * 4 * ROW_PX }}
          >
            {clock(new Date(2026, 0, 1, FIRST_HOUR + i).getTime())}
          </span>
        ))}
      </div>
      {days.map((day, d) => {
        const at = (row: number) => cell(day, row);
        const hoverRow =
          hover !== null && hover >= at(0) && hover <= at(ROWS - 1)
            ? Math.round((hover - at(0)) / CELL)
            : null;
        return (
          <div
            key={day.getTime()}
            className="relative border-l border-foreground/[0.07]"
            style={{ height: ROWS * ROW_PX, background: RULES }}
          >
            {answered.map((_, i) =>
              runs(
                ROWS,
                (row) => markable(at(row)) && missing(at(row)) === i + 1,
              ).map((run) => (
                <div
                  key={`${i}-${run[0]}`}
                  aria-hidden="true"
                  className={cn(overlay, "inset-x-0")}
                  style={{ ...place(run), background: wash(i + 1) }}
                />
              )),
            )}
            {runs(ROWS, (row) => mine.has(at(row)) && markable(at(row))).map(
              (run) => (
                <div
                  key={`me-${run[0]}`}
                  aria-hidden="true"
                  className={cn(
                    overlay,
                    "inset-x-[3px] overflow-hidden rounded-[3px] px-1.5 pt-1 text-[0.6875rem] leading-none font-medium whitespace-nowrap tabular-nums mix-blend-multiply",
                    pencilled
                      ? "bg-mark/50 outline-1 -outline-offset-1 outline-foreground/40 outline-dashed"
                      : "bg-mark",
                  )}
                  style={place(run)}
                >
                  {(run[1] - run[0]) * ROW_PX >= 22
                    ? range(at(run[0]), at(run[1] - 1) + CELL)
                    : null}
                </div>
              ),
            )}
            {runs(ROWS, (row) => works(at(row)))
              .filter(([from, to]) => to - from >= runCells)
              .map((run) => (
                <div
                  key={`all-${run[0]}`}
                  aria-hidden="true"
                  className={cn(
                    overlay,
                    "inset-x-px rounded-[4px] border-[1.5px] border-foreground",
                  )}
                  style={place(run)}
                >
                  <CircleCheck
                    strokeWidth={2}
                    className="absolute top-[3px] right-[3px] size-3"
                  />
                </div>
              ))}
            {picked !== null && picked >= at(0) && picked <= at(ROWS - 1) ? (
              <div
                aria-hidden="true"
                className={cn(
                  overlay,
                  "inset-x-px rounded-[4px] ring-[3px] ring-foreground",
                )}
                style={place([
                  Math.round((picked - at(0)) / CELL),
                  Math.round((picked - at(0)) / CELL) + runCells,
                ])}
              />
            ) : null}
            {Array.from({ length: ROWS }, (_, row) => {
              const t = at(row);
              const open = markable(t);
              const on = mine.has(t) && open;
              return (
                <button
                  key={t}
                  type="button"
                  disabled={!open}
                  aria-pressed={on}
                  aria-label={`${formatWhen(new Date(t).toISOString())}${on ? ", free" : ""}${booked.has(t) ? ", already booked in DapUp" : `. ${whoText(t)}`}`}
                  style={{
                    height: ROW_PX,
                    background:
                      booked.has(t) && inWindow(t) ? HATCH : undefined,
                  }}
                  onPointerDown={(e) => {
                    lastPointer.current = e.pointerType;
                    if (e.pointerType !== "mouse" || !open) return;
                    e.preventDefault();
                    drag.current = on ? "remove" : "add";
                    apply(t, drag.current);
                  }}
                  onPointerEnter={() => {
                    if (drag.current && open) apply(t, drag.current, 1);
                    setHover(open ? t : null);
                  }}
                  onFocus={() => setHover(open ? t : null)}
                  onClick={(e) => {
                    // Mouse is handled on pointer-down (drag); touch and
                    // keyboard toggle one block.
                    if (e.detail > 0 && lastPointer.current === "mouse") return;
                    apply(t, on ? "remove" : "add");
                  }}
                  className={cn(
                    "relative z-10 block w-full outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    open
                      ? "hover:bg-foreground/[0.06]"
                      : !booked.has(t) && "cursor-default bg-background",
                  )}
                />
              );
            })}
            {hoverRow !== null && hover !== null ? (
              <div
                role="status"
                className={cn(
                  overlay,
                  "z-20 w-52 rounded-[10px] bg-popover p-3 text-xs shadow-pop ring-1 ring-foreground/10",
                  d > days.length - 3 ? "right-full mr-2" : "left-full ml-2",
                )}
                style={{
                  top: Math.min(hoverRow * ROW_PX, (ROWS - 12) * ROW_PX),
                }}
              >
                <p className="font-medium tabular-nums">
                  {formatShortDay(day)} · {formatTime(new Date(hover))}
                </p>
                <ul className="mt-1.5 flex flex-col gap-1">
                  <li className="flex justify-between gap-2">
                    <span>You</span>
                    <span className={cn(!mine.has(hover) && "text-subtle")}>
                      {mine.has(hover) ? "free" : "not marked"}
                    </span>
                  </li>
                  {others.map((p) => {
                    const local = p.timezone ? there(hover, p.timezone) : null;
                    const isFree = free.get(hover)?.includes(p.id);
                    return (
                      <li key={p.id} className="flex justify-between gap-2">
                        <span>{p.name}</span>
                        <span
                          className={cn(
                            "text-right tabular-nums",
                            !isFree && "text-subtle",
                          )}
                        >
                          {!p.filledIn
                            ? "not answered"
                            : isFree
                              ? "free"
                              : "not free"}
                          {local ? ` · ${local.text}` : ""}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );

  /** One day as rows to tap: narrow screens. */
  const step = meeting.minutes === 15 ? 1 : 2;
  const dayWorks = (d: Date) =>
    runs(ROWS, (row) => works(cell(d, row))).some(
      ([from, to]) => to - from >= runCells,
    );
  // Until a day is chosen: the first with a time for everyone, else the first.
  const day =
    days[dayIndex ?? Math.max(days.findIndex(dayWorks), 0)] ?? days[0];
  const list = (
    <div
      role="group"
      aria-label="Your free times"
      className="flex flex-col gap-2"
    >
      <div
        role="group"
        aria-label="Day"
        className="grid gap-0.5"
        style={{
          gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
        }}
      >
        {days.map((d, i) => (
          <button
            key={d.getTime()}
            type="button"
            aria-pressed={d === day}
            aria-label={`${d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}${dayWorks(d) ? ", has a time for everyone" : ""}`}
            onClick={() => setDayIndex(i)}
            className="flex flex-col items-center gap-1 rounded-md py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="label-caps text-subtle">
              {d.toLocaleDateString(undefined, { weekday: "short" })}
            </span>
            <span
              className={cn(
                "rounded-[3px] px-1 font-display text-xl leading-tight tabular-nums",
                d === day && "bg-mark",
              )}
            >
              {d.getDate()}
            </span>
            <Check
              aria-hidden="true"
              strokeWidth={2.4}
              className={cn("size-2.5", !dayWorks(d) && "invisible")}
            />
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-[6px] border border-border">
        {Array.from({ length: ROWS / step }, (_, i) => {
          const t = cell(day, i * step);
          const cells = Array.from({ length: step }, (_, n) => t + n * CELL);
          if (!cells.every(inWindow)) return null;
          const open = cells.every(markable);
          const on = open && cells.every((c) => mine.has(c));
          // The row is as good as its worst quarter hour.
          const worst = cells.reduce((x, c) =>
            missing(c) > missing(x) ? c : x,
          );
          const short = missing(worst);
          return (
            <button
              key={t}
              type="button"
              disabled={!open}
              aria-pressed={on}
              onClick={() => apply(t, on ? "remove" : "add", step)}
              style={{
                background: !open ? HATCH : short ? wash(short) : undefined,
              }}
              className="flex min-h-11 w-full items-center justify-between gap-3 border-t border-border bg-card px-4 text-left tabular-nums outline-none first:border-t-0 focus-visible:relative focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span
                className={cn(
                  on && "-mx-1 rounded-[3px] bg-mark px-1",
                  on &&
                    pencilled &&
                    "outline-1 outline-foreground/40 outline-dashed",
                )}
              >
                {formatTime(new Date(t))}
              </span>
              <span className="text-sm text-muted-foreground">
                {open ? whoText(worst) : "Already booked"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  // When offering and nothing overlaps yet (the student hasn't marked
  // times), the mentor's own free blocks are what can be offered.
  const own = () => {
    return days
      .flatMap((d) =>
        runs(ROWS, (row) => mine.has(cell(d, row)) && markable(cell(d, row)))
          .filter(([from, to]) => to - from >= runCells)
          .map(([from]) => cell(d, from)),
      )
      .filter((t) => t > now)
      .map((t) => new Date(t).toISOString());
  };
  // Best first, skipping starts that overlap one already listed, so the
  // list offers different times and not the same hour four ways.
  const candidates = (
    offering && availability.bookable.length === 0
      ? own()
      : availability.bookable
  )
    .reduce<string[]>(
      (kept, iso) =>
        kept.some(
          (k) => Math.abs(Date.parse(k) - Date.parse(iso)) < runCells * CELL,
        )
          ? kept
          : [...kept, iso],
      [],
    )
    .slice(0, 5);
  const side = (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-2xl leading-tight tracking-[-0.01em]">
        {offering ? "Offer times" : "Works for everyone"}
      </h2>
      {candidates.length === 0 ? (
        <p className="rounded-[6px] border border-dashed border-foreground/25 p-4 text-sm text-muted-foreground">
          {offering
            ? "Mark when you're free on the planner, then choose up to three times to offer."
            : waitingFor.length > 0
              ? `Waiting for ${waitingFor.map((p) => p.name).join(", ")}.`
              : `No ${meeting.minutes} minutes work for everyone yet. Mark more times, or try a shorter meeting.`}
        </p>
      ) : (
        <>
          {waitingFor.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              Waiting for {waitingFor.map((p) => p.name).join(", ")}.
            </p>
          ) : null}
          <ul className="flex flex-col">
            {candidates.map((iso, index) => {
              const t = Date.parse(iso);
              const locals = others.flatMap((p) => {
                const local = p.timezone ? there(t, p.timezone) : null;
                return local ? [{ name: p.name.split(" ")[0], ...local }] : [];
              });
              const odd = locals.find((l) => l.odd);
              const body = (
                <>
                  <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span
                      className={cn(
                        "font-medium whitespace-nowrap tabular-nums",
                        (offering ? offer.includes(t) : picked === t) &&
                          "-mx-1 rounded-[3px] bg-mark px-1",
                      )}
                    >
                      {formatShortDay(new Date(t))} ·{" "}
                      {range(t, t + runCells * CELL)}
                    </span>
                    {index === 0 && availability.bookable.length > 0 ? (
                      <span className="label-caps text-subtle">
                        Recommended
                      </span>
                    ) : null}
                  </span>
                  {locals.length ? (
                    <span className="mt-0.5 block text-sm text-subtle tabular-nums">
                      {locals.map((l) => `${l.text} for ${l.name}`).join(" · ")}
                    </span>
                  ) : null}
                  {odd ? (
                    <span className="block text-sm">
                      {odd.odd} for {odd.name}
                    </span>
                  ) : null}
                </>
              );
              return (
                <li key={iso} className="border-t border-border">
                  {isMentor ? (
                    <button
                      type="button"
                      aria-pressed={offering ? offer.includes(t) : picked === t}
                      onClick={() =>
                        offering
                          ? setOffer((was) =>
                              was.includes(t)
                                ? was.filter((x) => x !== t)
                                : [...was, t].slice(-3),
                            )
                          : setPicked(t)
                      }
                      className="block w-full py-2.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {body}
                    </button>
                  ) : (
                    <div className="py-2.5">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
          {offering ? (
            <>
              <Button
                size="lg"
                onClick={sendOffer}
                disabled={offer.length === 0 || busy}
              >
                {offer.length === 0 ? (
                  "Choose up to three"
                ) : busy ? (
                  "Offering…"
                ) : (
                  <>
                    Offer{" "}
                    {offer.length === 1
                      ? "this time"
                      : `these ${offer.length} times`}
                    <ArrowRight />
                  </>
                )}
              </Button>
              <p className="text-sm text-subtle">
                {others[0]?.name.split(" ")[0] ?? "They"} picks one and
                it&rsquo;s booked on both calendars.
              </p>
            </>
          ) : isMentor ? (
            <>
              <Button
                size="lg"
                onClick={book}
                disabled={picked === null || busy}
              >
                {picked === null ? (
                  "Pick a time to book"
                ) : busy ? (
                  "Booking…"
                ) : (
                  <>
                    Book {formatShortDay(new Date(picked))},{" "}
                    {formatTime(new Date(picked))}
                    <ArrowRight />
                  </>
                )}
              </Button>
              <p className="text-sm text-subtle">
                It goes on everyone&rsquo;s Google Calendar.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              A mentor will book one of these.
            </p>
          )}
        </>
      )}
    </section>
  );

  return (
    <div className="sheet grid shadow-sheet lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-5 p-5 max-lg:order-2 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Times are shown in your time zone ({tzName}).
          </p>
          {isMentor ? (
            <div
              role="radiogroup"
              aria-label="Meeting length"
              className="flex flex-wrap items-center gap-1.5"
            >
              <span className="mr-1 text-sm text-muted-foreground">Length</span>
              {LENGTHS.map((length) => (
                <button
                  key={length}
                  type="button"
                  role="radio"
                  aria-checked={meeting.minutes === length}
                  disabled={busy}
                  onClick={() => changeLength(length)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm whitespace-nowrap transition-[background-color,border-color] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    meeting.minutes === length
                      ? "border-transparent bg-mark"
                      : "border-foreground/15 hover:border-foreground/40",
                  )}
                >
                  {length} min
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">
          {pencilled
            ? "Pencilled in from your Google Calendar. Adjust it, then save."
            : wide
              ? `Click a start time to mark ${meeting.minutes} minutes you're free. Drag to mark more.`
              : "Tap the times you're free."}
        </p>
        {wide ? week : list}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Button onClick={save} disabled={!dirty || busy}>
            {busy ? "Saving…" : "Save my times"}
          </Button>
          <Button
            variant="outline"
            onClick={() => setEdited(new Set())}
            disabled={mine.size === 0 || busy}
          >
            Clear all
          </Button>
          {meeting.myFilledIn && edited === null ? (
            <span className="text-sm text-subtle">Saved</span>
          ) : null}
          <Legend />
        </div>
      </div>
      <div className="min-w-0 border-dashed border-foreground/25 p-5 max-lg:order-1 max-lg:border-b sm:p-7 lg:border-l">
        {side}
      </div>
    </div>
  );
}

function Legend() {
  const swatch = (text: string, className: string, background?: string) => (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={cn("h-3 w-5 rounded-[3px]", className)}
        style={{ background }}
      />
      {text}
    </span>
  );
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground lg:ml-auto">
      {swatch("Others not free", "", wash(2))}
      {swatch("Others free", "bg-card ring-1 ring-border")}
      {swatch("You", "bg-mark")}
      {swatch("Everyone", "border-[1.5px] border-foreground")}
      {swatch("Booked", "ring-1 ring-border", HATCH)}
    </div>
  );
}
