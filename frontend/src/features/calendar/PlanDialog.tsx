import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/shared/Field'
import { addDays, formatDay, nextMonday, toDay } from '@/lib/days'

interface Props {
  post: { id: number; title: string | null; planned_for?: string | null } | null
  onClose: () => void
  onPlan: (day: string | null) => void
  onMarkPosted?: () => void
  /** Link to the post. Left out inside its own editor. */
  showOpen?: boolean
}

/** Picks the day a post should go out. */
export function PlanDialog({ post, onClose, onPlan, onMarkPosted, showOpen = false }: Props) {
  const today = toDay(new Date())
  const [day, setDay] = useState('')
  const [shown, setShown] = useState(post)

  // Keep the last post on screen while the dialog fades out.
  useEffect(() => {
    if (!post) return
    setShown(post)
    setDay(post.planned_for ?? '')
  }, [post])

  const quick = [
    { label: 'Today', day: today },
    { label: 'Tomorrow', day: addDays(today, 1) },
    { label: 'Next Monday', day: nextMonday(today) },
  ]

  return (
    <Dialog open={post !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{shown?.planned_for ? `Planned for ${formatDay(shown.planned_for)}` : 'Plan this post'}</DialogTitle>
          <DialogDescription className="line-clamp-2">{shown?.title ?? 'Untitled post'}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          {quick.map((option) => (
            <Button key={option.label} variant="outline" size="sm" onClick={() => onPlan(option.day)}>
              {option.label}
            </Button>
          ))}
        </div>

        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (day) onPlan(day)
          }}
        >
          <Field label="Another day" htmlFor="plan-day" className="flex-1">
            <Input id="plan-day" type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} required />
          </Field>
          <Button type="submit" disabled={!day || day === shown?.planned_for}>
            Set day
          </Button>
        </form>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4 empty:hidden">
          {showOpen && shown ? (
            <Button asChild variant="outline" size="sm">
              <Link to={`/studio/${shown.id}`}>Open post</Link>
            </Button>
          ) : null}
          {onMarkPosted ? (
            <Button variant="outline" size="sm" onClick={onMarkPosted}>
              Mark as posted
            </Button>
          ) : null}
          {shown?.planned_for ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onPlan(null)}>
              Take off the calendar
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
