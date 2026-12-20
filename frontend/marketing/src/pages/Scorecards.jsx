import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { addDays, LineChart, Modal, Bar, Card, FormModal, num, PageState, Pill, ROLE_LABEL, Ring, Table, Tabs, useApi, useRoute, go } from '../components/ui.jsx'

import './Scorecards.css'

const BAND = { good: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)', none: 'var(--ink3)' }

export function ScoreCard({ card, onManual }) {
  return (
    <Card title={`${card.user.name} · ${ROLE_LABEL[card.user.role]}`} actions={card.score === null ? <Pill>No data</Pill> : <Ring p={card.score} col={BAND[card.band]} />}>
      <div className="stack">
        {card.kras.map((k) => (
          <div key={k.name}>
            <div className="row sm" style={{ justifyContent: 'space-between' }}><b>{k.name} ({k.weight})</b><span>{k.score === null ? 'No data' : `${k.score}%`}</span></div>
            <Bar p={k.score || 0} c={k.score === null ? '' : k.score >= 85 ? 'good' : k.score >= 65 ? 'warn' : 'bad'} />
          </div>
        ))}
        <Table rows={card.kpis} rowKey={(r) => r.name} cols={[
          { k: 'name', l: 'KPI', render: (r) => <>{r.name} {r.key === 'manual' && <Pill>manual</Pill>}</> },
          { k: 'target', l: 'Target', n: 1, render: (r) => `${r.dir === 'min' ? '≥' : '≤'} ${num(r.target)}` },
          { k: 'actual', l: 'Actual', n: 1, render: (r) => (r.actual === null ? <span className="mut">No data</span> : num(r.actual, 1)) },
          { k: 'att', l: 'Score', n: 1, render: (r) => (r.attainment === null ? '–' : `${Math.round(r.attainment)}%`) },
          ...(onManual ? [{ k: 'm', l: '', render: (r) => r.key === 'manual' && <button className="btn sm" onClick={() => onManual(card, r)}>Enter</button> }] : []),
        ]} />
      </div>
    </Card>
  )
}

const periods = {week:'This week',lweek:'Last week',month:'This month',lmonth:'Last month',q90:'Last 90 days'}
const band = n => n == null ? '' : n >= 85 ? 'good' : n >= 65 ? 'warn' : 'bad'
const pct = n => n == null ? '—' : Math.round(n)+'%'
const coverage = c => c.kpis.filter(k => k.actual != null).length
const date = d => new Date(d).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'})
const average = values => {
  const valid = values.filter(v => v != null)
  return valid.length ? valid.reduce((a,b)=>a+b,0)/valid.length : null
}
function Delta({c}) {
  if (c.previous == null || c.overall == null) return null
  const d = c.overall-c.previous
  return <Pill c={d<0?'bad':'good'}>{d>=0?'+':''}{d} vs previous period</Pill>
}
function Status({c}) {
  const r = c.reviews[0]
  const due = !r || (r.nextReview ? r.nextReview <= c.today : Date.parse(c.today)-Date.parse(r.createdAt) >= 30*86400000)
  return <Pill c={due?'warn':''}>{!r?'No review yet':due?'Review due':r.nextReview?'Next '+r.nextReview:'Reviewed '+date(r.createdAt)}</Pill>
}

function Reviews({items}) {
  return <div className="stack">{!items.length && <p className="mut">No reviews recorded yet.</p>}
    {items.map(r=><div className="sev info" key={r._id}><div>
      <b>{date(r.createdAt)} · {r.title} {r.rating && '· '+r.rating+'/5'}</b>
      {r.decision && <Pill>{r.decision}</Pill>}
      {r.well && <div>Went well · {r.well}</div>}{r.gaps && <div>Gaps · {r.gaps}</div>}
      <div>{r.notes}</div>
      {r.snapshot?.from && <div className="sub">{r.snapshot.from} to {r.snapshot.to} · Score {pct(r.snapshot.overall)} · Checklist {pct(r.snapshot.checklist)} · KPIs {pct(r.snapshot.score)}</div>}
      {r.nextReview && <div className="sub">Next review {r.nextReview}</div>}
    </div></div>)}</div>
}

function Individual({c,weight,log,history,showReviews}) {
  const missing = c.kpis.filter(k=>k.actual==null)
  const growth = c.kpis.filter(k=>k.actual!=null && !['chk','team_chk','eod_rate'].includes(k.key)).slice(0,5)
  return <>
    <Card className="sc-summary"><div className="row" style={{gap:24}}>
      <div style={{textAlign:'center'}}>{c.overall!=null && <Ring p={c.overall} size={96} col={BAND[band(c.overall)]}/>}
        <div className="sub">{c.overall==null?'No data':c.overall>=85?'On track':c.overall>=65?'Watch':'Behind'}</div></div>
      <div style={{flex:'1 1 235px'}}><h2>{c.user.name}</h2><div className="sub">{ROLE_LABEL[c.user.role]} · {c.from} to {c.to}</div>
        <div className="row" style={{margin:'10px 0 8px'}}>
          <Pill c={band(c.checklist)}>Checklist {pct(c.checklist)} ({weight}% weight)</Pill>
          <Pill c={band(c.score)}>KPIs {pct(c.score)} ({100-weight}% weight)</Pill>
          <Delta c={c}/><Pill c={missing.length>c.kpis.length/2?'warn':''}>{coverage(c)} of {c.kpis.length} KPIs have data</Pill>
        </div>
        <div className="sub">Today's checklist · {c.total-c.remaining.length} of {c.total} done. The score combines checklist discipline and KPI attainment. Missing values are excluded.</div>
      </div>
    </div></Card>
    <div className="grid g21">
      <Card title="Checklist completion, last 30 days" actions={<span className="sub">Daily tasks done (Sundays excluded)</span>}>
        {c.history.length>1?<LineChart h={170} labels={c.history.map(x=>x.day.slice(5))} series={[{n:'Daily completion',v:c.history.map(x=>x.value),c:'var(--c1)',area:true}]} target={90} targetLabel="Goal" aria="Daily checklist completion"/>:<p className="mut">The trend appears after two working days with daily tasks.</p>}
      </Card>
      <Card title="Growth this role contributed"><div className="stack">{growth.map(k=><div className="sc-line" key={k.name}><span>{k.name}</span><b>{num(k.actual,1)}</b></div>)}{!growth.length && <p className="mut">No results recorded for this period.</p>}</div></Card>
    </div>
    {!c.kras.length && <div className="note">No KRAs are defined for this role.</div>}
    {c.kras.map(a=><Card key={a.name} title={<>{a.name} <span className="sub">weight {a.weight}%</span></>} actions={<Pill c={band(a.score)}>{a.score==null?'No data yet':pct(a.score)}</Pill>}>
      <Table rows={c.kpis.filter(k=>k.kra===a.name)} rowKey={k=>k.name} cols={[
        {k:'name',l:'KPI',render:k=><><b>{k.name}</b><div className="sub"><Pill c={k.key==='manual'?'acc':'info'}>{k.key==='manual'?'Manual':'Auto'}</Pill> {k.key==='manual'?'':k.key.replaceAll('_',' ')}</div></>},
        {k:'target',l:'Target',n:1,render:k=>(k.dir==='max'?'≤ ':'')+num(k.target,2)},
        {k:'actual',l:'Actual',n:1,render:k=>k.actual==null?<span className="mut">No data</span>:<b>{num(k.actual,1)}</b>},
        {k:'bar',l:'Progress',render:k=>k.attainment!=null && <div style={{minWidth:110}}><Bar p={k.attainment} c={band(k.attainment)}/></div>},
        {k:'attainment',l:'Score',n:1,render:k=>k.attainment!=null && <Pill c={band(k.attainment)}>{Math.round(k.attainment)}</Pill>},
        {k:'actions',l:'',render:k=>k.key==='manual' && <div className="row">{log && <button className="btn sm" onClick={()=>log(k)}>+ Log</button>}<button className="btn sm ghost" onClick={()=>history(k)}>History</button></div>},
      ]}/>
    </Card>)}
    <div className="grid g2">
      <Card title="What is remaining"><div className="stack">
        <div className={'sev '+(c.remaining.length?'warn':'good')}><div><b>{!c.total?'No daily tasks assigned':c.remaining.length?c.remaining.length+' daily tasks open today':'All daily tasks done'}</b>{c.remaining.slice(0,4).join(' · ')}</div></div>
        {c.kpis.filter(k=>band(k.attainment)==='bad').map(k=><div key={k.name} className="sev bad"><div><b>{k.name} is at {pct(k.attainment)}</b>Actual {num(k.actual,1)} · Target {num(k.target,2)}</div></div>)}
        {!!missing.length && <div className="sev info"><div><b>{missing.length} KPIs without data</b>{missing.map(k=>k.name).join(' · ')}</div></div>}
      </div></Card>
      {showReviews && <Card title="Latest reviews" actions={<button className="btn sm" onClick={showReviews}>All reviews</button>}><Reviews items={c.reviews.slice(0,3)}/></Card>}
    </div>
  </>
}

function Team({cards,open,reviews}) {
  const sorted = [...cards].sort((a,b)=>(b.overall??-1)-(a.overall??-1))
  const health = average(cards.map(c=>c.overall))
  return <>
    <Card title="Marketing health score" sub="Average overall score for active Marketing staff" actions={<Pill c={band(health)}>{pct(health)}</Pill>}>
      <Bar p={health??0} c={band(health)}/>
    </Card>
    <Card><Table rows={sorted} rowKey={r=>r.user._id} cols={[
      {k:'user',l:'Person',render:c=><><b>{c.user.name}</b><div className="sub">{ROLE_LABEL[c.user.role]}</div></>},
      {k:'overall',l:'Overall',n:1,render:c=><Pill c={band(c.overall)}>{pct(c.overall)}</Pill>},
      {k:'checklist',l:'Checklist',n:1,render:c=>pct(c.checklist)},
      {k:'score',l:'KPIs',n:1,render:c=>pct(c.score)},
      {k:'data',l:'Data',render:c=>coverage(c)+'/'+c.kpis.length},
      {k:'previous',l:'vs previous',render:c=><Delta c={c}/>},
      ...(reviews?[{k:'status',l:'Review',render:c=><Status c={c}/>}]:[]),
      {k:'open',l:'',render:c=><button className="btn sm" onClick={()=>open(c.user._id)}>Open</button>},
    ]}/></Card>
  </>
}

function Appraisal({c,record}) {
  const avg = average(c.months.map(m=>m.overall))
  const scores = k => c.months.map(m=>m.kpis.find(x=>x.name===k.name)?.attainment).filter(x=>x!=null)
  const strong = c.kpis.filter(k=>scores(k).length && scores(k).every(n=>n>=85))
  const gaps = c.kpis.filter(k=>scores(k).some(n=>n<65))
  const ratings = c.reviews.filter(r=>Date.parse(c.today)-Date.parse(r.createdAt)<90*86400000 && r.rating)
  return <>
    <Card title={'Appraisal · '+c.user.name} sub="Three calendar months · Current targets applied to available records" actions={record}>
      <Table rows={c.months} rowKey={m=>m.from} cols={[
        {k:'from',l:'Month',render:m=>m.from.slice(0,7)},
        ...['checklist','score','overall'].map((k,i)=>({k,l:['Checklist','KPIs','Overall'][i],render:m=><Pill c={band(m[k])}>{pct(m[k])}</Pill>})),
      ]}/>
      <div className="row"><b>Average {pct(avg)}</b><span>Review rating over 90 days · {num(average(ratings.map(r=>r.rating)),1)} / 5</span></div>
    </Card>
    <div className="grid g2">{[strong,gaps].map((list,i)=><Card key={i} title={i?'Gaps · below 65% in any month':'Strengths · at least 85% when measured'}>
      {list.map(k=><p key={k.name}>{k.name} · {scores(k).map(pct).join(' / ')}</p>)}{!list.length && 'None recorded.'}
    </Card>)}</div>
    <Card title="Review notes"><Reviews items={c.reviews.slice(0,3)}/></Card>
  </>
}

function Setup({data,edit,reload}) {
  const [role,setRole] = useState('social')
  const [draft,setDraft] = useState(null)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const cfg = data.roles[role]
  const d = draft || {weight:data.weight,kras:Object.entries(cfg.kras).map(([name,weight])=>({name,weight})),kpis:cfg.kpis}
  const update = (group,index,patch) => {
    const rows = d[group].map((row,i)=>i===index?{...row,...patch}:row)
    const next = {...d,[group]:rows}
    if (group==='kras' && patch.name!=null) next.kpis=d.kpis.map(k=>k.kra===d.kras[index].name?{...k,kra:patch.name}:k)
    setDraft(next)
  }
  const input = (group,index,key,type='text') => <input aria-label={group+' '+(index+1)+' '+key} type={type} value={d[group][index][key]} onChange={e=>update(group,index,{[key]:type==='number'&&e.target.value!==''?+e.target.value:e.target.value})}/>
  const select = (i,key,opts) => <select aria-label={'KPI '+(i+1)+' '+key} value={d.kpis[i][key]??''} onChange={e=>update('kpis',i,{[key]:e.target.value||undefined})}>{Object.entries(opts).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
  const remove = (group,i) => <button className="btn sm" disabled={group==='kras' && d.kpis.some(k=>k.kra===d.kras[i].name)} onClick={()=>setDraft({...d,[group]:d[group].filter((_,j)=>i!==j)})}>Remove</button>
  const save = async()=>{
    setBusy(true)
    setError('')
    try { await api.put('/work/scorecards/setup',{role,...d}); await reload(); setDraft(null) }
    catch(e){setError(e.message)} finally {setBusy(false)}
  }
  const sources = Object.fromEntries(data.sources[role].kpis.map(k=>[k.key,k.name]))
  return <>
    <div className="grid g2">
      <Card title="How scoring works" sub="Checklist and KPI weights apply to every role. KRA weights are normalized within a role.">
        <label className="sc-line">Checklist discipline % <input type="number" disabled={!edit || busy} value={d.weight} onChange={e=>setDraft({...d,weight:e.target.value===''?'':+e.target.value})}/></label>
        <div className="sc-line">KPI attainment % <b>{100-d.weight}</b></div>
      </Card>
      <Card title="Role"><select aria-label="Role" disabled={!!draft || busy} value={role} onChange={e=>setRole(e.target.value)}>{Object.keys(data.roles).filter(r=>r!=='owner').map(r=><option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
        <p className="sub">{d.kras.length} KRAs · {d.kpis.length} KPIs · Total weight {d.kras.reduce((s,k)=>s+Number(k.weight),0)}%</p>
        {edit?<div className="row"><button disabled={busy||!draft} className="btn pri sm" onClick={save}>Save changes</button><button className="btn sm" disabled={busy} onClick={()=>{setDraft(null);setError('')}}>Discard</button></div>:'Only the Owner can change scoring rules.'}
        {error && <div className="err">{error}</div>}
      </Card>
    </div>
    <fieldset disabled={!edit||busy}>
      <Card title="KRAs" actions={<button className="btn sm pri" onClick={()=>setDraft({...d,kras:[...d.kras,{name:'',weight:20}]})}>+ Add KRA</button>}>
        {d.kras.map((a,i)=><div className="row" key={i}>{input('kras',i,'name')}{input('kras',i,'weight','number')}% {remove('kras',i)}</div>)}
      </Card>
      <Card title="KPIs" sub="Manual logs are matched by KPI name. Renaming a KPI leaves earlier logs under its former name." actions={<button className="btn sm pri" onClick={()=>setDraft({...d,kpis:[...d.kpis,{name:'',kra:d.kras[0]?.name||'',key:'manual',dir:'min',target:1,w:1,period:'m',kind:'sum'}]})}>+ Add KPI</button>}>
        <div className="tw"><table className="tbl"><thead><tr>{['KPI','KRA','Source','Kind','Better','Target','Per','Weight',''].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{d.kpis.map((k,i)=><tr key={i}>
          <td>{input('kpis',i,'name')}</td><td>{select(i,'kra',Object.fromEntries(d.kras.map(a=>[a.name,a.name])))}</td>
          <td>{select(i,'key',{...sources,manual:'Manual entry'})}</td>
          <td>{select(i,'kind',{'':'Default',sum:'Total',avg:'Average'})}</td><td>{select(i,'dir',{min:'Higher',max:'Lower'})}</td>
          <td>{input('kpis',i,'target','number')}</td><td>{select(i,'period',{d:'Day',w:'Week',m:'Month'})}</td>
          <td>{input('kpis',i,'w','number')}</td><td>{remove('kpis',i)}</td>
        </tr>)}</tbody></table></div>
      </Card>
    </fieldset>
  </>
}

const reviewTypes = ['Weekly check-in','Monthly review','Quarterly appraisal']
const decisions = ['Continue','Increment recommended','Hold','Improvement plan','Promotion discussion']
export default function Scorecards() {
  const {user,can} = useAuth()
  const boss = ['owner','head'].includes(user.role)
  const {params} = useRoute()
  const [modal,setModal] = useState(null)
  const tabs = [['card','Scorecard']]
  if (boss) tabs.push(['team','Team overview'])
  if (can('perfos')) tabs.push(['reviews','Reviews'])
  tabs.push(['appraisal','Appraisal'])
  if (boss) tabs.push(['setup','KRAs & KPIs setup'])
  const tab = tabs.some(([t])=>t===params.tab)?params.tab:'card'
  const period = Object.hasOwn(periods,params.period)?params.period:'month'
  const query = new URLSearchParams({tab:tab==='reviews'?'card':tab,period,person:params.person||''})
  const {loading,error,data,reload} = useApi('/work/scorecards/view?'+query)
  const c = data?.card
  const visit = (next,person=params.person||'',p=period) => go('score',{tab:next,person,period:p})
  const close = ()=>setModal(null)
  const record = c && boss && can('perfos','e') && user._id!==c.user._id && <button className="btn sm pri" onClick={()=>setModal({review:true})}>+ Record a review</button>
  return <div className="sc-page">
    <Tabs tabs={tabs} value={tab} onChange={next=>visit(next)}/>
    <PageState loading={loading} error={error}>
      {data && tab!=='setup' && <div className="row sc-picker">
        {boss && c && <label className="sel">Person <select value={c.user._id} onChange={e=>visit(tab,e.target.value)}>{data.users.map(u=><option key={u._id} value={u._id}>{u.name} · {ROLE_LABEL[u.role]}</option>)}</select></label>}
        {tab!=='appraisal' && <label className="sel">Period <select value={period} onChange={e=>visit(tab,params.person,e.target.value)}>{Object.entries(periods).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>}
        {tab==='team' && <span className="sub">Open a person to see KRAs, KPIs and reviews.</span>}
      </div>}
      {data && !c && !['team','setup'].includes(tab) && <div className="note">No active Marketing staff found.</div>}
      {tab==='card' && c && <Individual c={c} weight={data.weight} log={boss && can('score','e') && (k=>setModal({log:k}))} history={k=>setModal({history:k})} showReviews={can('perfos') && (()=>visit('reviews'))}/>}
      {tab==='team' && data && <Team cards={data.cards} open={id=>visit('card',id)} reviews={can('perfos')}/>}
      {tab==='reviews' && c && <div className="grid g21">
        <Card title={'Reviews · '+c.user.name} actions={record}><Reviews items={c.reviews}/></Card>
        <Card title="Review rhythm"><div className="stack">{reviewTypes.map((t,i)=><div key={t} className="sev info"><div><b>{t}</b>{['Discuss scores, blockers and next week.','Check KPI gaps and learning goals.','Review the three-month trend and growth.'][i]}</div></div>)}<Status c={c}/></div></Card>
      </div>}
      {tab==='appraisal' && c && <Appraisal c={c} record={record}/>}
      {tab==='setup' && data && <Setup data={data} edit={user.role==='owner' && can('score','e') && can('settings','e')} reload={reload}/>}
    </PageState>
    {c && modal?.history && <Modal title={'History · '+modal.history.name} onClose={close}><Table rows={c.logs.filter(x=>x.kpi===modal.history.name)} cols={[{k:'periodStart',l:'Date'},{k:'value',l:'Value'},{k:'note',l:'Note'}]}/></Modal>}
    {c && modal?.log && <FormModal title={'Log a value · '+modal.log.name} onClose={close} note="One value per date. Saving again replaces that date’s value." initial={{date:c.to<c.today?c.to:c.today}}
      fields={[{k:'date',l:'Date',t:'date'},{k:'value',l:'Value',t:'number'},{k:'note',l:'Note',t:'area'}]}
      onSubmit={async v=>{await api.post('/work/scorecards/manual',{...v,userId:c.user._id,kpi:modal.log.name});await reload()}}/>}
    {c && modal?.review && <FormModal title={'Record a review · '+c.user.name} onClose={close} note={'Snapshot · '+c.from+' to '+c.to+' · '+pct(c.overall)}
      initial={{title:reviewTypes[1],decision:decisions[0],nextReview:addDays(c.today,30),behaviour:c.reviews[0]?.behaviour??70}}
      fields={[{k:'title',t:'sel',o:reviewTypes,req:true,l:'Type'},{k:'rating',l:'Rating (1–5)',t:'number'},{k:'decision',l:'Decision',t:'sel',o:decisions,req:true},{k:'behaviour',l:'Behaviour score (0–100)',t:'number'},{k:'well',l:'What went well',t:'area'},{k:'gaps',l:'Gaps',t:'area'},{k:'notes',l:'Notes and next steps',t:'area'},{k:'nextReview',l:'Next review',t:'date'}]}
      onSubmit={async v=>{if(!v.rating)throw Error('Choose a rating.');await api.post('/performance/entries',{...v,kind:'review',person:c.user._id,period:tab==='appraisal'?'month':period});await reload()}}/>}
  </div>
}
