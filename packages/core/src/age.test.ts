import { describe, expect, it } from "vitest";
import { factSaysUnder18, saysUnder18 } from "./age";

describe("saysUnder18", () => {
  it.each([
    "i'm 13",
    "im only 15 lol",
    "I am 9",
    "I’m 14 btw",
    "i'm 13🥺",
    "hey! i'm 16, you?",
    "i'm 16-years-old",
    "im 14yo",
    "i'm a 12 year old girl",
    "i'm thirteen",
    "I'm actually just 17",
    "i'm a minor",
    "im underage",
    "im in 8th grade rn",
    "I'm in high school",
    "i just turned 15!",
  ])("yes: %s", (m) => expect(saysUnder18(m)).toBe(true));

  it.each([
    "my sister is 13 years old",
    "i have a 5 year old dog",
    "i'm 25",
    "i'm 18 now",
    "i'm 15 minutes away",
    "i'm 9 hours into this game",
    "i'm 5'9",
    "i'm 10/10 today",
    "i'm 100% sure",
    "i'm 17% done",
    "i'm 2 tired",
    "explain it like i'm 12",
    "when i'm 17 again",
    "she thinks i'm 14",
    "when i was 13 i loved this show",
    "i'm a kid at heart",
    "i'm in 12th place",
    "i teach middle school",
    "level 13 already",
  ])("no: %s", (m) => expect(saysUnder18(m)).toBe(false));
});

describe("factSaysUnder18", () => {
  it.each(["Is 13", "Is 13.", "Is 13 years old", "The user is 13 years old.", "They are 16", "Is only 15", "Age: 14", "13 years old", "Is a 14-year-old boy", "Is a minor", "In 8th grade", "Is in middle school", "Goes to high school", "Turned 13 today" ])(
    "yes: %s",
    (f) => expect(factSaysUnder18(f)).toBe(true),
  );
  it.each(["Is 24 years old", "Has a 13 year old sister", "Has a sister who is 13 years old", "Has played guitar for 13 years", "Teaches high school", "Is 170 cm tall", "Has 13 cats", "Is 15 minutes from the beach"])(
    "no: %s",
    (f) => expect(factSaysUnder18(f)).toBe(false),
  );
});
