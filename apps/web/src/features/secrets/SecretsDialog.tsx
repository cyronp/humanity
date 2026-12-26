import { ShieldAlert } from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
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
      <AlertDialogContent
        showCloseButton={false}
        className="block bg-transparent p-0 ring-0 data-[size=default]:sm:max-w-120"
      >
        <div className="tray flex flex-col border p-1 smooth-20">
          <AlertDialogTitle className="flex items-center gap-2 px-2.5 pt-2 text-sm leading-5">
            <ShieldAlert className="size-4 shrink-0 text-warning" />
            This {verb} looks like it has a secret in it
          </AlertDialogTitle>
          <AlertDialogDescription className="px-2.5 pt-0.5 pb-2 text-2sm">
            {verb === "push"
              ? "Nothing was pushed. Once pushed, treat a secret as leaked, even if a later commit removes it."
              : "Nothing was committed. Take it out, or leave the file out, unless you are sure."}
          </AlertDialogDescription>
          <ul className="well max-h-72 overflow-y-auto scrollbar-thin p-1 text-xs smooth-16">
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
          <div className="flex items-center justify-end gap-1 pt-1">
            <Button
              variant="muted"
              size="sm"
              className="h-8 rounded-full px-3 text-destructive hover:text-destructive"
              onClick={() => answerSecretsPrompt(true)}
            >
              {verb === "push" ? "Push anyway" : "Commit anyway"}
            </Button>
            <AlertDialogCancel variant="default" size="sm" className="h-8 rounded-full px-3">
              Don&apos;t {verb}
            </AlertDialogCancel>
          </div>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
