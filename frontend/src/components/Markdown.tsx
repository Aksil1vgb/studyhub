import { lazy, Suspense } from 'react'
import type { MarkdownProps } from './MarkdownRenderer'
import { Loading } from './Page'

const Renderer = lazy(() => import('./MarkdownRenderer'))

export function Markdown(props: MarkdownProps) {
  return (
    <Suspense fallback={<Loading />}>
      <Renderer {...props} />
    </Suspense>
  )
}
