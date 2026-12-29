import { threadSignal } from "@/lib/threadSignal"

/** A message of yours is on its way into the chat, so the chat goes to its end. */
export const sentMessage = threadSignal()
