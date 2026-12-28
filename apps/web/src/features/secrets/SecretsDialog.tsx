import { ShieldAlert } from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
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
      <AlertDialogContent className="data-[size=default]:sm:max-w-120">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-4 shrink-0 text-warning" />
            This {verb} looks like it has a secret in it
          </AlertDialogTitle>
          <AlertDialogDescription>
            {verb === "push"
              ? "Nothing was pushed. Once pushed, treat a secret as leaked, even if a later commit removes it."
              : "Nothing was committed. Take it out, or leave the file out, unless you are sure."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ScrollArea className="well smooth-16" viewportClassName="max-h-72">
          <ul className="p-1 text-xs">
            {prompt?.findings.map((finding, index) => {
              const place = `${finding.file}${finding.line === null ? "" : `:${finding.line}`}`
              return (
                <li key={`${place}:${index}`} className="px-2.5 py-1.5">
                  <p className="flex gap-3">
                    <span className="min-w-0 flex-1 truncate font-mono" title={place}>
                      {place}
                    </span>
                    <span className="shrink-0 text-muted-foreground">{finding.kind}</span>
                  </p>
                  {finding.excerpt !== "" && (
                    <code className="block truncate font-mono text-warning">{finding.excerpt}</code>
                  )}
                </li>
              )
            })}
          </ul>
        </ScrollArea>
        <AlertDialogFooter>
          <Button
            variant="muted"
            className="text-destructive hover:text-destructive"
            onClick={() => answerSecretsPrompt(true)}
          >
            {verb === "push" ? "Push anyway" : "Commit anyway"}
          </Button>
          <AlertDialogCancel variant="default">Don&apos;t {verb}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
