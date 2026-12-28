import React, { Suspense, useState, useEffect } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Keyboard, Menu, Search, User, Wallet, X } from 'lucide-react';
import { AdSenseSlot } from './AdSenseSlot';
import { AuthModal } from './AuthModal';
import { TopUpModal } from './TopUpModal';
import { KeyboardShortcutsDialog } from './KeyboardShortcutsDialog';
import { AUTH_EVENT, CREDITS_REQUIRED_EVENT } from '../lib/api';
import { AUTH_REQUIRED_EVENT } from '../lib/paywall';

function useIsLoggedIn() {
  const [loggedIn, setLoggedIn] = useState(() => {
    if (typeof window !== 'undefined') {
      if (window.userData?.authenticated) return true;
      if (localStorage.getItem('op_api_key')) return true;
    }
    return false;
  });

  useEffect(() => {
    const check = () => {
      const authed = !!(window.userData?.authenticated || localStorage.getItem('op_api_key'));
      setLoggedIn(authed);
    };
    // Re-check on storage changes (cross-tab), custom auth-change event (same-tab), and focus
    window.addEventListener('storage', check);
    window.addEventListener('focus', check);
    window.addEventListener('auth-change', check);
    window.addEventListener(AUTH_EVENT, check);
    return () => {
      window.removeEventListener('storage', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('auth-change', check);
      window.removeEventListener(AUTH_EVENT, check);
    };
  }, []);

  return loggedIn;
}

const networkLinks = [
  { label: 'App.nz', href: 'https://app.nz' },
  { label: 'Netwrck', href: 'https://netwrck.com' },
  { label: 'Text-Generator.io', href: 'https://text-generator.io' },
  { label: 'Codex Infinity', href: 'https://codex-infinity.com' },
  { label: 'OpenPaths', href: 'https://openpaths.io' },
  { label: 'AI Art Generator', href: 'https://ebank.nz' },
  { label: 'AIArt-Generator.art', href: 'https://aiart-generator.art' },
  { label: 'SiteSim', href: 'https://sitesim.net' },
  { label: 'SimplexGen', href: 'https://simplexgen.com' },
  { label: 'DictatorFlow', href: 'https://dictatorflow.com' },
  { label: 'Ring.nz', href: 'https://ring.nz' },
  { label: 'ChatGibidy', href: 'https://chatgibidy.com' },
  { label: 'BitBank', href: 'https://bitbank.nz' },
  { label: 'ExperimentFlow', href: 'https://experimentflow.com' },
  { label: 'Evangeler', href: 'https://evangeler.com' },
  { label: 'Hires.nz', href: 'https://hires.nz' },
  { label: 'How.nz', href: 'https://how.nz' },
  { label: 'V5 Games', href: 'https://v5games.com' },
  { label: 'Addicting Word Games', href: 'https://addictingwordgames.com' },
  { label: 'Big Multiplayer Chess', href: 'https://bigmultiplayerchess.com' },
  { label: 'Word Smashing', href: 'https://wordsmashing.com' },
  { label: 'reWord Game', href: 'https://rewordgame.com' },
  { label: 'Multiplication Master', href: 'https://multiplicationmaster.com' },
];

// Every destination, rendered in the dropdown menu.
const allNavLinks = [
  { label: 'Models', to: '/models', match: (path: string) => path === '/models' },
  { label: 'Evals', to: '/evals', match: (path: string) => path === '/evals' || path === '/image-evals' },
  { label: 'Pricing', to: '/pricing', match: (path: string) => path === '/pricing' },
  { label: 'BYOK', to: '/byok', match: (path: string) => path === '/byok' },
  { label: 'Providers', to: '/providers', match: (path: string) => path.startsWith('/providers') },
  { label: 'Stats', to: '/stats', match: (path: string) => path === '/stats' },
  { label: 'Status', to: '/status', match: (path: string) => path === '/status' },
  { label: 'Apps', to: '/apps/', match: (path: string) => path === '/apps' || path.startsWith('/apps/') },
  { label: 'Docs', to: '/docs', match: (path: string) => path === '/docs' },
  { label: 'Integrations', to: '/integrations', match: (path: string) => path === '/integrations' },
  { label: 'MCP', to: '/mcp', match: (path: string) => path === '/mcp' },
  { label: 'Playground', to: '/playground', match: (path: string) => path === '/playground' },
  { label: 'Agents', to: '/agents', match: (path: string) => path.startsWith('/agents') },
  { label: 'Fusion', to: '/fusion', match: (path: string) => path === '/fusion' },
  { label: 'Artifacts', to: '/artifacts', match: (path: string) => path.startsWith('/artifacts') },
  { label: 'Compound', to: '/compound', match: (path: string) => path === '/compound' },
  { label: 'Prompts', to: '/prompts', match: (path: string) => path.startsWith('/prompts') },
  { label: 'Skills', to: '/skills', match: (path: string) => path.startsWith('/skills') },
  { label: 'Tools', to: '/tools', match: (path: string) => path === '/tools' || path.startsWith('/tools/') || path === '/image-to-3d' || path === '/text-to-3d' || path === '/rig-3d' || path === '/retexture-3d' || path === '/text-to-image' || path === '/gpt-image' || path === '/video-extension' },
  { label: 'Search', to: '/search', match: (path: string) => path === '/search' },
  { label: 'Art', to: '/art', match: (path: string) => path === '/art' },
  { label: 'Blog', to: '/blog', match: (path: string) => path.startsWith('/blog') },
  { label: 'Alternatives', to: '/alternatives', match: (path: string) => path.startsWith('/alternatives') },
  { label: 'Use cases', to: '/use-cases', match: (path: string) => path.startsWith('/use-cases') },
];

// The bar only has room for a handful. The full set stayed inline until it
// outgrew the width and started colliding with the logo, so the top bar now
// carries the core destinations and the menu button holds the rest.
const BAR_LABELS = ['Models', 'Pricing', 'Docs', 'Playground', 'Tools', 'Providers', 'Evals', 'Blog'];
const primaryNavLinks = BAR_LABELS
  .map(label => allNavLinks.find(link => link.label === label))
  .filter((link): link is (typeof allNavLinks)[number] => Boolean(link));

function accountInitials() {
  if (typeof window === 'undefined') return '';
  const user = window.userData;
  const source = user?.name || user?.email || '';
  const parts = source
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean);
  return parts.slice(0, 2).map(part => part[0]?.toUpperCase()).join('');
}

export function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const isPlayground = location.pathname === '/playground';
  const showAds = !isPlayground && !['/account', '/usage', '/admin'].some(path => location.pathname === path || location.pathname.startsWith(`${path}/`));
  const isLoggedIn = useIsLoggedIn();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [authSurface, setAuthSurface] = useState<string | null>(null);
  const [topUpSurface, setTopUpSurface] = useState<string | null>(null);
  const initials = accountInitials();

  useEffect(() => {
    setMobileMenuOpen(false);
    setShortcutsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editable = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'));
      const dialogOpen = Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
      const questionMark = event.key === '?' || (event.key === '/' && event.shiftKey);

      if (dialogOpen && !(shortcutsOpen && questionMark)) return;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setMobileMenuOpen(false);
        navigate('/search', { state: { focusSearch: true } });
        return;
      }

      if (editable || event.metaKey || event.ctrlKey || event.altKey) return;

      if (questionMark) {
        event.preventDefault();
        setMobileMenuOpen(false);
        setShortcutsOpen(open => !open);
        return;
      }

      if (event.key === '/') {
        event.preventDefault();
        setMobileMenuOpen(false);
        const searchInput = document.querySelector<HTMLElement>('[data-keyboard-search]');
        if (searchInput) searchInput.focus();
        else navigate('/search', { state: { focusSearch: true } });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, shortcutsOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const openTopUp = (e: Event) => setTopUpSurface((e as CustomEvent<{ surface?: string }>).detail?.surface || 'credits_required');
    const openAuth = () => setAuthSurface('paywall');
    window.addEventListener(CREDITS_REQUIRED_EVENT, openTopUp);
    window.addEventListener(AUTH_REQUIRED_EVENT, openAuth);
    return () => {
      window.removeEventListener(CREDITS_REQUIRED_EVENT, openTopUp);
      window.removeEventListener(AUTH_REQUIRED_EVENT, openAuth);
    };
  }, []);

  return (
    <div className={`bg-black text-white font-sans selection:bg-white selection:text-black flex flex-col ${isPlayground ? 'h-screen overflow-hidden' : 'min-h-screen'}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded focus:bg-white focus:px-4 focus:py-2 focus:font-mono focus:text-sm focus:font-bold focus:text-black">
        Skip to content
      </a>
      <nav className="relative border-b border-white/20 px-4 py-3 sm:px-6 sm:py-4 flex items-center justify-between bg-black/90 backdrop-blur-md z-50 shrink-0">
        <Link to="/" className="flex items-center gap-2">
          <img src="/openpaths-road-logo.svg" alt="" width="24" height="24" className="h-6 w-6 brightness-0 invert" />
          <span className="font-mono font-bold text-xl tracking-tighter">OpenPaths</span>
        </Link>
        <div className="hidden xl:flex items-center gap-6 text-sm font-mono text-white/60">
          {primaryNavLinks.map(link => (
            <Link key={link.to} to={link.to} className={`transition-colors ${link.match(location.pathname) ? 'text-white' : 'hover:text-white'}`}>
              {link.label}
            </Link>
          ))}
          <a href="/#api" className="hover:text-white transition-colors">API</a>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          {isLoggedIn ? (
            <>
              <button
                type="button"
                onClick={() => setTopUpSurface('nav_balance')}
                className="hidden sm:flex items-center gap-1.5 text-sm font-mono text-white/60 hover:text-white transition-colors"
                data-testid="nav-add-funds"
              >
                <Wallet className="w-4 h-4" /> Add funds
              </button>
              <Link to="/account" className="hidden sm:block bg-white text-black px-4 py-2 text-sm font-mono font-bold hover:bg-white/90 transition-colors rounded" data-testid="nav-dashboard">
                Dashboard
              </Link>
              <Link
                to="/account"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white text-sm font-mono font-bold text-black transition-colors hover:bg-white/90 sm:hidden"
                aria-label="Account dashboard"
                data-testid="nav-dashboard-mobile"
              >
                {initials || <User className="h-4 w-4" />}
              </Link>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setAuthSurface('nav_signin')} className="text-sm font-mono text-white/60 hover:text-white transition-colors hidden sm:block" data-testid="nav-signin">Sign In</button>
              <button type="button" onClick={() => setAuthSurface('nav_get_started')} className="hidden sm:block bg-white text-black px-3 py-2 sm:px-4 text-sm font-mono font-bold hover:bg-white/90 transition-colors rounded" data-testid="nav-get-started">
                Get Started
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              navigate('/search', { state: { focusSearch: true } });
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-white/20 bg-white/[0.06] text-white/70 transition-colors hover:border-white/45 hover:text-white"
            aria-label="Open search"
            aria-keyshortcuts="Meta+K Control+K"
            title="Open search (Ctrl/⌘ K)"
            data-testid="nav-search"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            className="hidden h-9 w-9 items-center justify-center rounded border border-white/20 bg-white/[0.06] text-white/70 transition-colors hover:border-white/45 hover:text-white sm:inline-flex"
            aria-label="Keyboard shortcuts"
            aria-keyshortcuts="?"
            title="Keyboard shortcuts (?)"
            data-testid="nav-shortcuts"
          >
            <Keyboard className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-white/20 bg-white/[0.06] text-white/70 transition-colors hover:border-white/45 hover:text-white"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(open => !open)}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {mobileMenuOpen && (
          <div className="absolute left-0 right-0 top-full border-b border-white/20 bg-black/95 px-4 py-4 shadow-2xl backdrop-blur-md">
            <div className="grid grid-cols-2 gap-2 font-mono text-sm text-white/60 sm:grid-cols-3 lg:grid-cols-4">
              {allNavLinks.map(link => (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`rounded border px-3 py-2 transition-colors ${link.match(location.pathname) ? 'border-white/25 bg-white/[0.11] text-white' : 'border-white/8 bg-white/[0.05] hover:border-white/40 hover:text-white'}`}
                >
                  {link.label}
                </Link>
              ))}
              <a href="/#api" className="rounded border border-white/8 bg-white/[0.05] px-3 py-2 transition-colors hover:border-white/40 hover:text-white">
                API
              </a>
              {!isLoggedIn && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAuthSurface('mobile_nav');
                  }}
                  className="rounded border border-white/25 bg-white px-3 py-2 font-bold text-black transition-colors hover:bg-white/90 text-left"
                >
                  Get Started
                </button>
              )}
            </div>
          </div>
        )}
      </nav>

      <AuthModal open={authSurface !== null} surface={authSurface || undefined} onClose={() => setAuthSurface(null)} />
      <TopUpModal open={topUpSurface !== null} surface={topUpSurface || undefined} onClose={() => setTopUpSurface(null)} />
      <KeyboardShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <main id="main" tabIndex={-1} className="flex-1 min-h-0 outline-none">
        <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
          <Outlet />
        </Suspense>
        {showAds && <AdSenseSlot />}
      </main>

      {!isPlayground && (
        <footer className="border-t border-white/20 px-6 py-12 mt-auto">
          <div className="max-w-7xl mx-auto">
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-8 mb-10">
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <img src="/openpaths-road-logo.svg" alt="" width="20" height="20" className="h-5 w-5 brightness-0 invert" />
                  <span className="font-mono font-bold tracking-tighter">OpenPaths</span>
                </div>
                <p className="text-xs font-mono text-white/60 leading-relaxed">Open source model router. Millisecond routing across 400+ AI models.</p>
              </div>
              <div>
                <h2 className="text-xs font-mono font-bold text-white/60 uppercase tracking-widest mb-3">Product</h2>
                <ul className="space-y-2 text-sm font-mono text-white/55">
                  <li><Link to="/models" className="hover:text-white transition-colors">Models</Link></li>
                  <li><Link to="/providers" className="hover:text-white transition-colors">Providers</Link></li>
                  <li><Link to="/stats" className="hover:text-white transition-colors">Stats</Link></li>
                  <li><Link to="/apps/" className="hover:text-white transition-colors">Apps</Link></li>
                  <li><Link to="/pricing" className="hover:text-white transition-colors">Pricing</Link></li>
                  <li><Link to="/integrations" className="hover:text-white transition-colors">Integrations</Link></li>
                  <li><Link to="/works-with-openpaths" className="hover:text-white transition-colors">Works With OpenPaths</Link></li>
                  <li><Link to="/playground" className="hover:text-white transition-colors">Playground</Link></li>
                  <li><Link to="/fusion" className="hover:text-white transition-colors">Fusion</Link></li>
                  <li><Link to="/compound" className="hover:text-white transition-colors">Compound Designer</Link></li>
                  <li><Link to="/tools" className="hover:text-white transition-colors">Tools</Link></li>
                  <li><Link to="/text-to-image" className="hover:text-white transition-colors">Text to Image</Link></li>
                  <li><Link to="/video-extension" className="hover:text-white transition-colors">Video Extension</Link></li>
                  <li><Link to="/evals" className="hover:text-white transition-colors">Model Evals</Link></li>
                  <li><Link to="/image-evals" className="hover:text-white transition-colors">Image Evals</Link></li>
                  <li><Link to="/image-to-3d" className="hover:text-white transition-colors">Image to 3D</Link></li>
                  <li><Link to="/text-to-3d" className="hover:text-white transition-colors">Text to 3D</Link></li>
                  <li><Link to="/rig-3d" className="hover:text-white transition-colors">3D Auto-Rigging</Link></li>
                  <li><Link to="/retexture-3d" className="hover:text-white transition-colors">3D Retexture</Link></li>
                  <li><Link to="/search" className="hover:text-white transition-colors">Search</Link></li>
                  <li><Link to="/art" className="hover:text-white transition-colors">Art Search</Link></li>
                  <li><Link to="/prompts" className="hover:text-white transition-colors">Prompt Library</Link></li>
                  <li><Link to="/blog" className="hover:text-white transition-colors">Blog</Link></li>
                  <li><Link to="/alternatives" className="hover:text-white transition-colors">Alternatives</Link></li>
                  <li><a href="/#api" className="hover:text-white transition-colors">API Docs</a></li>
                </ul>
              </div>
              <div className="col-span-2 lg:col-span-3">
                <h2 className="text-xs font-mono font-bold text-white/60 uppercase tracking-widest mb-3">Network</h2>
                <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-sm font-mono text-white/55">
                  {networkLinks.map((link) => (
                    <li key={link.href}>
                      <a href={link.href} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h2 className="text-xs font-mono font-bold text-white/60 uppercase tracking-widest mb-3">Social</h2>
                <ul className="space-y-2 text-sm font-mono text-white/55">
                  <li><a href="https://twitter.com/Netwrck" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">Twitter</a></li>
                  <li><a href="https://github.com/Netwrck" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">GitHub</a></li>
                  <li><a href="https://codex-infinity.com/@lee101/openpaths" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">Codex</a></li>
                </ul>
              </div>
            </div>
            <div className="border-t border-white/20 pt-6 flex flex-col sm:flex-row justify-between items-center gap-3 text-xs font-mono text-white/60">
              <span>© {new Date().getFullYear()} OpenPaths. Open source model routing.</span>
              <div className="flex flex-wrap justify-center gap-x-4 gap-y-2">
                <Link to="/docs" className="hover:text-white transition-colors">Docs</Link>
                <a href="/routing-lab/" className="hover:text-white transition-colors">Routing lab</a>
                <Link to="/stats" className="hover:text-white transition-colors">Stats</Link>
                <Link to="/apps/" className="hover:text-white transition-colors">Apps</Link>
                <Link to="/art" className="hover:text-white transition-colors">Art</Link>
                <Link to="/alternatives" className="hover:text-white transition-colors">Alternatives</Link>
                <Link to="/integrations" className="hover:text-white transition-colors">Integrations</Link>
                <Link to="/account" className="hover:text-white transition-colors">Account</Link>
              </div>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
