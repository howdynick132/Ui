export function RadixIcon({
  name,
  className = "h-[18px] w-[18px]",
}: {
  name: string;
  className?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/icons/radix/${name}.svg`}
      alt=""
      aria-hidden
      className={`shrink-0 opacity-90 dark:invert ${className}`}
    />
  );
}
