/**
 * "I'm under 18", said about themselves. Pure functions, no DB.
 *
 * Once this fires it's remembered for good, so the patterns are strict: first person, or a saved
 * fact about the speaker. "My sister is 13 years old" must not match. The looser patterns in
 * @zt/ai's safety.ts still protect the current conversation.
 */

const WORDS = "eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen";
/** 8-17. Lower numbers are almost always jokes or ratings. */
const AGE = `(?:1[0-7]|[89]|${WORDS})`;
const YEARS_OLD = "(?:-?\\s*years?\\s*-?\\s*old|\\s*yrs?\\s*old|\\s*y\\/?o)\\b";
/** The number ends the clause, so "i'm 15 minutes away" and "i'm 9 wins in" don't count. */
const ENDS = "(?=\\s*(?:$|[.,!?;:)~\\n]|(?:and|btw|lol|lmao|so|but|now|today|yesterday|rn|too|though|haha|yo)\\b|\\p{Extended_Pictographic}))";
const SCHOOL =
  "(?:middle school|primary school|elementary(?: school)?|junior high|high school|(?:[1-9]|1[01])(?:st|nd|rd|th) grade|grade (?:[1-9]|1[01])\\b)";
/** "like i'm 12", "as if i'm 12", "when i'm 17" aren't statements about now. */
const NOT_LITERAL = "(?<!\\b(?:like|as if|if|when|wish|pretend|think|thinks|say|says|said)\\s+)";
const IM = `${NOT_LITERAL}\\b(?:i['’]?m|i am)\\s+(?:(?:only|just|actually|literally|still|also)\\s+)*`;

const SAID = [
  new RegExp(`${IM}${AGE}(?:${YEARS_OLD}|${ENDS})`, "iu"),
  new RegExp(`${IM}(?:a|an)\\s+${AGE}${YEARS_OLD}`, "iu"),
  new RegExp(`${IM}(?:a )?(?:minor|underage|under ?age|under 18)\\b`, "iu"),
  new RegExp(`${IM}in ${SCHOOL}`, "iu"),
  new RegExp(`\\bi (?:just )?turn(?:ed)? ${AGE}${ENDS}`, "iu"),
];

/** Facts are saved in the third person about the speaker: "Is 13", "The user is 13 years old", "In 8th grade". */
const SUBJECT = "^(?:(?:the |this )?(?:user|person|member) |they |she |he )?(?:(?:is|are) )?(?:(?:only|just|currently) )*";
const FACT = [
  new RegExp(`${SUBJECT}(?:turned |turning |aged? ?:? ?)?${AGE}(?:${YEARS_OLD}|${ENDS})`, "iu"),
  new RegExp(`${SUBJECT}(?:a |an )?(?:${AGE}${YEARS_OLD}|minor\\b|underage\\b|under 18\\b)`, "iu"),
  new RegExp(`${SUBJECT}(?:in|goes to|attends|a student in) ${SCHOOL}`, "iu"),
];

export function saysUnder18(message: string): boolean {
  return SAID.some((re) => re.test(message));
}

export function factSaysUnder18(fact: string): boolean {
  return FACT.some((re) => re.test(fact.trim()));
}
