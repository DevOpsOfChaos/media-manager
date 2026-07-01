import { useEffect, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { useT } from "@/lib/i18n"
import { useSettingsStore } from "@/stores/settings-store"
import type { Theme } from "@/types"
import {
  Sidebar, SidebarContent, SidebarHeader, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarFooter,
} from "@/components/ui/sidebar"
import { Clock, Image, Users, Plane, FolderOpen, ScanSearch, Pencil, Settings, Sun, Moon, Monitor } from "lucide-react"
import { DryRunToggle } from "@/components/shared/DryRunToggle"

const NAV = [
  { path: "/library",    Icon: Image,       en: "Library",    de: "Bibliothek"   },
  { path: "/people",     Icon: Users,       en: "People",     de: "Personen"     },
  { path: "/people/timeline", Icon: Clock,   en: "Face Timeline", de: "Gesichter-Timeline" },
  { path: "/trip",       Icon: Plane,       en: "Trips",      de: "Trips"        },
  { path: "/organize",   Icon: FolderOpen,  en: "Organize",   de: "Organisieren" },
  { path: "/duplicates", Icon: ScanSearch,  en: "Duplicates", de: "Duplikate"    },
  { path: "/rename",     Icon: Pencil,      en: "Rename",     de: "Umbenennen"   },
]

type UiTheme = "light" | "dark" | "system"

function toUiTheme(theme: Theme | UiTheme): UiTheme {
  if (theme === "modern-dark") return "dark"
  if (theme === "modern-light") return "light"
  return theme
}

function toSettingsTheme(theme: UiTheme): Theme {
  if (theme === "dark") return "modern-dark"
  if (theme === "light") return "modern-light"
  return "system"
}

export function AppSidebar() {
  const location = useLocation()
  const navigate = useNavigate()
  const t = useT()
  const { settings, updateSettings } = useSettingsStore()

  const [dryRun, setDryRun] = useState(() => localStorage.getItem("dry_run") === "true")
  const currentTheme = toUiTheme(settings.theme)

  const applyTheme = (theme: UiTheme) => {
    const root = document.documentElement
    if (theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
      root.classList.add("dark")
    } else {
      root.classList.remove("dark")
    }
  }

  useEffect(() => {
    applyTheme(currentTheme)
    if (currentTheme !== "system") return
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = () => applyTheme("system")
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [currentTheme])

  const setTheme = (theme: "light" | "dark" | "system") => {
    localStorage.setItem("theme", theme)
    updateSettings({ theme: toSettingsTheme(theme) })
  }

  return (
    <Sidebar collapsible="icon" className="border-r border-border/50">
      <SidebarHeader className="h-14 flex items-center px-3">
        <span className="font-semibold text-sm tracking-tight text-foreground group-data-[collapsible=icon]:hidden">
          {t("Media Manager", "Media Manager")}
        </span>
      </SidebarHeader>

      <SidebarContent>
        <SidebarMenu>
          {NAV.map(({ path, Icon, en, de }) => {
            const active = path === "/library" || path === "/people"
              ? location.pathname === path
              : location.pathname.startsWith(path)
            return (
              <SidebarMenuItem key={path}>
                <SidebarMenuButton
                  isActive={active}
                  onClick={() => navigate(path)}
                  tooltip={t(en, de)}
                  className={`rounded-lg border-l-2 ${active ? "border-primary bg-primary/10 text-primary font-medium" : "border-transparent"}`}
                >
                  <Icon className="size-4" />
                  <span>{t(en, de)}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={() => navigate("/settings")}
              isActive={location.pathname === "/settings"}
              tooltip={t("Settings", "Einstellungen")}
              className="rounded-lg"
            >
              <Settings className="size-4" />
              <span>{t("Settings", "Einstellungen")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        {/* Theme toggle — hidden when collapsed */}
        <div className="px-3 py-2 group-data-[collapsible=icon]:hidden">
          <div className="flex items-center justify-center gap-1 border rounded-lg p-1 bg-muted/30">
            {(["light", "dark", "system"] as const).map(theme => {
              const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor
              return (
                <button
                  key={theme}
                  onClick={() => setTheme(theme)}
                  className={`flex-1 flex items-center justify-center py-1.5 rounded-md transition-colors ${
                    currentTheme === theme ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                  title={t(
                    theme === "light" ? "Light" : theme === "dark" ? "Dark" : "System",
                    theme === "light" ? "Hell"  : theme === "dark" ? "Dunkel" : "System"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              )
            })}
          </div>
        </div>

        {/* Dry-run toggle — hidden when collapsed */}
        <div className="px-3 pb-2 group-data-[collapsible=icon]:hidden">
          <DryRunToggle enabled={dryRun} onToggle={(v: boolean) => {
            setDryRun(v)
            localStorage.setItem("dry_run", String(v))
          }} />
        </div>
      </SidebarFooter>
    </Sidebar>
  )
}
