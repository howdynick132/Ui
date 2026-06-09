export type AdminSettingsSaveResult = { ok: boolean; error?: string };

export type AdminSettingsSaveApi = {
  save: () => Promise<AdminSettingsSaveResult>;
};

export type RegisterAdminSettingsSave = (api: AdminSettingsSaveApi | null) => void;
