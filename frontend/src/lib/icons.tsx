import type { ComponentType } from 'react'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import {
  Activity01Icon,
  Alert02Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  Books01Icon,
  Calendar03Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  CircleIcon as CircleShape,
  Comment01Icon,
  ComputerIcon,
  Copy01Icon,
  DashboardSquare01Icon,
  Delete02Icon,
  Download04Icon,
  FlashIcon,
  FloppyDiskIcon as FloppyShape,
  Globe02Icon,
  HashtagIcon,
  HelpCircleIcon,
  Image01Icon,
  InformationCircleIcon,
  LeftToRightListNumberIcon,
  LinkSquare02Icon,
  Loading03Icon,
  Logout01Icon,
  MagicWand01Icon,
  Moon02Icon,
  MoreHorizontalIcon,
  Notification03Icon,
  PlayIcon as PlayShape,
  PlusSignIcon,
  QuillWrite01Icon,
  Radar01Icon,
  RefreshIcon,
  RepeatIcon as RepeatShape,
  Search01Icon,
  SentIcon,
  Settings01Icon,
  SparklesIcon,
  Sun03Icon,
  Target02Icon,
  ThumbsUpIcon as ThumbsShape,
  Tick02Icon,
  Wrench01Icon,
} from '@hugeicons/core-free-icons'

/**
 * The app's icon set, backed by Hugeicons. Components import from here so
 * stroke weight, sizing and accessibility defaults live in one place.
 */
export interface IconProps {
  className?: string
}

export type Icon = ComponentType<IconProps>

function icon(shape: IconSvgElement): Icon {
  return function AppIcon({ className }: IconProps) {
    return (
      <HugeiconsIcon icon={shape} size={16} strokeWidth={1.8} className={className} aria-hidden />
    )
  }
}

export const ArrowLeftIcon = icon(ArrowLeft02Icon)
export const ArrowsClockwiseIcon = icon(RefreshIcon)
export const BellIcon = icon(Notification03Icon)
export const BooksIcon = icon(Books01Icon)
export const CalendarIcon = icon(Calendar03Icon)
export const CaretDownIcon = icon(ArrowDown01Icon)
export const CaretRightIcon = icon(ArrowRight01Icon)
export const CaretUpIcon = icon(ArrowUp01Icon)
export const ChatCircleIcon = icon(Comment01Icon)
export const CheckCircleIcon = icon(CheckmarkCircle02Icon)
export const CheckIcon = icon(Tick02Icon)
export const CircleIcon = icon(CircleShape)
export const CircleNotchIcon = icon(Loading03Icon)
export const CopyIcon = icon(Copy01Icon)
export const CrosshairIcon = icon(Radar01Icon)
export const DesktopIcon = icon(ComputerIcon)
export const DotsThreeIcon = icon(MoreHorizontalIcon)
export const DownloadSimpleIcon = icon(Download04Icon)
export const FloppyDiskIcon = icon(FloppyShape)
export const GearSixIcon = icon(Settings01Icon)
export const GlobeIcon = icon(Globe02Icon)
export const HashIcon = icon(HashtagIcon)
export const ImageSquareIcon = icon(Image01Icon)
export const InfoIcon = icon(InformationCircleIcon)
export const LightningIcon = icon(FlashIcon)
export const LinkIcon = icon(LinkSquare02Icon)
export const ListNumbersIcon = icon(LeftToRightListNumberIcon)
export const MagicWandIcon = icon(MagicWand01Icon)
export const MagnifyingGlassIcon = icon(Search01Icon)
export const MoonIcon = icon(Moon02Icon)
export const NotePencilIcon = icon(QuillWrite01Icon)
export const PaperPlaneTiltIcon = icon(SentIcon)
export const PlayIcon = icon(PlayShape)
export const PlusIcon = icon(PlusSignIcon)
export const PulseIcon = icon(Activity01Icon)
export const QuestionIcon = icon(HelpCircleIcon)
export const RepeatIcon = icon(RepeatShape)
export const SignOutIcon = icon(Logout01Icon)
export const SparkleIcon = icon(SparklesIcon)
export const SquaresFourIcon = icon(DashboardSquare01Icon)
export const SunIcon = icon(Sun03Icon)
export const TargetIcon = icon(Target02Icon)
export const ThumbsUpIcon = icon(ThumbsShape)
export const TrashIcon = icon(Delete02Icon)
export const WarningCircleIcon = icon(AlertCircleIcon)
export const WarningIcon = icon(Alert02Icon)
export const WrenchIcon = icon(Wrench01Icon)
export const XIcon = icon(Cancel01Icon)
