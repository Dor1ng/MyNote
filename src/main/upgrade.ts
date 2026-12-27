import { createHash } from 'node:crypto'
import {
  closeSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, readdirSync,
  renameSync, rmSync, statSync
} from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const UPGRADE_VERSION = 110

function digest(path: string): string {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  const file = openSync(path, 'r')
  try {
    let size: number
    while ((size = readSync(file, buffer)) > 0) hash.update(buffer.subarray(0, size))
    return hash.digest('hex')
  } finally {
    closeSync(file)
  }
}

function copyAttachments(source: string, destination: string): void {
  const stat = lstatSync(source, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isDirectory()) throw new Error(`附件目录无效：${source}`)
  mkdirSync(destination)
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const original = join(source, entry.name)
    const copy = join(destination, entry.name)
    if (entry.isDirectory()) {
      copyAttachments(original, copy)
    } else if (entry.isFile()) {
      copyFileSync(original, copy)
      if (digest(original) !== digest(copy)) throw new Error(`附件校验失败：${entry.name}`)
    } else {
      throw new Error(`附件包含无法备份的链接或特殊文件：${entry.name}`)
    }
  }
}

function verifySnapshot(folder: string): void {
  const snapshot = new DatabaseSync(join(folder, 'notes.db'), { readOnly: true })
  try {
    if (snapshot.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') {
      throw new Error('数据库完整性校验失败')
    }
    if (snapshot.prepare('PRAGMA foreign_key_check').get()) throw new Error('数据库关联校验失败')
    const prefix = resolve(folder, 'attachments') + sep
    for (const row of snapshot.prepare('SELECT relative_path, size_bytes FROM attachments').iterate()) {
      const path = resolve(folder, String(row.relative_path))
      if (!path.startsWith(prefix) || statSync(path, { throwIfNoEntry: false })?.size !== row.size_bytes) {
        throw new Error(`附件丢失或大小异常：${row.relative_path}`)
      }
    }
  } finally {
    snapshot.close()
  }
}

export function prepareUpgrade(root: string): void {
  const file = join(root, 'notes.db')
  try {
    if (!statSync(file, { throwIfNoEntry: false })) return
    const source = new DatabaseSync(file, { readOnly: true })
    try {
      if (Number(source.prepare('PRAGMA user_version').get()?.user_version) >= UPGRADE_VERSION) return
      const backups = join(root, 'backups')
      mkdirSync(backups, { recursive: true })
      const stage = mkdtempSync(join(backups, '.pending-'))
      try {
        // SQLite reads the committed WAL frames even if another connection is still open.
        source.prepare('VACUUM INTO ?').run(join(stage, 'notes.db'))
        copyAttachments(join(root, 'attachments'), join(stage, 'attachments'))
        verifySnapshot(stage)
        renameSync(stage, join(backups, `before-1.1.0-${Date.now()}-${stage.slice(-6)}`))
      } catch (error) {
        rmSync(stage, { recursive: true, force: true })
        throw error
      }
    } finally {
      source.close()
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`升级前备份失败，请检查数据目录和可用空间后重试。\n${reason}`, { cause: error })
  }
}
