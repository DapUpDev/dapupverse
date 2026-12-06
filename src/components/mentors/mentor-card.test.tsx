import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MentorCard } from "@/components/mentors/mentor-card";
import { SEED_MENTOR_PROFILES } from "@/lib/data/seed";
import { toPublicMentor } from "@/lib/repositories/mock";
import { renderWithProviders } from "@/test/test-utils";

const mentor = toPublicMentor(SEED_MENTOR_PROFILES[0]);
const first = mentor.name.split(" ")[0];

describe("MentorCard on a phone", () => {
  it("opens the details and an Ask link on tap, and folds them again", async () => {
    const user = userEvent.setup();
    renderWithProviders(<MentorCard mentor={mentor} />);

    const toggle = screen.getByRole("button", {
      name: `Show ${first}'s details`,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: `Ask ${first}` })).toBeNull();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: `Ask ${first}` })).toHaveAttribute(
      "href",
      `/mentors/${mentor.slug}`,
    );

    await user.click(
      screen.getByRole("button", { name: `Hide ${first}'s details` }),
    );
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("the lead card on the home page doesn't fold", () => {
    renderWithProviders(<MentorCard mentor={mentor} primary />);
    expect(screen.queryByRole("button", { name: /details/ })).toBeNull();
  });
});
