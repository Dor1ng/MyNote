export function groupByDate<T extends { noteDate: string }>(notes: T[], order: 'asc' | 'desc') {
  const groups = new Map<string, T[]>()
  for (const note of notes) {
    const group = groups.get(note.noteDate) ?? []
    group.push(note)
    groups.set(note.noteDate, group)
  }
  return [...groups.entries()].sort(([a], [b]) => order === 'asc' ? a.localeCompare(b) : b.localeCompare(a))
}
