interface Step { id: string; label: string; done?: boolean; active?: boolean }

export function StepIndicator({ steps }: { steps: Step[] }) {
  return (
    <div className="flex w-full min-w-0 items-center gap-1 sm:gap-2 mb-6">
      {steps.map((step, i) => (
        <div key={step.id} className={`flex min-w-0 items-center gap-1 sm:gap-2 ${i < steps.length - 1 ? "flex-1" : ""}`}>
          <div className={`h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
            step.done ? 'bg-green-500 text-white' : 
            step.active ? 'bg-primary text-primary-foreground ring-2 ring-primary/30' : 
            'bg-muted text-muted-foreground'
          }`}>
            {step.done ? '\u2713' : i + 1}
          </div>
          <span className={`min-w-0 truncate text-xs ${step.active ? 'inline max-w-[6rem] font-medium' : 'hidden sm:inline text-muted-foreground'}`}>
            {step.label}
          </span>
          {i < steps.length - 1 && (
            <div className={`h-0.5 min-w-3 flex-1 ${step.done ? 'bg-green-500' : 'bg-muted'}`} />
          )}
        </div>
      ))}
    </div>
  )
}
