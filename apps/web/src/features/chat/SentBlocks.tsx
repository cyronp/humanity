import { BlockChip } from "./BlockChip.tsx"
import type { SentBlock } from "./sentBlocks.ts"

export function SentBlocks({ blocks }: { readonly blocks: ReadonlyArray<SentBlock> }) {
  return (
    <div className="flex max-w-[85%] flex-wrap justify-end gap-2 self-end">
      {blocks.map((block, index) => (
        <BlockChip key={index} block={block} />
      ))}
    </div>
  )
}
