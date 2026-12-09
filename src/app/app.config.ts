import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { provideRouter, withComponentInputBinding, withHashLocation } from '@angular/router';

/** Set only in the 'artifact' build: a preview hosted inside a page, where paths and service workers are not available. */
declare const JFM_HASH: boolean;
const preview = typeof JFM_HASH !== 'undefined' && JFM_HASH;
import { provideIonicAngular } from '@ionic/angular';
import { routes } from './app.routes';
import { DataApi } from './core/api';
import { DemoApi } from './core/demo-api';
import { SupabaseApi } from './core/supabase-api';
import { environment } from '../environments/environment';
import { live } from './shared/live';

/** Real database when the Supabase details are filled in; otherwise the built in demo. */
const api = (): DataApi => live.wrap(environment.supabaseUrl && environment.supabaseAnonKey && !(window as any).__jfmNoDb
  ? new SupabaseApi(environment.supabaseUrl, environment.supabaseAnonKey)
  : new DemoApi());

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideIonicAngular({ mode: 'md' }),
    preview ? provideRouter(routes, withComponentInputBinding(), withHashLocation()) : provideRouter(routes, withComponentInputBinding()),
    { provide: DataApi, useFactory: api },
    // Installable phone app and offline start: the last version opens even with no signal (not in the native apps, which bundle everything).
    provideServiceWorker('ngsw-worker.js', { enabled: !preview && !isDevMode() && !(window as any).Capacitor?.isNativePlatform?.(), registrationStrategy: 'registerWhenStable:30000' }),
  ],
};
