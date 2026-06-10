import { sidebarAccountInitials } from "@/lib/sidebarAccountInitials";

export function UserAvatar({
  userId,
  displayName,
  email,
  profilePictureUrl,
  className = "ui-avatar h-8 w-8 text-xs font-semibold",
  imageClassName = "h-full w-full rounded-full object-cover",
}: {
  userId: string;
  displayName: string | null;
  email: string;
  profilePictureUrl?: string | null;
  className?: string;
  imageClassName?: string;
}) {
  const src = profilePictureUrl ?? (userId ? `/api/users/${userId}/avatar` : null);
  const hasCustom = Boolean(profilePictureUrl);

  if (hasCustom && src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        className={`${className} overflow-hidden p-0 ${imageClassName}`}
      />
    );
  }

  return (
    <span className={className} aria-hidden>
      {sidebarAccountInitials(displayName, email)}
    </span>
  );
}
