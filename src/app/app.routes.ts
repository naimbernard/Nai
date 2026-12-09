import { Routes } from '@angular/router';
import { signedIn, signedOut } from './core/guards';

export const routes: Routes = [
  { path: 'login', canActivate: [signedOut], loadComponent: () => import('./pages/login/login.page').then(m => m.LoginPage) },
  {
    path: '', canActivate: [signedIn], loadComponent: () => import('./pages/shell/shell.component').then(m => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', loadComponent: () => import('./pages/portfolio/portfolio.page').then(m => m.PortfolioPage) },
      { path: 'my-tasks', loadComponent: () => import('./pages/my-tasks/my-tasks.page').then(m => m.MyTasksPage) },
      { path: 'inbox', loadComponent: () => import('./pages/inbox/inbox.page').then(m => m.InboxPage) },
      { path: 'activity', loadComponent: () => import('./pages/activity/activity.page').then(m => m.ActivityPage) },
      { path: 'integrations', loadComponent: () => import('./pages/integrations/integrations.page').then(m => m.IntegrationsPage) },
      { path: 'settings', loadComponent: () => import('./pages/settings/settings.page').then(m => m.SettingsPage) },
      { path: 'team', loadComponent: () => import('./pages/team/team.page').then(m => m.TeamPage) },
      { path: 'clients', loadComponent: () => import('./pages/clients/clients.page').then(m => m.ClientsPage) },
      { path: 'buildings/:id', loadComponent: () => import('./pages/building/building.page').then(m => m.BuildingPage) },
    ],
  },
  { path: '**', redirectTo: '' },
];
