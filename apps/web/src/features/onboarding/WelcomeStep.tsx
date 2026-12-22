import { Button } from "@/components/ui/button"
import { LivingMark } from "@/components/brand/LivingMark"

export function WelcomeStep({ onStart }: { readonly onStart: () => void }) {
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <LivingMark size={144} />
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Welcome to Humanity</h1>
        <p className="text-sm text-muted-foreground">
          Your coding agents, side by side, asking when it matters.
        </p>
      </div>
      <Button size="lg" className="px-4" onClick={onStart} autoFocus>
        Get started
      </Button>
    </div>
  )
}
