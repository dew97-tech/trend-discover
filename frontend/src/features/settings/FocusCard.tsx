import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { LoadFailed } from '@/components/shared/LoadFailed'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { CheckIcon, CircleNotchIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { fetchTaxonomy, type Focus, type Taxonomy } from '../trends/api'

type Technology = Taxonomy['technologies'][number]

const CHIP =
  'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'

const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join()

/** Which topics rank higher, and which technologies stories are matched to. */
export function FocusCard() {
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null)
  const [focus, setFocus] = useState<Focus>({ technology_slugs: [], category_slugs: [] })
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')

  function load() {
    setFailed(false)
    fetchTaxonomy()
      .then((loaded) => {
        // Saving a topic that no longer exists would be refused.
        const known = (list: { slug: string }[], slugs: string[]) =>
          slugs.filter((slug) => list.some((item) => item.slug === slug))
        const valid = {
          technology_slugs: known(loaded.technologies, loaded.focus.technology_slugs),
          category_slugs: known(loaded.categories, loaded.focus.category_slugs),
        }
        setTaxonomy({ ...loaded, focus: valid })
        setFocus(valid)
      })
      .catch(() => setFailed(true))
  }

  useEffect(load, [])

  const changed =
    taxonomy !== null &&
    !(
      same(focus.technology_slugs, taxonomy.focus.technology_slugs) &&
      same(focus.category_slugs, taxonomy.focus.category_slugs)
    )

  function toggle(kind: keyof Focus, slug: string) {
    setFocus((now) => ({
      ...now,
      [kind]: now[kind].includes(slug) ? now[kind].filter((s) => s !== slug) : [...now[kind], slug],
    }))
  }

  function save() {
    setSaving(true)
    api<{ focus: Focus }>('/settings', { method: 'PATCH', body: { focus } })
      .then((settings) => {
        setTaxonomy((now) => (now ? { ...now, focus: settings.focus } : now))
        toast.success('Topics saved. Your trends are being scored again.')
      })
      .catch((err: Error) => toast.error(err.message || 'Save failed.'))
      .finally(() => setSaving(false))
  }

  function add(newName: string) {
    setAdding(true)

    return api<{ message: string; data: Technology }>('/technologies', { method: 'POST', body: { name: newName } })
      .then(({ message, data }) => {
        setTaxonomy((now) =>
          now
            ? { ...now, technologies: [...now.technologies, data].sort((a, b) => a.name.localeCompare(b.name)) }
            : now,
        )
        setName('')
        toast.success(message)
      })
      .catch((err: Error) => toast.error(err.message || 'Could not add it.'))
      .finally(() => setAdding(false))
  }

  function remove(technology: Technology) {
    api<{ message: string }>(`/technologies/${technology.id}`, { method: 'DELETE' })
      .then(({ message }) => {
        const without = (now: Focus): Focus => ({
          ...now,
          technology_slugs: now.technology_slugs.filter((slug) => slug !== technology.slug),
        })
        setTaxonomy((now) =>
          now
            ? {
                ...now,
                technologies: now.technologies.filter((item) => item.id !== technology.id),
                focus: without(now.focus),
              }
            : now,
        )
        setFocus(without)
        toast.success(message, { action: { label: 'Undo', onClick: () => undoRemove(technology) } })
      })
      .catch((err: Error) => toast.error(err.message || 'Could not remove it.'))
  }

  function undoRemove(technology: Technology) {
    // As it was before removing, which may have included this one.
    const before = taxonomy?.focus
    void add(technology.name).then(() => {
      if (!before?.technology_slugs.includes(technology.slug)) return
      api<{ focus: Focus }>('/settings', { method: 'PATCH', body: { focus: before } })
        .then(({ focus: restored }) => {
          setTaxonomy((now) => (now ? { ...now, focus: restored } : now))
          setFocus(restored)
        })
        .catch(() => toast.error(`${technology.name} is back, but no longer a focus topic.`))
    })
  }

  const chip = (kind: keyof Focus, item: { id: number; name: string; slug: string }) => {
    const active = focus[kind].includes(item.slug)

    return (
      <button
        key={item.id}
        type="button"
        aria-pressed={active}
        onClick={() => toggle(kind, item.slug)}
        className={cn(
          CHIP,
          active
            ? 'border-transparent bg-signal-soft font-medium text-signal'
            : 'border-border text-muted-foreground hover:border-border-strong hover:text-foreground',
        )}
      >
        {active ? <CheckIcon className="size-3.5" /> : null}
        {item.name}
      </button>
    )
  }

  return (
    <Card id="topics" className="scroll-mt-20 gap-5 p-5 lg:scroll-mt-8">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Focus topics</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Trends about these rank higher and are written about first. Nothing else is hidden.
        </p>
      </div>

      {failed ? (
        <LoadFailed onRetry={load} />
      ) : !taxonomy ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <section aria-labelledby="focus-technologies" className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 id="focus-technologies" className="text-sm font-semibold">
                Technologies
              </h3>
              <Button variant="ghost" size="xs" onClick={() => setEditing((now) => !now)}>
                {editing ? 'Done' : 'Edit list'}
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {taxonomy.technologies.map((technology) =>
                editing ? (
                  <button
                    key={technology.id}
                    type="button"
                    aria-label={`Remove ${technology.name}`}
                    onClick={() => remove(technology)}
                    className={cn(CHIP, 'border-border hover:border-danger hover:text-danger')}
                  >
                    {technology.name}
                    <XIcon className="size-3.5" />
                  </button>
                ) : (
                  chip('technology_slugs', technology)
                ),
              )}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                if (name.trim()) void add(name.trim())
              }}
            >
              <Input
                aria-label="Add a technology"
                placeholder="Add another, such as Go or Svelte"
                maxLength={40}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="h-8 max-w-72"
              />
              <Button type="submit" size="sm" variant="outline" disabled={adding || name.trim() === ''}>
                {adding ? <CircleNotchIcon className="animate-spin" /> : null}
                Add
              </Button>
            </form>
          </section>

          <section aria-labelledby="focus-categories" className="space-y-2.5">
            <h3 id="focus-categories" className="text-sm font-semibold">
              Categories
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {taxonomy.categories.map((category) => chip('category_slugs', category))}
            </div>
          </section>

          <Button size="sm" className="w-fit" onClick={save} disabled={!changed || saving}>
            {saving ? <CircleNotchIcon className="animate-spin" /> : null}
            Save topics
          </Button>
        </>
      )}
    </Card>
  )
}
