import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Home,
  CalendarCheck,
  BarChart3,
  ListChecks,
  ChevronDown,
  Briefcase,
  Shield,
  MapPin,
  SlidersVertical,
  Calendar,
  Book,
  Grid2X2,
  Globe,
  Star,
  FileText,
  Activity,
  Target,
  Zap,
  Sparkle,
  TrendingUp,
  Users,
  LayoutDashboard,
  LogOut,
  Settings2,
  Layers,
  Search,
} from 'lucide-react';
import { MARKETING_HOME } from '../../systems/registry.js';
import { sendMarketingCommand } from '../../systems/marketingBridge.js';

const pageIcons = {
  owner: LayoutDashboard,
  home: Home,
  rdesk: Briefcase,
  myday: CalendarCheck,
  perfos: TrendingUp,
  score: Target,
  reports: FileText,
  insights: BarChart3,
  partners: Users,
  verify: ListChecks,
  team: Briefcase,
  training: Book,
  sops: Book,
  approve: Shield,
  assets: MapPin,
  tech: SlidersVertical,
  connect: Zap,
  scale: MapPin,
  activity: Activity,
  access: Shield,
  settings: SlidersVertical,
  content: Calendar,
  wdesk: Book,
  cauto: Sparkle,
  cstrat: Target,
  cplan: Calendar,
  cprod: Layers,
  pplay: Book,
  orgeng: TrendingUp,
  platforms: Grid2X2,
  social: TrendingUp,
  seo: Globe,
  seoap: Search,
  trust: Star,
  orm: Star,
  pr: FileText,
  growth: Zap,
  track: Activity,
  engine: Target,
  ads: Zap,
  aplan: Sparkle,
  adeng: Zap,
  budget: TrendingUp,
  bridge: Users,
  smx: TrendingUp,
  strategy: Layers,
  intel: Search,
  lab: Sparkle,
};
const groups = {
  'Lead Engine': Target,
  Strategy: Layers,
  'Content & platforms': Calendar,
  'Growth partners': Users,
  'Operating system': Settings2,
};
const storageKey = 'marketing_sidebar_groups';
function readGroups() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch {
    return {};
  }
}

function Badge({ count }) {
  if (!count) return null;
  return (
    <span
      aria-label={count + ' waiting for you'}
      className="rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white"
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

export default function MarketingNav({ marketing, collapsed, onNavigate }) {
  const [expanded, setExpanded] = useState(readGroups);
  const toggle = (group, open) => {
    const next = { ...expanded, [group]: !open };
    setExpanded(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Session only. */
    }
  };
  const renderLink = ([key, label]) => {
    const Icon = pageIcons[key] || LayoutDashboard;
    const count = key === 'approve' ? marketing.pending : 0;
    return (
      <NavLink
        key={key}
        to={MARKETING_HOME + '/' + key}
        onClick={onNavigate}
        title={collapsed ? label : undefined}
        aria-label={label}
        className={({ isActive }) =>
          'relative flex items-center gap-2.5 rounded-lg py-2 text-[12.5px] font-medium leading-tight transition-colors duration-150 ' +
          (collapsed ? 'justify-center px-0 ' : 'px-3 ') +
          (isActive
            ? 'bg-teal-700 text-offwhite-100 shadow-sm'
            : 'text-teal-100/70 hover:bg-teal-800 hover:text-offwhite-100')
        }
      >
        <Icon size={16} strokeWidth={2} className="shrink-0" />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 break-words">{label}</span>
            <Badge count={count} />
          </>
        )}
        {collapsed && count > 0 && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-orange-500" />}
      </NavLink>
    );
  };
  return (
    <>
      {marketing.nav.map(([group, pages]) => {
        if (collapsed || group === 'Overview' || marketing.nav.length === 1)
          return (
            <div key={group} className="space-y-0.5">
              {pages.map(renderLink)}
            </div>
          );
        const active = pages.some(([key]) => key === marketing.page);
        const open = active || !!expanded[group];
        const Icon = groups[group] || Layers;
        return (
          <div key={group} className="pt-1">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => toggle(group, open)}
              className={
                'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12px] font-bold transition-colors ' +
                (active ? 'text-offwhite-100' : 'text-teal-100/80 hover:bg-teal-800 hover:text-offwhite-100')
              }
            >
              <Icon size={15} strokeWidth={2} className="shrink-0" />
              <span className="min-w-0 flex-1 leading-tight">{group}</span>
              {!open && pages.some(([key]) => key === 'approve') && <Badge count={marketing.pending} />}
              <ChevronDown size={14} className={'shrink-0 transition-transform ' + (open ? 'rotate-180' : '')} />
            </button>
            {open && (
              <div className="ml-[18px] mt-0.5 space-y-0.5 border-l border-offwhite-100/10 pl-1 [&_a]:!px-2.5">
                {pages.map(renderLink)}
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => sendMarketingCommand('logout')}
        aria-label="Marketing sign out"
        title={collapsed ? 'Marketing sign out' : undefined}
        className={
          'mt-4 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-teal-100/70 hover:bg-teal-800 hover:text-offwhite-100 ' +
          (collapsed ? 'justify-center' : '')
        }
      >
        <LogOut size={16} />
        {!collapsed && 'Marketing sign out'}
      </button>
    </>
  );
}
