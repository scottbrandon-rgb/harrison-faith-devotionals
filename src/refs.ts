// Scripture references as ref.ly links (ref.ly is the Logos link service).
const BOOKS: [name: string, code: string][] = [
  ["Genesis", "Ge"], ["Exodus", "Ex"], ["Leviticus", "Le"], ["Numbers", "Nu"], ["Deuteronomy", "Dt"],
  ["Joshua", "Jos"], ["Judges", "Jdg"], ["Ruth", "Ru"], ["1 Samuel", "1Sa"], ["2 Samuel", "2Sa"],
  ["1 Kings", "1Ki"], ["2 Kings", "2Ki"], ["1 Chronicles", "1Ch"], ["2 Chronicles", "2Ch"], ["Ezra", "Ezr"],
  ["Nehemiah", "Ne"], ["Esther", "Es"], ["Job", "Job"], ["Psalm", "Ps"], ["Psalms", "Ps"], ["Proverbs", "Pr"],
  ["Ecclesiastes", "Ec"], ["Song of Solomon", "So"], ["Song of Songs", "So"], ["Isaiah", "Is"], ["Jeremiah", "Je"],
  ["Lamentations", "La"], ["Ezekiel", "Eze"], ["Daniel", "Da"], ["Hosea", "Ho"], ["Joel", "Joe"], ["Amos", "Am"],
  ["Obadiah", "Ob"], ["Jonah", "Jon"], ["Micah", "Mic"], ["Nahum", "Na"], ["Habakkuk", "Hab"], ["Zephaniah", "Zep"],
  ["Haggai", "Hag"], ["Zechariah", "Zec"], ["Malachi", "Mal"], ["Matthew", "Mt"], ["Mark", "Mk"], ["Luke", "Lk"],
  ["John", "Jn"], ["Acts", "Ac"], ["Romans", "Ro"], ["1 Corinthians", "1Co"], ["2 Corinthians", "2Co"],
  ["Galatians", "Ga"], ["Ephesians", "Eph"], ["Philippians", "Php"], ["Colossians", "Col"],
  ["1 Thessalonians", "1Th"], ["2 Thessalonians", "2Th"], ["1 Timothy", "1Ti"], ["2 Timothy", "2Ti"],
  ["Titus", "Tt"], ["Philemon", "Phm"], ["Hebrews", "Heb"], ["James", "Jas"], ["1 Peter", "1Pe"], ["2 Peter", "2Pe"],
  ["1 John", "1Jn"], ["2 John", "2Jn"], ["3 John", "3Jn"], ["Jude", "Jud"], ["Revelation", "Re"],
];

// Short forms. These count as a reference only when a verse follows ("Matt 5:7").
const SHORT = "Gen|Deut|Ps|Prov|Isa|Jer|Ezek|Dan|Matt|Rom|1 Cor|2 Cor|Gal|Eph|Phil|Col|1 Thess|2 Thess|1 Tim|2 Tim|Heb|Rev";

/** The exact name, else the first book the word begins ("Matt", and the typo "Matthe"). */
function code(book: string) {
  return (BOOKS.find(([n]) => n === book) ?? BOOKS.find(([n]) => book.length > 2 && n.startsWith(book)))?.[1];
}

const NUMBERS = String.raw`(\d{1,3})(?::(\d{1,3})[a-d]?(?:\s?[-–]\s?(?:(\d{1,3}):)?(\d{1,3})[a-d]?)?)?`;
const ONE = new RegExp(String.raw`^((?:[123]\s)?[A-Za-z]+(?:\sof\s[A-Za-z]+)?)\.?\s+${NUMBERS}`);
const FULL = BOOKS.map(([n]) => n).sort((a, b) => b.length - a.length).join("|");
/** Finds references inside a sentence. Use with matchAll. */
export const IN_TEXT = new RegExp(
  String.raw`(?<![\w])(?:(?:${FULL})\s+\d{1,3}(?!\d)(?::\d{1,3}[a-d]?(?:\s?[-–]\s?(?:\d{1,3}:)?\d{1,3}[a-d]?)?)?|(?:${SHORT})\.?\s+\d{1,3}:\d{1,3}(?:\s?[-–]\s?\d{1,3})?)(?!\w|:\d)`,
  "g",
);

const VERSIONS: Record<string, string> = { ESV: "esv", CSB: "csb", NLT: "nlt", GNT: "gnt" };

export function refUrl(reference: string, translation = "ESV"): string | null {
  const m = reference.trim().match(ONE);
  const book = m && code(m[1]);
  if (!m || !book) return null;
  const [, , chapter, verse, endChapter, endVerse] = m;
  let passage = chapter;
  if (verse) passage += `.${verse}`;
  if (verse && endVerse) passage += `-${endChapter ? `${endChapter}.` : ""}${endVerse}`;
  const version = VERSIONS[translation];
  return `https://ref.ly/${book}${passage}${version ? `;${version}` : ""}`;
}

/** A heading reference may name two passages ("Numbers 30:2; Deuteronomy 23:21"): one link each. */
export function splitRefs(reference: string, translation = "ESV") {
  let book = "";
  return reference.split(";").map((part) => part.trim()).filter(Boolean).map((label) => {
    const named = label.match(/^((?:[123]\s)?[A-Za-z]+(?:\sof\s[A-Za-z]+)?)\.?\s+\d/);
    if (named) book = named[1];
    return { label, url: refUrl(named ? label : `${book} ${label}`, translation) };
  });
}
