import { cn } from '@/lib/utils'

/**
 * The PurchaseScan mark: a bill sheet held inside scan-frame crop marks.
 * `--cut` controls the colour of the ruled lines inside the sheet.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={cn('size-7', className)} aria-hidden="true">
      <path
        d="M2 10V4.5A2.5 2.5 0 0 1 4.5 2H10M22 2h5.5A2.5 2.5 0 0 1 30 4.5V10M30 22v5.5a2.5 2.5 0 0 1-2.5 2.5H22M10 30H4.5A2.5 2.5 0 0 1 2 27.5V22"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="square"
      />
      <rect x="9" y="8.5" width="14" height="15" rx="1.5" fill="currentColor" />
      <path
        d="M12.2 13h7.6M12.2 16.2h7.6M12.2 19.4h4.6"
        stroke="var(--cut, var(--background))"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function BrandWordmark({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <BrandMark className={cn('size-7 [--cut:var(--background)]', markClassName)} />
      <span className="display text-lg leading-none font-semibold tracking-tight">
        Purchase<span className="font-normal opacity-70">Scan</span>
      </span>
    </span>
  )
}
