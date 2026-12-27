import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Signature frame: crop marks at the corners, as if the content were sitting
 * on a scanner bed waiting to be captured.
 */
export function ScanFrame({ children, className }: { children: ReactNode; className?: string }) {
  const corner = 'pointer-events-none absolute size-4 border-primary/70'
  return (
    <div className={cn('relative', className)}>
      <span className={cn(corner, 'top-0 left-0 border-t-2 border-l-2')} aria-hidden="true" />
      <span className={cn(corner, 'top-0 right-0 border-t-2 border-r-2')} aria-hidden="true" />
      <span className={cn(corner, 'bottom-0 left-0 border-b-2 border-l-2')} aria-hidden="true" />
      <span className={cn(corner, 'right-0 bottom-0 border-r-2 border-b-2')} aria-hidden="true" />
      {children}
    </div>
  )
}
