// The backend explains a rejected change as JSON text; show just the messages.
export function friendly(error) {
  try {
    const items = JSON.parse(error.message)
    if (Array.isArray(items)) return items.map((i) => i.msg.replace(/^Value error, /, '')).join('; ')
  } catch {
    /* not JSON: use as is */
  }
  return error.message
}
