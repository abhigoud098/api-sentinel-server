-- AlterTable
ALTER TABLE "monitor"
    ADD COLUMN "alerts_enabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "user_alert_setting" (
    "user_id" INTEGER NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "notify_on_down" BOOLEAN NOT NULL DEFAULT true,
    "notify_on_recovery" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_alert_setting_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "user_alert_setting_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "user"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- Backfill existing users so existing accounts keep alerts enabled
INSERT INTO "user_alert_setting" ("user_id", "updated_at")
SELECT "id", CURRENT_TIMESTAMP FROM "user"
ON CONFLICT ("user_id") DO NOTHING;
