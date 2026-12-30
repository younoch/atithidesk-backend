import { config } from 'dotenv';

// Read local overrides before the fallback .env file: some module lists depend
// on EMAIL_ENABLED when they are defined. Real environment variables win.
config({ path: ['.env.local', '.env'], quiet: true });
