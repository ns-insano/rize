import type { RizeApi } from '../shared/types';

declare global {
  interface Window {
    rize?: RizeApi;
  }
}

export {};
