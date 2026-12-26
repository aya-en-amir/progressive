"""Test tokens, signed with a throwaway key pair generated for the test run.

No real Supabase is involved: the app's key lookup is replaced (see conftest)
with this key pair's public half.
"""

import time

import jwt
from cryptography.hazmat.primitives.asymmetric import ec

OWNER_ID = "11111111-1111-1111-1111-111111111111"
STRANGER_ID = "22222222-2222-2222-2222-222222222222"

PRIVATE_KEY = ec.generate_private_key(ec.SECP256R1())
PUBLIC_KEY = PRIVATE_KEY.public_key()
OTHER_PRIVATE_KEY = ec.generate_private_key(ec.SECP256R1())  # not the app's key


def make_token(
    sub=OWNER_ID,
    aud="authenticated",
    expires_in=3600,
    key=PRIVATE_KEY,
    algorithm="ES256",
    omit=(),
):
    claims = {"sub": sub, "aud": aud, "exp": int(time.time()) + expires_in}
    for name in omit:
        claims.pop(name)
    return jwt.encode(claims, key, algorithm=algorithm, headers={"kid": "test-key"})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}
