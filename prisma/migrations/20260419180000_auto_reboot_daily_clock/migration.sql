-- autoRebootHours is now clock hour 0–23 (daily reboot). Legacy rows used 1–168 as an interval.
UPDATE "AppConfig" SET "autoRebootHours" = 3 WHERE "autoRebootHours" > 23;
