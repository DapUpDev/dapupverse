"use client";

import { Fragment, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { MentorCard, MentorTile } from "@/components/mentors/mentor-card";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  MentorFilterBar,
  type MentorFilterOptions,
} from "@/components/mentors/mentor-filter-bar";
import type { Mentor, MentorFilters } from "@/lib/domain/types";
import { mentorRepository } from "@/lib/repositories";
import { useRepositoryQuery } from "@/lib/repositories/use-repository-query";

// Phones: square photo tiles two to a row, four on the first screen.
const grid = "mt-3 grid grid-cols-2 gap-2.5 sm:mt-4 sm:gap-5 lg:grid-cols-3";

export function MentorDirectory({
  initialFilters = {},
}: {
  /** Filters to start with, e.g. the landing page's sentence. */
  initialFilters?: MentorFilters;
}) {
  const [filters, setFilters] = useState<MentorFilters>(initialFilters);
  // The tile a phone tapped; kept after closing so the panel slides out full.
  const [opened, setOpened] = useState<Mentor>();
  const [panelOpen, setPanelOpen] = useState(false);

  const { data: allMentors } = useRepositoryQuery(
    () => mentorRepository.list(),
    [],
  );
  const { data: mentors, ready } = useRepositoryQuery(
    () => mentorRepository.list(filters),
    [filters],
  );

  const options = useMemo<MentorFilterOptions>(() => {
    const subjects = new Set<string>();
    const countries = new Set<string>();
    const universities = new Set<string>();
    for (const mentor of allMentors ?? []) {
      mentor.subjects.forEach((s) => subjects.add(s));
      countries.add(mentor.countryRegion);
      universities.add(mentor.university);
    }
    return {
      subjects: [...subjects].sort(),
      countries: [...countries].sort(),
      universities: [...universities].sort(),
    };
  }, [allMentors]);

  const clearAll = () => setFilters({});

  return (
    <div className="page">
      <h1 className="page-title">Find a mentor</h1>
      <p className="mt-2 max-w-xl text-base text-pretty text-muted-foreground sm:mt-3 sm:text-lg">
        Search a selected group of student mentors by name, school, expertise,
        or subject.
      </p>

      <div className="mt-5 flex flex-col gap-3 sm:mt-8">
        <div className="flex max-w-xl flex-col gap-1.5">
          <Label htmlFor="mentor-search" className="max-sm:sr-only">
            Search
          </Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              strokeWidth={1.75}
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle"
            />
            <Input
              id="mentor-search"
              type="search"
              className="pl-9 [&::-webkit-search-cancel-button]:cursor-pointer [&::-webkit-search-cancel-button]:opacity-60 [&::-webkit-search-cancel-button]:brightness-0"
              placeholder="Name, university, expertise, or subject"
              value={filters.query ?? ""}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, query: event.target.value }))
              }
            />
          </div>
        </div>
        <MentorFilterBar
          filters={filters}
          options={options}
          onChange={setFilters}
          onClear={clearAll}
        />
      </div>

      <section aria-label="Mentor results" className="mt-6 sm:mt-10">
        <p aria-live="polite" className="text-sm text-subtle tabular-nums">
          {ready && mentors
            ? `${mentors.length} mentor${mentors.length === 1 ? "" : "s"} found`
            : "Loading mentors…"}
        </p>

        {!ready ? (
          <div className={grid}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="sheet aspect-square sm:aspect-auto sm:p-5 lg:last:hidden"
              >
                <div className="flex gap-4 max-sm:hidden">
                  <Skeleton className="size-20 rounded-[4px]" />
                  <div className="flex-1 pt-1">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="mt-2.5 h-4 w-full" />
                  </div>
                </div>
                <Skeleton className="mt-5 h-16 w-full max-sm:hidden" />
                <Skeleton className="mt-5 h-9 w-28 max-sm:hidden" />
              </div>
            ))}
          </div>
        ) : mentors && mentors.length > 0 ? (
          <div className={grid}>
            {mentors.map((mentor) => (
              <Fragment key={mentor.id}>
                <MentorTile
                  mentor={mentor}
                  className="sm:hidden"
                  onOpen={() => {
                    setOpened(mentor);
                    setPanelOpen(true);
                  }}
                />
                <MentorCard mentor={mentor} className="max-sm:hidden" />
              </Fragment>
            ))}
          </div>
        ) : (
          // An empty place on the desk where the cards would lie.
          <div className="mt-4 flex max-w-xl flex-col items-start rounded-[6px] border border-dashed border-foreground/25 p-7 sm:p-9">
            <p className="font-display text-xl font-semibold">
              No mentors match your search.
            </p>
            <p className="mt-2 text-muted-foreground">
              Try a different subject or clear your filters to see everyone.
            </p>
            <Button variant="outline" className="mt-6" onClick={clearAll}>
              Clear all filters
            </Button>
          </div>
        )}
      </section>

      {/* A tapped tile's whole card, sliding up from the bottom. */}
      <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
        <SheetContent className="inset-x-0 top-auto bottom-0 h-auto max-h-[88dvh] w-full gap-0 overflow-y-auto rounded-t-[10px] px-3 pt-12 pb-[max(0.75rem,env(safe-area-inset-bottom))] data-ending-style:translate-x-0 data-ending-style:translate-y-full data-starting-style:translate-x-0 data-starting-style:translate-y-full sm:max-w-none">
          {opened && (
            <>
              <SheetTitle className="sr-only">{opened.name}</SheetTitle>
              <MentorCard mentor={opened} primary className="shadow-none" />
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
