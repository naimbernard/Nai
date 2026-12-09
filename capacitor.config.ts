import type { CapacitorConfig } from '@capacitor/cli';

// iPhone and Android apps from the same code. After npm run build: npx cap sync, then open ios/ in Xcode or android/ in Android Studio.
const config: CapacitorConfig = {
  appId: 'uk.co.jfmmanagement.platform',
  appName: 'JFM Platform',
  webDir: 'dist/jfm-app/browser',
  backgroundColor: '#3a3e42',
  plugins: {
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
    Camera: {},
  },
  ios: { contentInset: 'automatic' },
  android: { allowMixedContent: false },
};
export default config;
