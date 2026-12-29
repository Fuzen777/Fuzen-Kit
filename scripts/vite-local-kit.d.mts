export interface FuzenLocalKitOptions {
  /** Consumer app directory used to resolve sibling `node_modules` peer dependencies. */
  appRoot?: string;
}

export interface FuzenLocalKitAlias {
  find: string | RegExp;
  replacement: string;
}

export interface FuzenLocalKitConfigPatch {
  resolve: {
    alias: FuzenLocalKitAlias[];
    dedupe: string[];
  };
  server: {
    fs: {
      allow: string[];
    };
  };
  optimizeDeps: {
    exclude: string[];
  };
}

export interface FuzenLocalKitPlugin {
  name: string;
  enforce: "pre";
  config: (
    userConfig: {
      resolve?: {
        alias?: Record<string, string> | FuzenLocalKitAlias[];
        dedupe?: string[];
      };
      server?: {
        fs?: {
          allow?: string[];
        };
      };
      optimizeDeps?: {
        exclude?: string[];
      };
    },
    env: { command: "serve" | "build"; mode: string },
  ) => FuzenLocalKitConfigPatch | undefined;
  transform: (code: string, id: string) => { code: string; map: null } | null;
  configureServer: (server: {
    watcher: { add: (file: string) => void };
    config: { logger: { info: (msg: string) => void } };
  }) => void;
}

export function fuzenLocalKit(options?: FuzenLocalKitOptions): FuzenLocalKitPlugin;
