/**
 * Strips line (`//`) and block (`/* ... *\/`) comments as well as trailing commas
 * outside JSON string literals so resource pack JSON files can include inline
 * documentation and commented-out examples.
 */
export function stripJsoncComments(raw: string): string {
  let out = ''
  let inString = false
  let i = 0

  while (i < raw.length) {
    const ch = raw[i]

    if (inString) {
      if (ch === '\\' && i + 1 < raw.length) {
        out += ch + raw[i + 1]
        i += 2
        continue
      }
      if (ch === '"') {
        inString = false
      }
      out += ch
      i++
      continue
    }

    if (ch === '"') {
      inString = true
      out += ch
      i++
      continue
    }

    if (ch === '/' && raw[i + 1] === '/') {
      i += 2
      while (i < raw.length && raw[i] !== '\n') {
        i++
      }
      continue
    }

    if (ch === '/' && raw[i + 1] === '*') {
      i += 2
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) {
        i++
      }
      i = Math.min(raw.length, i + 2)
      continue
    }

    out += ch
    i++
  }

  return out
}

function stripTrailingCommas(raw: string): string {
  let out = ''
  let inString = false
  let i = 0

  while (i < raw.length) {
    const ch = raw[i]

    if (inString) {
      if (ch === '\\' && i + 1 < raw.length) {
        out += ch + raw[i + 1]
        i += 2
        continue
      }
      if (ch === '"') {
        inString = false
      }
      out += ch
      i++
      continue
    }

    if (ch === '"') {
      inString = true
      out += ch
      i++
      continue
    }

    if (ch === ',') {
      let j = i + 1
      while (j < raw.length && /\s/.test(raw[j])) {
        j++
      }
      if (raw[j] === '}' || raw[j] === ']') {
        i++
        continue
      }
    }

    out += ch
    i++
  }

  return out
}

export function parseJsonc<T>(raw: string): T {
  const cleaned = stripTrailingCommas(stripJsoncComments(raw))
  return JSON.parse(cleaned) as T
}
