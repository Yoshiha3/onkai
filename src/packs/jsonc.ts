/**
 * Scans JSON text while preserving quoted string literals (and escape sequences) verbatim,
 * delegating characters outside strings to `onOutsideChar` which returns the next index.
 */
function transformOutsideStrings(
  raw: string,
  onOutsideChar: (raw: string, index: number, emit: (chunk: string) => void) => number
): string {
  const parts: string[] = []
  const emit = (chunk: string): void => {
    parts.push(chunk)
  }

  let inString = false
  let i = 0
  while (i < raw.length) {
    const ch = raw[i]
    if (inString) {
      if (ch === '\\' && i + 1 < raw.length) {
        parts.push(ch, raw[i + 1])
        i += 2
        continue
      }
      if (ch === '"') {
        inString = false
      }
      parts.push(ch)
      i++
      continue
    }

    if (ch === '"') {
      inString = true
      parts.push(ch)
      i++
      continue
    }

    i = onOutsideChar(raw, i, emit)
  }

  return parts.join('')
}

/**
 * Strips line (`//`) and block (`/* ... *\/`) comments as well as trailing commas
 * outside JSON string literals so resource pack JSON files can include inline
 * documentation and commented-out examples.
 */
export function stripJsoncComments(raw: string): string {
  return transformOutsideStrings(raw, (text, i, emit) => {
    const ch = text[i]
    if (ch === '/' && text[i + 1] === '/') {
      let next = i + 2
      while (next < text.length && text[next] !== '\n') {
        next++
      }
      return next
    }
    if (ch === '/' && text[i + 1] === '*') {
      let next = i + 2
      while (next < text.length && !(text[next] === '*' && text[next + 1] === '/')) {
        next++
      }
      return Math.min(text.length, next + 2)
    }
    emit(ch)
    return i + 1
  })
}

function stripTrailingCommas(raw: string): string {
  return transformOutsideStrings(raw, (text, i, emit) => {
    const ch = text[i]
    if (ch === ',') {
      let j = i + 1
      while (j < text.length && /\s/.test(text[j])) {
        j++
      }
      if (text[j] === '}' || text[j] === ']') {
        return i + 1
      }
    }
    emit(ch)
    return i + 1
  })
}

export function parseJsonc<T>(raw: string): T {
  const withoutBom = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
  const cleaned = stripTrailingCommas(stripJsoncComments(withoutBom))
  return JSON.parse(cleaned) as T
}
