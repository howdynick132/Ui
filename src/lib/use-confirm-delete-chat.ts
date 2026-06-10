"use client";

import { useCallback } from "react";
import { useUserSettingsContext } from "@/contexts/user-settings-context";

export function useConfirmDeleteChat() {
  const ctx = useUserSettingsContext();
  const confirmBeforeDelete = ctx?.settings?.confirmBeforeDeleteChats !== false;

  const runDelete = useCallback(
    async (deleteFn: () => void | Promise<void>, onNeedConfirm: () => void) => {
      if (confirmBeforeDelete) {
        onNeedConfirm();
        return;
      }
      await deleteFn();
    },
    [confirmBeforeDelete]
  );

  return { confirmBeforeDelete, runDelete };
}
