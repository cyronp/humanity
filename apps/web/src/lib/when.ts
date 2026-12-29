/** The time, with its day when that is not today. */
export const whenOf = (iso: string, now: Date): string => {
  const at = new Date(iso)
  return at.toLocaleString([], {
    ...(at.toDateString() === now.toDateString() ? {} : { month: "short", day: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  })
}
