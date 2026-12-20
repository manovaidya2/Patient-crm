import { ROLE_KPIS } from "../config/kpis.js";
import TaskTemplate from "../models/TaskTemplate.js";
import TaskCheck from "../models/TaskCheck.js";
import KpiLog from "../models/KpiLog.js";
import Entry from "../models/PerformanceEntry.js";
import { addDays, dow, periodRange, todayIST } from "../utils/dates.js";
import { httpError } from "../utils/validators.js";
import { autoVal, scorecard } from "./kpiService.js";

export function ranges(period, today = todayIST()) {
  const unit = ["week","lweek"].includes(period) ? "w" : "m";
  let end = today;
  return Array.from({length:3}, (_,i) => {
    if (!i && ["lweek","lmonth"].includes(period)) end = addDays(periodRange(unit,end)[0],-1);
    const range = period === "q90" ? [addDays(end,-89),end] : periodRange(unit,end);
    end = addDays(range[0],-1);
    return range;
  });
}

export function overall(kpi, checklist, weight) {
  const parts = [[kpi,100-weight],[checklist,weight]].filter(([v,w]) => v != null && w > 0);
  return parts.length ? Math.round(parts.reduce((s,[v,w]) => s+v*w,0)/parts.reduce((s,[,w]) => s+w,0)) : null;
}

export async function summary(user, range, weight) {
  const [from,to] = range;
  const [card,checklist] = await Promise.all([
    scorecard(user,"range",to,range),
    autoVal("chk",{user,from,to}),
  ]);
  return {...card,from,to,checklist,overall:overall(card.score,checklist,weight)};
}

export async function details(user, period, weight, reviewsAllowed, appraisal) {
  const today = todayIST();
  const periods = ranges(appraisal ? "month" : period,today);
  const from = addDays(today,-29);
  const [card,previous,older,templates,checks,reviews,logs] = await Promise.all([
    summary(user,periods[0],weight), summary(user,periods[1],weight),
    appraisal ? summary(user,periods[2],weight) : null,
    TaskTemplate.find({ownerRole:user.role,active:true,frequency:"d"}).select("text createdAt").lean(),
    TaskCheck.find({user:user._id,date:{$gte:from},verification:{$ne:"fail"}}).select("template periodKey").lean(),
    reviewsAllowed ? Entry.find({person:user._id,kind:"review"}).select("title notes behaviour createdAt rating decision well gaps nextReview snapshot").sort("-createdAt").lean() : [],
    KpiLog.find({user:user._id,role:user.role}).select("kpi periodStart value note").sort("-periodStart").lean(),
  ]);
  const done = new Set(checks.map(c => c.periodKey+"|"+c.template));
  const remaining = templates.filter(t => !done.has("D"+today+"|"+t._id)).map(t=>t.text);
  const history = [];
  for(let day=from;day<=today;day=addDays(day,1)) {
    if (!dow(day) || (user.createdAt && day < todayIST(user.createdAt))) continue;
    const active = templates.filter(t=>!t.createdAt || todayIST(t.createdAt)<=day);
    if(active.length) history.push({day,value:Math.round(100*active.filter(t=>done.has("D"+day+"|"+t._id)).length/active.length)});
  }
  return {...card,today,previous:previous.overall,months:older ? [older,previous,card] : undefined,
    reviews,logs,remaining,total:templates.length,history};
}

export function validateSetup({role,weight,kras,kpis}) {
  const check = ok => { if(!ok) throw httpError(422,"Check role, unique names, sources, targets and weights."); };
  const name = s => typeof s==="string" && s.trim() && s.length<=120 && !/[.$]/.test(s) && !Object.hasOwn(Object.prototype,s.trim());
  const valid = n => Number.isFinite(n) && n>=0 && n<=100000000;
  check(Object.hasOwn(ROLE_KPIS,role) && valid(weight) && weight<=100 && Array.isArray(kras) && kras.length && kras.length<=25 && Array.isArray(kpis) && kpis.length<=60);
  const areas = {};
  for(const a of kras) {
    check(name(a?.name) && !Object.hasOwn(areas,a.name.trim()) && valid(a.weight) && a.weight>0);
    areas[a.name.trim()]=a.weight;
  }
  const keys = ["manual", ...ROLE_KPIS[role].kpis.map(k=>k.key)];
  const used = new Set();
  const rows = kpis.map(k=>{
    check(name(k?.name) && !used.has(k.name.trim()) && Object.hasOwn(areas,k.kra) && keys.includes(k.key) &&
      ["min","max"].includes(k.dir) && ["w","m","d"].includes(k.period) && ["sum","avg",undefined].includes(k.kind) &&
      valid(k.target) && valid(k.w) && k.w>0);
    used.add(k.name.trim());
    return {name:k.name.trim(),kra:k.kra,key:k.key,dir:k.dir,target:k.target,period:k.period,w:k.w,kind:k.kind};
  });
  return {scoreChecklistWeight:weight,scoreRoles:{[role]:{kras:areas,kpis:rows}}};
}
