declare global {
  namespace App {}

  // Safari 16.4+: lets Web Audio play while the ring switch is on silent.
  interface Navigator {
    readonly audioSession?: { type: 'auto' | 'playback' };
  }
}

export {};
