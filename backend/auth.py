"""Owner-only access.

Every request must carry a Supabase Auth token (the login session) in an
"Authorization: Bearer <token>" header. The check, in order:

  1. Settings present?          no  -> 503, nothing gets through
  2. Token present and valid?   no  -> 401 (missing, malformed, expired, forged)
  3. Token's user is the owner? no  -> 403 (a real login, but not you)

Messages are deliberately generic: they never say *why* a token failed.

Settings (environment or .env), names only:
  SUPABASE_URL    the Supabase project's web address; used to find its public
                  signing keys (it is not a secret)
  OWNER_USER_ID   the owner's Supabase Auth user id
"""

import os
from typing import Optional

import jwt
from fastapi import Header, HTTPException
from jwt import PyJWKClient

REQUIRED_SETTINGS = ("SUPABASE_URL", "OWNER_USER_ID")

# Supabase signs tokens with an asymmetric key (public keys are published, so
# no shared secret is needed here). Allow only these algorithms: refusing
# "none" and the shared-secret HS* family blocks algorithm-swapping attacks.
ALGORITHMS = ["ES256", "RS256"]
AUDIENCE = "authenticated"  # what Supabase puts in a signed-in user's token

_key_clients: dict[str, PyJWKClient] = {}


def missing_settings() -> list[str]:
    """Names (never values) of required settings that are not set."""
    return [name for name in REQUIRED_SETTINGS if not os.environ.get(name)]


def _signing_key(token: str):
    """The public key that should have signed `token`, fetched once and cached."""
    url = os.environ["SUPABASE_URL"].rstrip("/") + "/auth/v1/.well-known/jwks.json"
    client = _key_clients.setdefault(url, PyJWKClient(url, cache_keys=True))
    return client.get_signing_key_from_jwt(token).key


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=401,
        detail="Not signed in",
        headers={"WWW-Authenticate": "Bearer"},
    )


def require_owner(authorization: Optional[str] = Header(default=None)) -> str:
    """FastAPI dependency: let the owner through, refuse everyone else."""
    # 1. Fail closed: with a setting missing, nobody gets in.
    if missing_settings():
        raise HTTPException(status_code=503, detail="Server is not configured")

    # 2. A token must be present and valid.
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise _unauthorized()
    token = token.strip()
    try:
        key = _signing_key(token)
        claims = jwt.decode(
            token,
            key,
            algorithms=ALGORITHMS,
            audience=AUDIENCE,
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWKClientConnectionError:
        # Our problem, not the caller's: we could not fetch the public keys.
        raise HTTPException(status_code=503, detail="Could not verify sign-in")
    except (jwt.InvalidTokenError, jwt.PyJWKClientError):
        raise _unauthorized()

    # 3. It must be the owner's account.
    if claims["sub"] != os.environ["OWNER_USER_ID"]:
        raise HTTPException(status_code=403, detail="Not allowed")
    return claims["sub"]
