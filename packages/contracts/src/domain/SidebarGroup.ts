import { Schema } from "effect"

export const MAX_SIDEBAR_GROUP_DEPTH = 3
export const MAX_SIDEBAR_GROUP_NAME = 80

export const SidebarGroupName = Schema.String.check(
  Schema.isPattern(new RegExp(`^(?=.*\\S)[^\\n\\r]{1,${MAX_SIDEBAR_GROUP_NAME}}$`)),
)

export const SidebarGroup = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  parentId: Schema.NullOr(Schema.String),
  position: Schema.Number,
  createdAt: Schema.String,
})
export type SidebarGroup = typeof SidebarGroup.Type

export const sidebarGroupDepth = (
  groups: ReadonlyArray<SidebarGroup>,
  groupId: string | null,
): number => {
  const byId = new Map(groups.map((group) => [group.id, group] as const))
  let depth = 0
  const seen = new Set<string>()
  let current = groupId === null ? undefined : byId.get(groupId)
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id)
    depth += 1
    current = current.parentId === null ? undefined : byId.get(current.parentId)
  }
  return depth
}
