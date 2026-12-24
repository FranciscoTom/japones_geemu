import type { NextConfig } from 'next'

// Amplify injects AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY at
// build time (local run and deployed builds). Exposing them through `env`
// inlines them into the browser bundle; neither value is a secret.
const nextConfig: NextConfig = {
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL ?? '',
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '',
  },
}

export default nextConfig
