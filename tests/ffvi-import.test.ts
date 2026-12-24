import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  FFVI_TAG,
  FfviImportError,
  MAX_ORDER,
  MAX_PROVENANCE_LENGTH,
  buildFfviSql,
  parseCsvRows,
  parseFfvi,
  parseFfviCsv,
  parseFfviJson,
} from '../lib/ffvi-import'
import type { FfviEntry } from '../lib/ffvi-import'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FIXTURES = path.join(ROOT, 'tests', 'fixtures')
const SYNTHETIC_PROVENANCE = 'SYNTHETIC TEST FIXTURE — not a real Final Fantasy VI source'

let joyo: Set<string>

beforeAll(() => {
  const catalog = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'catalog', 'catalog.json'), 'utf8'),
  ) as { kanji: { id: string }[] }
  joyo = new Set(catalog.kanji.map((entry) => entry.id))
  expect(joyo.size).toBe(2136)
})

function errorOf(fn: () => unknown): FfviImportError {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(FfviImportError)
    return error as FfviImportError
  }
  throw new Error('expected FfviImportError, but nothing was thrown')
}

describe('tag constant', () => {
  it('is the database tag name', () => {
    expect(FFVI_TAG).toBe('final-fantasy-vi')
  })
})

describe('parseFfviJson', () => {
  it('parses a top-level array and an { entries } object', () => {
    const array = parseFfviJson(
      JSON.stringify([{ kanji: '水', order: 2, provenance: 'src A' }, { kanji: '火', order: 1, provenance: 'src A' }]),
      { joyo },
    )
    expect(array).toEqual([
      { kanji: '水', order: 2, provenance: 'src A' },
      { kanji: '火', order: 1, provenance: 'src A' },
    ])
    const object = parseFfviJson(JSON.stringify({ entries: [{ kanji: '日', order: 1, provenance: 'src B' }] }), {
      joyo,
    })
    expect(object).toEqual([{ kanji: '日', order: 1, provenance: 'src B' }])
  })

  it('parses the synthetic fixture', () => {
    const text = fs.readFileSync(path.join(FIXTURES, 'ffvi-synthetic.json'), 'utf8')
    expect(parseFfviJson(text, { joyo })).toEqual([
      { kanji: '水', order: 2, provenance: SYNTHETIC_PROVENANCE },
      { kanji: '火', order: 1, provenance: SYNTHETIC_PROVENANCE },
    ])
  })

  it('accepts a BOM and numeric-string orders, trims fields and collapses whitespace', () => {
    const text = `\uFEFF${JSON.stringify([{ kanji: ' 水 ', order: ' 2 ', provenance: '  fuente\n  declarada  ' }])}`
    expect(parseFfviJson(text, { joyo })).toEqual([{ kanji: '水', order: 2, provenance: 'fuente declarada' }])
    expect(parseFfviJson(JSON.stringify([{ kanji: '水', order: 2.0, provenance: 'x' }]), { joyo })[0].order).toBe(2)
  })

  it('uses --provenance only for rows without their own provenance', () => {
    const rows = [
      { kanji: '水', order: 1 },
      { kanji: '火', order: 2, provenance: 'row source' },
      { kanji: '日', order: 3, provenance: '   ' },
    ]
    expect(parseFfviJson(JSON.stringify(rows), { joyo, defaultProvenance: 'CLI source' })).toEqual([
      { kanji: '水', order: 1, provenance: 'CLI source' },
      { kanji: '火', order: 2, provenance: 'row source' },
      { kanji: '日', order: 3, provenance: 'CLI source' },
    ])
  })

  it('never invents provenance', () => {
    const error = errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '水', order: 1 }]), { joyo }))
    expect(error.message).toMatch(/provenance is required/)
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '水', order: 1, provenance: '  ' }]), { joyo })).message).toMatch(
      /provenance is required/,
    )
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '水', order: 1 }]), { joyo, defaultProvenance: '  ' })).message).toMatch(
      /provenance is required/,
    )
  })

  it('rejects malformed JSON and unsupported top-level shapes', () => {
    expect(errorOf(() => parseFfviJson('{oops', { joyo })).message).toMatch(/Invalid JSON/)
    expect(errorOf(() => parseFfviJson('{"items": []}', { joyo })).message).toMatch(/entries/)
    expect(errorOf(() => parseFfviJson('"text"', { joyo })).message).toMatch(/entries/)
    expect(errorOf(() => parseFfviJson('null', { joyo })).message).toMatch(/entries/)
    expect(errorOf(() => parseFfviJson('[1]', { joyo })).message).toMatch(/Row 1: each entry must be an object/)
    expect(errorOf(() => parseFfviJson('[[{"kanji":"水"}]]', { joyo })).message).toMatch(/Row 1: each entry must be an object/)
  })

  it('refuses empty entry lists', () => {
    expect(errorOf(() => parseFfviJson('[]', { joyo })).message).toMatch(/No entries found/)
    expect(errorOf(() => parseFfviJson('{"entries": []}', { joyo, defaultProvenance: 'x' })).message).toMatch(
      /No entries found/,
    )
  })

  it('rejects kanji outside the 2,136 Jōyō or not a single character', () => {
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '龍', order: 1, provenance: 'x' }]), { joyo })).message).toMatch(
      /not one of the 2,136 Jōyō kanji/,
    )
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '水火', order: 1, provenance: 'x' }]), { joyo })).message).toMatch(
      /single .*character/,
    )
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '', order: 1, provenance: 'x' }]), { joyo })).message).toMatch(
      /single .*character/,
    )
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ kanji: 5, order: 1, provenance: 'x' }]), { joyo })).message).toMatch(
      /single .*character/,
    )
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ order: 1, provenance: 'x' }]), { joyo })).message).toMatch(
      /single .*character/,
    )
  })

  it('rejects duplicated kanji and duplicated orders', () => {
    const duplicateKanji = errorOf(() =>
      parseFfviJson(JSON.stringify([{ kanji: '水', order: 1, provenance: 'x' }, { kanji: '水', order: 2, provenance: 'x' }]), {
        joyo,
      }),
    )
    expect(duplicateKanji.message).toMatch(/Row 2: kanji "水" is duplicated \(first seen in row 1\)/)
    const duplicateOrder = errorOf(() =>
      parseFfviJson(JSON.stringify([{ kanji: '水', order: 1, provenance: 'x' }, { kanji: '火', order: 1, provenance: 'x' }]), {
        joyo,
      }),
    )
    expect(duplicateOrder.message).toMatch(/Row 2: order 1 is duplicated \(first used in row 1\)/)
  })

  it('requires positive PostgreSQL-integer orders', () => {
    for (const order of [0, -1, 1.5, 'abc', '', null, undefined, Number.NaN, Number.POSITIVE_INFINITY, MAX_ORDER + 1]) {
      expect(
        errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '水', order, provenance: 'x' }]), { joyo })).message,
        `order ${String(order)}`,
      ).toMatch(/order must be/)
    }
    expect(parseFfviJson(JSON.stringify([{ kanji: '水', order: MAX_ORDER, provenance: 'x' }]), { joyo })[0].order).toBe(
      MAX_ORDER,
    )
  })

  it('bounds provenance length and rejects control characters', () => {
    const long = 'x'.repeat(MAX_PROVENANCE_LENGTH + 1)
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '水', order: 1, provenance: long }]), { joyo })).message).toMatch(
      /provenance is too long/,
    )
    expect(
      parseFfviJson(JSON.stringify([{ kanji: '水', order: 1, provenance: 'x'.repeat(MAX_PROVENANCE_LENGTH) }]), { joyo })[0]
        .provenance.length,
    ).toBe(MAX_PROVENANCE_LENGTH)
    expect(errorOf(() => parseFfviJson(JSON.stringify([{ kanji: '水', order: 1, provenance: 'a\u0007b' }]), { joyo })).message).toMatch(
      /control/,
    )
    // Tabs and newlines are ordinary whitespace and get collapsed.
    expect(
      parseFfviJson(JSON.stringify([{ kanji: '水', order: 1, provenance: 'a\tb\nc' }]), { joyo })[0].provenance,
    ).toBe('a b c')
  })
})

describe('parseFfviCsv', () => {
  it('parses the synthetic fixture, preserving a comma inside a quoted provenance', () => {
    const text = fs.readFileSync(path.join(FIXTURES, 'ffvi-synthetic.csv'), 'utf8')
    expect(parseFfviCsv(text, { joyo })).toEqual([
      {
        kanji: '水',
        order: 2,
        provenance: 'SYNTHETIC TEST FIXTURE: quoted, with comma — not a real Final Fantasy VI source',
      },
      {
        kanji: '火',
        order: 1,
        provenance: 'SYNTHETIC TEST FIXTURE: plain — not a real Final Fantasy VI source',
      },
    ])
  })

  it('handles CRLF, BOM, reordered/uppercase headers and doubled quotes', () => {
    const csv = '\uFEFFOrder,Provenance,Kanji\r\n1,"source ""A"", quoted",水\r\n2,source B\r\n'
    // The second data row has only two fields: malformed, must be rejected.
    expect(errorOf(() => parseFfviCsv(csv, { joyo })).message).toMatch(/Row 2: expected 3 columns, found 2/)
    const valid = '\uFEFFOrder,Provenance,Kanji\r\n 1 ,"source ""A"", quoted",水\r\n'
    expect(parseFfviCsv(valid, { joyo })).toEqual([
      { kanji: '水', order: 1, provenance: 'source "A", quoted' },
    ])
  })

  it('accepts an optional provenance column and falls back to --provenance', () => {
    const withEmptyCell = 'kanji,order,provenance\n水,1,\n火,2,row source\n'
    expect(parseFfviCsv(withEmptyCell, { joyo, defaultProvenance: 'CLI source' })).toEqual([
      { kanji: '水', order: 1, provenance: 'CLI source' },
      { kanji: '火', order: 2, provenance: 'row source' },
    ])
    const withoutColumn = 'kanji,order\n水,1\n火,2\n'
    expect(parseFfviCsv(withoutColumn, { joyo, defaultProvenance: 'CLI source' }).map((e) => e.provenance)).toEqual([
      'CLI source',
      'CLI source',
    ])
    expect(errorOf(() => parseFfviCsv(withoutColumn, { joyo })).message).toMatch(/provenance is required/)
  })

  it('rejects missing, duplicated or unexpected columns', () => {
    expect(errorOf(() => parseFfviCsv('kanji,provenance\n水,src\n', { joyo })).message).toMatch(
      /"kanji" and "order" columns are required/,
    )
    expect(errorOf(() => parseFfviCsv('order,provenance\n1,src\n', { joyo })).message).toMatch(
      /"kanji" and "order" columns are required/,
    )
    expect(errorOf(() => parseFfviCsv('kanji,order,kanji,provenance\n水,1,水,src\n', { joyo })).message).toMatch(
      /column "kanji" appears more than once/,
    )
    expect(errorOf(() => parseFfviCsv('kanji,order,provenance,notes\n水,1,src,hello\n', { joyo })).message).toMatch(
      /unexpected column\(s\) "notes"/,
    )
    expect(errorOf(() => parseFfviCsv('', { joyo })).message).toMatch(/empty/)
    expect(errorOf(() => parseFfviCsv('kanji,order,provenance\n', { joyo })).message).toMatch(/No entries found/)
  })

  it('rejects unterminated quotes and row validation errors just like JSON', () => {
    expect(errorOf(() => parseFfviCsv('kanji,order,provenance\n"水,1,src\n', { joyo })).message).toMatch(
      /unterminated quoted field/,
    )
    expect(errorOf(() => parseFfviCsv('kanji,order,provenance\n龍,1,src\n', { joyo })).message).toMatch(
      /not one of the 2,136 Jōyō kanji/,
    )
    expect(errorOf(() => parseFfviCsv('kanji,order,provenance\n水,x,src\n', { joyo })).message).toMatch(/order must be/)
    expect(errorOf(() => parseFfviCsv('kanji,order,provenance\n水,1,src\n水,2,src\n', { joyo })).message).toMatch(
      /duplicated/,
    )
  })

  it('ignores blank lines and trims cells', () => {
    const csv = 'kanji,order,provenance\r\n\r\n 水 , 1 , src \r\n\r\n'
    expect(parseFfviCsv(csv, { joyo })).toEqual([{ kanji: '水', order: 1, provenance: 'src' }])
    expect(parseCsvRows('a,b\n\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })
})

describe('parseFfvi', () => {
  it('dispatches by format', () => {
    expect(parseFfvi('[{"kanji":"水","order":1,"provenance":"x"}]', 'json', { joyo })).toHaveLength(1)
    expect(parseFfvi('kanji,order,provenance\n水,1,x\n', 'csv', { joyo })).toHaveLength(1)
  })
})

describe('buildFfviSql', () => {
  const entries: FfviEntry[] = [
    { kanji: '水', order: 2, provenance: "O'Brien's source" },
    { kanji: '火', order: 1, provenance: 'source B' },
  ]

  it('emits plain inserts sorted by order with the final-fantasy-vi tag', () => {
    const sql = buildFfviSql(entries, new Date('2026-12-24T12:34:56.000Z'))
    expect(sql).toContain('-- Generated by scripts/import-ffvi.mjs at 2026-12-24T12:34:56.000Z.')
    expect(sql).toContain('insert into public.kanji_tags (kanji_id, tag, provenance, sort_order) values')
    const fireLine = "  ('火', 'final-fantasy-vi', 'source B', 1)"
    const waterLine = "  ('水', 'final-fantasy-vi', 'O''Brien''s source', 2)"
    expect(sql).toContain(`${fireLine},\n${waterLine};`)
    expect(sql.indexOf(fireLine)).toBeLessThan(sql.indexOf(waterLine))
    expect(sql.endsWith(';\n')).toBe(true)
    expect(sql).not.toMatch(/\bupdate\b|\bdelete\b|\bdrop\b/i)
  })

  it('does not mutate the input order', () => {
    const copy = entries.map((entry) => ({ ...entry }))
    buildFfviSql(entries)
    expect(entries).toEqual(copy)
  })

  it('refuses to generate SQL for zero entries', () => {
    expect(errorOf(() => buildFfviSql([])).message).toMatch(/empty/)
  })
})

describe('scripts/import-ffvi.mjs CLI', () => {
  const CLI = path.join(ROOT, 'scripts', 'import-ffvi.mjs')

  function run(args: string[]) {
    return spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' })
  }

  function migrationFiles(): string[] {
    return fs.readdirSync(path.join(ROOT, 'migrations')).sort()
  }

  it('prints SQL for the synthetic JSON fixture with --dry-run and writes no file', () => {
    const before = migrationFiles()
    const result = run(['--input', 'tests/fixtures/ffvi-synthetic.json', '--dry-run'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toMatch(/Dry run: 2 kanji final-fantasy-vi validados/)
    expect(result.stdout).toContain('insert into public.kanji_tags (kanji_id, tag, provenance, sort_order) values')
    expect(result.stdout).toContain(`('火', 'final-fantasy-vi', '${SYNTHETIC_PROVENANCE}', 1)`)
    expect(result.stdout).toContain(`('水', 'final-fantasy-vi', '${SYNTHETIC_PROVENANCE}', 2)`)
    expect(result.stdout.indexOf("('火'")).toBeLessThan(result.stdout.indexOf("('水'"))
    expect(migrationFiles()).toEqual(before)
  })

  it('prints SQL for the synthetic CSV fixture with --dry-run and writes no file', () => {
    const before = migrationFiles()
    const result = run(['--input', 'tests/fixtures/ffvi-synthetic.csv', '--dry-run'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain(
      "('水', 'final-fantasy-vi', 'SYNTHETIC TEST FIXTURE: quoted, with comma — not a real Final Fantasy VI source', 2)",
    )
    expect(result.stdout).toContain("('火', 'final-fantasy-vi', 'SYNTHETIC TEST FIXTURE: plain — not a real Final Fantasy VI source', 1)")
    expect(migrationFiles()).toEqual(before)
  })

  it('accepts --provenance and --format overrides', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'japo-ffvi-'))
    try {
      const file = path.join(dir, 'source.txt')
      fs.writeFileSync(file, 'kanji,order\n水,1\n火,2\n', 'utf8')
      const result = run(['--input', file, '--format', 'csv', '--provenance', "CLI's declared source", '--dry-run'])
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain("('水', 'final-fantasy-vi', 'CLI''s declared source', 1)")
      expect(result.stdout).toContain("('火', 'final-fantasy-vi', 'CLI''s declared source', 2)")

      const missing = run(['--input', 'tests/fixtures/ffvi-synthetic.csv', '--dry-run'])
      expect(missing.status).toBe(0)
      const withoutProvenance = run(['--input', file, '--format', 'csv', '--dry-run'])
      expect(withoutProvenance.status).toBe(1)
      expect(withoutProvenance.stderr).toMatch(/provenance is required/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails cleanly on invalid input without writing a migration', () => {
    const before = migrationFiles()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'japo-ffvi-'))
    try {
      const badKanji = path.join(dir, 'bad-kanji.json')
      fs.writeFileSync(badKanji, JSON.stringify([{ kanji: '龍', order: 1, provenance: 'x' }]), 'utf8')
      const notJoyo = run(['--input', badKanji, '--dry-run'])
      expect(notJoyo.status).toBe(1)
      expect(notJoyo.stderr).toMatch(/not one of the 2,136 Jōyō kanji/)
      expect(notJoyo.stdout).toBe('')

      const empty = path.join(dir, 'empty.json')
      fs.writeFileSync(empty, '[]', 'utf8')
      const emptyResult = run(['--input', empty, '--dry-run'])
      expect(emptyResult.status).toBe(1)
      expect(emptyResult.stderr).toMatch(/No entries found/)

      const noInput = run(['--dry-run'])
      expect(noInput.status).toBe(1)
      expect(noInput.stderr).toMatch(/falta --input/)

      const missingFile = run(['--input', path.join(dir, 'nope.json'), '--dry-run'])
      expect(missingFile.status).toBe(1)
      expect(missingFile.stderr).toMatch(/no existe el archivo de entrada/)

      const unknownOption = run(['--input', 'tests/fixtures/ffvi-synthetic.json', '--bogus'])
      expect(unknownOption.status).toBe(1)
      expect(unknownOption.stderr).toMatch(/opción desconocida/)

      const badFormat = run(['--input', 'tests/fixtures/ffvi-synthetic.json', '--format', 'xml'])
      expect(badFormat.status).toBe(1)
      expect(badFormat.stderr).toMatch(/--format debe ser json o csv/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    expect(migrationFiles()).toEqual(before)
  })

  it('prints usage with --help', () => {
    const result = run(['--help'])
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Uso: npm run ffvi:import -- --input <archivo>')
    expect(result.stdout).toContain('--dry-run')
  })
})
