"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatTime, type Meeting } from "@/components/meetings/meeting-types";
import { ApiError, apiFetch } from "@/lib/api/client";
import { cn } from "@/lib/utils";

/**
 * One mentor, one student: the mentor has offered a few times. The student
 * taps one and confirms, and it is booked; the chosen row tears off
 * between two perforations with the button inside it. The mentor sees what
 * they offered and can take it back to offer other times.
 */

const DAY = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** The same moment on the other person's clock, e.g. "Tue 4:30 PM". */
function there(iso: string, timeZone: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone,
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return null; // not a zone this browser knows
  }
}

export function OfferedTimes({
  meeting,
  onChanged,
}: {
  meeting: Meeting;
  onChanged: (meeting: Meeting) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isStudent = meeting.myRole === "student";
  const other = meeting.people.find((p) => !p.me);
  const otherName = other?.name.split(" ")[0] ?? "them";
  const minutes = meeting.minutes ?? 30;
  const range = (iso: string) =>
    `${formatTime(iso)} – ${formatTime(new Date(Date.parse(iso) + minutes * 60_000))}`;

  const send = async (action: "accept" | "reopen", done: string) => {
    setBusy(true);
    try {
      onChanged(
        await apiFetch<Meeting>(
          `/meetings/${encodeURIComponent(meeting.id)}/${action}`,
          {
            method: "POST",
            body: action === "accept" ? { startsAt: picked } : undefined,
          },
        ),
      );
      toast.success(done);
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.status !== 500
          ? error.message
          : "That didn't go through. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="sheet max-w-xl shadow-sheet">
      <div className="flex flex-col gap-1 p-5 sm:p-7">
        <h2 className="font-display text-2xl leading-tight tracking-[-0.01em]">
          {isStudent
            ? `Pick a time with ${otherName}`
            : `Waiting for ${otherName} to pick`}
        </h2>
        <p className="text-sm text-muted-foreground">
          {isStudent
            ? `${minutes} minutes. Times are in your own time zone.`
            : `You offered these times. ${otherName} picks one and it's booked.`}
        </p>
      </div>
      <ul>
        {meeting.offered.map((iso) => {
          const local = other?.timezone ? there(iso, other.timezone) : null;
          const when = (
            <>
              <span className="block text-sm text-subtle">
                {DAY.format(new Date(iso))}
              </span>
              <span
                className={cn(
                  "font-medium tabular-nums",
                  picked === iso && "-mx-1 rounded-[3px] bg-mark px-1",
                )}
              >
                {range(iso)}
              </span>
            </>
          );
          const theirs = local ? (
            <span className="text-sm text-subtle tabular-nums">
              {local} for {otherName}
            </span>
          ) : null;
          if (isStudent && picked === iso) {
            return (
              <li
                key={iso}
                className="flex flex-col gap-3 border-y border-dashed border-foreground/25 px-5 py-4 sm:px-7"
              >
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-end sm:justify-between sm:gap-3">
                  <span>{when}</span>
                  {theirs}
                </div>
                <div>
                  <Button
                    onClick={() => send("accept", "Booked. See you there.")}
                    disabled={busy}
                  >
                    {busy ? "Booking…" : `Confirm ${formatTime(iso)}`}
                    <ArrowRight />
                  </Button>
                </div>
              </li>
            );
          }
          return (
            <li key={iso} className="border-t border-border">
              {isStudent ? (
                <button
                  type="button"
                  onClick={() => setPicked(iso)}
                  className="flex min-h-14 w-full flex-col gap-0.5 sm:flex-row sm:items-end sm:justify-between sm:gap-3 px-5 py-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-7"
                >
                  <span>{when}</span>
                  {theirs}
                </button>
              ) : (
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-end sm:justify-between sm:gap-3 px-5 py-3 sm:px-7">
                  <span>{when}</span>
                  {theirs}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="border-t border-border p-5 sm:px-7">
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            send(
              "reopen",
              isStudent
                ? `${otherName} will offer other times.`
                : "Back to the planner.",
            )
          }
        >
          {isStudent ? "None of these work" : "Offer different times"}
        </Button>
      </div>
    </section>
  );
}
