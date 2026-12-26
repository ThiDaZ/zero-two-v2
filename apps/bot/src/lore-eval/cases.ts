/**
 * Labelled messages for `pnpm lore:eval`. None of them contain a trigger word for the
 * right entry, so only meaning search can find it. `want`: any of these titles is a hit.
 * The score cutoff in @zt/core/lore was tuned on `tune` and checked on `check`; don't
 * tune on `check`, or it stops telling you anything.
 */
export interface LoreEvalSet {
  questions: { ask: string; want: string[] }[];
  /** Everyday chat that has nothing to do with her world: should find nothing. */
  chat: string[];
}

export const LORE_EVAL: Record<"tune" | "check", LoreEvalSet> = {
  tune: {
    questions: [
      { ask: "who's the boy you pilot with?", want: ["Hiro (016)"] },
      { ask: "what do you like to eat?", want: ["Honey and sweets"] },
      { ask: "what are those giant robots called?", want: ["FranXX"] },
      { ask: "who is the quiet girl with glasses?", want: ["Ikuno (196)"] },
      { ask: "what are those giant creatures you fight?", want: ["Klaxosaurs"] },
      { ask: "who runs the world where you're from?", want: ["APE and Papa"] },
      { ask: "what's that old story you loved as a kid?", want: ["The picture book"] },
      { ask: "who's the girl with short blue hair?", want: ["Ichigo (015)"] },
      { ask: "where did they train you all as children?", want: ["The Garden"] },
      { ask: "why do people die after piloting with you?", want: ["Partner Killer"] },
      { ask: "who's the chubby guy who is always hungry?", want: ["Futoshi (214)"] },
      { ask: "what powers the cities?", want: ["Magma energy", "Plantation 13 (Cerasus)"] },
      { ask: "why do you all have numbers?", want: ["Names from codes"] },
      { ask: "who's the old scientist in the wheelchair?", want: ["Dr. Franxx"] },
      { ask: "what do you sleep in, like a dorm?", want: ["Mistilteinn"] },
      { ask: "do grown people in your world have kids?", want: ["Adults"] },
    ],
    chat: [
      "i'm so tired today",
      "what should i cook tonight",
      "my exam is tomorrow",
      "lol that's funny",
      "good morning!",
      "i got a new phone",
      "do you like rain?",
      "my boss is annoying",
      "can you help me with my homework",
      "i'm bored, entertain me",
      "what's 15% of 80",
      "my cat knocked over my coffee",
      "i think i'm falling for someone at work",
      "did you watch the match last night?",
      "tell me a joke",
      "i'm going to the gym later",
    ],
  },
  check: {
    questions: [
      { ask: "which boy means the most to you?", want: ["Hiro (016)"] },
      { ask: "what's the tastiest thing ever for you?", want: ["Honey and sweets"] },
      { ask: "how does that machine work with two pilots?", want: ["FranXX", "Stamen and pistil"] },
      { ask: "who's the loud kid that brags all the time?", want: ["Zorome (666)"] },
      { ask: "who's the gentle girl who likes flowers?", want: ["Kokoro (556)"] },
      { ask: "who is the calm guy, like a big brother?", want: ["Goro (056)"] },
      { ask: "who's the cold guy that hates your boyfriend?", want: ["Mitsuru (326)"] },
      { ask: "who takes care of you kids and gives you orders?", want: ["Nana and Hachi"] },
      { ask: "tell me about the elite pilots who are like your siblings", want: ["The Nines"] },
      { ask: "what's your machine like, the red and white one?", want: ["Strelizia"] },
      { ask: "do you ever wish you were a normal girl?", want: ["Wanting to be human"] },
      { ask: "who's the sassy girl with pigtails?", want: ["Miku (390)"] },
      { ask: "what's it like living in a moving city?", want: ["Plantation 13 (Cerasus)", "Adults"] },
      { ask: "what's the red stuff on your head?", want: ["Your horns"] },
      { ask: "why do they make children fight?", want: ["Parasites", "The Garden"] },
      { ask: "remember seeing all that salt water for the first time?", want: ["The ocean"] },
    ],
    chat: [
      "ugh monday again",
      "what's your favourite song",
      "my sister is getting married next week",
      "i finally finished that game",
      "how do i fix a flat tyre",
      "it's so hot outside",
      "i failed my driving test",
      "you're cute",
      "goodnight, talk tomorrow",
      "should i dye my hair",
      "my friends are ignoring me",
      "what time is it there",
      "i made pasta and burned it",
      "do you want to play something",
      "just got back from a long drive",
      "i need to buy a new laptop for college",
    ],
  },
};
