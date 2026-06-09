"use client";

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`ui-skeleton ${className}`} aria-hidden />;
}

export function SidebarChatSkeleton() {
  return (
    <div className="sidebar-chat-list py-2" aria-label="Loading chats">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} style={{ paddingInline: "var(--sidebar-item-inset)" }}>
          <Skeleton className={`h-[36px] rounded-lg ${i % 2 === 0 ? "w-[92%]" : "w-[72%]"}`} />
        </div>
      ))}
    </div>
  );
}

export function ProjectCardSkeleton() {
  return (
    <div className="rounded-xl border border-[var(--sidebar-border)] p-5">
      <Skeleton className="mb-3 h-5 w-2/5" />
      <Skeleton className="mb-2 h-4 w-full" />
      <Skeleton className="h-4 w-3/5" />
    </div>
  );
}

export function ProjectDetailSkeleton() {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 lg:px-6">
      <Skeleton className="h-10 w-1/2 max-w-md" />
      <Skeleton className="h-4 w-2/3 max-w-lg" />
      <Skeleton className="h-32 w-full rounded-2xl" />
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    </div>
  );
}
