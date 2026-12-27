import { taskReminderTime, type Task } from '../shared/tasks'
import type { TaskStore } from './tasks'

interface ReminderAlert {
  once(event: 'show' | 'failed', listener: () => void): unknown
  show(): void
}

// Electron's show() requests delivery. The later "show" event confirms it.
export function createReminderPoller(tasks: TaskStore, createAlert: (task: Task) => ReminderAlert) {
  const sending = new Map<string, ReminderAlert>()
  let stopped = false

  function send(task: Task) {
    const key = task.id + ':' + task.date + 'T' + taskReminderTime(task)
    if (sending.has(key)) return
    const alert = createAlert(task)
    sending.set(key, alert)
    function finish(shown: boolean) {
      // A delayed event from an earlier attempt must not clear a newer one.
      if (sending.get(key) !== alert) return
      sending.delete(key)
      if (shown) {
        try { tasks.markNotified(task) }
        catch (error) { console.warn('保存待办提醒状态失败', error) }
      }
    }
    alert.once('show', () => finish(true))
    alert.once('failed', () => finish(false))
    try { alert.show() }
    catch (error) {
      finish(false)
      throw error
    }
  }

  return {
    check(now: Date) {
      if (stopped) return
      for (const task of tasks.due(now)) {
        try { send(task) }
        catch (error) { console.warn('待办提醒发送失败', error) }
      }
    },
    stop() {
      stopped = true
      sending.clear()
    }
  }
}
