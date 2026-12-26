import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Field } from '@/components/shared/Field'
import { api, ApiError } from '@/lib/api'
import { CONTENT_FORMATS, TONES } from '@/lib/content-formats'
import { CircleNotchIcon } from '@/lib/icons'
import { trackGeneration } from '../trends/api'

const AUTO = 'auto'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onQueued: () => void
}

/** Writes a post about the author's own work, or about an article they found. */
export function IdeaDialog({ open, onOpenChange, onQueued }: Props) {
  // Kept while the dialog is closed, so a stray click loses nothing.
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [format, setFormat] = useState(AUTO)
  const [tone, setTone] = useState('technical')
  const [sending, setSending] = useState(false)
  const [errors, setErrors] = useState<Record<string, string[]>>({})

  const empty = text.trim() === '' && url.trim() === ''

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setSending(true)
    setErrors({})

    api<{ message: string; trend_id: number }>('/ideas', {
      method: 'POST',
      body: {
        text: text.trim() || null,
        url: url.trim() || null,
        format: format === AUTO ? null : format,
        tone,
      },
    })
      .then(({ message, trend_id }) => {
        trackGeneration(trend_id)
        toast.success(message)
        setText('')
        setUrl('')
        onOpenChange(false)
        onQueued()
      })
      .catch((err: Error) => {
        if (err instanceof ApiError && err.errors) setErrors(err.errors)
        else toast.error(err.message || 'Could not start writing. Try again.')
      })
      .finally(() => setSending(false))
  }

  const problem = (field: string) =>
    errors[field] ? (
      <span role="alert" className="text-danger">
        {errors[field][0]}
      </span>
    ) : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Write from your idea</DialogTitle>
          <DialogDescription>
            Something you built, fixed or learned makes the best post. You can also add an article to
            react to.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <Field
            label="Your idea"
            htmlFor="idea-text"
            hint={problem('text') ?? 'Rough notes are fine. Real numbers and mistakes help most.'}
          >
            <Textarea
              id="idea-text"
              autoFocus
              rows={6}
              maxLength={6000}
              value={text}
              aria-invalid={Boolean(errors.text)}
              onChange={(e) => setText(e.target.value)}
              placeholder="We deleted half our MySQL indexes and writes got 3 times faster. Nobody had checked them since 2021."
              className="max-h-72"
            />
          </Field>

          <Field
            label="Link"
            htmlFor="idea-url"
            hint={problem('url') ?? 'Optional. The article is read and used as source material.'}
          >
            <Input
              id="idea-url"
              inputMode="url"
              value={url}
              aria-invalid={Boolean(errors.url)}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
              spellCheck={false}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Style">
              <Select value={format} onValueChange={setFormat}>
                <SelectTrigger className="w-full" aria-label="Style">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={AUTO}>Choose for me</SelectItem>
                  {CONTENT_FORMATS.map((f) => (
                    <SelectItem key={f.value} value={f.value}>
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Voice">
              <Select value={tone} onValueChange={setTone}>
                <SelectTrigger className="w-full" aria-label="Voice">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TONES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Button type="submit" className="w-full" disabled={sending || empty}>
            {sending ? <CircleNotchIcon className="size-4 animate-spin" /> : null}
            {sending && url.trim() !== '' ? 'Reading the article' : 'Write post'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
