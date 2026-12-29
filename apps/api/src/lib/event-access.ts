const EVENT_TIME_ZONE = "America/Mexico_City";

const localDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: EVENT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function localCalendarDate(value: Date): string {
  const parts = localDateFormatter.formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) throw new Error("No se pudo determinar la fecha local del evento.");
  return `${year}-${month}-${day}`;
}

export function eventOpeningDate(eventDate: Date): string {
  return eventDate.toISOString().slice(0, 10);
}

export function isEventAccessOpen(eventDate: Date, now = new Date()): boolean {
  return localCalendarDate(now) >= eventOpeningDate(eventDate);
}
