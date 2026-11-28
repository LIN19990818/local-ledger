// Executed inside the versioned migration transaction; business writes and dirty markers commit together.
export const SYNC_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS sync_meta (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1), ledgerId TEXT NOT NULL, deviceId TEXT NOT NULL,
  generationId TEXT, serverId TEXT, changeSeq INTEGER NOT NULL DEFAULT 1, ackSeq INTEGER NOT NULL DEFAULT 0,
  nextRevision INTEGER NOT NULL DEFAULT 1, lastRevision INTEGER NOT NULL DEFAULT 0,
  lastPayloadHash TEXT, lastSuccessAt INTEGER, initialized INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sync_pending (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1), snapshotId TEXT NOT NULL UNIQUE,
  revision INTEGER NOT NULL, capturedChangeSeq INTEGER NOT NULL, payloadHash TEXT NOT NULL, payloadJson TEXT NOT NULL
);
${['transactions','categories','budgets'].flatMap(table => ['INSERT','UPDATE','DELETE'].map(op => `
CREATE TRIGGER IF NOT EXISTS sync_${table}_${op.toLowerCase()} AFTER ${op} ON ${table}
BEGIN UPDATE sync_meta SET changeSeq = changeSeq + 1 WHERE singleton = 1; END;`)).join('\n')}
`;

// IDs carry no credentials. SQLite randomblob avoids a weak security/token substitute and survives restart.
export const SYNC_IDENTITY_SQL = `INSERT OR IGNORE INTO sync_meta(singleton,ledgerId,deviceId)
VALUES(1, lower(hex(randomblob(16))), lower(hex(randomblob(16))));`;

// Repaired on every startup independently of the historical user_version.
export const ACCOUNT_SYNC_SQL=`
CREATE TRIGGER IF NOT EXISTS sync_accounts_insert AFTER INSERT ON accounts
BEGIN UPDATE sync_meta SET changeSeq=changeSeq+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS sync_accounts_delete AFTER DELETE ON accounts
BEGIN UPDATE sync_meta SET changeSeq=changeSeq+1 WHERE singleton=1; END;
CREATE TRIGGER IF NOT EXISTS sync_accounts_update AFTER UPDATE OF balance,name ON accounts
WHEN OLD.balance IS NOT NEW.balance OR OLD.name IS NOT NEW.name
BEGIN UPDATE sync_meta SET changeSeq=changeSeq+1 WHERE singleton=1; END;
`;
