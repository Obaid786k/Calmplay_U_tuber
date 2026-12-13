import { WaveIcon } from '@/components/icons';
import { cn } from '@/lib/cn';

const SIZES = {
  md: { box: 'h-8.5 w-8.5 rounded-[10px]', icon: 19, name: 'text-lg' },  // the top bar
  sm: { box: 'h-6.5 w-6.5 rounded-[8px]', icon: 15, name: 'text-[15px]' }, // cinema mode's corner
};

/**
 * The app's logo — the wave in a rounded primary-colour square, then the name. One component so it
 * looks the same everywhere (top bar, cinema mode); the colours come from the theme tokens.
 * @param {{ size?: 'md' | 'sm', className?: string, nameClassName?: string }} props
 */
export default function Logo({ size = 'md', className, nameClassName }) {
  const s = SIZES[size] ?? SIZES.md;
  return (
    <span className={cn('flex shrink-0 items-center gap-2.5', className)}>
      <span className={cn('flex shrink-0 items-center justify-center bg-primary text-on-primary', s.box)}>
        <WaveIcon size={s.icon} />
      </span>
      <span className={cn('font-bold tracking-[-0.01em] text-ink', s.name, nameClassName)}>Calmplay</span>
    </span>
  );
}
