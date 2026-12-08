"""
database/mongodb.py
--------------------
Async MongoDB Atlas connection using Motor (async PyMongo driver).
The client is created once at startup and shared across all requests.
"""

import logging

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo.errors import ConfigurationError

from app.core.config import get_settings

settings = get_settings()
logger = logging.getLogger(__name__)

# A mongodb+srv:// address is looked up in DNS (SRV + TXT records) before connecting. Home
# routers and some ISPs time out on those lookups now and then, so a failed lookup is retried
# once through public resolvers instead of stopping the server.
PUBLIC_DNS = ["1.1.1.1", "8.8.8.8", "9.9.9.9"]


def _use_public_dns() -> None:
    """Point dnspython, which pymongo uses for mongodb+srv:// lookups, at public resolvers."""
    from dns import resolver

    public = resolver.Resolver(configure=False)
    public.nameservers = PUBLIC_DNS
    resolver.default_resolver = public


def _new_client() -> AsyncIOMotorClient:
    try:
        return AsyncIOMotorClient(settings.mongodb_uri)
    except ConfigurationError as exc:
        if not settings.mongodb_uri.startswith("mongodb+srv://"):
            raise
        logger.warning("MongoDB DNS lookup failed on this network (%s); retrying with public DNS",
                       str(exc).split(";")[0])
    _use_public_dns()
    try:
        return AsyncIOMotorClient(settings.mongodb_uri)
    except ConfigurationError as exc:
        raise ConfigurationError(
            "Could not look up the MongoDB Atlas address, even through public DNS. Check the "
            "internet connection and the host name in MONGODB_URI. " + str(exc).split(";")[0]
        ) from None

# Module-level client — initialised in lifespan, used everywhere
_client: AsyncIOMotorClient | None = None


def get_client() -> AsyncIOMotorClient:
    """Return the shared Motor client. Must be called after connect()."""
    if _client is None:
        raise RuntimeError("MongoDB client is not initialised. Call connect() first.")
    return _client


def get_database() -> AsyncIOMotorDatabase:
    """Return the VERITO database handle."""
    return get_client()[settings.mongodb_database]


async def connect() -> None:
    """Open the MongoDB connection. Called during FastAPI startup."""
    global _client
    _client = _new_client()
    # Ping to verify the connection is working
    await _client.admin.command("ping")
    print("✅  MongoDB Atlas connected")


async def disconnect() -> None:
    """Close the MongoDB connection. Called during FastAPI shutdown."""
    global _client
    if _client is not None:
        _client.close()
        _client = None
        print("🔌  MongoDB Atlas disconnected")


async def ensure_indexes() -> None:
    """Indexes the app relies on. Safe to run on every start (no-op when they exist)."""
    db = get_database()
    await db["run_events"].create_index([("investigation_id", 1), ("seq", 1)], unique=True)
    await db["llm_cache"].create_index("expires_at", expireAfterSeconds=0)
    await db["llm_cache"].create_index("investigation_id")
    await db["usage_events"].create_index([("user_id", 1), ("kind", 1), ("at", 1)])
    await db["usage_events"].create_index("at", expireAfterSeconds=2 * 86400)
    await db["shares"].create_index("expires_at", expireAfterSeconds=0)
    await db["shares"].create_index("investigation_id")
    await db["activity"].create_index([("investigation_id", 1), ("at", -1)])
    await db["evidence"].create_index([("investigation_id", 1), ("evidence_id", 1)])
    await db["agent_runs"].create_index([("investigation_id", 1), ("agent_id", 1)])
    await db["chat_messages"].create_index([("investigation_id", 1), ("created_at", 1)])
    await db["investigations"].create_index([("user_id", 1), ("created_at", -1)])
    await db["users"].create_index("password_reset.token_hash", sparse=True)
