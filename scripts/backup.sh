#!/bin/sh
# Nightly backup (backup service of docker-compose.yml): a dump of the database and an
# archive of the uploaded files, deleted after 7 days. The dumps a deploy makes before the
# update (predeploy_*.dump) go after 30 days. Connection via PGHOST, PGUSER, PGPASSWORD
# and PGDATABASE.
set -eu

BACKUP_DIR="/backups"
FILES_DIR="/data/files"
RETENTION_DAYS=7
PREDEPLOY_RETENTION_DAYS=30
DATE=$(date +"%Y-%m-%d_%H-%M-%S")

log() {
  echo "[$(date +"%Y-%m-%d %H:%M:%S")] $1"
}

log "Sichere die Datenbank ..."
pg_dump --format=custom --file="$BACKUP_DIR/bazarpro_$DATE.dump"
log "Sichere die hochgeladenen Dateien ..."
tar -czf "$BACKUP_DIR/files_$DATE.tar.gz" -C "$FILES_DIR" .
log "Backup erfolgreich: bazarpro_$DATE.dump, files_$DATE.tar.gz"

find "$BACKUP_DIR" \( -name "bazarpro_*.dump" -o -name "files_*.tar.gz" \) -mtime +$RETENTION_DAYS -exec rm {} \;
log "Backups älter als $RETENTION_DAYS Tage gelöscht."
find "$BACKUP_DIR" -name "predeploy_*.dump" -mtime +$PREDEPLOY_RETENTION_DAYS -exec rm {} \;
log "Dumps von vor einem Deploy älter als $PREDEPLOY_RETENTION_DAYS Tage gelöscht."
