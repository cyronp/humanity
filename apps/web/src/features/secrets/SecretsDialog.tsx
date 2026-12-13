import { ShieldAlert } from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { answerSecretsPrompt, useSecretsPrompt } from "./secretsPrompt.ts"

export function SecretsDialog() {
  const prompt = useSecretsPrompt()
  const verb = prompt?.action === "push" ? "push" : "commit"
  return (
    <AlertDialog
      open={prompt !== undefined}
      onOpenChange={(open) => {
        if (!open) answerSecretsPrompt(false)
      }}
    >
      <AlertDialogContent className="sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-amber-600 dark:text-amber-400" />
            This {verb} looks like it carries a secret
          </AlertDialogTitle>
          <AlertDialogDescription>
            {verb === "push"
              ? "Once pushed, a secret should be treated as leaked, even if a later commit removes it. Nothing was pushed."
              : "Nothing was committed. Remove the secret, or leave the file out, unless you are sure."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto text-sm">
          {prompt?.findings.map((finding, index) => (
            <li
              key={`${finding.file}:${finding.line ?? ""}:${index}`}
              className="flex flex-col gap-0.5"
            >
              <span>
                <span className="font-mono text-xs">
                  {finding.file}
                  {finding.line === null ? "" : `:${finding.line}`}
                </span>
                <span className="text-muted-foreground"> · {finding.kind}</span>
              </span>
              {finding.excerpt !== "" && (
                <code className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                  {finding.excerpt}
                </code>
              )}
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>Don't {verb}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => answerSecretsPrompt(true)}>
            {verb === "push" ? "Push anyway" : "Commit anyway"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
