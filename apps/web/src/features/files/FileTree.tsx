import {
  hotkeysCoreFeature,
  type ItemInstance,
  selectionFeature,
  syncDataLoaderFeature,
} from "@headless-tree/core"
import { useTree } from "@headless-tree/react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { cn } from "cn"
import {
  AtSign,
  ChevronRight,
  Copy,
  Ellipsis,
  ExternalLink,
  File,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Pencil,
  Trash2,
} from "lucide-react"
import { Hint } from "@/components/Hint"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { FILE_STATUS, fileNameClass } from "@/features/diff/FileStatus"
import { PanelEmpty } from "@/components/PanelEmpty"
import { ScrollArea } from "@/components/ui/scroll-area"
import { type EntryAction, parentOf } from "./entries.ts"
import { FileIcon } from "./FileIcon.tsx"
import { useEffect, useMemo, useRef } from "react"
import { buildFileTree, type FileNode, nameOf, ROOT_ID, type TreeChanges } from "./tree.ts"

const ROW_HEIGHT = 28
const INDENT = 12
const UNDER_MENU =
  "group-focus-within/row:opacity-0 group-hover/row:opacity-0 pointer-coarse:mr-6 pointer-coarse:opacity-100"

export interface TreeMenu {
  readonly onCopyPath: (path: string, absolute: boolean) => void
  readonly onReference?: ((path: string) => void) | undefined
  readonly onReveal: (folder: string) => void
  readonly externalEditor?:
    { readonly name: string; readonly href: (path: string) => string } | undefined
}

export function FileTree({
  files,
  folders,
  changes,
  active,
  expanded,
  onExpandedChange,
  onOpen,
  icons,
  onAction,
  menu,
}: {
  readonly folders?: ReadonlyArray<string> | undefined
  readonly menu?: TreeMenu | undefined
  readonly onAction?: ((action: EntryAction) => void) | undefined
  readonly icons: boolean
  readonly files: ReadonlyArray<string>
  readonly changes: TreeChanges
  readonly active: string | null
  readonly expanded: ReadonlyArray<string>
  readonly onExpandedChange: (expanded: ReadonlyArray<string>) => void
  readonly onOpen: (path: string) => void
}) {
  const nodes = useMemo(() => buildFileTree(files, folders), [files, folders])
  const selected = useMemo(() => (active === null ? [] : [active]), [active])
  const scroller = useRef<HTMLDivElement | null>(null)
  const scrollTo = useRef<(index: number) => void>(() => {})

  const tree = useTree<FileNode>({
    rootItemId: ROOT_ID,
    indent: INDENT,
    getItemName: (item) => item.getItemData().name,
    isItemFolder: (item) => item.getItemData().folder,
    dataLoader: {
      getItem: (id) => nodes.get(id) ?? { id, name: nameOf(id), folder: false, children: [] },
      getChildren: (id) => [...(nodes.get(id)?.children ?? [])],
    },
    state: { expandedItems: expanded as Array<string>, selectedItems: selected as Array<string> },
    setExpandedItems: (updater) =>
      onExpandedChange(typeof updater === "function" ? updater([...expanded]) : updater),
    setSelectedItems: () => {},
    onPrimaryAction: (item) => {
      if (!item.isFolder()) onOpen(item.getId())
    },
    scrollToItem: (item) => scrollTo.current(item.getItemMeta().index),
    features: [syncDataLoaderFeature, selectionFeature, hotkeysCoreFeature],
  })

  useEffect(() => tree.rebuildTree(), [nodes, tree])

  const items = tree.getItems()
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  })
  scrollTo.current = (index) => virtualizer.scrollToIndex(index, { align: "auto" })

  useEffect(() => {
    if (active === null) return
    const index = tree.getItems().findIndex((item) => item.getId() === active)
    if (index !== -1) virtualizer.scrollToIndex(index, { align: "auto" })
  }, [active, expanded, tree, virtualizer])

  const container = tree.getContainerProps("Files") as Record<string, unknown> & {
    readonly ref: (element: HTMLElement | null) => void
  }

  if (files.length === 0) {
    return <PanelEmpty>No files yet.</PanelEmpty>
  }

  return (
    <ScrollArea
      className="min-h-0 flex-1"
      viewportClassName="py-1"
      viewportProps={{ ref: scroller }}
    >
      <div {...container} className="outline-none">
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((row) => {
            const item = items[row.index]
            if (item === undefined) return null
            return (
              <TreeRow
                key={item.getKey()}
                item={item}
                top={row.start}
                active={item.getId() === active}
                changes={changes}
                icons={icons}
                onAction={onAction}
                menu={menu}
              />
            )
          })}
        </div>
      </div>
    </ScrollArea>
  )
}

function TreeRow({
  item,
  top,
  active,
  changes,
  icons,
  onAction,
  menu,
}: {
  readonly onAction: ((action: EntryAction) => void) | undefined
  readonly menu: TreeMenu | undefined
  readonly icons: boolean
  readonly item: ItemInstance<FileNode>
  readonly top: number
  readonly active: boolean
  readonly changes: TreeChanges
}) {
  const node = item.getItemData()
  const level = item.getItemMeta().level
  const kind = node.folder ? undefined : changes.files.get(node.id)
  const changedInside = node.folder && changes.folders.has(node.id)
  const expanded = node.folder && item.isExpanded()
  const Icon = node.folder ? (expanded ? FolderOpen : Folder) : File
  const props = item.getProps() as Record<string, unknown>
  return (
    <div
      {...props}
      title={node.id}
      className={cn(
        "group/row absolute inset-x-1 flex cursor-pointer items-center gap-1 rounded-lg pr-2.5 text-2sm outline-none select-none",
        active ? "bg-selected text-foreground" : "hover:bg-foreground/5",
        "focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
      )}
      style={{ top, height: ROW_HEIGHT, paddingLeft: 6 + level * INDENT }}
    >
      <ChevronRight
        aria-hidden="true"
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-transform",
          !node.folder && "invisible",
          expanded && "rotate-90",
        )}
      />
      {icons ? (
        <FileIcon path={node.id} folder={node.folder} expanded={expanded} />
      ) : (
        <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          kind !== undefined && fileNameClass(kind),
          changedInside && "text-git-modified",
        )}
      >
        {node.name}
      </span>
      {kind !== undefined && (
        <span
          className={cn("shrink-0 font-mono text-xs", UNDER_MENU, FILE_STATUS[kind].color)}
          aria-label={FILE_STATUS[kind].label}
        >
          {FILE_STATUS[kind].letter}
        </span>
      )}
      {changedInside && (
        <span
          aria-label="Has changes"
          className={cn("mx-px size-1.5 shrink-0 rounded-full bg-git-modified", UNDER_MENU)}
        />
      )}
      {(onAction !== undefined || menu !== undefined) && (
        <RowMenu node={node} onAction={onAction} menu={menu} />
      )}
    </div>
  )
}

function RowMenu({
  node,
  onAction,
  menu,
}: {
  readonly node: FileNode
  readonly onAction: ((action: EntryAction) => void) | undefined
  readonly menu: TreeMenu | undefined
}) {
  const here = node.folder ? node.id : parentOf(node.id)
  return (
    <DropdownMenu>
      <Hint label="More">
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Actions for ${node.name}`}
            className="absolute right-1 flex size-6 items-center justify-center rounded-lg text-muted-foreground opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <Ellipsis className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent
        align="end"
        className="min-w-56"
        onClick={(event) => event.stopPropagation()}
      >
        {onAction !== undefined && (
          <>
            <DropdownMenuItem onSelect={() => onAction({ kind: "new", folder: here })}>
              <FilePlus />
              New file{node.folder ? " here" : " beside it"}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => onAction({ kind: "new", folder: here, entry: "folder" })}
            >
              <FolderPlus />
              New folder{node.folder ? " here" : " beside it"}
            </DropdownMenuItem>
            {menu !== undefined && <DropdownMenuSeparator />}
          </>
        )}
        {menu !== undefined && (
          <>
            <DropdownMenuItem onSelect={() => menu.onCopyPath(node.id, true)}>
              <Copy />
              Copy path
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => menu.onCopyPath(node.id, false)}>
              <Copy />
              Copy relative path
            </DropdownMenuItem>
            {menu.onReference !== undefined && (
              <DropdownMenuItem onSelect={() => menu.onReference?.(node.id)}>
                <AtSign />
                Reference in chat
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => menu.onReveal(here)}>
              <FolderSearch />
              Reveal in file manager
            </DropdownMenuItem>
            {!node.folder && menu.externalEditor !== undefined && (
              <DropdownMenuItem asChild>
                <a href={menu.externalEditor.href(node.id)}>
                  <ExternalLink />
                  Open in {menu.externalEditor.name}
                </a>
              </DropdownMenuItem>
            )}
          </>
        )}
        {onAction !== undefined && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => onAction({ kind: "rename", path: node.id, folder: node.folder })}
            >
              <Pencil />
              Rename or move
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => onAction({ kind: "delete", path: node.id, folder: node.folder })}
            >
              <Trash2 />
              Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
