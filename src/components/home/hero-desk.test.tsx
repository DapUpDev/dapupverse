import { afterEach, describe, expect, it, vi } from "vitest";
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HomeDesk } from "@/components/home/hero-desk";
import { renderWithProviders } from "@/test/test-utils";

// The front card is the one with the arrows.
const front = () =>
  within(
    screen.getByRole("button", { name: "Next mentor" }).closest("article")!,
  ).getByRole("heading").textContent;

describe("HomeDesk on a wide screen", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("deals the next mentor every 5 seconds until the visitor takes over", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const original = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((q) => ({
      ...original(q),
      matches: true,
    }));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<HomeDesk />, { role: "visitor" });

    await screen.findByRole("button", { name: "Next mentor" });
    // React's own scheduling runs on the fake clock too: let it settle.
    await act(() => vi.advanceTimersByTimeAsync(0));
    const first = front();
    act(() => vi.advanceTimersByTime(5000));
    expect(front()).not.toBe(first);

    await user.click(screen.getByRole("button", { name: "Next mentor" }));
    const picked = front();
    act(() => vi.advanceTimersByTime(15000));
    expect(front()).toBe(picked);
  });
});
