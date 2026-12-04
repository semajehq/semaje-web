// Keeps src/utils/meetingBot.js in step with the contract in the sibling semaje repo
// (packages/schemas/src/meeting-bot.ts and services/meeting-bot/tests/contract.test.ts).
// Skips with a message when that repo is not checked out next to this one (e.g. in CI).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BOT_FAILURE_REASONS, BOT_PROVIDERS, BOT_RUN_STATES, parseMeetingUrl } from '../src/utils/meetingBot.js'

const root = process.env.SEMAJE_REPO || join(import.meta.dirname, '..', '..', 'semaje')
const schemaFile = join(root, 'packages', 'schemas', 'src', 'meeting-bot.ts')
const contractTest = join(root, 'services', 'meeting-bot', 'tests', 'contract.test.ts')
const skipSchema = existsSync(schemaFile) ? false : `sibling semaje repo not found at ${root}; set SEMAJE_REPO to check the enums`
const skipCases = existsSync(contractTest) ? false : `sibling contract test not found at ${contractTest}`

/** Pull the string list out of `export const Name = z.enum([...])`. */
function zodEnum(source, name) {
  const match = source.match(new RegExp(`export const ${name} = z\\.enum\\(\\[([\\s\\S]*?)\\]\\)`))
  assert.ok(match, `z.enum ${name} not found in ${schemaFile}`)
  return [...match[1].replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map(m => m[1])
}

/** The block of a node:test `test('<title>...', () => { ... })` up to the next top-level test. */
function testBlock(source, title) {
  const start = source.indexOf(`test('${title}`)
  assert.ok(start >= 0, `test "${title}" not found in ${contractTest}`)
  const next = source.indexOf('\ntest(', start + 1)
  return source.slice(start, next < 0 ? undefined : next)
}

test('BotRunState, BotFailureReason, BotProvider match the contract schemas', { skip: skipSchema }, () => {
  const source = readFileSync(schemaFile, 'utf8')
  assert.deepEqual(BOT_RUN_STATES, zodEnum(source, 'BotRunState'))
  assert.deepEqual(BOT_FAILURE_REASONS, zodEnum(source, 'BotFailureReason'))
  assert.deepEqual(BOT_PROVIDERS, zodEnum(source, 'BotProvider'))
})

test('parseMeetingUrl port agrees with the contract test cases', { skip: skipCases }, () => {
  const source = readFileSync(contractTest, 'utf8')
  const accepts = [...testBlock(source, 'parseMeetingUrl accepts').matchAll(/\['([^']+)', '(\w+)'\]/g)]
  assert.ok(accepts.length >= 5, 'expected accept cases')
  for (const [, url, provider] of accepts) assert.equal(parseMeetingUrl(url)?.provider, provider, url)

  const rejectBlock = testBlock(source, 'parseMeetingUrl rejects')
  const list = rejectBlock.slice(rejectBlock.indexOf('['), rejectBlock.indexOf(']) assert'))
  const rejects = [...list.matchAll(/'([^']+)'/g)].map(m => m[1])
  assert.ok(rejects.length >= 5, 'expected reject cases')
  for (const url of rejects) assert.equal(parseMeetingUrl(url), null, url)
})

test('parseMeetingUrl port is the same function body as the contract', { skip: skipSchema }, () => {
  // Compare the regexes and host list, the parts that decide accept/reject.
  const source = readFileSync(schemaFile, 'utf8')
  const fn = source.slice(source.indexOf('export function parseMeetingUrl'), source.indexOf('const TEAMS_HOSTS'))
  const port = readFileSync(join(import.meta.dirname, '..', 'src', 'utils', 'meetingBot.js'), 'utf8')
  const regexes = src => [...src.matchAll(/\/\^[^\n]*?\$\//g)].map(m => m[0])
  const portFn = port.slice(port.indexOf('export function parseMeetingUrl'), port.indexOf('// ── Time helpers'))
  assert.ok(regexes(fn).length >= 5, 'expected the contract regexes')
  assert.deepEqual(regexes(portFn), regexes(fn))
  const hosts = src => src.match(/const TEAMS_HOSTS = (\[[^\]]+\])/)[1]
  assert.equal(hosts(port), hosts(source))
})
