-- CreateTable
CREATE TABLE "ErrorSession" (
    "error_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "first_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ErrorSession_pkey" PRIMARY KEY ("error_id","session_id")
);

-- CreateIndex
CREATE INDEX "ErrorSession_last_seen_at_idx" ON "ErrorSession"("last_seen_at");

-- AddForeignKey
ALTER TABLE "ErrorSession" ADD CONSTRAINT "ErrorSession_error_id_fkey" FOREIGN KEY ("error_id") REFERENCES "Error"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: every existing error was seen by at least the session that created it.
INSERT INTO "ErrorSession" ("error_id", "session_id", "first_seen_at", "last_seen_at")
SELECT "id", "session_id", "created_at", "created_at" FROM "Error"
ON CONFLICT DO NOTHING;
