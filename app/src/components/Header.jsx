import { Link, NavLink } from 'react-router-dom';
import BrandMark from './BrandMark.jsx';
import { useAuth } from '../lib/auth.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import InboxBell from './InboxBell.jsx';
import { useSite, featureOn } from '../lib/site.js';
export default function Header() {
  const site = useSite();
  const { user, logout } = useAuth();
  return (
    <header className="topbar">
      <div className="topbar-in">
        <Link to="/" className="brand" aria-label={`${site.name} home`}><BrandMark /><span>{site.name}</span></Link>
        <nav aria-label="Main">
          <NavLink to="/" end>Dashboard</NavLink>
          {featureOn(site, user, 'notebook') && <NavLink to="/notebook">Notebook</NavLink>}
          <NavLink to="/toolkit">Toolkit</NavLink>
          <NavLink to="/profile">Profile</NavLink>
          {featureOn(site, user, 'support') && <NavLink to="/support">Help</NavLink>}
        </nav>
        <div className="topbar-user">
          <ThemeToggle /><InboxBell /><span className="who" title={user?.email}>{user?.name}</span>
          <button className="btn btn-ghost btn-sm" onClick={logout}>Sign out</button>
        </div>
      </div>
    </header>
  );
}
