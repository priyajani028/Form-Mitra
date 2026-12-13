import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { installLabelKey, installView, iosCanAdd, isIOS, sameBuild, swAllowed, swUrl, type InstallEnv } from '@/lib/pwa';
import InstallApp from '@/components/InstallApp';

/** When the install button shows, and what it offers (lib/pwa.ts, components/InstallApp.tsx). */
const UA = {
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  chromeDesktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edgeDesktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefoxDesktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  firefoxAndroid: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101',
  iphoneFacebook: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.0]',
  iphoneGoogleApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/343.0.695551749 Mobile/15E148 Safari/604.1',
  ipadSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
};
const env = (ua: string, o: Partial<InstallEnv> = {}): InstallEnv => ({ installed: false, canPrompt: false, ua, touchPoints: 0, ...o });

describe('install button: when it shows', () => {
  it('offers the browser prompt on Chrome and Edge, phone or laptop', () => {
    expect(installView(env(UA.chromeAndroid, { canPrompt: true, touchPoints: 5 }))).toBe('prompt');
    expect(installView(env(UA.chromeDesktop, { canPrompt: true }))).toBe('prompt');
    expect(installView(env(UA.edgeDesktop, { canPrompt: true }))).toBe('prompt');
  });
  it('shows the Share steps on iPhone and iPad, where no prompt exists', () => {
    expect(installView(env(UA.iphoneSafari, { touchPoints: 5 }))).toBe('ios');
    expect(installView(env(UA.iphoneChrome, { touchPoints: 5 }))).toBe('ios');
    expect(installView(env(UA.ipadSafari, { touchPoints: 5 }))).toBe('ios');
  });
  it('shows nothing once installed, whatever the browser', () => {
    for (const ua of Object.values(UA)) expect(installView(env(ua, { installed: true, canPrompt: true, touchPoints: 5 })), ua).toBe('none');
  });
  it('shows nothing where the browser cannot install from a button', () => {
    expect(installView(env(UA.chromeDesktop))).toBe('none'); // no offer (already dismissed, or not installable yet)
    expect(installView(env(UA.firefoxDesktop))).toBe('none');
    expect(installView(env(UA.firefoxAndroid, { touchPoints: 5 }))).toBe('none');
    expect(installView(env(UA.ipadSafari, { touchPoints: 0 }))).toBe('none'); // a Mac: Safari has no home screen
    expect(installView(env(UA.iphoneInstagram, { touchPoints: 5 }))).toBe('none');
    expect(installView(env(UA.iphoneFacebook, { touchPoints: 5 }))).toBe('none');
    expect(installView(env(UA.iphoneGoogleApp, { touchPoints: 5 }))).toBe('none');
  });
  it('tells iPads from Macs by touch', () => {
    expect(isIOS(UA.ipadSafari, 5)).toBe(true);
    expect(isIOS(UA.ipadSafari, 0)).toBe(false);
    expect(isIOS(UA.chromeAndroid, 5)).toBe(false);
    expect(iosCanAdd(UA.iphoneSafari)).toBe(true);
    expect(iosCanAdd(UA.iphoneInstagram)).toBe(false);
  });
  it('says "home screen" on phones and tablets and "install app" on laptops', () => {
    expect(installLabelKey('prompt', UA.chromeAndroid)).toBe('pwa.add_home');
    expect(installLabelKey('ios', UA.ipadSafari)).toBe('pwa.add_home');
    expect(installLabelKey('prompt', UA.chromeDesktop)).toBe('pwa.install');
  });
  it('draws nothing on the server, so the first paint matches before the browser is asked', () => {
    expect(renderToStaticMarkup(createElement(InstallApp, { lang: 'gu' }))).toBe('');
  });
});

describe('install button: its words', () => {
  const dicts = { gu, hi, en } as unknown as Record<string, Record<string, unknown>>;
  const keys = ['pwa.add_home', 'pwa.install', 'pwa.ios_title', 'pwa.ios_share', 'pwa.ios_add', 'pwa.ios_after', 'pwa.shortcut', 'ui.close'];
  it('has every text in Gujarati, Hindi and English, calm: no exclamation marks, no emoji', () => {
    for (const [lang, d] of Object.entries(dicts)) {
      for (const k of keys) {
        const v = d[k];
        expect(v, `${lang}:${k}`).toBeTypeOf('string');
        expect(v as string, `${lang}:${k}`).not.toMatch(/[!\p{Extended_Pictographic}]/u);
      }
    }
  });
  it('names the Share menu item as iOS shows it, in every language', () => {
    for (const d of Object.values(dicts)) expect(d['pwa.ios_add']).toContain('Add to Home Screen');
  });
});

describe('service worker registration', () => {
  it('registers only from a production build, over https or on this computer', () => {
    const base = { production: true, hasApi: true, protocol: 'https:', hostname: 'form-mitra-alpha.vercel.app' };
    expect(swAllowed(base)).toBe(true);
    expect(swAllowed({ ...base, protocol: 'http:', hostname: 'localhost' })).toBe(true);
    expect(swAllowed({ ...base, protocol: 'http:', hostname: '127.0.0.1' })).toBe(true);
    expect(swAllowed({ ...base, protocol: 'http:', hostname: '192.168.1.20' })).toBe(false);
    expect(swAllowed({ ...base, production: false })).toBe(false);
    expect(swAllowed({ ...base, hasApi: false })).toBe(false);
  });
  it('gives each build its own worker address, and knows its own', () => {
    expect(swUrl('lq3x9')).toBe('/sw.js?v=lq3x9');
    expect(sameBuild('https://x.example/sw.js?v=lq3x9', 'lq3x9')).toBe(true);
    expect(sameBuild('https://x.example/sw.js?v=old', 'lq3x9')).toBe(false);
    expect(sameBuild('not a url', 'lq3x9')).toBe(false);
  });
});
