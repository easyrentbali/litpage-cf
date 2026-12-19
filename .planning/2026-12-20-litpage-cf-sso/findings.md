# Findings

Existing runtime is Workers + durable SQLite + private R2, no containers. SSO is decorative today. Match Flowplan policy using a separate Authentik application; never change shared flows. Existing account linking requires authenticated proof. User explicitly requires admin123 access to original EasyRent suitcase page/full data. Check exact subject and owner before mapping; do not grant all SSO members private data.

Original owner is distinct from Authentik admin123. Explicit mapping pins Authentik UUID and user_uuid-mode subject to original owner; no email linking. Default Authentik email scope sets email_verified=false, so email remains contact metadata and never grants ownership; active-internal policy and signed subject authorize SSO. Separate provider 9/application litpage-cf created with signing key and strict callback.
