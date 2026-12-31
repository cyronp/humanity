export type ShelfTone = "muted" | "warning" | "critical"

export type ShelfUrgency = "form" | "failed" | "doing" | "offline" | "blocked" | "note"

export interface ShelfPlace {
  readonly id: string
  readonly urgency: ShelfUrgency
  readonly tone: ShelfTone
}

const RANK: Readonly<Record<ShelfUrgency, number>> = {
  form: 0,
  failed: 1,
  doing: 2,
  offline: 3,
  blocked: 4,
  note: 5,
}

export const topPlace = (places: ReadonlyArray<ShelfPlace>): ShelfPlace | undefined =>
  places.reduce<ShelfPlace | undefined>((top, place) => {
    if (top === undefined || RANK[place.urgency] < RANK[top.urgency]) return place
    return place.urgency === "failed" && top.urgency === "failed" ? place : top
  }, undefined)
