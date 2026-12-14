import { Monitor, Moon, Sun } from "lucide-react"
import { useEffect, useState } from "react"
import "~style.css"
import {
  THEME_META,
  applyDocumentTheme,
  getStoredThemeMode,
  saveThemeEverywhere,
  syncThemeFromExtensionStorage,
  watchExtensionTheme,
  type ThemeMode
} from "~lib/theme-sync"

const THEME_OPTIONS: Array<{
  mode: ThemeMode
  label: string
  description: string
  Icon: typeof Monitor
}> = [
  {
    mode: "system",
    label: THEME_META.system.label,
    description: "OS の設定に合わせる",
    Icon: Monitor
  },
  {
    mode: "light",
    label: THEME_META.light.label,
    description: "明るい表示",
    Icon: Sun
  },
  {
    mode: "dark",
    label: THEME_META.dark.label,
    description: "暗い表示",
    Icon: Moon
  }
]

function IndexPopup() {
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const initial = getStoredThemeMode()
    applyDocumentTheme(initial)
    return initial
  })

  useEffect(() => {
    let active = true

    void syncThemeFromExtensionStorage((saved) => {
      if (!active) return
      setThemeMode(saved)
      applyDocumentTheme(saved)
    })

    const unwatch = watchExtensionTheme((nextMode) => {
      if (!active) return
      setThemeMode(nextMode)
      applyDocumentTheme(nextMode)
    })

    const mediaQuery = window.matchMedia?.("(prefers-color-scheme: dark)")
    const handleMediaChange = () => {
      if (getStoredThemeMode() === "system") {
        applyDocumentTheme("system")
      }
    }
    mediaQuery?.addEventListener("change", handleMediaChange)

    return () => {
      active = false
      unwatch()
      mediaQuery?.removeEventListener("change", handleMediaChange)
    }
  }, [])

  const handleSelectTheme = (mode: ThemeMode) => {
    setThemeMode(mode)
    saveThemeEverywhere(mode)
  }

  return (
    <div className="w-[300px] bg-background p-4 text-foreground font-sans antialiased">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="text-sm font-bold tracking-tight">My BEEF+</h1>
          <p className="text-xs text-muted-foreground">テーマ設定</p>
        </div>
        <span className="rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {THEME_META[themeMode].label}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label="テーマ切り替え"
        className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-muted/40 p-1"
      >
        {THEME_OPTIONS.map(({ mode, label, Icon }) => {
          const isSelected = themeMode === mode
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => handleSelectTheme(mode)}
              className={`flex flex-col items-center justify-center gap-1 rounded-md px-2 py-2 text-xs font-medium transition-colors ${
                isSelected
                  ? "bg-background text-foreground shadow-sm ring-1 ring-border"
                  : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
              }`}
            >
              <Icon
                className={`size-4 ${
                  mode === "light" && isSelected ? "text-amber-500" : ""
                }`}
              />
              <span>{label}</span>
            </button>
          )
        })}
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        選択したテーマは開いている BEEF+・BEEF2026 の全画面に即時反映されます。
      </p>
    </div>
  )
}

export default IndexPopup
