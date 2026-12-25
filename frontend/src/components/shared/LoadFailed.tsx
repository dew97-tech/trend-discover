import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/EmptyState'
import { WarningIcon } from '@/lib/icons'

/** Shown when a list has nothing to display because its request failed. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon={WarningIcon}
      title="This list could not be loaded"
      description="The server did not answer as expected. Check that it is running, then try again."
      action={
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  )
}
