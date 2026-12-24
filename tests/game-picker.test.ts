import { describe, expect, it } from 'vitest'
import { buildNewPool, createGamePicker, type GamePicker } from '../lib/game'

interface TestItem {
  key: string
}

const makePool = (...keys: string[]): TestItem[] => keys.map((key) => ({ key }))

function seededRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000
  }
}

function pick<T extends { key: string }>(picker: GamePicker<T>): T {
  const item = picker.next()
  if (!item) throw new Error('expected an item')
  return item
}

function playRound<T extends { key: string }>(
  picker: GamePicker<T>,
  length: number,
  correct: (key: string, index: number) => boolean = () => true,
): string[] {
  const keys: string[] = []
  for (let i = 0; i < length; i++) {
    const item = pick(picker)
    keys.push(item.key)
    picker.answer(correct(item.key, i))
  }
  return keys
}

describe('round-based picker', () => {
  it('shows every selected kanji exactly once in the first round before repeating', () => {
    const items = buildNewPool(['水', '日', '月', '火'])
    const picker = createGamePicker(items, seededRng(42))
    const firstRound = playRound(picker, items.length)

    expect(firstRound).toHaveLength(items.length)
    expect(new Set(firstRound)).toEqual(new Set(items.map((item) => item.key)))
    expect(firstRound.every((key) => items.some((item) => item.key === key))).toBe(true)
  })

  it('shuffles the initial order randomly instead of following the pool order', () => {
    const pool = makePool('a', 'b', 'c', 'd', 'e')
    const orders = new Set<string>()
    const firstItems = new Set<string>()

    for (let seed = 1; seed <= 100; seed++) {
      const picker = createGamePicker(pool, seededRng(seed))
      const order = playRound(picker, pool.length)
      orders.add(order.join(''))
      firstItems.add(order[0])
    }

    expect(orders.size).toBeGreaterThan(1)
    expect(firstItems).toEqual(new Set(['a', 'b', 'c', 'd', 'e']))
  })

  it('prioritizes errors after the first round and retires them when answered correctly', () => {
    const pool = makePool('a', 'b', 'c', 'd')
    const allKeys = new Set(pool.map((item) => item.key))
    const picker = createGamePicker(pool, seededRng(7))

    const firstRound = playRound(
      picker,
      pool.length,
      (key) => key !== 'a' && key !== 'c',
    )
    expect(new Set(firstRound)).toEqual(allKeys)

    const reinforceOne = pick(picker)
    expect(['a', 'c']).toContain(reinforceOne.key)
    picker.answer(true)

    const reinforceTwo = pick(picker)
    expect(new Set([reinforceOne.key, reinforceTwo.key])).toEqual(new Set(['a', 'c']))
    picker.answer(true)

    const nextRound = playRound(picker, pool.length)
    expect(new Set(nextRound)).toEqual(allKeys)
    expect(nextRound).toHaveLength(pool.length)
  })

  it('keeps a wrong error pending and avoids unnecessary consecutive repeats', () => {
    const pool = makePool('a', 'b', 'c', 'd')
    const allKeys = new Set(pool.map((item) => item.key))
    const picker = createGamePicker(pool, seededRng(3))

    const firstRound: string[] = []
    for (let i = 0; i < pool.length; i++) {
      const item = pick(picker)
      firstRound.push(item.key)
      // Make the last item shown and another item wrong.
      picker.answer(i !== 1 && i !== 3)
    }
    expect(new Set(firstRound)).toEqual(allKeys)

    const pending = new Set([firstRound[1], firstRound[3]])
    const firstError = pick(picker)
    expect(firstError.key).not.toBe(firstRound[3])
    expect(pending.has(firstError.key)).toBe(true)

    // Wrong again: it stays pending, but the other pending error goes first.
    picker.answer(false)
    const secondError = pick(picker)
    expect(secondError.key).not.toBe(firstError.key)
    expect(new Set([firstError.key, secondError.key])).toEqual(pending)

    picker.answer(true)
    const retry = pick(picker)
    expect(retry.key).toBe(firstError.key)
    picker.answer(true)

    const nextRound = playRound(picker, pool.length)
    expect(nextRound[0]).not.toBe(retry.key)
    expect(new Set(nextRound)).toEqual(allKeys)
  })

  it('keeps each review round equitable and reinforces its errors after the round', () => {
    const pool = makePool('a', 'b', 'c', 'd')
    const allKeys = new Set(pool.map((item) => item.key))
    const picker = createGamePicker(pool, seededRng(21))

    playRound(picker, pool.length)

    const reviewRound: string[] = []
    let wrongKey = ''
    for (let i = 0; i < pool.length; i++) {
      const item = pick(picker)
      expect(reviewRound).not.toContain(item.key)
      reviewRound.push(item.key)
      const correct = i !== 2
      if (!correct) wrongKey = item.key
      picker.answer(correct)
    }
    expect(new Set(reviewRound)).toEqual(allKeys)

    // The review round finishes before the wrong item comes back for reinforcement.
    const reinforced = pick(picker)
    expect(reinforced.key).toBe(wrongKey)
    picker.answer(true)

    const nextRound = playRound(picker, pool.length)
    expect(new Set(nextRound)).toEqual(allKeys)
    expect(nextRound[0]).not.toBe(reinforced.key)
  })

  it('continues with fair review rounds and no consecutive repeats when all answers are right', () => {
    const pool = makePool('a', 'b', 'c', 'd', 'e')
    const allKeys = new Set(pool.map((item) => item.key))
    const picker = createGamePicker(pool, seededRng(99))
    let previous: string | null = null

    for (let round = 0; round < 10; round++) {
      const order: string[] = []
      for (let i = 0; i < pool.length; i++) {
        const item = pick(picker)
        if (previous !== null) expect(item.key).not.toBe(previous)
        order.push(item.key)
        previous = item.key
        picker.answer(true)
      }
      expect(order).toHaveLength(pool.length)
      expect(new Set(order)).toEqual(allKeys)
    }
  })

  it('handles empty pools, single items and duplicated pool entries', () => {
    expect(createGamePicker([]).next()).toBeNull()

    const single = createGamePicker(makePool('solo'))
    expect(pick(single).key).toBe('solo')
    single.answer(false)
    expect(pick(single).key).toBe('solo')
    single.answer(true)
    expect(pick(single).key).toBe('solo')

    const duplicated = createGamePicker(makePool('a', 'a', 'b'), seededRng(1))
    const round = playRound(duplicated, 2)
    expect(new Set(round)).toEqual(new Set(['a', 'b']))
  })
})
