import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BOT_FAILURE_REASONS, BOT_RUN_STATES, FAILURE_COPY, STATE_BADGES, TERMINAL_STATES,
  checkIcsUrl, failureText, isTerminal, localDateTimeToIso, normalizeIcsUrl, parseMeetingUrl,
  announcementsFor, createAuthGeneration, isFatalListError, listShouldContinue, relativeTime, runActions, runTitle, shouldPoll, stateBadge, timeZoneOptions,
} from '../src/utils/meetingBot.js'

// Same cases as semaje services/meeting-bot/tests/contract.test.ts. The schema-sync test
// also runs the sibling file's live list when that repo is checked out next to this one.
const ACCEPT = [
  ['https://meet.google.com/abc-defg-hij', 'meet'],
  ['https://meet.google.com/abc-defg-hij?authuser=1', 'meet'],
  ['https://teams.microsoft.com/l/meetup-join/19%3ameeting_YmFk%40thread.v2/0?context=%7b%7d', 'teams'],
  ['https://teams.microsoft.com/meet/2345678901?p=abcDEF', 'teams'],
  ['https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0', 'teams'],
  ['https://teams.live.com/meet/9876543210?p=xyz', 'teams'],
  ['https://us02web.zoom.us/j/81234567890?pwd=abc', 'zoom'],
  ['https://acme.zoom.us/my/standup', 'zoom'],
  ['https://zoom.us/j/123456789', 'zoom'],
  ['https://agency.zoomgov.com/j/1601234567', 'zoom'],
]

const REJECT = [
  'http://meet.google.com/abc-defg-hij',
  'https://meet.google.com.evil.com/abc-defg-hij',
  'https://evilzoom.us/j/123',
  'https://zoom.us.evil.com/j/123',
  'https://user:pw@meet.google.com/abc-defg-hij',
  'https://meet.google.com:8443/abc-defg-hij',
  'https://meet.google.com/',
  'https://teams.microsoft.com/_#/calendarv2',
  'https://zoom.us/pricing',
  'https://zoom.us/j/123456789/../../signin',
  'https://zoom.us/j/123456789extra',
  'https://a.b.zoom.us/j/123456789',
  'https://teams.microsoft.com/v2/',
  'https://teams.microsoft.com/l/meetup-join/',
  'https://meet.google.com/ABC-DEFG-HIJ',
  'javascript:alert(1)',
  'not a url',
]

test('parseMeetingUrl accepts real provider links', () => {
  for (const [url, provider] of ACCEPT) assert.equal(parseMeetingUrl(url)?.provider, provider, url)
})

test('parseMeetingUrl rejects lookalikes, http, credentials, odd ports, and non-meeting paths', () => {
  for (const url of REJECT) assert.equal(parseMeetingUrl(url), null, url)
})

test('parseMeetingUrl trims input, tolerates null, and returns the normalized URL', () => {
  assert.deepEqual(parseMeetingUrl('  https://MEET.google.com/abc-defg-hij  '), { provider: 'meet', url: 'https://meet.google.com/abc-defg-hij' })
  assert.equal(parseMeetingUrl(null), null)
  assert.equal(parseMeetingUrl(undefined), null)
  assert.equal(parseMeetingUrl(''), null)
})

test('every run state has a badge label and every failure reason has copy', () => {
  assert.deepEqual(Object.keys(STATE_BADGES).sort(), [...BOT_RUN_STATES].sort())
  assert.deepEqual(Object.keys(FAILURE_COPY).sort(), [...BOT_FAILURE_REASONS].sort())
  for (const state of BOT_RUN_STATES) {
    const badge = stateBadge(state)
    assert.ok(badge.label.length > 0, state)
    assert.ok(['neutral', 'active', 'warning', 'success', 'danger'].includes(badge.tone), state)
  }
  for (const reason of BOT_FAILURE_REASONS) assert.equal(failureText(reason), FAILURE_COPY[reason])
})

test('required copy is exact and UI copy has no em dashes', () => {
  assert.equal(FAILURE_COPY.lobby_timeout, 'Nobody admitted the bot in time.')
  assert.equal(FAILURE_COPY.provider_blocked, 'The meeting provider blocked the bot. semaje does not try to get around this.')
  const all = [...Object.values(FAILURE_COPY), ...Object.values(STATE_BADGES).map(b => b.label)]
  for (const text of all) assert.ok(!/[—–]/.test(text), text)
})

test('unknown codes still render something readable', () => {
  assert.equal(stateBadge('mystery').label, 'mystery')
  assert.equal(failureText('new_code'), 'The run failed (new_code).')
  assert.equal(failureText(null), 'The run failed.')
})

test('terminal states are complete, failed, cancelled', () => {
  assert.deepEqual(TERMINAL_STATES, ['complete', 'failed', 'cancelled'])
  for (const state of BOT_RUN_STATES) assert.equal(isTerminal(state), TERMINAL_STATES.includes(state), state)
})

test('shouldPoll: only while visible and any run is non-terminal', () => {
  const run = state => ({ id: state, state })
  assert.equal(shouldPoll([], false), false)
  assert.equal(shouldPoll(null, false), false)
  assert.equal(shouldPoll([run('complete'), run('failed'), run('cancelled')], false), false)
  for (const state of ['invited', 'joining', 'lobby', 'joined', 'recording', 'processing']) {
    assert.equal(shouldPoll([run('complete'), run(state)], false), true, state)
    assert.equal(shouldPoll([run(state)], true), false, `${state} hidden`)
  }
})

test('runActions per state', () => {
  const a = (state, extra = {}) => runActions({ state, ...extra })
  assert.deepEqual(a('invited'), { joinNow: true, cancel: true, stop: false, transcript: false })
  for (const state of ['joining', 'lobby']) {
    assert.deepEqual(a(state), { joinNow: false, cancel: true, stop: false, transcript: false }, state)
  }
  for (const state of ['joined', 'recording']) {
    assert.deepEqual(a(state), { joinNow: false, cancel: false, stop: true, transcript: false }, state)
  }
  for (const state of ['processing', 'failed', 'cancelled']) {
    assert.deepEqual(a(state, { transcript_id: 't1' }), { joinNow: false, cancel: false, stop: false, transcript: false }, state)
  }
  assert.equal(a('complete', { transcript_id: 't1' }).transcript, true)
  assert.equal(a('complete', { transcript_id: null }).transcript, false)
})

test('localDateTimeToIso reads datetime-local values as local time', () => {
  assert.equal(localDateTimeToIso(''), undefined)
  assert.equal(localDateTimeToIso(undefined), undefined)
  assert.equal(localDateTimeToIso('2026-12-05T09:30'), new Date(2026, 11, 5, 9, 30).toISOString())
  assert.equal(localDateTimeToIso('2026-12-05T09:30:15'), new Date(2026, 11, 5, 9, 30, 15).toISOString())
  assert.equal(localDateTimeToIso('2026-12-05'), null)
  assert.equal(localDateTimeToIso('tomorrow'), null)
  assert.equal(localDateTimeToIso('2026-13-45T09:30'), null)
  assert.match(localDateTimeToIso('2026-12-05T09:30'), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
})

test('relativeTime', () => {
  const now = Date.parse('2026-12-04T12:00:00Z')
  assert.equal(relativeTime(null, now), 'never')
  assert.equal(relativeTime('garbage', now), 'never')
  assert.equal(relativeTime('2026-12-04T11:59:40Z', now), 'just now')
  assert.equal(relativeTime('2026-12-04T11:55:00Z', now, 'en'), '5 minutes ago')
  assert.equal(relativeTime('2026-12-04T09:00:00Z', now, 'en'), '3 hours ago')
  assert.equal(relativeTime('2026-12-03T12:00:00Z', now, 'en'), 'yesterday')
  assert.equal(relativeTime('2026-12-04T14:00:00Z', now, 'en'), 'in 2 hours')
})

test('ICS address checks and webcal normalization', () => {
  assert.equal(checkIcsUrl(''), 'Paste the calendar address.')
  assert.equal(checkIcsUrl('nope'), 'That is not a web address.')
  assert.equal(checkIcsUrl('ftp://x.example/cal.ics'), 'Use the https address of the calendar.')
  assert.equal(checkIcsUrl('https://calendar.google.com/calendar/ical/x/private-y/basic.ics'), '')
  assert.equal(checkIcsUrl('webcal://p01-caldav.icloud.com/published/2/abc'), '')
  assert.equal(normalizeIcsUrl(' webcal://p01-caldav.icloud.com/published/2/abc '), 'https://p01-caldav.icloud.com/published/2/abc')
  assert.equal(normalizeIcsUrl('https://a.example/x.ics'), 'https://a.example/x.ics')
})

test('timeZoneOptions includes UTC and the preferred zone, sorted, no duplicates', () => {
  const zones = timeZoneOptions('Africa/Nairobi')
  assert.ok(zones.includes('UTC'))
  assert.ok(zones.includes('Africa/Nairobi'))
  assert.equal(new Set(zones).size, zones.length)
  assert.deepEqual(zones, [...zones].sort((a, b) => a.localeCompare(b)))
  assert.ok(!timeZoneOptions('Mars/Olympus').includes('Mars/Olympus'))
})

test('transcription_failed runs keep polling for 30 minutes so a recovery shows up', () => {
  const now = Date.parse('2026-12-04T12:00:00Z')
  const failed = (reason, updated_at) => ({ id: 'x', state: 'failed', failure_reason: reason, updated_at })
  assert.equal(shouldPoll([failed('transcription_failed', '2026-12-04T11:45:00Z')], false, now), true)
  assert.equal(shouldPoll([failed('transcription_failed', '2026-12-04T11:00:00Z')], false, now), false)
  assert.equal(shouldPoll([failed('transcription_failed', null)], false, now), false)
  assert.equal(shouldPoll([failed('lobby_timeout', '2026-12-04T11:59:00Z')], false, now), false)
  assert.equal(shouldPoll([failed('transcription_failed', '2026-12-04T11:59:00Z')], true, now), false)
})

test('announcements: newest run changes and any run entering the lobby, nothing on first load', () => {
  const r = (id, state, extra = {}) => ({ id, state, provider: 'meet', title: id, ...extra })
  assert.deepEqual(announcementsFor(null, [r('a', 'lobby')]), [])
  const prev = new Map([['a', 'invited'], ['b', 'joining'], ['c', 'joined']])
  assert.deepEqual(announcementsFor(prev, [r('a', 'invited'), r('b', 'lobby', { bot_name: 'Acme' }), r('c', 'recording')]),
    ['b: Waiting to be admitted. Admit Acme in your meeting.'])
  assert.deepEqual(announcementsFor(prev, [r('a', 'failed', { failure_reason: 'lobby_timeout' })]),
    ['a: Failed. Nobody admitted the bot in time.'])
  assert.deepEqual(announcementsFor(prev, [r('n', 'invited'), r('a', 'invited')]), ['n: Invited.'])
  assert.deepEqual(announcementsFor(prev, [r('a', 'invited')]), [])
  assert.equal(runTitle({ provider: 'teams', title: null }), 'Microsoft Teams meeting')
})

test('listShouldContinue: retries until the first success and while failing, then follows shouldPoll', () => {
  const done = [{ id: 'a', state: 'complete' }]
  assert.equal(listShouldContinue({ everLoaded: false, failures: 1, runs: [], hidden: false }), true)
  assert.equal(listShouldContinue({ everLoaded: false, failures: 0, runs: [], hidden: false }), true)
  assert.equal(listShouldContinue({ everLoaded: true, failures: 2, runs: done, hidden: false }), true)
  assert.equal(listShouldContinue({ everLoaded: true, failures: 0, runs: done, hidden: false }), false)
  assert.equal(listShouldContinue({ everLoaded: true, failures: 0, runs: [{ id: 'b', state: 'lobby' }], hidden: false }), true)
  assert.equal(listShouldContinue({ everLoaded: false, failures: 3, runs: [], hidden: true }), false)
})

test('authorization failures stop list polling; other failures keep retrying', () => {
  assert.equal(isFatalListError({ status: 401 }), true)
  assert.equal(isFatalListError({ status: 403 }), true)
  for (const status of [404, 429, 500, 502, 503, undefined]) assert.equal(isFatalListError({ status }), false, String(status))
  assert.equal(listShouldContinue({ everLoaded: false, failures: 1, runs: [], hidden: false, fatal: true }), false)
  assert.equal(listShouldContinue({ everLoaded: true, failures: 0, runs: [{ id: 'a', state: 'lobby' }], hidden: false, fatal: true }), false)
})

test('auth generation: responses started before access was lost are discarded', () => {
  const auth = createAuthGeneration()
  const before = auth.ticket()
  assert.equal(auth.isCurrent(before), true)
  auth.revoke()
  assert.equal(auth.isCurrent(before), false, 'a Start/Cancel that began before the 401/403 must not restore its run')
  const after = auth.ticket()
  assert.equal(auth.isCurrent(after), true)
  auth.revoke()
  assert.equal(auth.isCurrent(after), false)
})
