import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { tCurrent } from './i18n'

type Props = {
  courseId: string
  sourceId: string
  pageCount: number
}

export type UsePdfBookmarksResult = {
  pages: number[]
  bookmarkedSet: ReadonlySet<number>
  loading: boolean
  error: string
  isBookmarked: (page: number) => boolean
  toggleBookmark: (page: number) => void
  removeBookmark: (page: number) => void
  clearError: () => void
}

function sortedUnique(pages: Iterable<number>, pageCount: number): number[] {
  const max = pageCount > 0 ? pageCount : Infinity
  const unique = new Set<number>()
  for (const value of pages) {
    if (Number.isSafeInteger(value) && value >= 1 && value <= max) unique.add(value)
  }
  return [...unique].sort((a, b) => a - b)
}

export function usePdfBookmarks({ courseId, sourceId, pageCount }: Props): UsePdfBookmarksResult {
  const [pages, setPages] = useState<number[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const serverPagesRef = useRef<number[]>([])
  const desiredOpsRef = useRef(new Map<number, 'add' | 'remove'>())
  const queueRef = useRef(Promise.resolve())
  const scopeRef = useRef('')
  const pageCountRef = useRef(pageCount)
  pageCountRef.current = pageCount

  const applyOverlay = useCallback((base: readonly number[]) => {
    const merged = new Set(base)
    for (const [targetPage, op] of desiredOpsRef.current) {
      if (op === 'add') merged.add(targetPage)
      else merged.delete(targetPage)
    }
    return sortedUnique(merged, pageCountRef.current)
  }, [])

  useEffect(() => {
    const scopeKey = `${courseId}:${sourceId}`
    scopeRef.current = scopeKey
    serverPagesRef.current = []
    desiredOpsRef.current.clear()
    setPages([])
    setLoading(true)
    setError('')
    const controller = new AbortController()
    const endpoint = `/api/courses/${encodeURIComponent(courseId)}/pdf-bookmarks?` + new URLSearchParams({ sourceId })
    fetch(endpoint, { signal: controller.signal })
      .then(async res => {
        const value = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(value?.error || tCurrent('pdf.bookmarkSyncFailed'))
        return value
      })
      .then(value => {
        if (controller.signal.aborted || scopeRef.current !== scopeKey) return
        const loaded = Array.isArray(value?.pages) ? sortedUnique(value.pages, pageCountRef.current) : []
        serverPagesRef.current = loaded
        setPages(applyOverlay(loaded))
      })
      .catch(err => {
        if (err?.name === 'AbortError' || controller.signal.aborted || scopeRef.current !== scopeKey) return
        setError(err instanceof Error && err.message ? err.message : tCurrent('pdf.bookmarkSyncFailed'))
      })
      .finally(() => {
        if (!controller.signal.aborted && scopeRef.current === scopeKey) setLoading(false)
      })
    return () => controller.abort()
  }, [courseId, sourceId, applyOverlay])

  useEffect(() => {
    if (pageCount <= 0) return
    setPages(prev => {
      const next = sortedUnique(prev, pageCount)
      return next.length === prev.length && next.every((v, i) => v === prev[i]) ? prev : next
    })
  }, [pageCount])

  const mutate = useCallback((targetPage: number, op: 'add' | 'remove') => {
    const normalized = Math.round(targetPage)
    if (!Number.isSafeInteger(normalized) || normalized < 1) return
    if (pageCountRef.current > 0 && normalized > pageCountRef.current) return
    const scopeKey = `${courseId}:${sourceId}`
    desiredOpsRef.current.set(normalized, op)
    setError('')
    setPages(applyOverlay(serverPagesRef.current))
    const endpoint = `/api/courses/${encodeURIComponent(courseId)}/pdf-bookmarks`
    queueRef.current = queueRef.current.catch(() => {}).then(async () => {
      if (scopeRef.current !== scopeKey) return
      const currentOp = desiredOpsRef.current.get(normalized)
      if (currentOp !== op) return
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceId, op, page: normalized }),
        })
        const value = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(value?.error || tCurrent('pdf.bookmarkSaveFailed'))
        if (scopeRef.current !== scopeKey) return
        if (desiredOpsRef.current.get(normalized) === op) desiredOpsRef.current.delete(normalized)
        const confirmed = Array.isArray(value?.pages) ? sortedUnique(value.pages, pageCountRef.current) : serverPagesRef.current
        serverPagesRef.current = confirmed
        setPages(applyOverlay(confirmed))
      } catch (err) {
        if (scopeRef.current !== scopeKey) return
        if (desiredOpsRef.current.get(normalized) === op) desiredOpsRef.current.delete(normalized)
        setPages(applyOverlay(serverPagesRef.current))
        setError(err instanceof Error && err.message ? err.message : tCurrent('pdf.bookmarkSaveFailed'))
      }
    })
  }, [courseId, sourceId, applyOverlay])

  const bookmarkedSet = useMemo(() => new Set(pages), [pages])

  const isBookmarked = useCallback((targetPage: number) => bookmarkedSet.has(targetPage), [bookmarkedSet])

  const toggleBookmark = useCallback((targetPage: number) => {
    mutate(targetPage, bookmarkedSet.has(targetPage) ? 'remove' : 'add')
  }, [bookmarkedSet, mutate])

  const removeBookmark = useCallback((targetPage: number) => {
    mutate(targetPage, 'remove')
  }, [mutate])

  const clearError = useCallback(() => setError(''), [])

  return {
    pages,
    bookmarkedSet,
    loading,
    error,
    isBookmarked,
    toggleBookmark,
    removeBookmark,
    clearError,
  }
}
