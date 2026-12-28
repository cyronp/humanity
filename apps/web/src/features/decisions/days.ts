import type { DecisionRecord } from "@humanity/contracts"

const dayKey = (date: Date): string => date.toDateString()

/** The records, kept in order, under the day they were made: Today, Yesterday or the date. */
export const byDay = (
  records: ReadonlyArray<DecisionRecord>,
  now: Date,
): ReadonlyArray<{ readonly day: string; readonly records: ReadonlyArray<DecisionRecord> }> => {
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const days: Array<{ day: string; records: Array<DecisionRecord> }> = []
  for (const record of records) {
    const made = new Date(record.createdAt)
    const day =
      dayKey(made) === dayKey(now)
        ? "Today"
        : dayKey(made) === dayKey(yesterday)
          ? "Yesterday"
          : made.toLocaleDateString(undefined, {
              month: "long",
              day: "numeric",
              ...(made.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
            })
    const last = days.at(-1)
    if (last?.day === day) last.records.push(record)
    else days.push({ day, records: [record] })
  }
  return days
}
