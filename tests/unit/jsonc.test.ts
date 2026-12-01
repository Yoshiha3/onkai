import { describe, expect, it } from 'vitest'
import { parseJsonc, stripJsoncComments } from '@packs/jsonc'

describe('jsonc', () => {
  it('parses standard JSON as well as line/block comments and trailing commas', () => {
    const raw = `{
      // Line comment
      "name": "Sample",
      /* Block comment
         spanning multiple lines */
      "items": [
        1,
        // Commented-out item: 2,
        3,
      ],
      "enabled": true,
    }`

    expect(parseJsonc(raw)).toEqual({
      name: 'Sample',
      items: [1, 3],
      enabled: true
    })
  })

  it('preserves comment-like sequences and commas inside string literals', () => {
    const raw = `{
      "url": "https://example.com/a//b",
      "block": "/* keep me */",
      "escaped": "quote \\" // still inside string",
      "comma": "keep, }",
    }`

    expect(parseJsonc(raw)).toEqual({
      url: 'https://example.com/a//b',
      block: '/* keep me */',
      escaped: 'quote " // still inside string',
      comma: 'keep, }'
    })
  })

  it('handles UTF-8 BOM, unterminated block comments, and throws on invalid JSON', () => {
    expect(parseJsonc('\uFEFF{"a": 1,}')).toEqual({ a: 1 })
    expect(stripJsoncComments('{"a": 1} /* unterminated')).toBe('{"a": 1} ')
    expect(() => parseJsonc('{ invalid }')).toThrow()
  })
})
