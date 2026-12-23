export interface ScrollEdges {
  readonly overflows: boolean
  readonly start: boolean
  readonly end: boolean
}

export const NO_EDGES: ScrollEdges = { overflows: false, start: false, end: false }

export const scrollEdges = ({
  scrollLeft,
  clientWidth,
  scrollWidth,
  room,
}: {
  readonly scrollLeft: number
  readonly clientWidth: number
  readonly scrollWidth: number
  readonly room: number
}): ScrollEdges => ({
  overflows: scrollWidth > room + 1,
  start: scrollLeft > 1,
  end: scrollLeft + clientWidth < scrollWidth - 1,
})
