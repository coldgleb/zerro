import type { ReactNode } from 'react'
import '@/6-shared/ui/layout/layout.css'

export function Card(props: {
  title?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  const { title, actions, children } = props
  return (
    <section className="layout-panel rounded-smooth py-2">
      {(title || actions) && (
        <div className="flex min-h-12 flex-wrap items-center gap-2 px-4">
          <h2 className="m-0 min-w-0 flex-1 basis-44 text-ui-16 font-medium wrap-anywhere">
            {title}
          </h2>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function EmptyText({ children }: { children: ReactNode }) {
  return <p className="m-0 px-4 py-3 text-ui-secondary">{children}</p>
}

/** Long lists of rows continue in the next column when the card is wide. */
export function RowColumns({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <div className="@min-[1200px]:columns-[440px] @min-[1200px]:gap-2">
        {children}
      </div>
    </div>
  )
}
