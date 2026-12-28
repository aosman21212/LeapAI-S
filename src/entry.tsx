import { createRoot } from 'react-dom/client';
import { Gate } from './auth';
import { applyTheme } from './shell';
import Dashboard from './dashboard';
import Workspace from './workspace';
applyTheme();
createRoot(document.getElementById('root')!).render(
  <Gate>
    {location.pathname.startsWith('/dashboard') ? (
      <Dashboard />
    ) : (
      <Workspace dev={location.pathname.startsWith('/developer')} />
    )}
  </Gate>,
);
