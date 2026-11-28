import { addDays, format, parseISO } from "date-fns";
import { periodsFor, slotKey, type Schedule, type Timetable } from "./schedule";

/** The longest date range one "Add from my schedule" run will cover. */
export const MAX_SCHEDULE_RANGE_DAYS = 400;

export interface ScheduleSessionInput {
  schedule: Pick<Schedule, "days" | "periods" | "dayPeriods">;
  timetable: Timetable;
  /** The classes to create sessions for. */
  classIds: string[];
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export interface ScheduleSessionDraft {
  classId: string;
  date: string;
  /** 1-based period number of that day. */
  period: number;
}

/**
 * Every session the teacher's timetable calls for between two dates: one per (day, period) slot that holds one of the
 * given classes. Honours days with their own period times (a shorter Thursday has fewer periods). Pure date maths, no
 * database access — also used to preview how many sessions a run will add.
 */
export function buildScheduleSessionDrafts(input: ScheduleSessionInput): ScheduleSessionDraft[] {
  const drafts: ScheduleSessionDraft[] = [];
  const start = parseISO(input.startDate);
  const end = parseISO(input.endDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return drafts;
  const wanted = new Set(input.classIds);

  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard++ <= MAX_SCHEDULE_RANGE_DAYS) {
    const weekday = cursor.getDay(); // the calendar date's own weekday, whatever the device timezone
    if (input.schedule.days.includes(weekday)) {
      const date = format(cursor, "yyyy-MM-dd");
      const count = periodsFor(input.schedule, weekday).length;
      for (let i = 0; i < count; i++) {
        const classId = input.timetable[slotKey(weekday, i)];
        if (classId && wanted.has(classId)) drafts.push({ classId, date, period: i + 1 });
      }
    }
    cursor = addDays(cursor, 1);
  }
  return drafts;
}
