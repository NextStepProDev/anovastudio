// The nightly dumps on the server are owner-only.
//
// They hold every client's record and sit unencrypted in /backups until rclone encrypts them on
// the way out. Under cron's default umask (022) every account on the box could read them. The
// script cannot be run in CI (it needs docker, rclone and a root-owned /backups), so this reads it:
// the umask has to come before the first directory or file is created, and the directories have to
// be closed too, because the uploads archive is written by a container with its own umask.
import { readFileSync } from 'node:fs'

const SCRIPT = new URL('../../deploy/anova-backup.sh', import.meta.url)
const lines = readFileSync(SCRIPT, 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => !line.startsWith('#'))

const problems = []
const umask = lines.indexOf('umask 077')
const firstMkdir = lines.findIndex((line) => line.startsWith('mkdir -p'))
if (umask < 0) problems.push('the backup script must set umask 077')
else if (firstMkdir < umask) problems.push('umask 077 must come before the first directory or file is created')
if (!lines.includes('chmod 700 /backups "$DB_DIR" "$FILES_DIR"')) {
  problems.push('the backup directories must be closed to other accounts (chmod 700)')
}

if (problems.length > 0) {
  console.error(`deploy/anova-backup.sh:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
console.log('deploy/anova-backup.sh: backups are owner-only')
