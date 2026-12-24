#!/usr/bin/env node
/**
 * Import `final-fantasy-vi` kanji tags from a source file into a NEW migration.
 *
 *   npm run ffvi:import -- --input <file> [--format json|csv]
 *                         [--provenance "text"] [--dry-run]
 *
 * - Validates unique Jōyō kanji, unique positive integer order and non-empty
 *   provenance for every row (never invents a source).
 * - Never edits an existing migration: writes a new timestamped SQL file in
 *   migrations/ that sorts after all current migrations.
 * - Does not touch the catalog, the database or existing migrations.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FfviImportError,
  buildFfviSql,
  parseFfvi,
} from '../lib/ffvi-import.ts'


const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MIGRATIONS_DIR = path.join(ROOT, 'migrations')
const CATALOG_FILE = path.join(ROOT, 'data/catalog/catalog.json')

const USAGE = `Uso: npm run ffvi:import -- --input <archivo> [opciones]

Opciones:
  --input <archivo>     JSON o CSV con columnas/campos kanji y order (y provenance).
  --format json|csv     Formato del archivo (por defecto, según la extensión).
  --provenance <texto>  Procedencia por defecto para filas sin provenance propia.
  --dry-run             Valida y muestra el SQL sin escribir ningún archivo.
  --help                Muestra esta ayuda.

Ejemplo:
  npm run ffvi:import -- --input source.json --provenance "Mi fuente verificada (URL, fecha)"`

function fail(message) {
  console.error(`Error: ${message}`)
  process.exit(1)
}

function parseArgs(argv) {
  const options = { input: '', format: '', provenance: '', dryRun: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const takeValue = () => {
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) fail(`falta el valor de ${arg}`)
      i += 1
      return next
    }
    if (arg === '--input') options.input = takeValue()
    else if (arg.startsWith('--input=')) options.input = arg.slice('--input='.length)
    else if (arg === '--format') options.format = takeValue()
    else if (arg.startsWith('--format=')) options.format = arg.slice('--format='.length)
    else if (arg === '--provenance') options.provenance = takeValue()
    else if (arg.startsWith('--provenance=')) options.provenance = arg.slice('--provenance='.length)
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else fail(`opción desconocida: ${arg}\n\n${USAGE}`)
  }
  return options
}

function pad(value) {
  return String(value).padStart(2, '0')
}

function stampFromMs(ms) {
  const d = new Date(ms)
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`
  )
}

function msFromStamp(stamp) {
  const s = String(stamp)
  return Date.UTC(
    Number(s.slice(0, 4)),
    Number(s.slice(4, 6)) - 1,
    Number(s.slice(6, 8)),
    Number(s.slice(8, 10)),
    Number(s.slice(10, 12)),
    Number(s.slice(12, 14)),
  )
}

/** Timestamp strictly after every existing migration, so the new file applies last. */
function nextMigrationStamp() {
  const existing = fs.existsSync(MIGRATIONS_DIR) ? fs.readdirSync(MIGRATIONS_DIR) : []
  let maxStamp = 0
  for (const name of existing) {
    const match = /^(\d{14})_/.exec(name)
    if (match) maxStamp = Math.max(maxStamp, Number(match[1]))
  }
  let ms = Date.now()
  if (stampFromMs(ms) <= maxStamp) ms = msFromStamp(maxStamp) + 1000
  let stamp = stampFromMs(ms)
  while (fs.existsSync(path.join(MIGRATIONS_DIR, `${stamp}_ffvi_tags.sql`))) {
    ms += 1000
    stamp = stampFromMs(ms)
  }
  return stamp
}

const options = parseArgs(process.argv.slice(2))
if (options.help) {
  console.log(USAGE)
  process.exit(0)
}
if (!options.input) fail(`falta --input\n\n${USAGE}`)

const inputPath = path.resolve(process.cwd(), options.input)
if (!fs.existsSync(inputPath)) fail(`no existe el archivo de entrada: ${inputPath}`)

let format = options.format.trim().toLowerCase()
if (!format) {
  const ext = path.extname(inputPath).toLowerCase()
  format = ext === '.json' ? 'json' : ext === '.csv' ? 'csv' : ''
  if (!format) fail('no se pudo deducir el formato: usa --format json|csv')
}
if (format !== 'json' && format !== 'csv') fail('--format debe ser json o csv')

let catalog
try {
  catalog = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'))
} catch (error) {
  fail(`no se pudo leer el catálogo ${CATALOG_FILE}: ${error.message}`)
}
const joyo = new Set(catalog.kanji.map((entry) => entry.id))
if (joyo.size !== 2136) fail(`el catálogo debe contener 2,136 kanji Jōyō (encontrados: ${joyo.size})`)

let entries
let sql
try {
  const text = fs.readFileSync(inputPath, 'utf8')
  entries = parseFfvi(text, format, { joyo, defaultProvenance: options.provenance })
  sql = buildFfviSql(entries)
} catch (error) {
  if (error instanceof FfviImportError) fail(error.message)
  throw error
}

const summary = `${entries.length} kanji ${'final-fantasy-vi'} validados (${path.basename(inputPath)}, formato ${format}).`

if (options.dryRun) {
  console.error(`Dry run: ${summary} No se escribió ningún archivo.`)
  process.stdout.write(sql)
  process.exit(0)
}

fs.mkdirSync(MIGRATIONS_DIR, { recursive: true })
const stamp = nextMigrationStamp()
const target = path.join(MIGRATIONS_DIR, `${stamp}_ffvi_tags.sql`)
try {
  fs.writeFileSync(target, sql, { encoding: 'utf8', flag: 'wx' })
} catch (error) {
  fail(`no se pudo escribir ${target}: ${error.message}`)
}
console.log(`${summary}`)
console.log(`Migración creada: migrations/${stamp}_ffvi_tags.sql`)
console.log('Revisa la procedencia y aplica las migraciones con tu flujo habitual (aws amplifygen3 local run / despliegue).')
