export function getDefaultSourceDir(): string {
  try {
    return localStorage.getItem("default_source_dir") || ""
  } catch {
    return ""
  }
}

export function saveSourceDir(path: string, recent = true) {
  const trimmed = path.trim()
  try {
    if (!trimmed) {
      localStorage.removeItem("default_source_dir")
      return
    }
    localStorage.setItem("default_source_dir", trimmed)
    if (!recent) return
    const recentDirs: string[] = JSON.parse(localStorage.getItem("recent_source_dirs") || "[]")
    const filtered = recentDirs.filter((p: string) => p !== trimmed)
    filtered.unshift(trimmed)
    localStorage.setItem("recent_source_dirs", JSON.stringify(filtered.slice(0, 5)))
  } catch {}
}
