import { nameKey, nameMatches } from './names.js'

// Roster rows from VG `GET /persons?projection=detail`. Names live under `detail`, the village under
// `village.villageId`. A role is held when its status is present (Active or Dropped).
export function buildRoster (persons) {
  return persons.map((p) => ({
    personId: String(p.personId),
    firstName: p.detail?.firstName ?? null,
    lastName: p.detail?.lastName ?? null,
    nickname: p.detail?.nickname ?? null,
    email: (p.email ?? '').trim().toLowerCase() || null,
    villageId: p.village?.villageId != null ? String(p.village.villageId) : null,
    isMember: p.memberStatus != null,
    isVolunteer: p.volunteerStatus != null
  }))
}

// An unknown village (null, undefined, 0, '0') is one value.
export function rememberedKey (role, key, villageId) {
  const v = villageId == null || String(villageId) === '0' ? '0' : String(villageId)
  return `${role}|${v}|${key}`
}

// Ascending by numeric value, as VG sorts them.
export const sortIds = (ids) => ids.map(String).sort((a, b) => Number(a) - Number(b))

export function buildRemembered (nameMatchRows) {
  const map = new Map()
  for (const r of nameMatchRows) {
    const personId = r.personId == null ? null : String(r.personId)
    map.set(rememberedKey(r.role, r.nameKey, r.villageId), {
      personId,
      // A split (member only) lists every person; any other answer is its one person.
      personIds: r.personIds?.length ? sortIds(r.personIds) : (personId == null ? [] : [personId]),
      ignore: Boolean(r.ignore)
    })
  }
  return map
}

const found = (personId, how) => ({ personId, personIds: [personId], how })
const candidatesOf = (people) => [...new Set(people.map((p) => p.personId))].sort()

// Returns { personId, personIds, how } | { ignore: true } | { personId: null, candidates }.
// When unsure it holds: a report counted under the wrong person is the worst outcome.
export function matchPerson ({ role, typed, email, villageId }, roster, remembered) {
  const answer = remembered.get(rememberedKey(role, nameKey(typed?.raw), villageId))
  if (answer) {
    if (answer.ignore) return { ignore: true }
    // A person deleted since staff answered is no answer; VG would refuse the write.
    // A split names several members, each of whom must still be on the roster, or it is no answer.
    if (role === 'member' && answer.personIds.length >= 2 && answer.personIds.every((id) => roster.some((p) => p.personId === id))) {
      return { personId: answer.personIds[0], personIds: answer.personIds, how: 'remembered' }
    }
    // (A split's personId is its first person: with one gone, the split is no answer, not a single.)
    if ((role !== 'member' || answer.personIds.length < 2) && answer.personId != null && roster.some((p) => p.personId === answer.personId)) {
      return { personId: answer.personId, personIds: [answer.personId], how: 'remembered' }
    }
  }

  // Never match on half a name.
  if (!nameKey(typed?.first) || !nameKey(typed?.last)) return { personId: null, candidates: [] }

  const fits = roster.filter((p) => nameMatches(typed, p))

  if (role === 'volunteer') {
    // Only volunteers: an email on a member-only person must not name a volunteer.
    const e = (email ?? '').trim().toLowerCase()
    if (e) {
      const byEmail = fits.filter((p) => p.isVolunteer && p.email === e)
      if (byEmail.length === 1) return found(byEmail[0].personId, 'email')
    }
  }

  const holders = fits.filter((p) => (role === 'member' ? p.isMember : p.isVolunteer))

  if (villageId != null && String(villageId) !== '0') {
    const here = holders.filter((p) => p.villageId === String(villageId))
    if (here.length === 1) return found(here[0].personId, 'name-village')
    if (here.length > 1) return { personId: null, candidates: candidatesOf(here) }
  }

  if (holders.length === 1) return found(holders[0].personId, 'name-elsewhere')
  return { personId: null, candidates: candidatesOf(holders) }
}
