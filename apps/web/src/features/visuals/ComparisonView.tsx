import type { ComparisonVisual } from "@humanity/contracts"
import { cn } from "cn"
import { Check, CircleCheck, X } from "lucide-react"
import { ScrollArea } from "@/components/ui/scroll-area"

const LABEL_WIDTH = 8.5
const OPTION_WIDTH = 8

const answerIcon = (value: string) => {
  switch (value.trim().toLowerCase()) {
    case "yes":
      return Check
    case "no":
      return X
    default:
      return undefined
  }
}

export function ComparisonView({ visual }: { readonly visual: ComparisonVisual }) {
  const { title, options, rows, recommended, reason } = visual
  const last = rows.length - 1
  const picked = (option: string | undefined) => option !== undefined && option === recommended
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ScrollArea
        orientation="horizontal"
        className="rounded-md"
        viewportClassName="scroll-fade-x"
        viewportProps={{ role: "region", "aria-label": title, tabIndex: 0 }}
      >
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-2sm"
          style={{ minWidth: `${LABEL_WIDTH + options.length * OPTION_WIDTH}rem` }}
        >
          <colgroup>
            <col style={{ width: `${LABEL_WIDTH}rem` }} />
            {options.map((option) => (
              <col key={option} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <td className="sticky left-0 z-1 border-b bg-background" />
              {options.map((option) => (
                <th
                  key={option}
                  scope="col"
                  className={cn(
                    "border-b px-3 py-2 text-left align-bottom font-medium wrap-break-word",
                    picked(option) && "rounded-t-md border-b-chart-1/40 bg-chart-1/10",
                  )}
                >
                  {picked(option) && (
                    <span className="mb-0.5 flex items-center gap-1 text-xs whitespace-nowrap">
                      <CircleCheck aria-hidden="true" className="size-3.5 text-chart-1" />
                      Recommended
                    </span>
                  )}
                  {option}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <th
                  scope="row"
                  className={cn(
                    "sticky left-0 z-1 bg-background py-2 pr-3 text-left align-top font-normal wrap-break-word text-muted-foreground",
                    index < last && "border-b",
                  )}
                >
                  {row.label}
                </th>
                {row.values.map((value, position) => {
                  const Answer = answerIcon(value)
                  return (
                    <td
                      key={position}
                      className={cn(
                        "px-3 py-2 align-top wrap-break-word",
                        index < last && "border-b",
                        picked(options[position]) && "border-b-chart-1/20 bg-chart-1/10",
                        picked(options[position]) && index === last && "rounded-b-md",
                      )}
                    >
                      {Answer === undefined ? (
                        value
                      ) : (
                        <span className="flex items-center gap-1">
                          <Answer
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          {value}
                        </span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollArea>
      {reason != null && (
        <p className="text-2sm text-pretty">
          {recommended != null && <span className="font-medium">{recommended}: </span>}
          {reason}
        </p>
      )}
    </div>
  )
}
