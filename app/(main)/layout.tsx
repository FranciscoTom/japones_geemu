import type { ReactNode } from 'react'
import { AppNav } from '@/components/app-nav'

/** Shell for every screen except /jugar, which must show only the game. */
export default function MainLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppNav />
      <main className="page">{children}</main>
    </>
  )
}
