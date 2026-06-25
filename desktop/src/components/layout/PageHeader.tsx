import type { ReactNode } from "react"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Separator } from "@/components/ui/separator"

interface PageHeaderProps {
  title: string
  subtitle?: string
  children?: ReactNode
  breadcrumbs?: Array<{ label: string; href?: string }>
}

export function PageHeader({ title, subtitle, children, breadcrumbs }: PageHeaderProps) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-2 h-4" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav className="flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground">
            {breadcrumbs.map((crumb, i) => (
              <span key={i} className="flex items-center gap-1">
                {crumb.href ? (
                  <a href={crumb.href} className="hover:text-foreground transition-colors">{crumb.label}</a>
                ) : (
                  <span>{crumb.label}</span>
                )}
                {i < breadcrumbs.length - 1 && <span>/</span>}
              </span>
            ))}
          </nav>
        )}
        <h2 className="truncate text-sm font-medium">{title}</h2>
        {subtitle && <span className="min-w-0 max-w-full truncate text-xs text-muted-foreground sm:max-w-[48ch]">{subtitle}</span>}
      </div>
      {children && <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">{children}</div>}
    </header>
  )
}
