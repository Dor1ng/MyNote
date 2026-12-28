import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { CHANGELOG, CURRENT_VERSION } from '../src/shared/changelog'

it('shows the packaged release first and retains all prior releases', () => {
  const versions = CHANGELOG.map(entry => entry.version)
  expect(versions).toEqual(['1.1.01', '1.1.0', '1.0.2', '1.0.1', '1.0.0'])
  expect(CURRENT_VERSION).toBe('1.1.01')
  expect(CHANGELOG[0].date).toBe('2026-12-28')
  expect(JSON.parse(readFileSync('package.json', 'utf8')).version).toBe(CURRENT_VERSION.split('.').map(Number).join('.'))
  expect(CHANGELOG.filter(entry => entry.commit === '本次更新')).toEqual([CHANGELOG[0]])
})

it('keeps the dates and bullet points in Settings and CHANGELOG.md in sync', () => {
  const sections = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).slice(1)
  expect(sections.map(section => {
    const [heading, ...lines] = section.split(/\r?\n/)
    return { heading, changes: lines.filter(line => line.startsWith('- ')).map(line => line.slice(2)) }
  })).toEqual(CHANGELOG.map(({ version, date, changes }) => ({
    heading: `${version} - ${date}`, changes
  })))
})
