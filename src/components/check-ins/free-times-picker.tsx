"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Optional on the weekly check-in: tap the half hours you could meet over
 * the next six days. They are saved with the check-in and, if a meeting is
 * needed, become the student's side of the meeting grid.
 *
 * `value` holds the start of each chosen half hour (epoch ms, local clock).
 */

const HALF = 30 * 60 * 1000;
const FIRST_HOUR = 7;
const LAST_HOUR = 22;
// Today through the same weekday next week: the meeting window is 8 days.
const DAYS = 8;
// The meeting window opens about an hour after the check-in is sent in.
const LEAD = 60 * 60 * 1000;

/** A day's half hours (ms), from `earliest` on. */
const rowsOf = (date: Date, earliest: number) =>
  Array.from({ length: (LAST_HOUR - FIRST_HOUR) * 2 }, (_, i) =>
    new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      FIRST_HOUR,
      i * 30,
    ).getTime(),
  ).filter((t) => t >= earliest);

/** Each chosen half hour as its two 15-minute cells, the grid's unit. */
export const toCells = (value: Set<number>) =>
  [...value]
    .sort((a, b) => a - b)
    .flatMap((t) => [t, t + HALF / 2])
    .map((t) => new Date(t).toISOString());

const zoneName = () =>
  new Intl.DateTimeFormat(undefined, { timeZoneName: "long" })
    .formatToParts(new Date())
    .find((part) => part.type === "timeZoneName")?.value ?? "your time zone";

export function FreeTimesPicker({
  value,
  onChange,
}: {
  value: Set<number>;
  onChange: (value: Set<number>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(0);
  // Fixed at first render so the list doesn't shift at midnight.
  const [earliest] = useState(() => Date.now() + LEAD);
  const [days] = useState(() => {
    const today = new Date();
    return Array.from(
      { length: DAYS },
      (_, i) =>
        new Date(today.getFullYear(), today.getMonth(), today.getDate() + i),
    ).filter((d) => rowsOf(d, earliest).length > 0); // e.g. today, late at night
  });
  const [tzName] = useState(zoneName);

  const hours = value.size / 2;
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          {value.size
            ? "Change your free times"
            : "Add times you’re free to meet"}
        </Button>
        <span className="text-sm text-subtle">
          {value.size
            ? `${hours} ${hours === 1 ? "hour" : "hours"} marked`
            : "Optional. Saves a step if your mentors want to meet."}
        </span>
      </div>
    );
  }

  const date = days[day];
  const rows = rowsOf(date, earliest);
  const toggle = (t: number) => {
    const next = new Set(value);
    if (!next.delete(t)) next.add(t);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Tap the times you could meet. Shown in your time zone ({tzName}).
      </p>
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
            aria-pressed={i === day}
            onClick={() => setDay(i)}
            className="flex flex-col items-center gap-1 rounded-md py-2 outline-none transition-[background-color] duration-150 ease-out hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="label-caps text-subtle">
              {d.toLocaleDateString(undefined, { weekday: "short" })}
            </span>
            <span
              className={cn(
                "rounded-[3px] px-1.5 font-display text-xl leading-tight tabular-nums",
                i === day && "bg-mark",
              )}
            >
              {d.getDate()}
            </span>
            {/* A dot under a day that has times marked. */}
            <span
              aria-hidden="true"
              className={cn(
                "size-1 rounded-full",
                rowsOn(value, d) ? "bg-foreground" : "bg-transparent",
              )}
            />
          </button>
        ))}
      </div>
      <div
        role="group"
        aria-label={`Times on ${date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}`}
        className="max-h-80 overflow-y-auto rounded-[6px] border border-border"
      >
        {rows.map((t) => {
          const on = value.has(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(t)}
              className="flex min-h-11 w-full items-center justify-between border-t border-border px-4 text-left tabular-nums outline-none transition-[background-color] duration-150 ease-out first:border-t-0 hover:bg-muted focus-visible:relative focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <span className={cn(on && "rounded-[3px] bg-mark px-1 -mx-1")}>
                {new Date(t).toLocaleTimeString(undefined, {
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </span>
              {on ? <span className="text-sm text-subtle">Free</span> : null}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Done
        </Button>
        <span className="text-sm text-subtle tabular-nums">
          {hours} {hours === 1 ? "hour" : "hours"} marked
        </span>
      </div>
    </div>
  );
}

const rowsOn = (value: Set<number>, day: Date) => {
  const start = day.getTime();
  const end = start + 24 * 60 * 60 * 1000;
  for (const t of value) if (t >= start && t < end) return true;
  return false;
};
