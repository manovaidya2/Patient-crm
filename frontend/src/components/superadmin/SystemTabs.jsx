import { useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Briefcase, Shield, MapPin, SlidersVertical, Calendar, Book, Grid2X2, Globe, Star, FileText, Activity, Target, Zap, Sparkle, TrendingUp, Users, LayoutDashboard, LogOut, Settings2, Layers, Search } from 'lucide-react';
const leadIcons = { team:Briefcase,training:Book,sops:Book,approve:Shield,assets:MapPin,tech:SlidersVertical,connect:Zap,scale:MapPin,activity:Activity,access:Shield,settings:SlidersVertical, content: Calendar, wdesk: Book, cauto: Sparkle, cstrat: Target, cplan: Calendar, cprod: Layers, pplay: Book, orgeng: TrendingUp, platforms: Grid2X2, social: TrendingUp, seo: Globe, seoap: Search, trust: Star, orm: Star, pr: FileText, growth: Zap, track: Activity, engine: Target, ads: Zap, aplan: Sparkle, adeng: Zap, budget: TrendingUp, bridge: Users, smx: TrendingUp, strategy: Layers, intel: Search, lab: Sparkle };
import useBusinessSystems from '../../hooks/useBusinessSystems.js';
import { OPERATION_KEY } from '../../constants/platform.js';
import { MARKETING_HOME, MARKETING_SYSTEM, SYSTEM_MODULES, systemModule } from '../../systems/registry.js';
import { sendMarketingCommand, useMarketingNavigation } from '../../systems/marketingBridge.js';

// The Super Admin's sidebar: a tab per business system on top; the open system's own menu below
// (Operation = the current CRM menu).
const STORE_KEY = 'crm_super_system';
export const SUPER_SETTINGS_PATH = '/admin/super/systems';
export const systemHomePath = (key) => (key === OPERATION_KEY ? '/admin' : systemModule(key)?.home || `/admin/super/system/${encodeURIComponent(key)}`);
const readStored = () => { try { return localStorage.getItem(STORE_KEY) || OPERATION_KEY; } catch { return OPERATION_KEY; } };
const remember = (key) => { try { localStorage.setItem(STORE_KEY, key); } catch { /* optional */ } };

// The open system: from the page address (a system's own pages), else the last one picked while on the Super Admin's
// own pages (settings), else Operation.
const useSelectedSystem = () => {
  const { pathname } = useLocation();
  const home = pathname.match(/^\/admin\/super\/system\/([^/]+)/);
  if (home) return decodeURIComponent(home[1]);
  const built = Object.entries(SYSTEM_MODULES).find(([, module]) => module.basePath && pathname.startsWith(module.basePath));
  if (built) return built[0];
  if (pathname.startsWith('/admin/super')) return readStored();
  return OPERATION_KEY;
};

// For the sidebar: the system whose menu replaces the Operation menu (null = Operation, or not the Super Admin).
export const useOtherSystem = (user) => {
  const selected = useSelectedSystem();
  return user?.isSuperAdmin && selected !== OPERATION_KEY ? selected : null;
};

const itemClass = (collapsed) => ({ isActive }) => `flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium leading-tight transition-colors duration-150 ${collapsed ? 'justify-center px-0' : ''} ${isActive ? 'bg-teal-700 text-offwhite-100 shadow-sm' : 'text-teal-100/70 hover:bg-teal-800 hover:text-offwhite-100'}`;

export default function SystemTabs({ collapsed, onNavigate }) {
  const navigate = useNavigate();
  const { systems } = useBusinessSystems();
  const selected = useSelectedSystem();
  useEffect(() => { remember(selected); }, [selected]);
  const availableSystems = systems.some((system) => system.key === MARKETING_SYSTEM.key)
    ? systems
    : [...systems, MARKETING_SYSTEM];
  const tabs = availableSystems.filter((system) => system.isActive !== false || system.key === selected);
  const current = availableSystems.find((system) => system.key === selected);

  if (collapsed) {
    return (
      <div className="flex justify-center border-b border-offwhite-100/10 py-2">
        <span title={current?.name || 'Operation'} className="flex h-7 w-7 items-center justify-center rounded-md bg-teal-700 text-[11px] font-bold text-offwhite-100">
          {(current?.name || 'Operation').slice(0, 1).toUpperCase()}
        </span>
      </div>
    );
  }
  const open = (key) => { remember(key); navigate(systemHomePath(key)); onNavigate?.(); };
  return (
    <div className="border-b border-offwhite-100/10 px-3 py-3">
      <nav aria-label="Business systems" className="flex flex-wrap justify-center gap-1.5">
        {tabs.map((system) => {
          const active = system.key === selected;
          return (
            <button key={system.key} type="button" onClick={() => open(system.key)} aria-current={active ? 'true' : undefined} title={system.name}
              className={`w-[calc(50%-3px)] truncate rounded-lg px-2 py-1.5 text-[12.5px] font-semibold transition-colors duration-150 ${active ? 'bg-teal-700 text-offwhite-100 shadow-sm' : 'text-teal-100/75 hover:bg-teal-800 hover:text-offwhite-100'}`}>
              {system.name}
            </button>
          );
        })}
      </nav>
      <NavLink to={SUPER_SETTINGS_PATH} onClick={onNavigate} className={({ isActive }) => `mt-2 flex items-center gap-2 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${isActive ? 'bg-teal-700 text-offwhite-100' : 'text-teal-100/60 hover:bg-teal-800 hover:text-offwhite-100'}`}>
        <Settings2 size={14} className="shrink-0" />Super Admin settings
      </NavLink>
    </div>
  );
}

// The menu of a system other than Operation: its built pages, or its home page until they are built.
export function SystemNav({ systemKey, collapsed, onNavigate }) {
  const { systems } = useBusinessSystems();
  const marketing = useMarketingNavigation();
  const system = systems.find((s) => s.key === systemKey);
  const module = systemModule(systemKey);
  const items = module?.navItems?.length ? module.navItems : [{ to: systemHomePath(systemKey), icon: LayoutDashboard, label: `${system?.name || 'System'} home`, end: true }];
  if (systemKey === 'marketing' && marketing.nav.length) {
    return <>
      {marketing.nav.map(([group, pages]) => <div key={group} className="pt-3">
        {!collapsed && <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-teal-100/50">{group}</p>}
        {pages.map(([key, label]) => { const Icon = leadIcons[key] || LayoutDashboard; return <NavLink key={key} to={`${MARKETING_HOME}/${key}`} onClick={onNavigate} title={collapsed ? label : undefined} className={itemClass(collapsed)}>
          {(collapsed || leadIcons[key]) && <Icon size={16} strokeWidth={2} className="shrink-0" />}
          {!collapsed && <span className="min-w-0 flex-1 break-words">{label}</span>}
          {!collapsed && key==='approve' && marketing.pending>0 && <span className="rounded-full bg-amber-500 px-2 text-xs font-bold text-teal-950">{marketing.pending}</span>}
        </NavLink> })}
      </div>)}
      <button type="button" onClick={() => sendMarketingCommand('logout')} title={collapsed ? 'Marketing sign out' : undefined} className={`mt-4 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-teal-100/70 hover:bg-teal-800 hover:text-offwhite-100 ${collapsed ? 'justify-center' : ''}`}>
        <LogOut size={16} />{!collapsed && 'Marketing sign out'}
      </button>
    </>;
  }
  return (
    <>
      {items.map(({ to, icon: Icon, label, end }) => (
        <NavLink key={to} to={to} end={end} onClick={onNavigate} title={collapsed ? label : undefined} className={itemClass(collapsed)}>
          <Icon size={16} strokeWidth={2} className="shrink-0" />
          {!collapsed && <span className="min-w-0 flex-1 break-words">{label}</span>}
        </NavLink>
      ))}
      {!module && !collapsed && <p className="px-3 py-3 text-[11.5px] leading-snug text-teal-100/50">The pages of this system are not built yet. They will show here once built.</p>}
    </>
  );
}
