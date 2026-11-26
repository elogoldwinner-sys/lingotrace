import type { StudentRecord } from "../types";

type NameSource = Pick<StudentRecord, "name" | "nameAr" | "nameEn">;

/** True when the app language is Arabic (handles "ar", "ar-SA", ...). */
export function isArabicLang(lang?: string): boolean {
  return (lang || "").toLowerCase().startsWith("ar");
}

/**
 * The name to show for a student in the language the user is using:
 * Arabic UI → Arabic name, English UI → English name. Falls back to the
 * other name, then to the legacy `name` field (e.g. students who joined
 * with a Google account and have no Arabic/English name yet).
 */
export function studentDisplayName(student: NameSource | null | undefined, lang?: string): string {
  if (!student) return "";
  const ar = student.nameAr?.trim();
  const en = student.nameEn?.trim();
  const main = (student.name || "").trim();
  return (isArabicLang(lang) ? ar || en || main : en || ar || main) || "";
}

/** `name` is the stored primary name (used for sorting/matching): the English name, else the Arabic one. */
export function primaryName(nameEn?: string, nameAr?: string): string {
  return (nameEn || "").trim() || (nameAr || "").trim();
}

const ARABIC_RE = /[\u0600-\u06FF]/;
const LATIN_RE = /[A-Za-z]/;

/**
 * Puts each name under the language it is actually written in, when only one of
 * the two fields is filled and it sits in the wrong one (Arabic typed under the
 * English column, or English under the Arabic column). When both fields are
 * filled, or the text is mixed, they are left exactly as given.
 */
export function sortNamesByScript(nameEn?: string, nameAr?: string): { nameEn: string; nameAr: string } {
  const en = (nameEn || "").trim();
  const ar = (nameAr || "").trim();
  if (en && !ar && ARABIC_RE.test(en) && !LATIN_RE.test(en)) return { nameEn: "", nameAr: en };
  if (ar && !en && LATIN_RE.test(ar) && !ARABIC_RE.test(ar)) return { nameEn: ar, nameAr: "" };
  return { nameEn: en, nameAr: ar };
}
