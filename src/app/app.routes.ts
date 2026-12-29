import { Routes } from '@angular/router';
import { auditorHome, auditorPaths, contractorOnly, rmcOnly, signedIn, signedOut } from './core/guards';

export const routes: Routes = [
  { path: 'privacy', loadComponent: () => import('./pages/privacy/privacy.page').then(m => m.PrivacyPage) },
  { path: 'login', canActivate: [signedOut], loadComponent: () => import('./pages/login/login.page').then(m => m.LoginPage) },
  { path: 'rmc', canActivate: [rmcOnly], loadComponent: () => import('./pages/rmc/rmc.page').then(m => m.RmcPage) },
  { path: 'contractor', canActivate: [contractorOnly], loadComponent: () => import('./pages/contractors/portal.page').then(m => m.CxPortalPage) },
  {
    path: '', canActivate: [signedIn], canActivateChild: [auditorPaths], loadComponent: () => import('./pages/shell/shell.component').then(m => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', canMatch: [auditorHome], loadComponent: () => import('./pages/auditor/auditor.page').then(m => m.AuditorPage) },
      { path: '', pathMatch: 'full', loadComponent: () => import('./pages/portfolio/portfolio.page').then(m => m.PortfolioPage) },
      { path: 'my-tasks', loadComponent: () => import('./pages/my-tasks/my-tasks.page').then(m => m.MyTasksPage) },
      { path: 'inbox', loadComponent: () => import('./pages/inbox/inbox.page').then(m => m.InboxPage) },
      { path: 'notice-boards', loadComponent: () => import('./pages/boards/boards.page').then(m => m.BoardsPage) },
      { path: 'approvals', loadComponent: () => import('./pages/approvals/approvals.page').then(m => m.ApprovalsPage) },
      { path: 'contractors', loadComponent: () => import('./pages/contractors/contractors.page').then(m => m.ContractorsPage) },
      { path: 'insurance', loadComponent: () => import('./pages/insurance/insurance.page').then(m => m.InsurancePage) },
      { path: 'activity', loadComponent: () => import('./pages/activity/activity.page').then(m => m.ActivityPage) },
      { path: 'integrations', loadComponent: () => import('./pages/integrations/integrations.page').then(m => m.IntegrationsPage) },
      { path: 'settings', loadComponent: () => import('./pages/settings/settings.page').then(m => m.SettingsPage) },
      { path: 'team', loadComponent: () => import('./pages/team/team.page').then(m => m.TeamPage) },
      { path: 'setup', loadComponent: () => import('./pages/setup/setup.page').then(m => m.SetupPage) },
      { path: 'clients', loadComponent: () => import('./pages/clients/clients.page').then(m => m.ClientsPage) },
      { path: 'buildings/:id', loadComponent: () => import('./pages/building/building.page').then(m => m.BuildingPage) },
    ],
  },
  { path: '**', redirectTo: '' },
];
