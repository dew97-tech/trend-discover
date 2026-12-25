import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { LoadFailed } from '@/components/shared/LoadFailed'
import { CircleNotchIcon } from '@/lib/icons'
import {
  connectTelegram,
  disconnectTelegram,
  fetchNoticeSettings,
  saveNoticeSettings,
  sendTestNotice,
  type NoticeSettings,
} from './api'
import { desktopEnabled, desktopSupported, disableDesktop, enableDesktop } from './desktop'

/** What to be told about, and where. */
export function NotificationsCard() {
  const [settings, setSettings] = useState<NoticeSettings | null>(null)
  const [failed, setFailed] = useState(false)
  const [desktop, setDesktop] = useState(desktopEnabled)
  const [email, setEmail] = useState('')
  const [token, setToken] = useState('')
  const [tokenError, setTokenError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  function load() {
    setFailed(false)
    fetchNoticeSettings()
      .then((loaded) => {
        setSettings(loaded)
        setEmail(loaded.email ?? '')
      })
      .catch(() => setFailed(true))
  }

  useEffect(load, [])

  /** Runs one action at a time and keeps what the server says is true. */
  async function run(name: string, action: () => Promise<NoticeSettings>, done?: string) {
    setBusy(name)
    try {
      setSettings(await action())
      if (done) toast.success(done)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.')
    } finally {
      setBusy(null)
    }
  }

  async function toggleDesktop(on: boolean) {
    if (!on) {
      disableDesktop()
      setDesktop(false)
      return
    }
    const allowed = await enableDesktop()
    setDesktop(allowed)
    if (!allowed) toast.error('The browser blocked pop-ups. Allow notifications for this site in its settings.')
  }

  async function connect(event: React.FormEvent) {
    event.preventDefault()
    setBusy('connect')
    setTokenError(null)
    try {
      setSettings(await connectTelegram(token.trim()))
      setToken('')
      toast.success('Telegram connected.')
    } catch (err) {
      setTokenError(err instanceof Error ? err.message : 'Could not connect.')
    } finally {
      setBusy(null)
    }
  }

  async function test(channel: 'email' | 'telegram') {
    setBusy(`test-${channel}`)
    try {
      toast.success((await sendTestNotice(channel)).message)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The test could not be sent.')
    } finally {
      setBusy(null)
    }
  }

  const testButton = (channel: 'email' | 'telegram') => (
    <Button type="button" variant="outline" size="sm" disabled={busy !== null} onClick={() => void test(channel)}>
      {busy === `test-${channel}` ? <CircleNotchIcon className="animate-spin" /> : null}
      Send a test
    </Button>
  )

  return (
    <Card id="notifications" className="scroll-mt-20 gap-5 p-5 lg:scroll-mt-8">
      <div>
        <h2 className="text-base font-semibold tracking-tight">Notifications</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          The bell in the menu always lists these. Add other places to hear about them too.
        </p>
      </div>

      {failed ? (
        <LoadFailed onRetry={load} />
      ) : !settings ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <fieldset className="space-y-3">
            <legend className="mb-3 text-sm font-semibold">Tell me when</legend>
            <Row label="A post is ready to read">
              <Switch
                aria-label="A post is ready to read"
                checked={settings.post_ready}
                disabled={busy !== null}
                onCheckedChange={(on) => void run('ready', () => saveNoticeSettings({ post_ready: on }))}
              />
            </Row>
            <Row label="A post could not be written">
              <Switch
                aria-label="A post could not be written"
                checked={settings.writing_failed}
                disabled={busy !== null}
                onCheckedChange={(on) => void run('failed', () => saveNoticeSettings({ writing_failed: on }))}
              />
            </Row>
          </fieldset>

          <section className="space-y-3 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">Where</h3>
            <Row
              label="Pop-ups from this browser"
              hint={
                desktopSupported()
                  ? 'Shown while Trend Discover is open in a tab, even behind other windows.'
                  : 'This browser does not support pop-ups.'
              }
            >
              <Switch
                aria-label="Pop-ups from this browser"
                checked={desktop}
                disabled={!desktopSupported()}
                onCheckedChange={(on) => void toggleDesktop(on)}
              />
            </Row>
          </section>

          <section className="space-y-3 border-t border-border pt-4">
            <Row
              label="Email"
              hint={
                settings.email_ready
                  ? undefined
                  : 'No mail server is set up yet, so emails only reach the log file. Set the MAIL values in backend/.env first.'
              }
            >
              <Switch
                aria-label="Email"
                checked={settings.email_enabled}
                disabled={busy !== null || !settings.email}
                onCheckedChange={(on) => void run('email-on', () => saveNoticeSettings({ email_enabled: on }))}
              />
            </Row>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                void run('email', () => saveNoticeSettings({ email, email_enabled: true }), 'Email saved.')
              }}
            >
              <Input
                type="email"
                required
                aria-label="Email address"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-8 min-w-48 flex-1"
              />
              <Button type="submit" size="sm" variant="outline" disabled={busy !== null || email === (settings.email ?? '')}>
                Save address
              </Button>
              {settings.email_enabled ? testButton('email') : null}
            </form>
          </section>

          <section className="space-y-3 border-t border-border pt-4">
            {settings.telegram_bot ? (
              <>
                <Row label="Telegram" hint={`Connected to @${settings.telegram_bot}.`}>
                  <Switch
                    aria-label="Telegram"
                    checked={settings.telegram_enabled}
                    disabled={busy !== null}
                    onCheckedChange={(on) => void run('telegram-on', () => saveNoticeSettings({ telegram_enabled: on }))}
                  />
                </Row>
                <div className="flex flex-wrap gap-2">
                  {settings.telegram_enabled ? testButton('telegram') : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground"
                    disabled={busy !== null}
                    onClick={() => void run('disconnect', disconnectTelegram, 'Telegram disconnected.')}
                  >
                    Disconnect
                  </Button>
                </div>
              </>
            ) : (
              <form onSubmit={(event) => void connect(event)} className="space-y-3">
                <div>
                  <h3 className="text-sm font-medium">Telegram</h3>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-sm text-muted-foreground">
                    <li>In Telegram, message @BotFather and send /newbot. It replies with a token.</li>
                    <li>Open your new bot and send it any message.</li>
                    <li>Paste the token here.</li>
                  </ol>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Input
                    type="password"
                    required
                    aria-label="Bot token"
                    aria-describedby="telegram-hint"
                    aria-invalid={tokenError !== null}
                    autoComplete="off"
                    placeholder="123456789:AA…"
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    className="h-8 min-w-48 flex-1"
                  />
                  <Button type="submit" size="sm" variant="outline" disabled={busy !== null || token.trim() === ''}>
                    {busy === 'connect' ? <CircleNotchIcon className="animate-spin" /> : null}
                    Connect
                  </Button>
                </div>
                <p id="telegram-hint" className="text-xs text-muted-foreground">
                  {tokenError ? (
                    <span role="alert" className="text-danger">
                      {tokenError}
                    </span>
                  ) : (
                    'Stored encrypted. It is never shown again.'
                  )}
                </p>
              </form>
            )}
          </section>
        </>
      )}
    </Card>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </div>
  )
}
