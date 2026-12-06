import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MeetingDetail } from "@/components/meetings/meeting-detail";
import { RequestMeeting } from "@/components/meetings/request-meeting";
import type {
  Availability,
  Meeting,
} from "@/components/meetings/meeting-types";
import { renderWithProviders } from "@/test/test-utils";

const apiFetch = vi.fn();
vi.mock("@/lib/api/client", async (actual) => ({
  ...(await actual<typeof import("@/lib/api/client")>()),
  apiBaseUrl: () => "https://api.test",
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// A week far in the future so "window has passed" never triggers.
const START = new Date(2031, 2, 10, 0, 0).toISOString();
const END = new Date(2031, 2, 17, 0, 0).toISOString();
const GREEN = new Date(2031, 2, 11, 9, 0).toISOString();

const MEETING: Meeting = {
  id: "b1",
  kind: "triage",
  status: "collecting",
  title: "Maya Lin and mentors",
  note: "",
  minutes: 30,
  startsAt: null,
  windowStart: START,
  windowEnd: END,
  reason: "Essay due soon.",
  agenda: ["Cut the introduction"],
  requestedBy: null,
  myRole: "mentor",
  myFilledIn: false,
  offered: [],
  people: [
    {
      id: "s",
      name: "Maya Lin",
      role: "student",
      filledIn: true,
      calendarConnected: false,
    },
    {
      id: "m",
      name: "Jae Park",
      role: "mentor",
      filledIn: false,
      calendarConnected: true,
      me: true,
    },
    {
      id: "k",
      name: "Kim Ito",
      role: "mentor",
      filledIn: true,
      calendarConnected: false,
    },
  ],
};

/** One mentor and one student: the offer flow. */
const PAIR: Meeting = { ...MEETING, people: MEETING.people.slice(0, 2) };

const AVAILABILITY: Availability = {
  mine: [],
  suggested: false,
  cells: [{ start: GREEN, free: ["s", "m", "k"] }],
  bookable: [GREEN],
  blocked: [],
};

function route(meeting: Meeting, availability: Availability) {
  apiFetch.mockImplementation(
    async (path: string, init?: { method?: string }) => {
      if (path.includes("/availability")) return availability;
      if (path.endsWith("/book"))
        return { ...meeting, status: "confirmed", startsAt: GREEN };
      if (init?.method === undefined) return meeting;
      return meeting;
    },
  );
}

describe("MeetingDetail with the availability grid", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    // A wide screen: the week grid. (The default stub says narrow.)
    const narrow = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((q) => ({
      ...narrow(q),
      matches: true,
    }));
  });
  afterEach(() => vi.restoreAllMocks());

  it("on a phone, taps a row to mark half an hour", async () => {
    vi.restoreAllMocks();
    const user = userEvent.setup();
    route(MEETING, AVAILABILITY);
    renderWithProviders(<MeetingDetail meetingId="b1" />, { role: "mentor" });

    const mine = await screen.findByRole("group", { name: "Your free times" });
    await user.click(within(mine).getByRole("button", { name: /Tuesday.*11/ }));
    const nine = within(mine).getByRole("button", { name: /^9:00.AM/ });
    await user.click(nine);
    expect(nine).toHaveAttribute("aria-pressed", "true");
    expect(
      within(mine).getByRole("button", { name: /^9:30.AM/ }),
    ).toHaveTextContent("Nobody else free");
  });

  it("marks a cell and saves my times", async () => {
    const user = userEvent.setup();
    route(MEETING, AVAILABILITY);
    renderWithProviders(<MeetingDetail meetingId="b1" />, { role: "mentor" });

    expect(
      await screen.findByText("Waiting for Jae Park."),
    ).toBeInTheDocument();
    const mine = screen.getByRole("group", { name: "Your free times" });
    const cells = mine.querySelectorAll("button:not([disabled])");
    expect(cells.length).toBeGreaterThan(100);
    // One click marks a whole 30-minute meeting: two 15-minute cells.
    await user.click(cells[40]);
    expect(cells[40]).toHaveAttribute("aria-pressed", "true");
    expect(mine.querySelectorAll('[aria-pressed="true"]')).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Save my times" }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith(
        expect.stringContaining("/meetings/b1/availability?timezone="),
        {
          method: "PUT",
          body: { slots: [expect.any(String), expect.any(String)] },
        },
      ),
    );
  });

  it("clears all my marked times", async () => {
    const user = userEvent.setup();
    route(MEETING, AVAILABILITY);
    renderWithProviders(<MeetingDetail meetingId="b1" />, { role: "mentor" });

    const mine = await screen.findByRole("group", { name: "Your free times" });
    const clear = screen.getByRole("button", { name: "Clear all" });
    expect(clear).toBeDisabled();
    await user.click(mine.querySelectorAll("button:not([disabled])")[40]);
    await user.click(clear);
    expect(mine.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });

  it("lets a mentor change the meeting length", async () => {
    const user = userEvent.setup();
    route(MEETING, AVAILABILITY);
    renderWithProviders(<MeetingDetail meetingId="b1" />, { role: "mentor" });

    await user.click(await screen.findByRole("radio", { name: "45 min" }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/meetings/b1", {
        method: "PATCH",
        body: { minutes: 45 },
      }),
    );
  });

  it("lets a mentor book a time that works for everyone", async () => {
    const user = userEvent.setup();
    route(
      {
        ...MEETING,
        myFilledIn: true,
        people: MEETING.people.map((p) => ({ ...p, filledIn: true })),
      },
      AVAILABILITY,
    );
    renderWithProviders(<MeetingDetail meetingId="b1" />, { role: "mentor" });

    await user.click(
      await screen.findByRole("button", { name: /Recommended/ }),
    );
    await user.click(screen.getByRole("button", { name: /^Book / }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/meetings/b1/book", {
        method: "POST",
        body: { startsAt: GREEN },
      }),
    );
    expect(await screen.findByText("Booked")).toBeInTheDocument();
  });

  it("shows the student the green times but no Book button", async () => {
    route(
      {
        ...MEETING,
        myRole: "student",
        people: MEETING.people.map((p) => ({ ...p, filledIn: true })),
      },
      AVAILABILITY,
    );
    renderWithProviders(<MeetingDetail meetingId="b1" />, { role: "student" });
    expect(await screen.findByText(/Recommended/)).toBeInTheDocument();
    expect(
      screen.getByText("A mentor will book one of these."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Book / }),
    ).not.toBeInTheDocument();
  });
});

describe("One mentor, one student", () => {
  beforeEach(() => {
    apiFetch.mockReset();
  });

  it("the mentor offers times instead of booking", async () => {
    const user = userEvent.setup();
    apiFetch.mockImplementation(async (path: string) =>
      path.includes("/availability")
        ? AVAILABILITY
        : path.endsWith("/offer")
          ? { ...PAIR, status: "proposed", offered: [GREEN] }
          : PAIR,
    );
    renderWithProviders(<MeetingDetail meetingId="b1" />, { role: "mentor" });

    await user.click(
      await screen.findByRole("button", { name: /Recommended/ }),
    );
    await user.click(screen.getByRole("button", { name: /Offer this time/ }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/meetings/b1/offer", {
        method: "POST",
        body: { times: [GREEN] },
      }),
    );
    expect(
      await screen.findByText("Waiting for Maya to pick"),
    ).toBeInTheDocument();
  });

  it("the student picks one of the offered times", async () => {
    const user = userEvent.setup();
    const offered: Meeting = {
      ...PAIR,
      status: "proposed",
      offered: [GREEN],
      myRole: "student",
      people: [
        { ...PAIR.people[0], me: true },
        { ...PAIR.people[1], me: false, timezone: "America/Los_Angeles" },
      ],
    };
    apiFetch.mockImplementation(async (path: string) =>
      path.endsWith("/accept")
        ? { ...offered, status: "confirmed", startsAt: GREEN }
        : offered,
    );
    renderWithProviders(<MeetingDetail meetingId="b1" />, { role: "student" });

    expect(await screen.findByText("Pick a time with Jae")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /for Jae/ }));
    await user.click(screen.getByRole("button", { name: /^Confirm / }));
    await waitFor(() =>
      expect(apiFetch).toHaveBeenCalledWith("/meetings/b1/accept", {
        method: "POST",
        body: { startsAt: GREEN },
      }),
    );
    expect(await screen.findByText("Booked")).toBeInTheDocument();
  });
});

describe("RequestMeeting", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    push.mockReset();
  });

  it("sends the request and opens the grid", async () => {
    const user = userEvent.setup();
    apiFetch.mockImplementation(async (path: string) =>
      path === "/meetings/people"
        ? [
            {
              id: "m",
              name: "Jae Park",
              role: "mentor",
              filledIn: false,
              calendarConnected: true,
            },
            {
              id: "k",
              name: "Kim Ito",
              role: "mentor",
              filledIn: false,
              calendarConnected: false,
            },
          ]
        : { ...MEETING, id: "new1" },
    );
    renderWithProviders(<RequestMeeting />, { role: "student" });

    const send = await screen.findByRole("button", {
      name: "Send and mark my times",
    });
    expect(send).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /Jae Park/ }));
    await user.click(screen.getByRole("radio", { name: "45 min" }));
    await user.type(screen.getByLabelText("Note (optional)"), "Essay plan");
    await user.click(send);

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/app/meetings/new1"),
    );
    expect(apiFetch).toHaveBeenCalledWith("/meetings", {
      method: "POST",
      body: { peopleIds: ["m"], minutes: 45, title: "", note: "Essay plan" },
    });
  });
});
