export const moveTo = (
  ids: ReadonlyArray<string>,
  id: string,
  index: number,
): ReadonlyArray<string> => {
  if (!ids.includes(id)) return ids
  const rest = ids.filter((other) => other !== id)
  const at = Math.max(0, Math.min(index, rest.length))
  return [...rest.slice(0, at), id, ...rest.slice(at)]
}

export const inOrder = <T extends { readonly id: string }>(
  items: ReadonlyArray<T>,
  ids: ReadonlyArray<string> | undefined,
): ReadonlyArray<T> => {
  if (ids === undefined) return items
  const place = (item: T) => {
    const index = ids.indexOf(item.id)
    return index === -1 ? ids.length : index
  }
  return items.toSorted((a, b) => place(a) - place(b))
}

export const sameOrder = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index])
