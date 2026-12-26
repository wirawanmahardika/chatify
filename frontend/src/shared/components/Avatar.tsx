import { Users } from 'lucide-react'
import { getInitials } from '../utils/format'

interface AvatarProps {
  name: string
  src?: string | null
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  online?: boolean
  isGroup?: boolean
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'size-7 text-[11px]',
  sm: 'size-9 text-xs',
  md: 'size-11 text-sm',
  lg: 'size-14 text-base',
  xl: 'size-22 text-2xl',
}

const DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'size-2',
  sm: 'size-2.5',
  md: 'size-3',
  lg: 'size-3.5',
  xl: 'size-4',
}

const AVATAR_GRADIENTS = [
  'bg-linear-to-br from-teal-700 to-emerald-600 text-white',
  'bg-linear-to-br from-slate-700 to-slate-900 text-white',
  'bg-linear-to-br from-sky-700 to-blue-800 text-white',
  'bg-linear-to-br from-emerald-700 to-teal-900 text-white',
  'bg-linear-to-br from-amber-700 to-orange-800 text-white',
  'bg-linear-to-br from-cyan-700 to-slate-800 text-white',
  'bg-linear-to-br from-zinc-700 to-neutral-900 text-white',
]

function pickGradient(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length]
}

export function Avatar({ name, src, size = 'md', online, isGroup }: AvatarProps) {
  const sizeClass = SIZE_CLASSES[size]
  const dotClass = DOT_CLASSES[size]
  const gradientClass = isGroup
    ? 'bg-linear-to-br from-slate-800 via-teal-700 to-emerald-600 text-white'
    : pickGradient(name || 'Chatify')

  return (
    <div className="relative inline-flex shrink-0 select-none">
      {src ? (
        <img
          src={src}
          alt={name}
          className={`${sizeClass} rounded-full object-cover shadow-xs ring-2 ring-base-100`}
          loading="lazy"
        />
      ) : (
        <div
          className={`${sizeClass} ${gradientClass} flex items-center justify-center rounded-full font-bold tracking-tight shadow-xs ring-2 ring-base-100/80`}
        >
          {isGroup && size !== 'xs' ? (
            <span className="flex items-center justify-center">{getInitials(name)}</span>
          ) : (
            getInitials(name)
          )}
        </div>
      )}

      {isGroup && !src && size !== 'xs' && (
        <span
          className="absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full bg-base-100 text-primary shadow-xs ring-1 ring-base-300"
          aria-hidden="true"
        >
          <Users className="size-2.5" />
        </span>
      )}

      {online !== undefined && !isGroup && (
        <span
          className={`absolute right-0 bottom-0 ${dotClass} rounded-full ring-2 ring-base-100 ${
            online ? 'bg-success shadow-[0_0_0_1px_rgba(16,185,129,0.25)]' : 'bg-base-content/25'
          }`}
        />
      )}
    </div>
  )
}
