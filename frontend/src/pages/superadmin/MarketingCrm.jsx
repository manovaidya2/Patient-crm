import { useLayoutEffect, useRef, useState } from 'react';
import api from '../../api/axios.js';
import { useNavigate, useParams } from 'react-router-dom';
import { MARKETING_HOME, marketingModuleUrl } from '../../systems/registry.js';
import { sendMarketingCommand, setMarketingFrame, updateMarketingNavigation } from '../../systems/marketingBridge.js';

const url = marketingModuleUrl({ embedded: true });
const marketingUrl = url.toString();
const marketingOrigin = url.origin;

export default function MarketingCrm() {
  const iframe = useRef(null);
  const [failed, setFailed] = useState(false);
  const page = useParams()['*']?.split('/')[0];
  const initialUrl = useRef(page ? marketingUrl + '#' + encodeURIComponent(page) : marketingUrl);
  const pendingPage = useRef(page || '');
  const activePage = useRef('');
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useLayoutEffect(() => {
    setMarketingFrame(iframe.current, marketingOrigin);
    const frame = iframe.current.contentWindow;
    let session;
    const timeout = window.setTimeout(() => setFailed(true), 30000);
    const receive = (event) => {
      if (event.source !== frame || event.origin !== marketingOrigin) return;
      if (event.data?.type === 'marketing:ready') {
        session ??= api.post('/platform/marketing-session');
        session.then(({ data }) => {
          if (iframe.current?.contentWindow === frame) {
            window.clearTimeout(timeout);
            frame.postMessage({ type: 'marketing:session', token: data.token }, marketingOrigin);
          }
        }).catch(() => setFailed(true));
        return;
      }
      if (event.data?.type !== 'marketing:state') return;
      const next = event.data;
      activePage.current = next.page || '';
      updateMarketingNavigation(next);
      if (next.page && next.nav?.length) {
        if (pendingPage.current) {
          const requested = pendingPage.current;
          pendingPage.current = '';
          if (next.page !== requested && next.nav.some(([, pages]) => pages.some(([key]) => key === requested))) {
            pendingPage.current = requested;
            sendMarketingCommand('go', requested);
            return;
          }
        }
        const target = `${MARKETING_HOME}/${encodeURIComponent(next.page)}`;
        if (window.location.pathname !== target) navigateRef.current(target, { replace: true });
      }
    };
    window.addEventListener('message', receive);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('message', receive);
      setMarketingFrame(null, '');
      updateMarketingNavigation({ nav: [], page: '' });
    };
  }, []);

  useLayoutEffect(() => {
    pendingPage.current = page && activePage.current !== page ? page : '';
    if (pendingPage.current) {
      sendMarketingCommand('go', page);
      sendMarketingCommand('request-state');
    }
  }, [page]);

  if (failed) return (
    <div className="p-6" role="alert">
      Marketing could not connect. <button className="font-semibold underline" onClick={() => window.location.reload()}>Retry</button>
    </div>
  );
  return (
    <iframe
      ref={iframe}
      title="Marketing CRM"
      src={initialUrl.current}
      onLoad={() => {
        sendMarketingCommand('request-state');
        if (page) sendMarketingCommand('go', page);
      }}
      className="block h-[calc(100dvh-3.5rem)] w-full border-0 bg-cream md:h-dvh"
    />
  );
}
