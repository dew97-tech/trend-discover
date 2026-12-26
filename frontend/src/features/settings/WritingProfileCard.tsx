import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field } from '@/components/shared/Field'
import { api } from '@/lib/api'
import { CircleNotchIcon } from '@/lib/icons'

export interface WritingProfile {
  about: string
  samples: string
  avoid: string
}

/** Teaches the AI to write like the author, from posts they wrote themselves. */
export function WritingProfileCard({ saved }: { saved: WritingProfile | null }) {
  const [profile, setProfile] = useState<WritingProfile>({ about: '', samples: '', avoid: '' })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (saved) setProfile(saved)
  }, [saved])

  function change(field: keyof WritingProfile, value: string) {
    setProfile((prev) => ({ ...prev, [field]: value }))
  }

  function save() {
    setSaving(true)
    api('/settings', { method: 'PATCH', body: { writing_profile: profile } })
      .then(() => toast.success('Saved. New posts and fixes will follow your style.'))
      .catch((err: Error) => toast.error(err.message || 'Save failed.'))
      .finally(() => setSaving(false))
  }

  return (
    <Card id="voice" className="scroll-mt-20 gap-5 p-5 lg:scroll-mt-8">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Your writing style</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The AI uses this for every new post and every fix, so drafts need less editing.
        </p>
      </div>
      <Field label="About you" htmlFor="voice-about" hint="Your role and who you write for.">
        <Input
          id="voice-about"
          maxLength={500}
          disabled={!saved}
          value={profile.about}
          onChange={(e) => change('about', e.target.value)}
          placeholder="Backend lead who writes for Laravel developers"
        />
      </Field>
      <Field
        label="Posts you wrote"
        htmlFor="voice-samples"
        hint={`Paste two or three you are happy with. The AI copies the style, never the content. ${profile.samples.length.toLocaleString()} of 9,000 characters.`}
      >
        <Textarea
          id="voice-samples"
          rows={8}
          maxLength={9000}
          disabled={!saved}
          value={profile.samples}
          onChange={(e) => change('samples', e.target.value)}
          className="max-h-96"
        />
      </Field>
      <Field label="Never use" htmlFor="voice-avoid" hint="Words, phrases or habits you dislike.">
        <Input
          id="voice-avoid"
          maxLength={500}
          disabled={!saved}
          value={profile.avoid}
          onChange={(e) => change('avoid', e.target.value)}
          placeholder="game changer, emojis, rhetorical questions"
        />
      </Field>
      <Button size="sm" className="w-fit" onClick={save} disabled={saving || !saved}>
        {saving ? <CircleNotchIcon className="size-4 animate-spin" /> : null}
        Save style
      </Button>
    </Card>
  )
}
