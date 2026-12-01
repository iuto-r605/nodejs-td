/**
 * Point d'entrée : pnpm dev / pnpm start.
 */
import { buildApp } from './app.ts';

// TODO(TD6): charger la configuration (loadConfig), ouvrir la base, gérer SIGINT/SIGTERM.
const app = buildApp({ logger: true });
await app.listen({ port: 3000, host: '0.0.0.0' });
