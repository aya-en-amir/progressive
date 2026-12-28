// Preview mode: the app runs on made-up sample data held in the browser tab.
// While it is on, api() never touches the network or the login (see api.js).
import { createDemoBackend } from './demoBackend.js'

let backend = null

export const isDemo = () => backend !== null
export const startDemo = (now = new Date()) => {
  backend = createDemoBackend(now) // fresh sample data every time
}
export const stopDemo = () => {
  backend = null
}
export const demoRequest = (path, options) => backend.request(path, options)
