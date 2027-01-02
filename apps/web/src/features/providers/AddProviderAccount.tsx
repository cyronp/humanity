import { BuiltInProvider } from "@humanity/contracts"
import { Plus } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { AddAccountForm } from "./AddAccount.tsx"
import { useProviderAccounts } from "./providerAccounts.ts"
import { PROVIDERS } from "./ProviderIcon.tsx"

export function AddProviderAccount({
  initial = "claude-code",
}: {
  readonly initial?: BuiltInProvider
}) {
  const pickerId = useId()
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState(initial)

  const picker = (
    <Field className="gap-1.5">
      <FieldLabel className="text-xs text-muted-foreground" htmlFor={pickerId}>
        Provider
      </FieldLabel>
      <Select
        value={provider}
        onValueChange={(value) =>
          setProvider(BuiltInProvider.literals.find((id) => id === value) ?? provider)
        }
      >
        <SelectTrigger id={pickerId} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {BuiltInProvider.literals.map((id) => {
            const { name, Icon } = PROVIDERS[id]
            return (
              <SelectItem key={id} value={id}>
                <Icon aria-hidden="true" />
                {name}
              </SelectItem>
            )
          })}
        </SelectContent>
      </Select>
    </Field>
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Plus />
          Add account
        </Button>
      </DialogTrigger>
      <DialogContent>
        <FormFor
          key={provider}
          provider={provider}
          picker={picker}
          onAdded={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function FormFor({
  provider,
  picker,
  onAdded,
}: {
  readonly provider: BuiltInProvider
  readonly picker: ReactNode
  readonly onAdded: () => void
}) {
  const { add } = useProviderAccounts(provider)
  return <AddAccountForm provider={provider} onAdd={add} onAdded={onAdded} picker={picker} />
}
