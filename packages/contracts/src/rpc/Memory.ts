import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** What earlier versions kept in the database. Rules now go in the project's own files. */
export const MemoryRpcs = RpcGroup.make(
  /** As Markdown, by project. Null when nothing was kept. */
  Rpc.make("Memory.export", { success: Schema.NullOr(Schema.String) }),
)
