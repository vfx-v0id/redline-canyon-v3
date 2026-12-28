import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.redlinecanyon.game',
  appName: 'Redline Canyon',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
};

export default config;
