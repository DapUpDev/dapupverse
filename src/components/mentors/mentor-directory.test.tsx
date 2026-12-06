import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MentorDirectory } from "@/components/mentors/mentor-directory";
import { renderWithProviders } from "@/test/test-utils";

describe("MentorDirectory on a phone", () => {
  it("a tap on a square tile slides up that mentor's whole card", async () => {
    const user = userEvent.setup();
    renderWithProviders(<MentorDirectory />, { role: "visitor" });

    await user.click(await screen.findByRole("button", { name: /Mira Chen/ }));
    const panel = await screen.findByRole("dialog", { name: "Mira Chen" });
    expect(within(panel).getByText("Helps with")).toBeInTheDocument();
    expect(
      within(panel).getByRole("link", { name: "Mira Chen" }),
    ).toHaveAttribute("href", "/mentors/mira-chen");
  });
});
