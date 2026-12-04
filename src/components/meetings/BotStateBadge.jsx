import { AlertTriangle, Ban, CheckCircle2, Clock, DoorOpen, Loader2, Mic, Radio, UserCheck } from 'lucide-react'
import { stateBadge } from '../../utils/meetingBot'

const ICONS = {
  invited: Clock,
  joining: Loader2,
  lobby: DoorOpen,
  joined: UserCheck,
  recording: Mic,
  processing: Radio,
  complete: CheckCircle2,
  failed: AlertTriangle,
  cancelled: Ban,
}

/** State badge: icon + text, so the color is never the only signal. */
export default function BotStateBadge({ state }) {
  const { label, tone } = stateBadge(state)
  const Icon = ICONS[state] || Clock
  return (
    <span className="bot-badge" data-tone={tone}>
      <Icon size={12} aria-hidden="true" />
      {label}
    </span>
  )
}
