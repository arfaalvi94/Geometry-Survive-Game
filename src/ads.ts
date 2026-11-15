import { CONFIG } from './config';

/**
 * Rewarded ads, behind one tiny interface so the ad network can be swapped
 * without touching the game.
 *
 *   'rewarded'    the player watched the ad: grant the continue
 *   'skipped'     the player closed it early: no reward
 *   'unavailable' no ad could be shown (no fill, blocked, offline): no reward
 *
 * The default provider is a PLACEHOLDER that simulates an ad with a countdown,
 * so the continue flow can be built and tested before a real network exists.
 * To go live, implement `RewardedAdProvider` for your platform and assign it
 * to `ads` below. Typical mappings:
 *   - Google H5 Games Ads (AdSense): adBreak({ type: 'reward', beforeReward:
 *     (show) => show(), adViewed: -> 'rewarded', adDismissed: -> 'skipped',
 *     adBreakDone: (info) => info.breakStatus !== 'viewed' ? ... })
 *   - Poki: PokiSDK.rewardedBreak().then((ok) => ok ? 'rewarded' : 'skipped')
 *   - CrazyGames: SDK.ad.requestAd('rewarded', { adFinished, adError })
 * Mute game audio while a real ad plays (the game already stops its music on
 * death, so this mostly matters for SFX).
 */
export type AdResult = 'rewarded' | 'skipped' | 'unavailable';

export interface RewardedAdProvider {
  readonly name: string;
  show(): Promise<AdResult>;
}

/** Simulated rewarded ad: a full-screen card with a countdown and a close button. */
class PlaceholderAd implements RewardedAdProvider {
  readonly name = 'placeholder';

  show(): Promise<AdResult> {
    const root = document.getElementById('ad');
    const count = document.getElementById('ad-count');
    const close = document.getElementById('ad-close');
    if (!root || !count || !close) return Promise.resolve('unavailable');

    return new Promise((resolve) => {
      let left = CONFIG.adPlaceholderSeconds;
      count.textContent = String(left);
      root.hidden = false;

      const finish = (result: AdResult) => {
        window.clearInterval(timer);
        close.removeEventListener('click', onClose);
        root.hidden = true;
        resolve(result);
      };
      const onClose = () => finish('skipped');
      close.addEventListener('click', onClose);

      const timer = window.setInterval(() => {
        left--;
        count.textContent = String(left);
        if (left <= 0) finish('rewarded');
      }, 1000);
    });
  }
}

export const ads: RewardedAdProvider = new PlaceholderAd();
