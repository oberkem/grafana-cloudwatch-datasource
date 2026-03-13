import type { Configuration } from 'webpack';
import grafanaConfig from './.config/webpack/webpack.config';

const config = async (env): Promise<Configuration> => {
  const baseConfig = await grafanaConfig(env);

  // Grafana 11.5.3 does NOT register react/jsx-runtime as a SystemJS module.
  // Remove it from externals so webpack bundles it inline.
  if (Array.isArray(baseConfig.externals)) {
    baseConfig.externals = baseConfig.externals.filter(
      (ext) => ext !== 'react/jsx-runtime' && ext !== 'react/jsx-dev-runtime'
    );
  }

  // Ensure SWC uses automatic JSX runtime so files don't need `import React`.
  for (const rule of baseConfig.module?.rules || []) {
    if (typeof rule === 'object' && rule !== null && 'use' in rule) {
      const use = rule.use as any;
      if (use?.loader === 'swc-loader') {
        use.options = use.options || {};
        use.options.jsc = use.options.jsc || {};
        use.options.jsc.transform = use.options.jsc.transform || {};
        use.options.jsc.transform.react = {
          ...use.options.jsc.transform.react,
          runtime: 'automatic',
        };
      }
    }
  }

  return {
    ...baseConfig,
    output: {
      ...baseConfig.output,
      asyncChunks: true,
    },
  };
};

export default config;
