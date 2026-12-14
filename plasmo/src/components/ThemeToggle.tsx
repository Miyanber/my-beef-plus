'use client';

import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';

import {
  NEXT_THEME,
  THEME_META,
  isThemeMode,
  saveThemeEverywhere,
  type ThemeMode,
} from '~lib/theme-sync';

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // マウントが完了するまで（クライアント側で準備ができるまで）ボタンを描画しない
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return <div className="w-9 h-9" />;

  const currentTheme: ThemeMode = isThemeMode(theme) ? theme : 'system';
  const meta = THEME_META[currentTheme];

  const handleToggle = () => {
    const nextTheme = NEXT_THEME[currentTheme];
    setTheme(nextTheme);
    saveThemeEverywhere(nextTheme);
  };

  return (
    <button
      onClick={handleToggle}
      className="p-2 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
      aria-label={`テーマ切り替え（現在: ${meta.label}）`}
      title={`テーマ: ${meta.label}（クリックで${meta.nextLabel}に切り替え）`}
      type="button"
    >
      {currentTheme === 'system' ? (
        <Monitor className="h-5 w-5 text-slate-700 dark:text-slate-200" />
      ) : currentTheme === 'light' ? (
        <Sun className="h-5 w-5 text-yellow-500" />
      ) : (
        <Moon className="h-5 w-5 text-slate-700 dark:text-slate-200" />
      )}
    </button>
  );
}