import { tzParts, tzDateKey } from "../util/time.js";

const WEEKDAY_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAY_SHORT = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const WEEKDAY_ZH = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const MONTH_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_SHORT = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MONTH_ZH = ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"];

export interface CalCell {
  day: number;
  dateKey: string;
  inMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
}

export interface DateTimeData {
  tz: string;
  dateKey: string;
  year: number;
  month: number;
  day: number;
  weekday: number;
  weekdayEn: string;
  weekdayShortEn: string;
  weekdayZh: string;
  monthEn: string;
  monthShortEn: string;
  monthZh: string;
  hhmm: string;
  calendar: {
    year: number;
    month: number; // 1-12
    weekdayHeader: string[];
    weeks: CalCell[][];
  };
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}
function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}
function weekdayOf(y: number, m: number, d: number): number {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
function key(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function computeDateTime(tz: string, now = new Date()): DateTimeData {
  const p = tzParts(tz, now);
  const todayKey = tzDateKey(tz, now);

  // Build a Sunday-first month grid with leading/trailing days from adjacent months.
  const firstWeekday = weekdayOf(p.year, p.month, 1); // 0=Sun
  const dim = daysInMonth(p.year, p.month);
  const prevMonth = p.month === 1 ? 12 : p.month - 1;
  const prevYear = p.month === 1 ? p.year - 1 : p.year;
  const nextMonth = p.month === 12 ? 1 : p.month + 1;
  const nextYear = p.month === 12 ? p.year + 1 : p.year;
  const dimPrev = daysInMonth(prevYear, prevMonth);

  const cells: CalCell[] = [];
  // Leading days from previous month.
  for (let i = firstWeekday - 1; i >= 0; i--) {
    const d = dimPrev - i;
    cells.push({ day: d, dateKey: key(prevYear, prevMonth, d), inMonth: false, isToday: false, isWeekend: false });
  }
  // Current month.
  for (let d = 1; d <= dim; d++) {
    const wd = weekdayOf(p.year, p.month, d);
    const k = key(p.year, p.month, d);
    cells.push({ day: d, dateKey: k, inMonth: true, isToday: k === todayKey, isWeekend: wd === 0 || wd === 6 });
  }
  // Trailing days to complete the final week; allow 6 rows when needed.
  let trailing = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ day: trailing, dateKey: key(nextYear, nextMonth, trailing), inMonth: false, isToday: false, isWeekend: false });
    trailing++;
  }
  const weeks: CalCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return {
    tz,
    dateKey: todayKey,
    year: p.year,
    month: p.month,
    day: p.day,
    weekday: p.weekday,
    weekdayEn: WEEKDAY_EN[p.weekday],
    weekdayShortEn: WEEKDAY_SHORT[p.weekday],
    weekdayZh: WEEKDAY_ZH[p.weekday],
    monthEn: MONTH_EN[p.month - 1],
    monthShortEn: MONTH_SHORT[p.month - 1],
    monthZh: MONTH_ZH[p.month - 1],
    hhmm: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`,
    calendar: {
      year: p.year,
      month: p.month,
      weekdayHeader: ["日", "一", "二", "三", "四", "五", "六"],
      weeks
    }
  };
}
