import { getInitials } from '../utils/format'

interface AvatarProps {
  name: string
  src?: string | null
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  online?: boolean
  isGroup?: boolean
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'size-7 text-xs',
  sm: 'size-9 text-xs',
  md: 'size-11 text-sm',
  lg: 'size-14 text-base',
  xl: 'size-20 text-xl',
}

export function Avatar({ name, src, size = 'md', online, isGroup }: AvatarProps) {
  const sizeClass = SIZE_CLASSES[size]

  return (
    <div className="relative inline-flex shrink-0">
      {src ? (
        <img
          src={src}
          alt={name}
          className={`${sizeClass} rounded-full object-cover ring-1 ring-base-content/10`}
          loading="lazy"
        />
      ) : (
        <div
          className={`${sizeClass} flex items-center justify-center rounded-full font-semibold ${
            isGroup
              ? 'bg-secondary/15 text-secondary ring-1 ring-secondary/20'
              : 'bg-primary/15 text-primary ring-1 ring-primary/20'
          }`}
        >
          {getInitials(name)}
        </div>
      )}
      {online !== undefined && (
        <span
          className={`absolute right-0 bottom-0 size-2.5 rounded-full ring-2 ring-base-100 ${
            online ? 'bg-success' : 'bg-base-content/30'
          }`}
        />
      )}
    </div>
  )
}
