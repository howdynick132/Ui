"use client";

import { useCallback, useEffect, useState } from "react";
import { UserAvatar } from "@/components/UserAvatar";
import { ConfirmModal } from "@/components/UiModal";
import { normalizeLoginIdentifier } from "@/lib/login-identifier";

function ModalCloseXIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M18 6L6 18M6 6l12 12"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function EditPencilIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12 20h9" strokeLinecap="round" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type UserRow = {
  id: string;
  email: string;
  displayName: string | null;
  profilePictureUrl?: string | null;
  isAdmin: boolean;
  createdAt: string;
  loginBlocked?: boolean;
  /** ISO time when account-side login cooldown ends; used to hide the badge without refetching. */
  loginBlockedUntil?: string | null;
};

function accountLoginBadgeVisible(u: UserRow): boolean {
  if (!u.loginBlocked) return false;
  const until = u.loginBlockedUntil;
  if (!until) return true;
  return Date.now() < new Date(until).getTime();
}

type LoginThrottleDetail = {
  accountKey: string;
  accountFailureCount: number;
  accountUnlockAt: string | null;
  accountBlocked: boolean;
  ips: Array<{
    ip: string;
    failureCount: number;
    unlockAt: string | null;
    blocked: boolean;
  }>;
};

export function AdminUsersTable() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<UserRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editIsAdmin, setEditIsAdmin] = useState(false);
  const [userPendingDelete, setUserPendingDelete] = useState<UserRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addEmail, setAddEmail] = useState("");
  const [addDisplayName, setAddDisplayName] = useState("");
  const [addPassword, setAddPassword] = useState("");
  const [addConfirmPassword, setAddConfirmPassword] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [addLoading, setAddLoading] = useState(false);
  const [throttleUser, setThrottleUser] = useState<UserRow | null>(null);
  const [throttleDetail, setThrottleDetail] = useState<LoginThrottleDetail | null>(null);
  const [throttleLoading, setThrottleLoading] = useState(false);
  const [throttleActionLoading, setThrottleActionLoading] = useState(false);
  const [throttleError, setThrottleError] = useState<string | null>(null);
  const [loginBlockClock, setLoginBlockClock] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/users");
      const d = (await r.json()) as { users?: UserRow[]; selfId?: string };
      if (!r.ok) {
        setError("Failed to load users");
        return;
      }
      setUsers(d.users ?? []);
      if (d.selfId) setSelfId(d.selfId);
      setError(null);
    } catch {
      setError("Network error");
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  /** Re-render when the soonest account cooldown ends so the "Login blocked" badge disappears. */
  useEffect(() => {
    const deadlines = users
      .filter((u) => u.loginBlocked && u.loginBlockedUntil)
      .map((u) => new Date(u.loginBlockedUntil!).getTime())
      .filter((t) => t > Date.now());
    if (deadlines.length === 0) return;
    const next = Math.min(...deadlines);
    const delay = Math.max(50, next - Date.now() + 50);
    const id = window.setTimeout(() => setLoginBlockClock((c) => c + 1), delay);
    return () => window.clearTimeout(id);
  }, [users, loginBlockClock]);

  useEffect(() => {
    if (!throttleUser) {
      setThrottleDetail(null);
      setThrottleError(null);
      return;
    }
    let cancelled = false;
    setThrottleLoading(true);
    setThrottleError(null);
    void (async () => {
      try {
        const r = await fetch(
          `/api/admin/login-throttle?userId=${encodeURIComponent(throttleUser.id)}`
        );
        const d = (await r.json()) as LoginThrottleDetail & { error?: string };
        if (cancelled) return;
        if (!r.ok) {
          setThrottleError(d.error ?? "Could not load throttle state");
          setThrottleDetail(null);
          return;
        }
        setThrottleDetail(d);
      } catch {
        if (!cancelled) setThrottleError("Network error");
      } finally {
        if (!cancelled) setThrottleLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [throttleUser]);

  async function postThrottleUnblock(body: { scope: "account" | "ips"; ips?: string[] }) {
    if (!throttleUser) return;
    setThrottleActionLoading(true);
    setThrottleError(null);
    try {
      const r = await fetch("/api/admin/login-throttle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: throttleUser.id, ...body }),
      });
      const d = (await r.json()) as { ok?: boolean; detail?: LoginThrottleDetail; error?: string };
      if (!r.ok) {
        setThrottleError(d.error ?? "Unblock failed");
        return;
      }
      if (d.detail) setThrottleDetail(d.detail);
      await load();
    } catch {
      setThrottleError("Network error");
    } finally {
      setThrottleActionLoading(false);
    }
  }

  const filtered = users.filter((u) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      u.email.toLowerCase().includes(q) ||
      (u.displayName ?? "").toLowerCase().includes(q)
    );
  });

  function accountDisplayLabel(u: UserRow) {
    return u.displayName?.trim() || u.email;
  }

  async function patchUser(userId: string, body: Record<string, unknown>) {
    const r = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...body }),
    });
    const d = (await r.json()) as { users?: UserRow[]; selfId?: string; error?: string };
    if (!r.ok) {
      setError(d.error ?? "Update failed");
      return;
    }
    setUsers(d.users ?? []);
    if (d.selfId) setSelfId(d.selfId);
    setError(null);
  }

  function openEdit(u: UserRow) {
    setEdit(u);
    setEditName(u.displayName ?? "");
    setEditEmail(u.email);
    setEditIsAdmin(u.isAdmin);
  }

  async function saveEdit() {
    if (!edit) return;
    const body: Record<string, unknown> = {
      displayName: editName.trim() || null,
      email: normalizeLoginIdentifier(editEmail),
    };
    if (editIsAdmin !== edit.isAdmin) {
      body.isAdmin = editIsAdmin;
    }
    await patchUser(edit.id, body);
    setEdit(null);
  }

  function openAddUser() {
    setAddEmail("");
    setAddDisplayName("");
    setAddPassword("");
    setAddConfirmPassword("");
    setAddError(null);
    setAddOpen(true);
  }

  async function submitAddUser() {
    setAddError(null);
    if (addPassword.length < 8) {
      setAddError("Password must be at least 8 characters");
      return;
    }
    if (addPassword !== addConfirmPassword) {
      setAddError("Passwords do not match");
      return;
    }
    setAddLoading(true);
    try {
      const r = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizeLoginIdentifier(addEmail),
          password: addPassword,
          displayName: addDisplayName.trim() || undefined,
        }),
      });
      const d = (await r.json()) as { users?: UserRow[]; selfId?: string; error?: string };
      if (!r.ok) {
        setAddError(d.error ?? "Could not create user");
        return;
      }
      setUsers(d.users ?? []);
      if (d.selfId) setSelfId(d.selfId);
      setError(null);
      setAddOpen(false);
    } catch {
      setAddError("Network error");
    } finally {
      setAddLoading(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col px-4 py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-[var(--foreground)]">
          Users <span className="text-[var(--muted)]">{users.length}</span>
        </h1>
        <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 sm:w-auto sm:flex-1">
          <button
            type="button"
            onClick={() => openAddUser()}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--surface-hover)] px-4 py-2 text-sm font-medium text-[var(--foreground)] ring-1 ring-[var(--sidebar-border)] transition hover:bg-[var(--surface)]"
            aria-label="Add user"
          >
            <svg
              className="h-5 w-5 shrink-0 text-[var(--foreground)]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden
            >
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            <span>Add user</span>
          </button>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="min-h-[44px] w-full min-w-0 flex-1 rounded-full border border-[var(--sidebar-border)] bg-[var(--background)] px-4 py-2 text-sm outline-none sm:max-w-xs sm:flex-initial"
          />
        </div>
      </div>

      {error ? <p className="mb-2 text-sm text-[var(--error-fg)]">{error}</p> : null}

      <div className="min-h-0 flex-1 overflow-y-auto md:hidden">
        <div className="grid gap-2 pb-2">
          {filtered.length === 0 ? (
            <p className="ui-panel-card px-4 py-8 text-center text-sm text-[var(--muted)]">
              No users match.
            </p>
          ) : (
            filtered.map((u) => (
              <article key={u.id} className="ui-panel-card p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-start gap-3">
                      <UserAvatar
                        userId={u.id}
                        email={u.email}
                        displayName={u.displayName}
                        profilePictureUrl={u.profilePictureUrl}
                        className="ui-avatar h-10 w-10 shrink-0 text-sm font-semibold"
                      />
                      <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          u.isAdmin
                            ? "bg-[var(--foreground)] text-[var(--background)]"
                            : "bg-[var(--surface)] text-[var(--muted)] ring-1 ring-[var(--sidebar-border)]"
                        }`}
                      >
                        {u.isAdmin ? "Admin" : "User"}
                      </span>
                      {accountLoginBadgeVisible(u) ? (
                        <button
                          type="button"
                          onClick={() => setThrottleUser(u)}
                          className="inline-flex shrink-0 items-center rounded-full bg-[var(--destructive-bg)] px-2 py-0.5 text-[11px] font-bold uppercase text-[var(--error-fg)] ring-1 ring-[var(--destructive)]/35"
                        >
                          Login blocked
                        </button>
                      ) : null}
                    </div>
                    <h2 className="mt-2 truncate text-sm font-semibold text-[var(--foreground)]">
                      {accountDisplayLabel(u)}
                    </h2>
                    <p className="mt-0.5 break-all text-xs text-[var(--muted)]">{u.email}</p>
                    <p className="mt-2 text-xs text-[var(--muted)]">
                      Created {new Date(u.createdAt).toLocaleDateString()}
                    </p>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEdit(u)}
                    className="ui-icon-button h-10 w-10"
                    aria-label={`Edit ${accountDisplayLabel(u)}`}
                  >
                    <EditPencilIcon />
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      </div>

      <div className="hidden min-h-0 flex-1 overflow-auto rounded-lg border border-[var(--sidebar-border)] md:block">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--sidebar-border)] text-xs uppercase text-[var(--muted)]">
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Display name</th>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">Created</th>
              <th className="px-4 py-3 font-medium" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((u) => (
              <tr key={u.id} className="border-b border-[var(--sidebar-border)]/80 hover:bg-[var(--surface-hover)]/50">
                <td className="px-4 py-3">
                  <span
                    className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${
                      u.isAdmin
                        ? "bg-[var(--foreground)] text-[var(--background)]"
                        : "bg-[var(--surface)] text-[var(--muted)] ring-1 ring-[var(--sidebar-border)]"
                    }`}
                  >
                    {u.isAdmin ? "ADMIN" : "USER"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <UserAvatar
                      userId={u.id}
                      email={u.email}
                      displayName={u.displayName}
                      profilePictureUrl={u.profilePictureUrl}
                      className="ui-avatar h-8 w-8 shrink-0 text-xs font-semibold"
                    />
                    <span className="min-w-0 font-medium text-[var(--foreground)]">{accountDisplayLabel(u)}</span>
                    {accountLoginBadgeVisible(u) ? (
                      <button
                        type="button"
                        onClick={() => setThrottleUser(u)}
                        className="inline-flex shrink-0 items-center rounded-full bg-[var(--destructive-bg)] px-2 py-0.5 text-[11px] font-bold uppercase text-[var(--error-fg)] ring-1 ring-[var(--destructive)]/35 transition hover:bg-[var(--destructive-bg)]"
                      >
                        Login blocked
                      </button>
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-3 break-all text-[var(--muted)]">{u.email}</td>
                <td className="px-4 py-3 text-[var(--muted)]">
                  {new Date(u.createdAt).toLocaleDateString()}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => openEdit(u)}
                    className="ui-icon-button h-9 w-9"
                    aria-label={`Edit ${accountDisplayLabel(u)}`}
                  >
                    <EditPencilIcon />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {addOpen ? (
        <div
          className="fixed inset-0 z-[var(--z-admin-modal)] flex items-center justify-center bg-[var(--overlay)] p-4"
          role="presentation"
          onClick={() => !addLoading && setAddOpen(false)}
        >
          <div
            className="settings-modal-shell w-full max-w-md p-6 shadow-xl sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-2xl font-semibold text-[var(--foreground)]">Create account</h2>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Add a new user on this instance. They can sign in from the login page with these credentials.
            </p>
            <form
              className="mt-8 flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submitAddUser();
              }}
            >
              <label className="block">
                <span className="text-xs font-medium uppercase text-[var(--muted)]">
                  User
                </span>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  value={addEmail}
                  onChange={(e) => setAddEmail(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium uppercase text-[var(--muted)]">
                  Display name (optional)
                </span>
                <input
                  type="text"
                  autoComplete="off"
                  value={addDisplayName}
                  onChange={(e) => setAddDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium uppercase text-[var(--muted)]">
                  Password
                </span>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={addPassword}
                  onChange={(e) => setAddPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                />
                <span className="mt-1 block text-xs text-[var(--muted)]">At least 8 characters</span>
              </label>
              <label className="block">
                <span className="text-xs font-medium uppercase text-[var(--muted)]">
                  Confirm password
                </span>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={addConfirmPassword}
                  onChange={(e) => setAddConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                />
              </label>
              {addError ? <p className="text-sm text-[var(--error-fg)]">{addError}</p> : null}
              <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={addLoading}
                  onClick={() => setAddOpen(false)}
                  className="rounded-xl border border-[var(--sidebar-border)] bg-[var(--surface-hover)] px-4 py-3 text-sm font-medium text-[var(--foreground)] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addLoading}
                  className="rounded-xl border border-[var(--sidebar-border)] bg-[var(--foreground)] px-4 py-3 text-sm font-medium text-[var(--background)] transition hover:bg-[var(--accent-muted)] disabled:opacity-50"
                >
                  {addLoading ? "Creating account…" : "Create account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {edit ? (
        <div
          className="fixed inset-0 z-[var(--z-admin-modal)] flex items-center justify-center bg-[var(--overlay)] p-4"
          role="presentation"
          onClick={() => setEdit(null)}
        >
          <div
            className="settings-modal-shell w-full max-w-md p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold text-[var(--foreground)]">Edit user</h2>
            <label className="mt-4 block text-xs text-[var(--muted)]">Display name</label>
            <input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2 text-sm"
            />
            <label className="mt-3 block text-xs text-[var(--muted)]">User</label>
            <input
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)] px-3 py-2 text-sm"
            />
            <label className="mt-4 block text-xs font-medium text-[var(--muted)]" htmlFor="edit-user-role">
              Role
            </label>
            <div className="relative mt-1">
              <select
                id="edit-user-role"
                value={editIsAdmin ? "admin" : "user"}
                onChange={(e) => setEditIsAdmin(e.target.value === "admin")}
                className="w-full cursor-pointer appearance-none rounded-lg bg-[var(--card-muted)] py-2.5 pl-3 pr-10 text-sm text-[var(--foreground)] outline-none ring-1 ring-[var(--sidebar-border)] transition hover:ring-[var(--muted)] focus:ring-2 focus:ring-[var(--foreground)]/30"
              >
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
              <span
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                aria-hidden
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </div>
            <div className="mt-6 flex flex-col gap-4 border-t border-[var(--sidebar-border)] pt-5 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={
                  edit.id === selfId ||
                  (edit.isAdmin && users.filter((u) => u.isAdmin).length <= 1)
                }
                title={
                  edit.id === selfId
                    ? "You cannot delete your own account while signed in."
                    : edit.isAdmin && users.filter((u) => u.isAdmin).length <= 1
                      ? "Cannot delete the only admin account."
                      : undefined
                }
                onClick={() => setUserPendingDelete(edit)}
                className="w-fit self-start rounded-full bg-[var(--destructive)] px-4 py-2 text-sm font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40 sm:self-auto"
              >
                Delete user
              </button>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEdit(null)}
                  className="rounded-full bg-[var(--surface-hover)] px-4 py-2 text-sm ring-1 ring-[var(--sidebar-border)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void saveEdit()}
                  className="rounded-full bg-[var(--foreground)] px-4 py-2 text-sm font-semibold text-[var(--background)]"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {throttleUser ? (
        <div
          className="fixed inset-0 z-[var(--z-admin-modal)] flex items-center justify-center bg-[var(--overlay)] p-4"
          role="presentation"
          onClick={() => !throttleActionLoading && setThrottleUser(null)}
        >
          <div
            className="settings-modal-shell max-h-[min(90dvh,640px)] w-full max-w-lg overflow-y-auto p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal
            aria-labelledby="login-throttle-title"
          >
            <div className="flex shrink-0 items-start justify-between gap-3">
              <div className="min-w-0 flex-1 pr-1">
                <h2 id="login-throttle-title" className="text-lg font-semibold text-[var(--foreground)]">
                  Sign-in throttle
                </h2>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {accountDisplayLabel(throttleUser)} · {throttleUser.email}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={throttleActionLoading}
                onClick={() => setThrottleUser(null)}
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[var(--muted)] outline-none transition hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-40"
              >
                <ModalCloseXIcon />
              </button>
            </div>
            {throttleLoading ? (
              <p className="mt-6 text-sm text-[var(--muted)]">Loading…</p>
            ) : throttleError ? (
              <p className="mt-6 text-sm text-[var(--error-fg)]">{throttleError}</p>
            ) : throttleDetail ? (
              <div className="mt-6 space-y-5 text-sm">
                <p className="text-xs leading-relaxed text-[var(--muted)]">
                  {(() => {
                    const ipBlocked = throttleDetail.ips.some((i) => i.blocked);
                    if (throttleDetail.accountBlocked && ipBlocked) {
                      return "Why sign-in is slowed: both this account (user name) and at least one IP address have too many recent failures—the stricter limit applies.";
                    }
                    if (throttleDetail.accountBlocked) {
                      return "Why sign-in is slowed: too many failed attempts for this user name in the last 15 minutes.";
                    }
                    if (ipBlocked) {
                      return "Why sign-in is slowed: too many failed attempts from an IP address used with this account (the IP limit can affect other users on the same network).";
                    }
                    return "There is no active cooldown for this account right now. You can still clear stored failures below.";
                  })()}
                </p>
                <section className="rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)]/40 p-4">
                  <h3 className="text-xs font-bold uppercase text-[var(--muted)]">User name (account)</h3>
                  <p className="mt-2 text-[var(--foreground)]">
                    Failed attempts in the last 15 minutes:{" "}
                    <span className="font-semibold">{throttleDetail.accountFailureCount}</span>
                  </p>
                  {throttleDetail.accountUnlockAt ? (
                    <p className="mt-1 text-[var(--muted)]">
                      Cooldown applies until:{" "}
                      <span className="text-[var(--foreground)]">
                        {new Date(throttleDetail.accountUnlockAt).toLocaleString()}
                      </span>
                      {throttleDetail.accountBlocked ? (
                        <span className="ml-1 font-medium text-[var(--error-fg)]">(active)</span>
                      ) : null}
                    </p>
                  ) : (
                    <p className="mt-1 text-[var(--muted)]">No account-based cooldown right now.</p>
                  )}
                  <button
                    type="button"
                    disabled={throttleActionLoading}
                    onClick={() => void postThrottleUnblock({ scope: "account" })}
                    className="mt-3 rounded-lg border border-[var(--sidebar-border)] bg-[var(--panel)] px-3 py-2 text-xs font-semibold text-[var(--foreground)] transition hover:bg-[var(--surface-hover)] disabled:opacity-40"
                  >
                    Clear account failures
                  </button>
                </section>

                <section className="rounded-xl border border-[var(--sidebar-border)] bg-[var(--background)]/40 p-4">
                  <h3 className="text-xs font-bold uppercase text-[var(--muted)]">IP address</h3>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
                    Failures are also tracked per IP (worst of account vs IP applies at login). Clearing an IP removes
                    throttle data for that address for everyone on this server.
                  </p>
                  {throttleDetail.ips.length === 0 ? (
                    <p className="mt-3 text-sm text-[var(--muted)]">
                      No IP addresses recorded for this user in the window.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-3 text-sm">
                      {throttleDetail.ips.map((row) => (
                        <li
                          key={row.ip}
                          className="rounded-lg border border-[var(--sidebar-border)]/80 bg-[var(--surface)]/80 p-4"
                        >
                          <div className="font-mono text-sm font-semibold text-[var(--foreground)]">{row.ip}</div>
                          <p className="mt-2 text-[var(--foreground)]">
                            Failed attempts in the last 15 minutes:{" "}
                            <span className="font-semibold">{row.failureCount}</span>
                          </p>
                          {row.unlockAt ? (
                            <p className="mt-1 text-[var(--muted)]">
                              Cooldown applies until:{" "}
                              <span className="text-[var(--foreground)]">
                                {new Date(row.unlockAt).toLocaleString()}
                              </span>
                              {row.blocked ? (
                                <span className="ml-1 font-medium text-[var(--error-fg)]">(active)</span>
                              ) : null}
                            </p>
                          ) : null}
                          <button
                            type="button"
                            disabled={throttleActionLoading}
                            onClick={() => void postThrottleUnblock({ scope: "ips", ips: [row.ip] })}
                            className="mt-3 rounded-lg border border-[var(--sidebar-border)] bg-[var(--panel)] px-3 py-2 text-xs font-semibold text-[var(--foreground)] transition hover:bg-[var(--surface-hover)] disabled:opacity-40"
                          >
                            Clear this IP
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <ConfirmModal
        open={userPendingDelete !== null}
        title="Delete user?"
        message={
          userPendingDelete
            ? `Are you sure you would like to delete this user? This will delete all user data.\n\n${accountDisplayLabel(userPendingDelete)} · ${userPendingDelete.email}`
            : ""
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        danger
        onCancel={() => setUserPendingDelete(null)}
        onConfirm={async () => {
          if (!userPendingDelete) return;
          const r = await fetch(
            `/api/admin/users?userId=${encodeURIComponent(userPendingDelete.id)}`,
            { method: "DELETE" }
          );
          const d = (await r.json()) as { users?: UserRow[]; selfId?: string; error?: string };
          if (!r.ok) {
            setError(d.error ?? "Delete failed");
            throw new Error(d.error ?? "Delete failed");
          }
          setUsers(d.users ?? []);
          if (d.selfId) setSelfId(d.selfId);
          setError(null);
          setEdit(null);
        }}
      />
    </div>
  );
}
