import { describe, expect, it } from 'vitest'
import { formatStamp, parseStamp } from '../src/ui/types'

describe('stamps', () => {
  it('parses typed times', () => {
    expect(parseStamp('')).toBeNull()
    expect(parseStamp('  ')).toBeNull()
    expect(parseStamp('83')).toBe(83000)
    expect(parseStamp('1:23')).toBe(83000)
    expect(parseStamp('01:02:03')).toBe(3723000)
    expect(parseStamp('1:75')).toBe('invalid')
    expect(parseStamp('abc')).toBe('invalid')
    expect(parseStamp('1:2:3:4')).toBe('invalid')
  })
  it('formats times like people type them', () => {
    expect(formatStamp(83000)).toBe('1:23')
    expect(formatStamp(3723000)).toBe('1:02:03')
    expect(formatStamp(0)).toBe('0:00')
  })
})
