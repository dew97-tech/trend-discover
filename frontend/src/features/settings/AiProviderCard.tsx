import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { Field } from '@/components/shared/Field'
import { LoadFailed } from '@/components/shared/LoadFailed'
import { api } from '@/lib/api'
import { CheckCircleIcon, CircleNotchIcon, LinkIcon, WarningIcon } from '@/lib/icons'
import { safeUrl } from '@/lib/safe-url'

interface Provider {
  id: string
  label: string
  key_page: string
  /** Where the key comes from, or null without one. The key itself is never sent. */
  key_source: 'settings' | 'env' | null
  model: string | null
  pick_model: boolean
}

export interface AiSettings {
  active: string
  connected: boolean
  providers: Provider[]
}

interface Props {
  /** Tells the page which provider is in use, since only one has backup models. */
  onActive: (id: string) => void
}

/** Who writes the posts: choose a provider, add its key, pick a model. */
export function AiProviderCard({ onActive }: Props) {
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [failed, setFailed] = useState(false)
  const [chosenId, setChosenId] = useState('')

  function show(next: AiSettings) {
    setSettings(next)
    onActive(next.active)
    // The warning bar would otherwise stay until its next check.
    window.dispatchEvent(new Event('ai:changed'))
  }

  function load() {
    setFailed(false)
    api<AiSettings>('/settings/ai')
      .then((loaded) => {
        setSettings(loaded)
        onActive(loaded.active)
        // A late answer must not move someone who has already chosen.
        setChosenId((now) => now || (loaded.providers.find(({ id }) => id === loaded.active) ?? loaded.providers[0]).id)
      })
      .catch(() => setFailed(true))
  }

  useEffect(load, [])

  const chosen = settings?.providers.find((provider) => provider.id === chosenId)

  return (
    <Card id="ai" className="scroll-mt-20 gap-5 p-5 lg:scroll-mt-8">
      <div>
        <h2 className="text-base font-semibold tracking-tight">AI provider</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Researches, writes and checks your posts. You pay the provider directly for what you use.
        </p>
      </div>

      {failed ? (
        <LoadFailed onRetry={load} />
      ) : !settings ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <fieldset>
            <legend className="sr-only">Provider</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {settings.providers.map((provider) => (
                <label
                  key={provider.id}
                  className="cursor-pointer rounded-lg border border-border px-3 py-2.5 transition-colors duration-150 hover:border-input has-checked:border-signal has-checked:ring-1 has-checked:ring-signal has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-surface"
                >
                  <input
                    type="radio"
                    name="ai-provider"
                    value={provider.id}
                    checked={provider.id === chosenId}
                    onChange={() => setChosenId(provider.id)}
                    className="sr-only"
                  />
                  <span className="block text-sm font-medium">{provider.label}</span>
                  <span className="block text-xs text-muted-foreground">
                    {provider.id === settings.active && provider.key_source
                      ? 'In use'
                      : provider.key_source
                        ? 'Key added'
                        : 'No key yet'}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {chosen ? (
            <ProviderPanel key={chosen.id} provider={chosen} active={settings.active === chosen.id} onChange={show} />
          ) : null}
        </>
      )}
    </Card>
  )
}

function ProviderPanel({
  provider,
  active,
  onChange,
}: {
  provider: Provider
  active: boolean
  onChange: (settings: AiSettings) => void
}) {
  const path = `/settings/ai/${provider.id}`
  const hasKey = provider.key_source !== null
  const [key, setKey] = useState('')
  const [editing, setEditing] = useState(false)
  const [models, setModels] = useState<string[] | null>(null)
  const [model, setModel] = useState(provider.model ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState<'key' | 'use' | null>(null)
  const [confirmForget, setConfirmForget] = useState(false)
  /** Goes up when a key is saved, so the models are read again with it. */
  const [keyVersion, setKeyVersion] = useState(0)
  const inUse = active && hasKey && (!provider.pick_model || model === provider.model)

  useEffect(() => {
    if (!hasKey || !provider.pick_model) return
    let current = true

    api<{ models: string[]; suggested: string | null }>(`${path}/models`)
      .then((found) => {
        if (!current) return
        // Keep a chosen model visible even when the provider stops listing it.
        setModels(provider.model && !found.models.includes(provider.model) ? [provider.model, ...found.models] : found.models)
        setModel((now) => now || (found.suggested ?? ''))
      })
      .catch((err: Error) => current && setProblem(err.message))

    return () => {
      current = false
    }
  }, [path, hasKey, keyVersion, provider.pick_model, provider.model])

  async function run(name: 'key' | 'use', action: () => Promise<AiSettings>, done: string) {
    setBusy(name)
    setProblem(null)
    try {
      onChange(await action())
      toast.success(done)

      return true
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not work. Try again.')

      return false
    } finally {
      setBusy(null)
    }
  }

  async function saveKey(event: React.FormEvent) {
    event.preventDefault()
    const saved = await run('key', () => api(`${path}/key`, { method: 'PUT', body: { key } }), `${provider.label} key saved.`)
    if (saved) {
      setKey('')
      setEditing(false)
      setKeyVersion((now) => now + 1)
    }
  }

  const use = () =>
    run(
      'use',
      () => api(`${path}/activate`, { method: 'POST', body: provider.pick_model ? { model } : {} }),
      `${provider.label} answered and is now in use.`,
    )

  async function forget() {
    await run('key', () => api(`${path}/key`, { method: 'DELETE' }), `${provider.label} key removed.`)
    setConfirmForget(false)
  }

  return (
    <div className="space-y-5 border-t border-border pt-5">
      {!hasKey || editing ? (
        <form onSubmit={(event) => void saveKey(event)}>
          <Field
            label={`${provider.label} API key`}
            htmlFor="ai-key"
            hint="Stored encrypted on your computer. It is never shown again."
            action={
              <a
                href={safeUrl(provider.key_page) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-medium text-signal underline"
              >
                Get a key
                <LinkIcon className="size-3.5" />
              </a>
            }
          >
            <div className="flex flex-wrap gap-2">
              <Input
                id="ai-key"
                type="password"
                autoComplete="off"
                required
                value={key}
                onChange={(event) => setKey(event.target.value)}
                className="min-w-48 flex-1"
              />
              <Button type="submit" variant={hasKey ? 'outline' : 'default'} disabled={busy !== null || key.trim() === ''}>
                {busy === 'key' ? <CircleNotchIcon className="animate-spin" /> : null}
                Save key
              </Button>
              {editing ? (
                <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </Field>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-sm">
            <CheckCircleIcon className="size-4 shrink-0 text-success" />
            {provider.key_source === 'env' ? (
              <span>
                Key read from <code className="text-xs">backend/.env</code>
              </span>
            ) : (
              'Key saved'
            )}
          </p>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {provider.key_source === 'env' ? 'Use another key' : 'Replace key'}
          </Button>
          {provider.key_source === 'settings' ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={busy !== null} onClick={() => setConfirmForget(true)}>
              Remove key
            </Button>
          ) : null}
        </div>
      )}

      {hasKey && provider.pick_model ? (
        <Field label="Model" hint="Read from your account. Small, fast models are cheaper and usually enough for posts.">
          <Select value={model} onValueChange={setModel} disabled={models === null}>
            <SelectTrigger className="w-full sm:w-80" aria-label="Model">
              <SelectValue placeholder={models === null && !problem ? 'Loading models…' : 'Choose a model'} />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {(models ?? []).map((id) => (
                <SelectItem key={id} value={id}>
                  {id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}

      {problem ? (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
          <WarningIcon className="mt-0.5 size-4 shrink-0" />
          {problem}
        </p>
      ) : null}

      {hasKey ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            variant={inUse ? 'outline' : 'default'}
            onClick={() => void use()}
            disabled={busy !== null || (provider.pick_model && !model)}
          >
            {busy === 'use' ? <CircleNotchIcon className="animate-spin" /> : null}
            {busy === 'use' ? `Asking ${provider.label}` : inUse ? 'Test again' : `Test and use ${provider.label}`}
          </Button>
          <p className="text-xs text-muted-foreground">
            {inUse ? 'In use. New posts are written with it.' : 'Sends one tiny request first. Nothing changes if it fails.'}
          </p>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmForget}
        onOpenChange={setConfirmForget}
        title={`Remove the ${provider.label} key?`}
        description={`${active ? 'New posts will be placeholders until you add a key or choose another provider. ' : ''}To use it again you need to paste a key, and most providers show each key only once.`}
        confirmLabel="Remove key"
        onConfirm={() => void forget()}
        loading={busy === 'key'}
      />
    </div>
  )
}
