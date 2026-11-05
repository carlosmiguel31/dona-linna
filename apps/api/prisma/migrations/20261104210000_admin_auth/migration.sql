-- Rodada 01.B — administradores, sessões, limitação de login e auditoria
-- Parte 1: gerada pelo schema engine do Prisma 7.10.1 (commit d1b3f377) a partir de schema.prisma.

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('OWNER', 'MANAGER', 'VIEWER');

-- CreateEnum
CREATE TYPE "AdminStatus" AS ENUM ('active', 'disabled');

-- CreateEnum
CREATE TYPE "AdminAuditEvent" AS ENUM ('login_succeeded', 'login_failed', 'login_locked', 'logout', 'session_revoked', 'sessions_revoked', 'access_denied', 'csrf_rejected', 'admin_created', 'admin_role_changed', 'admin_status_changed');

-- CreateEnum
CREATE TYPE "AuditResult" AS ENUM ('success', 'failure', 'denied');

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" "AdminRole" NOT NULL,
    "status" "AdminStatus" NOT NULL DEFAULT 'active',
    "last_login_at" TIMESTAMPTZ(3),
    "password_changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_sessions" (
    "id" UUID NOT NULL,
    "admin_user_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_activity_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idle_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_reason" VARCHAR(40),
    "ip" VARCHAR(64),
    "user_agent" VARCHAR(255),

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_login_throttles" (
    "key_hash" VARCHAR(64) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "window_started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMPTZ(3),
    "lock_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_login_throttles_pkey" PRIMARY KEY ("key_hash")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL,
    "admin_user_id" UUID,
    "event" "AdminAuditEvent" NOT NULL,
    "result" "AuditResult" NOT NULL,
    "request_id" VARCHAR(64),
    "ip" VARCHAR(64),
    "user_agent" VARCHAR(255),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE INDEX "admin_users_role_status_idx" ON "admin_users"("role", "status");

-- CreateIndex
CREATE UNIQUE INDEX "admin_sessions_token_hash_key" ON "admin_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "admin_sessions_admin_user_id_revoked_at_idx" ON "admin_sessions"("admin_user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "admin_sessions_expires_at_idx" ON "admin_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_created_at_idx" ON "admin_audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_admin_user_id_created_at_idx" ON "admin_audit_logs"("admin_user_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_event_created_at_idx" ON "admin_audit_logs"("event", "created_at");

-- CreateIndex
CREATE INDEX "inventory_movements_actor_id_idx" ON "inventory_movements"("actor_id");

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- Parte 2: restrições de segurança que o schema Prisma não descreve.
-- Listadas em docs/DATABASE_DESIGN.md e docs/SECURITY.md.
-- =====================================================================

-- admin_users
ALTER TABLE "admin_users"
  ADD CONSTRAINT "admin_users_email_normalized_chk" CHECK ("email" = lower(btrim("email"))),
  ADD CONSTRAINT "admin_users_email_format_chk" CHECK ("email" ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  ADD CONSTRAINT "admin_users_name_not_blank_chk" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "admin_users_password_argon2id_chk" CHECK ("password_hash" LIKE '$argon2id$%');

-- Sempre deve existir ao menos um OWNER ativo (o primeiro administrador é OWNER,
-- e nenhuma alteração pode remover/desativar/rebaixar o último OWNER ativo).
CREATE FUNCTION "admin_users_require_active_owner"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "admin_users")
     AND NOT EXISTS (SELECT 1 FROM "admin_users" WHERE "role" = 'OWNER' AND "status" = 'active') THEN
    RAISE EXCEPTION 'admin_users: é obrigatório manter ao menos um OWNER ativo';
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER "admin_users_require_active_owner_trg"
  AFTER INSERT OR UPDATE OR DELETE ON "admin_users"
  FOR EACH STATEMENT EXECUTE FUNCTION "admin_users_require_active_owner"();

-- admin_sessions
ALTER TABLE "admin_sessions"
  ADD CONSTRAINT "admin_sessions_token_hash_format_chk" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "admin_sessions_expiry_after_creation_chk" CHECK ("expires_at" > "created_at"),
  ADD CONSTRAINT "admin_sessions_idle_within_absolute_chk" CHECK ("idle_expires_at" <= "expires_at"),
  ADD CONSTRAINT "admin_sessions_revocation_consistent_chk" CHECK (("revoked_at" IS NULL) = ("revoked_reason" IS NULL));

-- admin_login_throttles
ALTER TABLE "admin_login_throttles"
  ADD CONSTRAINT "admin_login_throttles_key_format_chk" CHECK ("key_hash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "admin_login_throttles_failures_chk" CHECK ("failures" >= 0),
  ADD CONSTRAINT "admin_login_throttles_lock_count_chk" CHECK ("lock_count" >= 0);

-- admin_audit_logs: metadados sempre objeto JSON; histórico somente inserção
ALTER TABLE "admin_audit_logs"
  ADD CONSTRAINT "admin_audit_logs_metadata_object_chk" CHECK (jsonb_typeof("metadata") = 'object');

CREATE FUNCTION "admin_audit_logs_block_changes"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs é somente inserção (% bloqueado)', TG_OP;
END;
$$;
CREATE TRIGGER "admin_audit_logs_immutable_trg"
  BEFORE UPDATE OR DELETE ON "admin_audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "admin_audit_logs_block_changes"();
