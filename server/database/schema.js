// Idempotent schema setup. Runs on every boot; each statement must be safe to repeat.
// ADD COLUMN IF NOT EXISTS requires MariaDB (compose.yml ships mariadb:11).
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS allowed_domains (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    domain     VARCHAR(255) NOT NULL UNIQUE,
    note       VARCHAR(500) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `ALTER TABLE allowed_domains
    ADD COLUMN IF NOT EXISTS api_key_hash CHAR(64) NULL,
    ADD COLUMN IF NOT EXISTS is_premium TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS storage_quota_bytes BIGINT NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS stored_objects (
    id         CHAR(36) PRIMARY KEY,
    domain_id  INT NOT NULL,
    object_key VARCHAR(512) NOT NULL,
    filename   VARCHAR(255) NOT NULL,
    mime       VARCHAR(100) NOT NULL,
    size_bytes BIGINT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_domain_object (domain_id, object_key),
    KEY idx_domain_created (domain_id, created_at),
    CONSTRAINT fk_stored_objects_domain FOREIGN KEY (domain_id)
      REFERENCES allowed_domains(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS storage_settings (
    id                   TINYINT PRIMARY KEY DEFAULT 1,
    account_id           VARCHAR(64)  NOT NULL,
    access_key_id        VARCHAR(128) NOT NULL,
    secret_key_encrypted TEXT         NOT NULL,
    bucket               VARCHAR(63)  NOT NULL,
    public_base_url      VARCHAR(255) NOT NULL,
    updated_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`,
]

export async function applySchema(db) {
  for (const statement of STATEMENTS) {
    await db.execute(statement)
  }
}
