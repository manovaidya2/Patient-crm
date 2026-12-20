import { api } from '../api/client.js'

const time = (date) => (date ? new Date(date).getTime() : null)
const day = (ms) => new Date(ms + 330 * 60000).toISOString().slice(0, 10)
const at = (date) => time(date + 'T19:30:00+05:30')
const changed = (a, b) => JSON.stringify(a) !== JSON.stringify(b)
const base = '/performance'
const categories = {
  idea: 'Idea',
  skill: 'Skill',
  improvement: 'Improvement',
  teaching: 'Teaching',
  initiative: 'Initiative',
}
const extension = { pending: 'requested', approved: 'approved', declined: 'denied' }
const keyNames = { K: 'kpi', T: 'tasks', O: 'okr', G: 'growth', B: 'behaviour' }
const mapWeights = (weights, reverse = false) =>
  Object.fromEntries(Object.entries(keyNames).map(([a, b]) => (reverse ? [b, weights[a]] : [a, weights[b]])))

// The CRM owns identity, permissions, work records and reviews. The workspace stores
// the additional charter, workflow and calculation fields against their CRM IDs.
export function performanceData(data, user) {
  const fields = new Map((data.fields || []).map((f) => [[f.kind, f.person, f.key].join('/'), f]))
  const read = (kind, person, key = 'current') => fields.get([kind, person, key].join('/'))?.value
  async function write(kind, person, value, key = 'current') {
    const id = [kind, person, key].join('/')
    const revision = fields.get(id)?.revision || 0
    const result = await api.put(base + '/workspace', { kind, person, key, value, revision })
    fields.set(id, { kind, person, key, value, revision: result.revision })
  }
  const people = data.people
  const head = people.find((p) => p.role === 'head')?._id
  const owner = people.find((p) => p.role === 'owner')?._id
  const person = (id) => people.find((p) => p._id === id)
  function load(defaults, roles) {
    const set = {
      ...defaults,
      deadline: data.deadline,
      ...read('rules', 'global'),
      w: mapWeights(data.weights),
      gCap: data.growthCap,
    }
    const S = {
      v: 2,
      sample: false,
      set,
      roles: read('roles', 'global') || roles,
      emps: [],
      tasks: [],
      reports: [],
      okrs: [],
      contribs: [],
      fb: [],
      warns: [],
      kv: {},
      beh: {},
      prev: {},
      hikes: {},
      locks: {},
      nid: Date.now(),
    }
    for (const p of people) {
      const id = p._id
      const admin = p.role === 'owner',
        lead = p.role === 'head'
      const profile = read('profile', id) || {}
      if (profile.removed && id !== user._id) continue
      const entries = data.entries.filter((r) => r.person === id)
      const reviews = entries.filter((r) => r.kind === 'review')
      const incentive = entries.find((r) => r.kind === 'incentive' && r.month === data.today.slice(0, 7))
      S.emps.push({
        name: p.name,
        roleId: admin ? 'owner' : lead ? 'mktlead' : 'marketing',
        mgr: admin ? null : lead ? owner : head || owner,
        joined: time(p.joined) || at(data.today),
        dept: p.department,
        ...profile,
        id,
        sys: admin ? 'owner' : lead ? 'manager' : 'employee',
        variable: read('pay', id, data.today.slice(0, 7)) ?? incentive?.amount ?? 0,
      })
      S.kv[id] = read('actual', id) || {}
      S.beh[id] = read('rating', id) ?? reviews[0]?.behaviour ?? p.metrics.behaviour ?? 70
      S.prev[id] = reviews[1]?.snapshot?.overall ?? reviews[0]?.snapshot?.overall
      S.hikes[id] = { ...read('self', id), ...read('recommendation', id), ...read('decision', id) }
      for (const t of data.tasks.filter((t) => (t.ownerUser ? t.ownerUser === id : t.ownerRole === p.role))) {
        const extra = read('taskTime', id, t._id)
        S.tasks.push({
          id: t._id + '_' + id,
          crm: t._id,
          assignee: id,
          by: t.createdBy,
          title: t.text,
          created: time(t.createdAt),
          due: extra?.due && day(extra.due) === t.dueDate ? extra.due : at(t.dueDate),
          closedAt: t.done ? time(t.doneAt || t.updatedAt) : null,
          note: t.completionNote || '',
          sla: extra?.sla,
          blockedBy: extra?.blockedBy,
          ext: t.extension?.status
            ? {
                reason: t.extension.reason,
                status: extension[t.extension.status],
                newDue: extra?.ext?.newDue || at(t.extension.date),
                blockedBy: extra?.ext?.blockedBy,
              }
            : null,
        })
      }
    }
    for (const f of fields.values()) {
      if (f.kind === 'lock') S.locks[f.key] = f.value
      if (f.kind === 'profile' && f.person === user._id && f.key === 'additional') {
        for (const [key, values] of Object.entries(f.value)) {
          if (Array.isArray(S[key])) S[key].push(...values)
          else Object.assign(S[key], values)
        }
      }
    }
    for (const r of data.reports) {
      const extra = read('numbers', r.user, r.date)
      S.reports.push({
        emp: r.user,
        date: r.date,
        at: time(r.submittedAt),
        missed: extra?.missed || r.done,
        blockers: r.blockers,
        tomorrow: r.plan,
        vals: extra?.vals || {},
        idea: extra?.idea,
      })
    }
    for (const r of data.entries) {
      const id = r._id,
        emp = r.person,
        date = time(r.createdAt)
      if (r.kind === 'okr' && (!r.quarter || r.quarter === data.quarter)) {
        const extra = read('objective', emp, id)
        S.okrs.push({
          id,
          person: emp,
          level: r.scope === 'department' ? 'dept' : r.scope,
          owner: r.scope === 'department' ? r.department : r.scope === 'company' ? 'company' : emp,
          objective: r.title,
          krs: r.results.map((k) => ({ text: k.name, start: k.start, target: k.target, current: k.current })),
          conf: extra?.conf || 'on',
          note: extra?.note || '',
        })
      }
      if (r.kind === 'growth')
        S.contribs.push({
          id,
          emp,
          date,
          title: r.title,
          problem: r.evidence,
          benefit: r.notes,
          dim: r.category.toLowerCase(),
          stage: r.status === 'approved' ? 3 : 0,
          rej: r.status === 'rejected',
          points: r.points,
          ...read('stage', emp, id),
        })
      if (r.kind === 'feedback')
        S.fb.push({
          id,
          to: emp,
          from: r.createdBy,
          date,
          type: 'coaching',
          sit: r.title,
          beh: r.notes,
          imp: r.evidence,
          ackAt: time(r.acknowledgedAt),
          resp: r.response,
          due: date + 14 * 86400000,
          result: r.status === 'closed' ? 'Closed' : null,
          ...read('followup', emp, id),
        })
      if (r.kind === 'warning')
        S.warns.push({
          id,
          emp,
          level: r.level,
          reason: r.title,
          evidence: r.evidence,
          plan: r.notes,
          by: r.createdBy,
          date,
          resp: r.response,
          closed: r.status === 'closed',
          exp: date + 90 * 86400000,
        })
    }
    return structuredClone(S)
  }

  // Manually added profiles have no CRM login. Keep their records within
  // Performance OS, separate from HR records and Marketing access rights.
  const buckets = ['tasks', 'okrs', 'contribs', 'fb', 'warns']
  const subject = (row) => row.assignee || row.emp || row.to || row.person || row.owner
  function additional(state) {
    const emps = state.emps.filter((e) => !person(e.id))
    const ids = new Set(emps.map((e) => e.id))
    const records = { emps }
    for (const key of buckets) records[key] = state[key].filter((row) => ids.has(subject(row)))
    for (const key of ['kv', 'beh', 'hikes', 'prev'])
      records[key] = Object.fromEntries(Object.entries(state[key]).filter(([id]) => ids.has(id)))
    return records
  }
  async function persist(before, S, points) {
    if (changed(before.set, S.set)) {
      const { w, gCap, ...rules } = S.set
      if (changed(w, before.set.w) || gCap !== before.set.gCap)
        await api.put(base + '/rules', { ...mapWeights(w, true), growthCap: gCap })
      await write('rules', 'global', rules)
    }
    if (changed(before.roles, S.roles)) await write('roles', 'global', S.roles)
    if (changed(additional(before), additional(S))) await write('profile', user._id, additional(S), 'additional')
    for (const p of before.emps.filter((e) => person(e.id))) {
      const id = p.id,
        next = S.emps.find((e) => e.id === id)
      if (!next) {
        await write('profile', id, { removed: true })
        continue
      }
      const profile = (e) => ({ name: e.name, dept: e.dept, mgr: e.mgr || null, joined: e.joined, roleId: e.roleId })
      if (changed(profile(p), profile(next))) await write('profile', id, profile(next))
      if (p.variable !== next.variable) {
        const month = data.today.slice(0, 7)
        if (!data.entries.some((r) => r.kind === 'incentive' && r.person === id && r.month === month)) {
          const { item } = await api.post(base + '/entries', {
            person: id,
            kind: 'incentive',
            title: 'Variable pay · ' + month,
            amount: next.variable,
          })
          data.entries.push(item)
        }
        await write('pay', id, next.variable, month)
      }
      if (before.beh[id] !== S.beh[id]) await write('rating', id, S.beh[id])
      if (changed(before.kv[id], S.kv[id])) await write('actual', id, S.kv[id])
      const h = S.hikes[id] || {},
        old = before.hikes[id] || {}
      for (const [type, keys] of Object.entries({
        self: ['self', 'ask'],
        recommendation: ['rec', 'recNote'],
        decision: ['decision', 'final', 'decNote'],
      })) {
        if (keys.some((k) => h[k] !== old[k])) await write(type, id, Object.fromEntries(keys.map((k) => [k, h[k]])))
      }
      if (
        h.decision &&
        changed(h, old) &&
        (h.decision !== old.decision || h.final !== old.final || h.decNote !== old.decNote)
      ) {
        await api.post(base + '/entries', {
          kind: 'review',
          title: 'Hike decision',
          notes: h.decNote || h.decision,
          behaviour: S.beh[id],
          hike: h.final,
          person: id,
        })
      }
    }
    for (const month of Object.keys(S.locks))
      if (!before.locks[month]) await write('lock', user._id, S.locks[month], month)
    for (const r of S.reports.slice(before.reports.length)) {
      const done = S.tasks
        .filter((t) => t.assignee === r.emp && t.closedAt && day(t.closedAt) === r.date)
        .map((t) => t.title)
        .join(', ')
      await api.post(base + '/reports', {
        date: r.date,
        done: done || r.missed,
        plan: r.tomorrow,
        blockers: r.blockers,
      })
      await write('numbers', r.emp, { idea: r.idea, missed: r.missed, vals: r.vals }, r.date)
    }
    const directoryRecord = (row) => person(subject(row)) || ['company', 'dept'].includes(row.level)
    for (const bucket of buckets) {
      const previous = new Map(before[bucket].filter(directoryRecord).map((v) => [v.id, v]))
      for (const row of S[bucket].filter(directoryRecord)) {
        const old = previous.get(row.id)
        previous.delete(row.id)
        if (!changed(old, row)) continue
        if (bucket === 'tasks') await task(row, old)
        else await entry(bucket, row, old, points)
      }
      for (const old of previous.values()) {
        if (!S.emps.some((e) => e.id === subject(old))) continue
        if (bucket === 'tasks' && old.key) await write('charterTask', old.assignee, { deleted: true }, old.id)
        else await api.del(bucket === 'tasks' ? '/tasks/assigned/' + old.crm : base + '/entries/' + old.id)
      }
    }
  }

  async function task(row, old) {
    if (row.key) {
      const { closedAt, note, ext, blockedBy, due } = row
      return write('charterTask', row.assignee, { closedAt, note, ext, blockedBy, due }, row.id)
    }
    if (!old) {
      const { item } = await api.post('/tasks/assigned', {
        text: row.title,
        ownerUser: row.assignee,
        dueDate: day(row.due),
        priority: 'normal',
      })
      row.crm = item._id
    } else if (row.closedAt) {
      await api.patch('/tasks/assigned/' + row.crm, { done: true, completionNote: row.note })
      return
    } else if (changed(row.ext, old.ext)) {
      const ext = row.ext
      await api.patch(
        base + '/tasks/' + row.crm + '/extension',
        ext.status === 'requested'
          ? { date: day(ext.newDue), reason: ext.reason, newDue: ext.newDue }
          : { decision: ext.status === 'approved' ? 'approved' : 'declined' },
      )
    }
    await write(
      'taskTime',
      row.assignee,
      { due: row.due, sla: row.sla, blockedBy: row.blockedBy, ext: row.ext },
      row.crm,
    )
  }

  async function entry(bucket, row, old, points) {
    const path = base + '/entries'
    const create = async (body) => {
      const { item } = await api.post(path, body)
      row.id = item._id
    }
    const patch = (body) => api.patch(path + '/' + row.id, body)
    if (bucket === 'okrs') {
      if (!old) {
        row.person =
          row.level === 'individual'
            ? row.owner
            : people.find((p) => p._id !== user._id && (row.level === 'company' || p.department === row.owner))?._id
        if (!row.person) throw Error('Choose a department with an assigned person.')
        await create({
          kind: 'okr',
          person: row.person,
          scope: row.level === 'dept' ? 'department' : row.level,
          title: row.objective,
          results: row.krs.map((k) => ({ ...k, name: k.text })),
        })
      } else {
        await patch({ values: row.krs.map((k) => k.current) })
        await write('objective', row.person, { conf: row.conf, note: row.note }, row.id)
      }
    }
    if (bucket === 'contribs') {
      if (!old)
        await create({
          kind: 'growth',
          person: row.emp,
          category: categories[row.dim],
          title: row.title,
          evidence: row.problem,
          notes: row.benefit,
        })
      else {
        if (row.rej || row.stage === 3) await patch({ status: row.rej ? 'rejected' : 'approved', points: points(row) })
        const { stage, rollout, impact, impactLevel, rejReason } = row
        await write('stage', row.emp, { stage, rollout, impact, impactLevel, rejReason }, row.id)
      }
    }
    if (bucket === 'fb') {
      if (!old) await create({ kind: 'feedback', person: row.to, title: row.sit, notes: row.beh, evidence: row.imp })
      else if (row.ackAt !== old.ackAt) return patch({ response: row.resp })
      else if (row.result) await patch({ status: 'closed' })
      const { type, kpi, due, result } = row
      await write('followup', row.to, { type, kpi, due, result }, row.id)
    }
    if (bucket === 'warns') {
      if (!old)
        await create({
          kind: 'warning',
          person: row.emp,
          title: row.reason,
          level: row.level,
          evidence: row.evidence,
          notes: row.plan || row.reason,
        })
      else await patch(row.closed ? { status: 'closed' } : { response: row.resp })
    }
  }
  function restoreTask(task) {
    const state = read('charterTask', task.assignee, task.key)
    if (!state) return task
    const { closedAt, note, ext, blockedBy } = state
    return { ...task, closedAt, note, ext, blockedBy, due: ext?.status === 'approved' ? ext.newDue : task.due }
  }
  return { load, persist, restoreTask }
}
