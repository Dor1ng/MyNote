import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import AdmZip from 'adm-zip'

export function createBackupArchive(options: {
  databasePath: string
  attachmentsRoot: string
  dataRoot: string
  destination: string
}): void {
  const zip = new AdmZip()
  if (existsSync(options.databasePath)) {
    zip.addLocalFile(options.databasePath, '', 'notes.db')
  }
  if (existsSync(options.attachmentsRoot)) {
    for (const fileName of readdirSync(options.attachmentsRoot)) {
      const fullPath = join(options.attachmentsRoot, fileName)
      if (statSync(fullPath).isFile()) zip.addLocalFile(fullPath, 'attachments', fileName)
    }
  }
  zip.addFile(
    'backup-manifest.json',
    Buffer.from(
      JSON.stringify(
        {
          app: '我的笔记',
          createdAt: new Date().toISOString(),
          dataRoot: options.dataRoot
        },
        null,
        2
      ),
      'utf8'
    )
  )
  zip.writeZip(options.destination)
}
