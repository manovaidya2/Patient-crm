import { useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MARKETING_HOME, marketingModuleUrl } from '../../systems/registry.js';
import { sendMarketingCommand, setMarketingFrame, updateMarketingNavigation } from '../../systems/marketingBridge.js';

const url = marketingModuleUrl({ embedded: true });
const marketingUrl = url.toString();
const marketingOrigin = url.origin;

export default function MarketingCrm() {
  const iframe = useRef(null);
  const page = useParams()['*']?.split('/')[0];
  const pendingPage = useRef(page || '');
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useLayoutEffect(() => {
    setMarketingFrame(iframe.current, marketingOrigin);
    const receive = (event) => {
      if (event.source !== iframe.current?.contentWindow || event.origin !== marketingOrigin || event.data?.type !== 'marketing:state') return;
      const next = event.data;
      updateMarketingNavigation(next);
      if (next.page && next.nav?.length) {
        if (pendingPage.current) {
          const requested = pendingPage.current;
          pendingPage.current = '';
          if (next.page !== requested) {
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
      window.removeEventListener('message', receive);
      setMarketingFrame(null, '');
      updateMarketingNavigation({ nav: [], page: '' });
    };
  }, []);

  useEffect(() => {
    if (page) {
      pendingPage.current = page;
      sendMarketingCommand('go', page);
    }
  }, [page]);

  return (
    <iframe
      ref={iframe}
      title="Marketing CRM"
      src={marketingUrl}
      onLoad={() => {
        sendMarketingCommand('request-state');
        if (page) sendMarketingCommand('go', page);
      }}
      className="block h-[calc(100dvh-3.5rem)] w-full border-0 bg-cream md:h-dvh"
    />
  );
}
