import { describe, expect, it } from "vitest";
import { commitmentHash, NO_LINK, parseDeepLink, railMindUrl } from "./deepLink";
import { viewFromHash } from "../ui/hooks";

describe("RailMind deep links", () => {
  it("reads focus and platform parameters after the view name", () => {
    const hash = "#/commitments?focus=1b4e28ba-2fa1-11d2-883f-0016d3cca427&rm_entity=dec_01M1XHH1M00000000000000001&rm_ref=execflow%3Adecision%3Adec_01M1XHH1M00000000000000001&rm_lang=ar";
    expect(viewFromHash(hash)).toBe("commitments");
    expect(parseDeepLink(hash)).toEqual({
      focus: "1b4e28ba-2fa1-11d2-883f-0016d3cca427",
      platformEntity: "dec_01M1XHH1M00000000000000001",
      platformRef: "execflow:decision:dec_01M1XHH1M00000000000000001",
      lang: "ar",
      fromRailMind: true,
    });
  });

  it("ignores links without parameters and drops unsafe values", () => {
    expect(parseDeepLink("#/commitments")).toEqual(NO_LINK);
    const link = parseDeepLink("#/commitments?focus=%3Cscript%3E&rm_entity=a%20b&rm_lang=fr");
    expect(link.focus).toBeNull();
    expect(link.platformEntity).toBeNull();
    expect(link.lang).toBeNull();
    expect(link.fromRailMind).toBe(false);
  });

  it("accepts only https or loopback http for the RailMind address", () => {
    expect(railMindUrl("https://railmind.example.test/")).toBe("https://railmind.example.test/");
    expect(railMindUrl("http://localhost:4173")).toBe("http://localhost:4173/");
    expect(railMindUrl("http://railmind.example.test")).toBeNull();
    expect(railMindUrl("javascript:alert(1)")).toBeNull();
    expect(railMindUrl("https://u:p@railmind.example.test")).toBeNull();
    expect(railMindUrl(undefined)).toBeNull();
    expect(railMindUrl("  ")).toBeNull();
  });

  it("builds the hash for one commitment", () => {
    expect(commitmentHash("abc-123")).toBe("#/commitments?focus=abc-123");
    expect(commitmentHash("../x y")).toBeNull();
  });
});
