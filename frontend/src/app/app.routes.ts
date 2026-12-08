import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'orcamento',
    loadComponent: () => import('./pages/orcamento/orcamento.component').then((m) => m.OrcamentoComponent),
  },
  {
    path: 'lancamentos',
    loadComponent: () => import('./pages/lancamentos/lancamentos.component').then((m) => m.LancamentosComponent),
  },
  {
    path: 'cartoes',
    loadComponent: () => import('./pages/cartoes/cartoes.component').then((m) => m.CartoesComponent),
  },
  {
    path: 'dividas',
    loadComponent: () => import('./pages/dividas/dividas.component').then((m) => m.DividasComponent),
  },
  {
    path: 'acerto',
    loadComponent: () => import('./pages/acerto/acerto.component').then((m) => m.AcertoComponent),
  },
  { path: '**', redirectTo: '' },
];
