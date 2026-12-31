export default {
  turbopack: {
    rules: {
      '*.{tsx,jsx}': { loaders: ['@pixelagent/mcp/next-loader'] },
    },
  },
};
