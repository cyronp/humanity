import { threadSignal } from "@/lib/threadSignal"
import { type GitView, gitViews } from "./shelf.ts"

const requests = threadSignal<GitView>()

export const requestGitView = (thread: string | undefined, view: GitView): boolean => {
  if (thread === undefined || !requests.heard(thread)) return false
  gitViews.write(thread, view)
  return requests.send(thread, view)
}

export const onGitViewRequest = requests.listen
