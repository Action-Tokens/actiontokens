/** @type {import("next").NextConfig} */
const config = {
  transpilePackages: [
    // Bundled, not loaded as externals (ES-module only; see apps/ar/next.config.js).
    "firebase-admin",
    "jwks-rsa",
    "jose",
    "@actiontokens/api",
    "@actiontokens/auth",
    "@actiontokens/chain",
    "@actiontokens/db",
    "@actiontokens/errors",
    "@actiontokens/storage",
    "@actiontokens/ui",
    "@actiontokens/utils",
    "@actiontokens/wallet",
  ],
  reactStrictMode: true,
};

export default config;
