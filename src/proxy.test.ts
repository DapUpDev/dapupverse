import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { phoneHome } from "@/proxy";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD =
  "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const GOOGLEBOT_PHONE =
  "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

const visit = (path: string, ua: string) =>
  phoneHome(
    new NextRequest(`https://www.dapup.space${path}`, {
      headers: { "user-agent": ua },
    }),
  );

describe("phoneHome", () => {
  it("sends a phone from the home page to Find mentors, keeping the query", () => {
    expect(visit("/?utm_source=ig", IPHONE)?.headers.get("location")).toBe(
      "https://www.dapup.space/mentors?utm_source=ig",
    );
  });

  it("leaves computers, tablets, crawlers and other pages alone", () => {
    expect(visit("/", MAC)).toBeUndefined();
    expect(visit("/", IPAD)).toBeUndefined();
    expect(visit("/", GOOGLEBOT_PHONE)).toBeUndefined();
    expect(visit("/privacy", IPHONE)).toBeUndefined();
  });
});
