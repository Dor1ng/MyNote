import type { AppApi } from '../../shared/types'

declare global {
  interface Window {
    notesApi: AppApi
  }
}

export {}
