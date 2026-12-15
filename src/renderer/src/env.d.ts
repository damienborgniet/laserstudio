/// <reference types="vite/client" />
import type { AtelierApi } from '@shared/api'

declare global {
  const __APP_VERSION__: string
  interface Window {
    atelier?: AtelierApi
  }
}
declare global {
  namespace JSX {
    type Element = import("react").JSX.Element
  }
}
export {}
