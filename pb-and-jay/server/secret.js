// Single source of truth for the session-signing secret.
// No fallback: a missing or weak secret must stop the server, never silently
// fall back to a guessable default. The value is never logged.

export const MIN_SECRET_LENGTH = 32;

export function getSessionSecret(env = process.env) {
  const secret = env.SESSION_SECRET;
  if (typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be set to a random string of at least ${MIN_SECRET_LENGTH} characters`
    );
  }
  return secret;
}

// Call once at startup (after dotenv has loaded) so a bad config fails fast.
export function assertSessionSecret(env = process.env) {
  getSessionSecret(env);
}
